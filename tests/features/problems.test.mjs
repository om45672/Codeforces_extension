import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import './helpers.mjs';
import { parsePage } from './mini-dom.mjs';
import { contestOf } from '../../extension/src/contest.js';
import { createProblems } from '../../extension/src/ocd/problems.js';
import { otherAddress, problemUrl } from '../../extension/src/ocd/protocol.js';
import { readAnswer } from '../../extension/src/ocd/reading.js';
import { moveRound, rememberRound } from '../../extension/src/state/rounds.js';
import { Stopwatch } from '../../extension/src/ui/stopwatch.js';

const HOUR = 60 * 60 * 1000;
/** Long enough for a few timers in a row, which take up to 16 ms each on Windows. */
const settled = () => new Promise((r) => { setTimeout(r, 120); });
let stored;
beforeEach(() => {
  stored = {};
  globalThis.window = { addEventListener() {} };
  globalThis.chrome = { runtime: { id: 'cfse' }, storage: { local: { get: (keys, done) => setTimeout(() => done(Object.fromEntries([keys].flat().map((k) => [k, stored[k]])))), set: (items, done) => setTimeout(() => { Object.assign(stored, items); done(); }) } } };
});
afterEach(() => { delete globalThis.chrome; delete globalThis.window; });

// ---- One page of the site, several problems ----

const ask = (problem, more) => ({ type: 'open', platform: 'Codeforces', contestId: '4', problem, round: null, ...more });

/** `answer(problem)` ends the reading of a problem, with an error or with who is signed in. */
function page() {
  const told = [];
  const log = [];
  const reading = {};
  const problems = createProblems({
    load: ({ problem }) => new Promise((resolve, reject) => {
      log.push(`read ${problem}`);
      reading[problem] = (error, handle = 'me') => (error ? reject(error) : resolve({ page: problem, answer: { problem, handle } }));
    }),
    prepare: async (name) => { log.push(`prepare ${name}`); return () => { log.push(`create ${name}`); return { leave: () => log.push(`leave ${name}`), catchUp: async () => log.push(`catch up ${name}`), back: () => log.push(`back ${name}`) }; }; },
    tell: (message) => told.push(message.type === 'problem' ? message.problem.problem : `${message.type} ${message.code}`),
  });
  const answer = async (problem, ...with_) => { reading[problem](...with_); await settled(); };
  const open = async (...args) => { problems.open(ask(...args)); await settled(); };
  return { problems, told, log, open, answer };
}

test('from A to B and back: A is read once, and its panel comes back', async () => {
  const p = page();
  await p.open('A');
  await p.answer('A');
  await p.open('B');
  assert.deepEqual(p.log.splice(0), ['read A', 'prepare A', 'create A', 'leave A', 'read B'], 'A goes at once, not when B is there');
  await p.answer('B');
  await p.open('A');
  assert.deepEqual(p.log.splice(0), ['prepare B', 'create B', 'leave B', 'catch up A', 'back A']);
  await p.open('A');
  assert.deepEqual([p.log, p.told], [[], ['A', 'B', 'A', 'A']], 'asking for what is there only gets the answer again');
  p.problems.close();
  await p.open('A');
  assert.deepEqual(p.log, ['leave A', 'catch up A', 'back A']);
});

test('after an update of the extension a panel comes back with its code, and a new problem says what to do', async () => {
  const p = page();
  await p.open('A');
  await p.answer('A');
  await p.open('B');
  await p.answer('B');
  p.log.length = p.told.length = 0;
  delete globalThis.chrome.runtime.id;
  await p.open('A');
  await p.open('C');
  assert.deepEqual([p.log, p.told], [['leave B', 'back A', 'leave A'], ['A', 'problem-error network']]);
});

test('back from signing in, the account is looked for again, and only then', async () => {
  const p = page();
  await p.open('A');
  await p.answer('A', null, null);
  await p.open('B');
  await p.answer('B', null, null);
  await p.open('A');
  assert.equal(p.log.filter((l) => l === 'read A').length, 1, 'going back to a problem reads nothing');
  await p.open('A');
  assert.equal(p.log.filter((l) => l === 'read A').length, 2);
  await p.answer('A');
  await p.open('A');
  assert.equal(p.log.filter((l) => l === 'read A').length, 2);
});

test('of several requests in a row only the last one counts, whichever is read first', async () => {
  const p = page();
  for (const problem of ['A', 'B', 'C', 'A', 'C']) p.problems.open(ask(problem));
  await settled();
  await p.answer('C');
  await p.answer('A');
  await p.answer('B', new Error('offline'));
  assert.deepEqual(p.told, ['C']);
  assert.deepEqual(p.log, ['read A', 'read B', 'read C', 'prepare C', 'create C'], 'nor is one read twice');
  await p.open('A');
  assert.deepEqual(p.told, ['C', 'A'], 'what was read on the way is still known');
  p.problems.open(ask('C'));
  p.problems.close();
  await settled();
  assert.deepEqual([p.log.at(-1), p.told], ['leave A', ['C', 'A']], 'nothing comes after a close');
});

test('a failed reading is told, forgotten and tried again', async () => {
  const p = page();
  await p.open('A');
  await p.answer('A', Object.assign(new Error('x'), { code: 'not_found' }));
  await p.open('A');
  await p.answer('A');
  assert.deepEqual([p.told, p.log.filter((l) => l === 'read A').length], [['problem-error not_found', 'A'], 2]);
});

