import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { beforeEach, test } from 'node:test';
import vm from 'node:vm';
import {
  GRADES, addDays, changeRecord, cleanRecord, commonReasons, dayOf, daysBetween, deleteRecord, describeProblem, exportText, formatDay, groupRecords,
  importRecords, inContest, isDue, loadRecord, loadRecords, nextInterval, onRecordsChanged, parseExport, plan, relativeDay, review, undoChanges, whyRevisit, withVerdict,
} from '../../extension/src/state/practice.js';

// The features ask contest.js, which reads pages. Here it says what the test wants, and counts how often it is asked.
const STUB = `data:text/javascript,${encodeURIComponent('export const contestOf = async () => { globalThis.contestAsked += 1; return globalThis.contest; };')}`;
registerHooks({ resolve: (specifier, context, next) => (specifier === '../contest.js' ? { url: STUB, shortCircuit: true } : next(specifier, context)) });
const { notes } = await import('../../extension/src/features/notes.js');
const { revisit } = await import('../../extension/src/features/revisit.js');

/** chrome.storage.local in memory. Answers late, as the real one does, so that missing locks would show. */
function fakeChrome(initial = {}) {
  let data = structuredClone(initial);
  const listeners = [];
  const later = (value) => new Promise((resolve) => { setTimeout(resolve, 1, value); });
  const announce = (changes) => listeners.forEach((l) => l(changes, 'local'));
  const local = {
    get(keys, callback) {
      const wanted = keys === null ? Object.keys(data) : [keys].flat();
      const found = structuredClone(Object.fromEntries(wanted.filter((k) => k in data).map((k) => [k, data[k]])));
      if (callback) setTimeout(callback, 1, found);
      return later(found);
    },
    set(values, callback) {
      const changes = Object.fromEntries(Object.entries(values).map(([k, newValue]) => [k, { oldValue: data[k], newValue }]));
      data = { ...data, ...structuredClone(values) };
      announce(changes);
      if (callback) setTimeout(callback, 1);
      return later();
    },
    remove(keys) {
      for (const k of [keys].flat()) delete data[k];
      announce(Object.fromEntries([keys].flat().map((k) => [k, { oldValue: 1 }])));
      return later();
    },
    getKeys: () => later(Object.keys(data)),
  };
  return { chrome: { storage: { local, onChanged: { addListener: (l) => listeners.push(l) } } }, data: () => data };
}

const PROBLEM = { key: 'contest:1999:C', site: 'codeforces', name: 'Showering', label: '1999C', url: 'https://codeforces.com/contest/1999/problem/C' };
const make = (extra = {}) => cleanRecord({ ...PROBLEM, ...extra }, Infinity);
let store;
beforeEach(() => {
  store = fakeChrome();
  globalThis.chrome = store.chrome;
});

