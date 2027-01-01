import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { pollAtCoder } from '../../extension/src/ac/submitter.js';
import { classifyHtmlVerdict, fetchSubmissionDetails, pollCodeforces, startVerdictPolling } from '../../extension/src/cf/submitter.js';
import { Submission } from '../../extension/src/ui/submission.js';
import { parsePage } from './mini-dom.mjs';

/** What is shown after submitting must be about that submission: never an older one, and never one to another problem. */

const HELPER = fs.readFileSync(new URL('../../extension/src/submit-autofill.js', import.meta.url), 'utf8');
const cell = (verdict) => `<td class="status-verdict-cell">${verdict}</td>`;
const ACCEPTED = cell('<span class="submissionVerdictWrapper" submissionverdict="OK"><span class="verdict-accepted">Happy New Year!</span></span>');
const WRONG = cell('<span class="submissionVerdictWrapper" submissionverdict="WRONG_ANSWER"><span class="verdict-rejected">Delivered to wrong address on flight <span class="verdict-format-judged">1</span></span></span>');
const row = (id, problem, verdict = ACCEPTED, who = 'me') => `<tr data-submission-id="${id}"><td>${id}</td><td><a href="/profile/${who}">${who}</a></td><td><a href="/problemset/problem/${problem}">P</a></td><td>C++</td>${verdict}<td class="time-consumed-cell">62 ms</td></tr>`;
const list = (...rows) => `<div id="header"><div class="lang-chooser"><a href="/profile/me">me</a></div></div><table class="status-frame-datatable">${rows.join('')}</table>`;
const atRow = (id, task, status) => `<tr><td><a href="/contests/abc300/tasks/${task}">T</a></td><td class="text-center"><span class="label">${status}</span></td><td><a href="/contests/abc300/submissions/${id}">Detail</a></td></tr>`;
const atList = (...rows) => `<table><tbody>${rows.join('')}</tbody></table>`;

/** The helper in a tab of the judge: one answer for each step. */
async function inTab(markup, step, { url = 'https://codeforces.com/problemset/status?my=on', before = null } = {}) {
  let listener;
  const document = parsePage(markup);
  const window = {};
  const context = { window, document, location: new URL(url), URL, setTimeout, AbortSignal, Event, console,
    fetch: async () => { const text = typeof before === 'function' ? before() : before; if (text === null) throw new Error('offline'); return new Response(text); },
    DOMParser: class { parseFromString(text) { return parsePage(text); } },
    chrome: { runtime: { onMessage: { addListener: (run) => { listener = run; } } } } };
  vm.runInNewContext(HELPER, context);
  return new Promise((resolve) => { listener({ type: 'cfse:submit-step', ...step }, null, resolve); });
}
const sentTo = (contestId, index, after, skip) => ({ phase: 'after_submit', contestId, index, after, skip });

test('an old solution at the top of the list is not what was just submitted', async () => {
  const page = list(row(500, '4/A'), row(400, '1800/A'));
  for (const step of [sentTo('2100', 'A', 500), sentTo('4', 'A', 500), sentTo('1800', 'A', 500)]) {
    const answer = await inTab(page, step);
    assert.deepEqual([answer.status, answer.submissionId], ['submitted', null]);
  }
});

test('the new submission is found, also below one to another problem', async () => {
  const page = list(row(502, '4/A'), row(501, '2100/A', WRONG), row(500, '2100/A'));
  assert.equal((await inTab(page, sentTo('2100', 'a', 500))).submissionId, '501');
  assert.equal((await inTab(list(row(503, '2100/A', WRONG, 'stranger'), row(501, '2100/A', WRONG)), sentTo('2100', 'A', 500))).submissionId, '501');
});

test('without knowing what was there before, no submission is guessed', async () => {
  assert.equal((await inTab(list(row(500, '2100/A')), sentTo('2100', 'A', null))).submissionId, null);
});

test('the newest submission is looked up before sending', async () => {
  const form = '<form class="submit-form"><textarea name="source"></textarea></form>';
  const fill = { phase: 'fill', contestId: '1', index: 'A', code: 'x', autoClick: true, mySubmissionsUrl: 'https://codeforces.com/problemset/status?my=on' };
  const at = { url: 'https://codeforces.com/problemset/submit' };
  const read = async (before) => (await inTab(form, fill, { ...at, before })).newestBefore;
  assert.equal(await read(list(row(400, '4/A'), row(500, '4/A'))), 500);
  assert.equal(await read(list()), 0);
  assert.equal(await read(null), null);
  assert.equal(await read('<title>Just a moment...</title>'), null, 'a page without the list says nothing');
  const answers = [null, list(row(500, '4/A'))];
  assert.equal(await read(() => answers.shift()), 500, 'it is asked once more, or the verdict would never be found');
});