test('the same problem in two contests has two panels, and two contests opened in a row are both remembered', async () => {
  const p = page();
  const round = (id) => ({ round: { id, title: 'x', endsAt: Date.now() + HOUR, label: 'A' } });
  p.problems.open(ask('A', round(1)));
  p.problems.open(ask('B', round(1)));
  p.problems.open(ask('A', round(2)));
  await settled();
  await settled();
  assert.deepEqual(Object.keys(stored['cfse:ocdRounds']), ['contest:4:A#1', 'contest:4:B#1', 'contest:4:A#2'], 'or hints would open for one of them');
  assert.deepEqual(p.log, ['read A', 'read B', 'read A']);
});

test('the stopwatch waits while another problem is on the page', async () => {
  const watch = new Stopwatch('k', () => {});
  await watch.load(true);
  watch.leave();
  assert.equal(watch.running, false);
  watch.back();
  assert.equal(watch.running, true);
  watch.leave();
  watch.solve();
  watch.back();
  assert.equal(watch.running, false, 'solved in the meantime');
  const late = new Stopwatch('other', () => {});
  const loading = late.load(true);
  late.leave();
  await loading;
  assert.equal(late.running, false);
  late.back();
  assert.equal(late.running, true);
  late.stop();
  await settled(); // it saves
});

test('what is known about the contest of one problem is not taken for that of the next', async () => {
  const panel = (contestId) => ({ site: { id: 'codeforces' }, problem: { key: `contest:${contestId}:A`, kind: 'problemset', contestId }, doc: null });
  const [a, b] = [panel('4'), panel('5')];
  const inA = contestOf(a);
  assert.notEqual(await contestOf(b), await inA);
  assert.equal(await contestOf(a), await inA, 'and the first is still shared');
  await rememberRound('contest:5:A', { id: 1, endsAt: Date.now() + HOUR });
  assert.equal((await contestOf(b)).phase, 'running');
});

test('a contest that is made longer stays one for all of its problems', async () => {
  const now = Date.now();
  await rememberRound('contest:4:A', { id: 1, endsAt: now + HOUR });
  await rememberRound('contest:4:B', { id: 1, endsAt: now + HOUR });
  await rememberRound('contest:4:C', { id: 11, endsAt: now + HOUR });
  await moveRound({ id: 1, endsAt: now + 3 * HOUR });
  assert.deepEqual(stored['cfse:ocdRounds'], { 'contest:4:A#1': now + 3 * HOUR, 'contest:4:B#1': now + 3 * HOUR, 'contest:4:C#11': now + HOUR });
});

// ---- What a judge answers ----

const URL_A = problemUrl({ platform: 'Codeforces', contestId: '1800', problem: 'A' });
const STATEMENT = '<html><body><div class="problem-statement"><div class="header"><div class="title">A. Cat</div></div></div></body></html>';
const read = (text, more = {}, url = URL_A, platform = 'Codeforces') => readAnswer(platform, url, { status: 200, redirected: false, url, text, ...more }, parsePage);

test('only a 404 or the word of the judge means that there is no such problem', () => {
  assert.equal(read(STATEMENT).page.problem.title, 'A. Cat');
  assert.equal(read(STATEMENT, { url: URL_A.replace('//', '//m1.') }).page.problem.title, 'A. Cat', 'a mirror is as good');
  const front = { redirected: true, url: 'https://codeforces.com/' };
  const message = (words) => `<html><head><title>Codeforces</title><script>$(function () { Codeforces.showMessage("${words}"); });</script></head><body></body></html>`;
  const codeOf = (...args) => { const { page, code, final } = read(...args); assert.ok(!page); return [code, final]; };
  assert.deepEqual(codeOf('<html><body>News</body></html>', front), ['network', false], 'its front page proves nothing');
  assert.deepEqual(codeOf(STATEMENT, front), ['network', false], 'nor is a statement there the one that was asked for');
  assert.deepEqual(codeOf(''), ['network', false]);
  assert.deepEqual(codeOf(message('Rate limit exceeded'), front), ['network', true], 'asking again would only make it longer');
  assert.deepEqual(codeOf('', { status: 429 }), ['network', true]);
  assert.deepEqual(codeOf('', { status: 502 }), ['network', false]);
  assert.deepEqual(codeOf(message('No such problem'), front), ['not_found', false], 'it may still be at the contest');
  assert.deepEqual(codeOf('', { status: 404 }), ['not_found', false]);
  assert.deepEqual(codeOf('', { status: 404 }, 'https://atcoder.jp/contests/abc300/tasks/abc300_zz', 'AtCoder'), ['not_found', true]);
  assert.deepEqual(codeOf('', { redirected: true, url: 'https://codeforces.com/enter?back=%2F' }), ['login_required', true]);
});

test('what is noted in the console says nothing about the user', () => {
  const { seen } = read('<title>tourist</title>', { redirected: true, url: 'https://codeforces.com/profile/tourist?token=1' });
  assert.deepEqual(seen, { why: 'another page', status: 200, redirected: true, to: '/profile', length: 22 });
});

test('only a problem of the problemset has another address', () => {
  assert.equal(otherAddress(URL_A), 'https://codeforces.com/contest/1800/problem/A');
  for (const url of ['https://codeforces.com/gym/100001/problem/B', 'https://atcoder.jp/contests/abc042/tasks/arc058_a']) assert.equal(otherAddress(url), url);
});