test('days are local, compare as text and survive month ends, leap days and clock changes', () => {
  assert.equal(dayOf(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
  assert.equal(dayOf(new Date(2026, 0, 5, 0, 0)), '2026-01-05');
  assert.equal(addDays('2026-01-31', 1), '2026-02-01');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(addDays('2026-12-28', 7), '2027-01-04');
  assert.equal(daysBetween('2026-03-28', '2026-03-30'), 2);
  assert.equal(relativeDay('2026-01-06', '2026-01-05'), 'tomorrow');
  assert.equal(relativeDay('2026-01-03', '2026-01-05'), '2 days ago');
  assert.match(formatDay('2026-01-05', '2026-01-01'), /^Mon,? 5 Jan$/);
  assert.match(formatDay('2027-01-04', '2026-12-28'), /2027/);
});

test('a better answer comes back later, and the interval grows', () => {
  for (const interval of [0, 1, 2, 3, 7, 30, 100]) {
    for (const ease of [1.3, 2, 2.5, 3]) {
      const [again, hard, good, easy] = GRADES.map((g) => nextInterval({ interval, ease }, g.id));
      assert.equal(again, 1);
      assert.ok(hard > Math.max(1, interval) && good > hard && easy > good, JSON.stringify({ interval, ease, hard, good, easy }));
    }
  }
  assert.equal(nextInterval({ interval: 7, ease: 2.5 }, 'good'), 18);
  assert.equal(nextInterval({ interval: 300, ease: 2.5 }, 'easy'), 365);
});

test('an answer plans the next day, moves the ease within bounds and is remembered', () => {
  let r = { ...make(), ...plan(3, '2026-01-01') };
  assert.equal(r.due, '2026-01-04');
  r = { ...r, ...review(r, 'good', '2026-01-04') };
  assert.deepEqual([r.interval, r.due, r.ease], [8, '2026-01-12', 2.5]);
  r = { ...r, ...review(r, 'again', '2026-01-12') };
  assert.deepEqual([r.interval, r.due, r.ease], [1, '2026-01-13', 2.3]);
  for (let i = 0; i < 60; i += 1) r = { ...r, ...review(r, 'hard', '2026-01-13') };
  assert.equal(r.ease, 1.3);
  assert.equal(r.history.length, 40);
  assert.deepEqual(review(r, 'easy', '2026-02-01'), review(r, 'easy', '2026-02-01'));
});

test('a verdict counts once, a compile error is not a try', () => {
  let r = make();
  r = { ...r, ...withVerdict(r, { id: 5, verdict: 'WA', label: 'Wrong answer on test 2' }, 1) };
  assert.equal(withVerdict(r, { id: '5', verdict: 'WA' }, 2), null);
  r = { ...r, ...withVerdict(r, { id: 6, verdict: 'CE' }, 3) };
  assert.equal(r.tries, 1);
  assert.equal(r.verdicts.length, 2);
});

test('a problem is offered again when it was hard, and only then', () => {
  const v = (...names) => names.map((verdict) => ({ verdict }));
  assert.equal(whyRevisit({ verdicts: v('AC') }), '');
  assert.equal(whyRevisit({ verdicts: v('WA', 'AC') }), '');
  assert.equal(whyRevisit({ verdicts: v('CE', 'CE', 'WA', 'AC') }), '');
  assert.equal(whyRevisit({ verdicts: v('WA', 'TLE', 'AC') }), 'It took 3 tries.');
  assert.equal(whyRevisit({ verdicts: v('WA', 'WA', 'AC', 'AC') }), '');
  assert.match(whyRevisit({ verdicts: v('AC'), sawEditorial: true }), /editorial/);
  assert.match(whyRevisit({ verdicts: v('AC'), solvedIn: 3600000 }), /hour/);
});

test('only a contest that is over for certain lets us speak up', () => {
  for (const phase of ['running', 'before', 'unknown', undefined]) assert.equal(inContest({ phase, endsAt: 5 }), true, phase);
  assert.equal(inContest(null), true);
  assert.equal(inContest({ phase: 'over' }), false);
});

test('lists: due, coming up and notes, searched and sorted', () => {
  const records = [
    make({ key: 'a', label: '10A', name: 'Late', due: '2026-01-01', reasons: ['Overflow'] }),
    make({ key: 'b', label: '9B', name: 'Today', due: '2026-01-05' }),
    make({ key: 'c', label: '2C', name: 'Soon', due: '2026-01-06', notes: 'use a set' }),
    make({ key: 'd', label: '1D', name: 'Only tried', tries: 4 }),
  ];
  const keys = (groups) => Object.values(groups).map((g) => g.map((r) => r.key).join(''));
  assert.deepEqual(keys(groupRecords(records, { today: '2026-01-05' })), ['ab', 'c', 'ac']);
  assert.deepEqual(keys(groupRecords(records, { today: '2026-01-05', sort: 'name' })), ['ba', 'c', 'ca']);
  assert.deepEqual(keys(groupRecords(records, { today: '2026-01-05', query: 'SET soon' })), ['', 'c', 'c']);
  assert.deepEqual(keys(groupRecords(records, { today: '2026-01-05', query: 'overflow' })), ['a', '', 'a']);
  assert.deepEqual(commonReasons([...records, make({ reasons: ['Overflow', 'Off by one'] })]), [['Overflow', 2], ['Off by one', 1]]);
});

test('changes at the same moment do not undo each other', async () => {
  await Promise.all([
    changeRecord(PROBLEM, () => ({ notes: 'idea' })),
    changeRecord(PROBLEM, (r) => ({ reasons: [...r.reasons, 'Overflow'] })),
    changeRecord(PROBLEM, (r) => ({ reasons: [...r.reasons, 'Too slow'] })),
    changeRecord({ ...PROBLEM, key: 'atcoder:abc300:abc300_c' }, () => ({ notes: 'other' })),
  ]);
  const record = await loadRecord(PROBLEM.key);
  assert.equal(record.notes, 'idea');
  assert.deepEqual(record.reasons, ['Overflow', 'Too slow']);
  assert.equal((await loadRecords()).length, 2);
  const { before, after } = await changeRecord(PROBLEM, () => null);
  assert.equal(before, after);
});

test('other keys of the extension are left alone, broken records are skipped', async () => {
  store = fakeChrome({ 'cfse:settings': { a: 1 }, 'cfse:practice:bad': 'text', 'cfse:practice:x': { url: 'javascript:alert(1)' } });
  globalThis.chrome = store.chrome;
  assert.deepEqual(await loadRecords(), []);
  await changeRecord(PROBLEM, () => ({ notes: 'a' }));
  assert.equal((await loadRecords()).length, 1);
  delete store.chrome.storage.local.getKeys; // Chrome before 130
  assert.equal((await loadRecords()).length, 1);
});

test('deleting and importing can be undone', async () => {
  await changeRecord(PROBLEM, () => ({ notes: 'keep me' }));
  const removed = await deleteRecord(PROBLEM.key);
  assert.equal(await loadRecord(PROBLEM.key), null);
  await undoChanges([{ before: removed, after: null }]);
  assert.equal((await loadRecord(PROBLEM.key)).notes, 'keep me');

  const now = Date.now();
  const { changed } = await importRecords([make({ notes: 'imported', updatedAt: now + 5 }), make({ key: 'new', updatedAt: now })]);
  assert.equal((await loadRecord(PROBLEM.key)).notes, 'imported');
  await undoChanges(changed);
  assert.equal((await loadRecord(PROBLEM.key)).notes, 'keep me');
  assert.equal(await loadRecord('new'), null);
});

test('import merges: the newer version of a problem stays', async () => {
  await changeRecord(PROBLEM, () => ({ notes: 'mine' }));
  const { updatedAt } = await loadRecord(PROBLEM.key);
  const result = await importRecords([make({ notes: 'old', updatedAt: updatedAt - 1 }), make({ key: 'contest:1:A', notes: 'new', updatedAt: 5 })]);
  assert.deepEqual([result.added, result.updated, result.kept], [1, 0, 1]);
  assert.equal((await loadRecord(PROBLEM.key)).notes, 'mine');
});

test('an export can be read again, anything else is refused or cleaned', () => {
  const record = make({ notes: '<b>x</b>', reasons: ['Overflow'], due: '2026-01-06', interval: 3, updatedAt: 5, verdicts: [{ id: '1', verdict: 'WA', label: 'Wrong answer', at: 3 }], history: [{ day: '2026-01-03', grade: 'good', interval: 3 }] });
  assert.deepEqual(parseExport(exportText([record])), { records: [record], refused: 0 });
  assert.throws(() => parseExport('{'), /not a JSON file/);
  assert.throws(() => parseExport('{"records":[]}'), /not exported/);
  assert.throws(() => parseExport('null'), /not exported/);
  const file = (...records) => JSON.stringify({ type: 'practice', records });
  assert.equal(parseExport(file({ ...record, url: 'https://evil.example/' }, null, 7, { ...record, key: '../x y' })).refused, 4);
  const [cleaned] = parseExport(file({ ...record, notes: 7, reasons: 'Overflow', due: '2026-02-31', interval: -4, ease: 99, history: [{ day: 'x' }], updatedAt: 9e15, extra: 1 }), 1000).records;
  assert.deepEqual([cleaned.notes, cleaned.reasons, cleaned.due, cleaned.interval, cleaned.ease, cleaned.history, cleaned.updatedAt, 'extra' in cleaned], ['', [], null, 0, 3, [], 1000, false]);
});

test('changes in other tabs are heard, deletions as null', async () => {
  const heard = [];
  onRecordsChanged((key, record) => heard.push([key, record?.notes]));
  await changeRecord(PROBLEM, () => ({ notes: 'a' }));
  await deleteRecord(PROBLEM.key);
  await store.chrome.storage.local.set({ 'cfse:other': 1 });
  assert.deepEqual(heard, [[PROBLEM.key, 'a'], [PROBLEM.key, undefined]]);
});

test('a problem of either judge is described with what the list needs', () => {
  const cf = describeProblem({ site: { id: 'codeforces' }, problem: { key: 'contest:1:A', title: 'A. Two Sum', contestId: '1', index: 'A', problemUrl: 'https://codeforces.com/contest/1/problem/A' } });
  assert.deepEqual([cf.name, cf.label], ['Two Sum', '1A']);
  const ac = describeProblem({ site: { id: 'atcoder' }, problem: { key: 'atcoder:abc300:abc300_c', title: 'C. Cross', name: 'Cross', label: 'ABC300 C', problemUrl: 'https://atcoder.jp/contests/abc300/tasks/abc300_c' } });
  assert.equal(cleanRecord(ac).site, 'atcoder');
});

// ---- The verdict toasts, one at most ----

async function toastsFor(jobs, { stored = {}, contest = { phase: 'over' }, start = false } = {}) {
  Object.assign(globalThis, { contest, contestAsked: 0, location: { hash: '' } });
  store = fakeChrome(stored);
  globalThis.chrome = store.chrome;
  const toasts = [];
  const panel = { site: { id: 'codeforces' }, problem: { ...PROBLEM, title: 'C. Showering', contestId: '1999', index: 'C', problemUrl: PROBLEM.url }, toast: (t) => toasts.push(t) };
  const features = [notes(panel), revisit(panel)];
  if (start) {
    // Only what start() draws into, as there is no page.
    const el = new Proxy({}, { get: (target, name) => (name in target ? target[name] : name === 'querySelector' ? () => el : () => []), set: (target, name, value) => { target[name] = value; return true; } });
    panel.$ = () => el;
    panel.root = { activeElement: null, addEventListener() {} };
    features[1].practice.mount(el);
    await features[1].start();
  }
  for (const job of jobs) await Promise.all(features.map((f) => f.onVerdict({ solvedIn: 0, label: job.verdict, accepted: job.verdict === 'AC', ...job })));
  return toasts.map((t) => t.title);
}

test('one toast at most for each verdict', async () => {
  assert.deepEqual(await toastsFor([{ id: 1, verdict: 'AC' }]), []);
  assert.deepEqual(await toastsFor([{ id: 1, verdict: 'CE' }]), []);
  const three = [{ id: 1, verdict: 'WA' }, { id: 2, verdict: 'WA' }, { id: 3, verdict: 'AC' }, { id: 3, verdict: 'AC' }];
  assert.deepEqual(await toastsFor(three), ['Remember why for next time?', 'Solve this one again later?']);
  const planned = (due) => ({ [`cfse:practice:${PROBLEM.key}`]: make({ due, interval: 3 }) });
  assert.deepEqual(await toastsFor([{ id: 9, verdict: 'AC' }], { stored: planned(dayOf()) }), ['Solved again. How did it go?']);
  assert.deepEqual(await toastsFor([{ id: 9, verdict: 'AC', solvedIn: 9e6 }], { stored: planned(addDays(dayOf(), 2)) }), []);
});

test('no toast appears by itself unless the contest is over', async () => {
  const due = { [`cfse:practice:${PROBLEM.key}`]: make({ due: dayOf(), interval: 3 }) };
  const jobs = [{ id: 1, verdict: 'WA' }, { id: 2, verdict: 'WA' }, { id: 3, verdict: 'AC', solvedIn: 9e6 }];
  for (const phase of ['running', 'before', 'unknown']) {
    const contest = { phase, startsAt: 1, endsAt: 2 }; // long past, but the system tests may still run
    assert.deepEqual(await toastsFor(jobs, { contest }), [], phase);
    assert.deepEqual(await toastsFor([{ id: 9, verdict: 'AC' }], { contest, stored: due }), [], phase);
    assert.deepEqual(await toastsFor([], { contest, stored: due, start: true }), [], phase);
    const kept = store.data()[`cfse:practice:${PROBLEM.key}`];
    assert.equal(kept.due, dayOf(), 'the plan stays');
  }
  assert.deepEqual(await toastsFor([], { stored: due, start: true }), ['Time to revisit this problem']);
  await toastsFor(jobs);
  assert.equal(globalThis.contestAsked, 2, 'asked at each verdict that could lead to a toast');
});

// ---- The background worker ----

function loadWorker(initial) {
  const fake = fakeChrome(initial);
  const calls = { notifications: [], badge: [], tabs: [], alarms: [], windows: [] };
  const on = {};
  const event = (name) => ({ addListener: (l) => { on[name] = l; } });
  Object.assign(fake.chrome, {
    runtime: { onInstalled: event('installed'), onStartup: event('startup'), getURL: (p) => p },
    alarms: { get: async () => undefined, create: async (...args) => calls.alarms.push(args), onAlarm: event('alarm') },
    action: { setBadgeText: async ({ text }) => calls.badge.push(text), setBadgeBackgroundColor: async () => {}, setTitle: async () => {} },
    notifications: { create: (id, options) => calls.notifications.push([id, options]), clear() {}, onClicked: event('clicked') },
    tabs: { create: async ({ url }) => { calls.tabs.push(url); return { windowId: 1 }; } },
    windows: { update: async () => {}, create: async () => {} },
  });
  const context = vm.createContext({ chrome: fake.chrome, console, Date, Promise, URL });
  vm.runInContext(`${fs.readFileSync(new URL('../../extension/background/revisit.js', import.meta.url), 'utf8')}\nglobalThis.worker = revisitReminder;`, context);
  return { ...calls, on, fake, worker: context.worker };
}
const asStored = (...records) => Object.fromEntries(records.map((r) => [`cfse:practice:${r.key}`, r]));
const settle = () => new Promise((resolve) => { setTimeout(resolve, 40); });
/** Waits until something has happened, which a busy computer takes its time for. */
const until = async (check) => { for (let i = 0; i < 100 && !check(); i += 1) await settle(); };
const MORNING = new Date(2026, 0, 5, 10);

test('the worker and the page agree on what is due', () => {
  const { worker } = loadWorker({});
  const records = ['2025-12-31', '2026-01-04', '2026-01-05', '2026-01-06', '2027-01-01', null].map((due, i) => make({ key: `k${i}`, due }));
  const today = dayOf(MORNING);
  assert.equal(worker.dayOf(MORNING), today);
  assert.deepEqual([...worker.dueOf(records, today)].map((r) => r.key), groupRecords(records, { today }).due.map((r) => r.key));
  assert.deepEqual(records.filter((r) => isDue(r, today)).length, 3);
});

test('at most one notification a day, none early, none when nothing is due or it is switched off', async () => {
  const due = asStored(make({ key: 'a', due: '2026-01-04' }), make({ key: 'b', label: '2B', name: 'Two', due: '2026-01-05' }), make({ key: 'c', due: '2026-01-09' }));
  const w = loadWorker(due);
  await w.worker.check(new Date(2026, 0, 5, 6));
  assert.equal(w.notifications.length, 0);
  assert.equal(w.badge.at(-1), '2');
  await w.worker.check(MORNING);
  await w.worker.check(new Date(2026, 0, 5, 20));
  assert.equal(w.notifications.length, 1);
  assert.match(w.notifications[0][0], /^cfse-revisit:/);
  assert.equal(w.notifications[0][1].title, '2 problems to revisit today');
  await w.worker.check(new Date(2026, 0, 6, 10));
  assert.equal(w.notifications.length, 2);

  const nothing = loadWorker(asStored(make({ key: 'c', due: '2026-01-09' })));
  await nothing.worker.check(MORNING);
  assert.deepEqual([nothing.notifications.length, nothing.badge.at(-1)], [0, '']);
  const off = loadWorker({ ...due, 'cfse:settings': { revisitReminders: false } });
  await off.worker.check(MORNING);
  assert.deepEqual([off.notifications.length, off.badge.at(-1)], [0, '']);
});

test('the badge follows the records, the alarm is made once, clicks open the right page', async () => {
  const w = loadWorker({});
  w.on.installed();
  await until(() => w.alarms.length);
  assert.deepEqual(w.alarms.map(([name, { periodInMinutes }]) => [name, periodInMinutes]), [['cfse-revisit', 180]]);
  await changeRecordIn(w.fake, () => ({ due: '2020-01-01', interval: 1 }));
  await until(() => w.badge.at(-1) === '1');
  assert.equal(w.badge.at(-1), '1');
  w.on.clicked('cfse-verdict:1');
  await settle();
  assert.deepEqual(w.tabs, []);
  w.on.clicked('cfse-revisit:2026-01-05');
  await until(() => w.tabs.length);
  assert.deepEqual(w.tabs, [PROBLEM.url]);
  await w.fake.chrome.storage.local.set(asStored(make({ key: 'z', due: '2020-01-02' })));
  w.on.clicked('cfse-revisit:2026-01-05');
  await until(() => w.tabs.length > 1);
  assert.equal(w.tabs.at(-1), `${PROBLEM.url}#cfse-my-practice`);
});

async function changeRecordIn(fake, change) {
  globalThis.chrome = fake.chrome;
  await changeRecord(PROBLEM, change);
}