test('AtCoder: the same', async () => {
  const at = { url: 'https://atcoder.jp/contests/abc300/submissions/me' };
  const step = (after) => ({ phase: 'after_submit', contestId: 'abc300', index: 'A', taskId: 'abc300_a', after });
  const page = atList(atRow(91, 'abc300_b', 'AC'), atRow(90, 'abc300_a', 'AC'));
  assert.equal((await inTab(page, step(90), at)).submissionId, null);
  assert.equal((await inTab(page, step(80), at)).submissionId, '90');
});

async function withPages(answer, run) {
  const real = { fetch: globalThis.fetch, DOMParser: globalThis.DOMParser, CSS: globalThis.CSS };
  globalThis.fetch = async (url) => new Response(answer(String(url)));
  globalThis.DOMParser = class { parseFromString(text) { return parsePage(text); } };
  globalThis.CSS = { escape: String };
  try { return await run(); } finally { Object.assign(globalThis, real); }
}

test('looking without an id never takes an older one either', async () => {
  const now = Date.now();
  const api = (id, seconds) => ({ id, contestId: 4, problem: { index: 'A' }, verdict: 'OK', creationTimeSeconds: now / 1000 - seconds });
  const problem = { handle: 'me', kind: 'problemset', contestId: '4', index: 'A', submissionBaseUrl: 'x', mySubmissionsUrl: 'https://codeforces.com/problemset/status?my=on' };
  const poll = (listed, after) => withPages(() => JSON.stringify({ status: 'OK', result: listed }), () => pollCodeforces(problem, null, 1, now, after));
  assert.ok(!await poll([api(500, 30)], 500), 'sent half a minute ago, so the time alone does not tell');
  assert.equal((await poll([api(501, 0), api(500, 30)], 500)).submissionId, '501');

  // A gym has no public data, so its page is read
  const gym = { ...problem, kind: 'gym' };
  const read = (page, after) => withPages(() => page, () => pollCodeforces(gym, null, 1, now, after));
  assert.ok(!await read(list(row(500, '4/A')), 500));
  assert.ok(!await read(list(row(501, '5/B')), 500));
  assert.ok(!await read(list(row(500, '4/A')), null));
  assert.equal((await read(list(row(501, '4/A', WRONG)), 500)).cls, 'wa');

  const task = { taskId: 'abc300_a', submissionBaseUrl: 'x', mySubmissionsUrl: 'https://atcoder.jp/contests/abc300/submissions/me' };
  const readAt = (page, after) => withPages(() => page, () => pollAtCoder(task, null, 1, now, after));
  assert.equal((await readAt(atList(atRow(90, 'abc300_a', 'AC')), 90)).terminal, false);
  assert.equal((await readAt(atList(atRow(91, 'abc300_a', 'WA'), atRow(90, 'abc300_a', 'AC')), 90)).cls, 'wa');
});

test('the panel passes on what it knows', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const asked = [];
  const panel = {
    problem: { key: 'k', submissionBaseUrl: 'x' }, settings: {}, covered: true, send() {}, features: { emit() {} },
    site: { name: 'the judge', poll: async (...args) => { asked.push([args[1], args[4]]); return false; } },
  };
  const submission = new Submission(panel, { addEventListener() {} }, { addEventListener() {} });
  submission.set = () => {};
  submission.setSending = () => {};
  submission.job = { id: null, url: '' };
  submission.onEvent({ status: 'submitted', submissionId: null, after: 500 });
  t.mock.timers.tick(1000);
  await new Promise(setImmediate);
  assert.deepEqual(asked, [[null, 500]]);
});

test('the words of the season do not matter', async () => {
  const read = (code, className, text) => classifyHtmlVerdict({ code, className, text });
  assert.equal(read('WRONG_ANSWER', 'verdict-rejected', 'Delivered to wrong address on flight 1').cls, 'wa');
  assert.equal(read('', 'verdict-rejected', 'Delivered to wrong address on flight 1').cls, 'wa');
  assert.equal(read('', '', 'Delivered to wrong address on flight 1').cls, 'wa');
  assert.equal(read('TIME_LIMIT_EXCEEDED', 'verdict-rejected', 'The sleigh is late on flight 3').cls, 'tle');
  assert.equal(read('', 'verdict-rejected', 'Something nobody has seen yet').cls, 'wa');
  assert.notEqual(read('', '', 'Something nobody has seen yet').cls, 'ac');
  const gym = { kind: 'gym', contestId: '4', index: 'A', submissionBaseUrl: 'x', mySubmissionsUrl: 'https://codeforces.com/gym/4/my' };
  const label = (verdict) => withPages(() => list(row(501, '4/A', verdict)), async () => (await pollCodeforces(gym, '501')).label);
  assert.equal(await label(WRONG), 'Wrong answer on test 1');
  assert.equal(await label(ACCEPTED), 'Accepted');
  assert.equal(await label(cell('<span submissionverdict="WRONG_ANSWER"><span class="verdict-rejected">Wrong answer on pretest 2</span></span>')), 'Wrong answer on pretest 2');
});

