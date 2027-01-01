import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { pollAtCoder } from '../../extension/src/ac/submitter.js';
import { classifyHtmlVerdict, pollCodeforces } from '../../extension/src/cf/submitter.js';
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
    fetch: async () => { if (before === null) throw new Error('offline'); return new Response(before); },
    DOMParser: class { parseFromString(text) { return parsePage(text); } },
    chrome: { runtime: { onMessage: { addListener: (run) => { listener = run; } } } } };
  vm.runInNewContext(HELPER, context);
  return new Promise((resolve) => { listener({ type: 'cfse:submit-step', ...step }, null, resolve); });
}
const sentTo = (contestId, index, after) => ({ phase: 'after_submit', contestId, index, after });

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
