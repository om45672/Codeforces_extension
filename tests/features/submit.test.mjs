import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reasonsToAsk, stillCounts } from '../../extension/src/features/submitGuard.js';
import { describeVerdict } from '../../extension/src/features/notify.js';
import { classifyHtmlVerdict } from '../../extension/src/cf/submitter.js';

const now = 1_800_000_000_000;
const tests = (...verdicts) => verdicts.map((verdict, i) => ({ name: `Sample ${i + 1}`, verdict }));
const ask = (state) => reasonsToAsk({ code: 'x', language: 'cpp', hostReady: true, now, ...state });
const sent = (facts = {}, submission = {}) => ({ code: 'x', language: 'cpp', at: now - 5 * 60_000, submission: { id: '1', label: 'Wrong answer on test 2', ...submission }, ...facts });

test('nothing is asked when all is well', () => {
  assert.deepEqual(ask({ tests: tests('AC', 'AC') }), []);
  assert.deepEqual(ask({ tests: tests('AC', 'RAN') }), []);
  assert.deepEqual(ask({ tests: [] }), []);
});

test('failed tests', () => {
  assert.deepEqual(ask({ tests: tests('AC', 'WA') }), [{ id: 'failed', text: 'Sample 2 fails with this code: wrong answer.', run: true }]);
  assert.equal(ask({ tests: tests('WA', 'TLE', 'AC') })[0].text, '2 of 3 tests fail with this code.');
  assert.deepEqual(ask({ tests: tests('', ''), compileFailed: true }), [{ id: 'compile', text: 'This code does not compile here.' }]);
});

test('code that was not run, or only on some tests', () => {
  assert.equal(ask({ tests: tests('', '') })[0].id, 'notRun');
  assert.equal(ask({ tests: tests('', 'AC', '') })[0].text, 'Only 1 of 3 tests was run on this code.');
  assert.equal(ask({ tests: tests('', '', ''), running: true })[0].id, 'running');
});

test('without the local runner only a known failure counts', () => {
  assert.deepEqual(ask({ tests: tests('', ''), hostReady: false }), []);
  assert.deepEqual(ask({ tests: tests('AC', ''), hostReady: false }), []);
  const [reason] = ask({ tests: tests('WA', ''), hostReady: false });
  assert.deepEqual([reason.id, reason.run], ['failed', false]);
});

test('the same code twice', () => {
  const passed = tests('AC');
  assert.equal(ask({ tests: passed, submissions: [sent()] })[0].text, 'You already sent exactly this code 5 min ago: wrong answer on test 2.');
  assert.match(ask({ tests: passed, submissions: [sent({}, { label: undefined })] })[0].text, /verdict is not known yet/);
  assert.deepEqual(ask({ tests: passed, submissions: [sent({ code: 'y' }), sent({ language: 'c' })] }), []);
  assert.deepEqual(ask({ tests: passed, submissions: [sent({}, { label: 'Judgement failed' })] }), []);
  assert.equal(ask({ tests: passed, submissions: [sent({ code: 'x\n' })] }).length, 1);
});

test('the weightiest reason comes first', () => {
  assert.deepEqual(ask({ untouched: true, submissions: [sent()], tests: tests('WA') }).map((r) => r.id), ['template', 'repeat', 'failed']);
});

test('a result counts as long as its test is the same', () => {
  const ran = { input: '1\n', expected: '2\n', verdict: 'WA' };
  assert.equal(stillCounts(ran, { input: '1\n', expected: '2\n' }, 'WA'), true);
  assert.equal(stillCounts(ran, { input: '9\n', expected: '2\n' }, 'WA'), false);
  assert.equal(stillCounts(ran, { input: '1\n', expected: '3\n' }, 'WA'), false);
  assert.equal(stillCounts({ ...ran, expected: '', verdict: 'RAN' }, { input: '1\n', expected: '3\n' }, 'AC'), true, '"Use as expected"');
});

test('what a notification says', () => {
  const problem = { contestId: '1999', index: 'C', title: 'C. Showering' };
  assert.deepEqual(describeVerdict({ label: 'Accepted', timeMs: 46, memoryBytes: 4096, solvedIn: 754000 }, problem), { title: 'Accepted: 1999C Showering', message: '46 ms, 4 KB, solved in 12:34' });
  assert.deepEqual(describeVerdict({ label: 'Wrong answer on test 2', timeMs: 0, memoryBytes: 0 }, problem), { title: 'Wrong answer: 1999C Showering', message: 'On test 2, 0 ms' });
  assert.equal(describeVerdict({ label: 'Wrong answer on pretest 3' }, problem).message, 'On pretest 3');
  assert.deepEqual(describeVerdict({ label: 'Compilation error', timeMs: null, memoryBytes: null }, { label: 'ABC300 C', name: 'Cross', contestId: 'abc300', index: 'C' }), { title: 'Compilation error: ABC300 C Cross', message: '' });
});

test('an accepted submission is recognised in every season and language', () => {
  const kind = (cell) => { const { cls, terminal } = classifyHtmlVerdict(cell); return terminal ? cls : 'running'; };
  assert.equal(kind({ text: 'Accepted' }), 'ac');
  // The page of a gym around New Year. Taken for no verdict at all, such solutions were never saved to the repository.
  assert.equal(kind({ text: 'Happy New Year!' }), 'ac');
  assert.equal(kind({ text: 'Happy New Year!', code: 'OK', className: 'verdict-accepted' }), 'ac');
  assert.equal(kind({ text: 'Something new', className: 'verdict-accepted' }), 'ac');
  assert.equal(kind({ text: 'Полное решение' }), 'ac');
  assert.equal(kind({ text: 'Неправильный ответ на тесте 2', code: 'WRONG_ANSWER', className: 'verdict-rejected' }), 'wa');
  assert.equal(kind({ text: 'Wrong answer on test 2', className: 'verdict-rejected' }), 'wa');
  assert.equal(kind({ text: 'Running on test 3', code: 'TESTING', className: 'verdict-waiting' }), 'running');
  assert.equal(kind({ text: 'In queue' }), 'running');
  assert.equal(kind({ text: '' }), 'running');
  assert.notEqual(kind({ text: 'Partial result: 30 points', className: 'verdict-accepted' }), 'ac');
});