test('one sent while the one before is not in the list yet does not take its verdict', async () => {
  const [first, both] = [list(row(501, '4/A'), row(500, '4/A')), list(row(502, '4/A', WRONG), row(501, '4/A'), row(500, '4/A'))];
  assert.equal((await inTab(first, sentTo('4', 'A', 500, 1))).submissionId, null);
  assert.equal((await inTab(both, sentTo('4', 'A', 500, 1))).submissionId, '502');

  const api = (...ids) => JSON.stringify({ status: 'OK', result: ids.map((id) => ({ id, contestId: 4, problem: { index: 'A' }, verdict: 'OK', creationTimeSeconds: Date.now() / 1000 })) });
  const problem = { handle: 'me', kind: 'problemset', contestId: '4', index: 'A', submissionBaseUrl: 'x', mySubmissionsUrl: 'https://codeforces.com/problemset/status?my=on' };
  const task = { taskId: 'abc300_a', submissionBaseUrl: 'x', mySubmissionsUrl: 'https://atcoder.jp/contests/abc300/submissions/me' };
  const rows = [92, 91, 90].map((id) => atRow(id, 'abc300_a', 'AC'));
  for (const [poll, on, one, two, ids] of [
    [pollCodeforces, problem, api(501, 500), api(502, 501, 500), ['501', '502']],
    [pollCodeforces, { ...problem, kind: 'gym' }, first, both, ['501', '502']],
    [pollAtCoder, task, atList(...rows.slice(1)), atList(...rows), ['91', '92']],
  ]) {
    const after = Number(ids[0]) - 1;
    const found = (page, skip) => withPages(() => page, async () => (await poll(on, null, 1, Date.now(), after, skip))?.submissionId || null);
    assert.deepEqual([await found(one, 1), await found(two, 1), await found(two, 0)], [null, ids[1], ids[0]]);
  }
});

test('a submission that was found stays the one that is followed', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const asked = [];
  const answers = [false, { submissionId: '501', terminal: false }, { submissionId: '501', terminal: true }];
  startVerdictPolling({ poll: async (_p, id) => { asked.push(id); return answers.shift(); }, problem: {}, submissionId: null, after: 500, onUpdate() {} });
  for (let i = 0; i < 6; i += 1) { t.mock.timers.tick(2000); await new Promise(setImmediate); }
  assert.deepEqual(asked, [null, null, '501']);
});

test('the clock of the computer does not matter', async () => {
  const now = Date.now();
  const problem = { handle: 'me', kind: 'contest', contestId: '4', index: 'A', submissionBaseUrl: 'x', mySubmissionsUrl: 'x' };
  const real = globalThis.fetch;
  /** `ahead`: how far this computer is ahead of Codeforces. */
  const poll = async (secondsAgo, after, ahead) => {
    const there = now - ahead;
    const listed = [{ id: 501, contestId: 4, problem: { index: 'A' }, verdict: 'OK', creationTimeSeconds: Math.floor(there / 1000) - secondsAgo }];
    globalThis.fetch = async () => new Response(JSON.stringify({ status: 'OK', result: listed }), { headers: { date: new Date(there).toUTCString() } });
    try { return (await pollCodeforces(problem, null, 1, now, after))?.submissionId || null; } finally { globalThis.fetch = real; }
  };
  assert.equal(await poll(0, 500, 10 * 60_000), '501', 'known to be newer, so its time is not asked about');
  for (const ahead of [0, 10 * 60_000, -10 * 60_000]) {
    assert.equal(await poll(0, null, ahead), '501');
    assert.equal(await poll(30, null, ahead), null, 'sent half a minute before this one');
  }
});

/** A panel that submits, and what it asks the worker for. */
function submitter(site, key, judgeKey) {
  const jobs = [];
  const panel = {
    problem: { key, judgeKey, submissionBaseUrl: 'x' }, settings: { language: 'cpp' }, covered: true, compilers: [], editor: { getValue: () => 'code' }, setMinimized() {}, saveDraftNow: async () => {}, toast() {},
    features: { allow: async () => true, pipe: async (_name, code) => code, emit() {} },
    send: async ({ job }) => { if (job) jobs.push(job); return { ok: true }; },
    site: { id: site, name: 'the judge', languagePatterns: 'cfMatchPatterns', languageSetting: 'x', poll: async () => false },
  };
  const submission = new Submission(panel, { addEventListener() {} }, { addEventListener() {} });
  submission.set = () => {};
  submission.setSending = (on) => { submission.sending = on; };
  return { submit: async () => { await submission.submit(); return jobs.at(-1); }, sent: (submissionId, after, skip) => submission.onEvent({ status: 'submitted', submissionId, after, skip }) };
}

test('numbers of one judge say nothing about those of the other', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const [codeforces, atCoder] = [submitter('codeforces', 'contest:7:A'), submitter('atcoder', 'atcoder:abc300:abc300_a')];
  await codeforces.submit();
  codeforces.sent('355000000', 354000000);
  assert.equal((await atCoder.submit()).newestKnown, 0, 'or no submission there would ever count as new');
  atCoder.sent('70000000', 69000000);
  assert.deepEqual([(await atCoder.submit()).newestKnown, (await codeforces.submit()).newestKnown], [70000000, 355000000]);
});

test('the panel counts what it sent and nobody has seen yet', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const one = submitter('codeforces', 'contest:8:A');
  assert.equal((await one.submit()).unlisted, null);
  one.sent(null, 500, 0);
  assert.deepEqual((await one.submit()).unlisted, { after: 500, skip: 1 });
  one.sent('502', 500, 1);
  const inContest = submitter('codeforces', 'contest:8:A:r3', 'contest:8:A');
  assert.deepEqual((await inContest.submit()).unlisted, { after: 500, skip: 2 }, 'also from the other panel of the same problem');
  assert.equal((await submitter('codeforces', 'contest:8:B').submit()).unlisted, null);
  t.mock.timers.tick(61_000);
  assert.equal((await one.submit()).unlisted, null, 'by now the list has them');
});

/** The background worker with a submit tab. `status` is what Chrome says about the tab 2.2 seconds after the click. */
async function clicks(status) {
  const source = fs.readFileSync(new URL('../../extension/background.js', import.meta.url), 'utf8');
  const on = { addListener() {}, removeListener() {} };
  const updated = new Set();
  const told = [];
  let clicked = 0;
  const loaded = () => updated.forEach((listener) => listener(9, { status: 'complete' }, {}));
  const context = vm.createContext({
    self: { cfseSites: { isJudge: () => true }, cfseLock: { allow: async () => {} }, cfseHandlers: {} }, importScripts() {}, URL, console,
    setTimeout: (run, ms) => setTimeout(run, ms / 100), clearTimeout,
    chrome: {
      runtime: { onMessage: on, onInstalled: on, onStartup: on }, action: { onClicked: on }, commands: { onCommand: on },
      storage: { session: { get: async () => ({}), set: async () => {}, remove: async () => {} } },
      tabs: {
        onRemoved: on, onUpdated: { addListener: (l) => updated.add(l), removeListener: (l) => updated.delete(l) },
        create: async () => { setTimeout(loaded, 1); return { id: 9 }; }, get: async () => ({ id: 9, status }), update: async () => {}, remove: async () => {},
        sendMessage: (id, message, done) => {
          if (id !== 9) told.push(message.event);
          done({ fill: { status: 'ready_to_click', newestBefore: 500 }, check_errors: { status: 'pending' }, after_submit: { status: 'submitted', submissionId: '501' } }[message.phase]);
        },
      },
      scripting: { executeScript: async ({ args }) => { if (args) { clicked += 1; if (clicked === 1) setTimeout(loaded, 60); } return [{ result: { ok: true } }]; } },
    },
  });
  vm.runInContext(source, context);
  await context.handleAutoSubmit(1, { key: 'k', submitUrl: 'https://codeforces.com/problemset/submit', code: 'x', submitMode: 'background', newestKnown: 400 });
  return { clicked, last: told.at(-1) };
}

test('a judge that takes its time gets the code once', async () => {
  const slow = await clicks('loading');
  assert.equal(slow.clicked, 1);
  assert.deepEqual([slow.last.status, slow.last.submissionId, slow.last.after, slow.last.skip], ['submitted', '501', 500, 0]);
  assert.equal((await clicks('complete')).clicked, 2, 'a click that did nothing is tried again');
});

test('the details of a submission know a verdict by more than its words', async () => {
  const page = (cell) => `<table class="status-frame-datatable"><tr data-submission-id="501">${cell}</tr></table>`;
  const read = (cell) => withPages(() => page(cell), async () => { const { cls, verdict } = await fetchSubmissionDetails('https://codeforces.com/contest/4/submission/501'); return [cls, verdict]; });
  assert.deepEqual(await read(cell('<span submissionverdict="TIME_LIMIT_EXCEEDED"><span class="verdict-rejected">The sleigh is late on flight 3</span></span>')), ['tle', 'Time limit exceeded on test 3']);
  assert.deepEqual(await read(WRONG), ['wa', 'Wrong answer on test 1']);
  assert.deepEqual(await read(ACCEPTED), ['ac', 'Accepted']);
});
