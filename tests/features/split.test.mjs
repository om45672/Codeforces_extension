import assert from 'node:assert/strict';
import test from 'node:test';
import './helpers.mjs';

const { MAX_CASES, groupInput, groupOutput, isSplit, splitSamples, splitTest, withCases } = await import('../../extension/src/features/split.js');

const MULTI = 'The first line contains a single integer t, the number of test cases.';
const SHOWER = {
  input: '4\n3 3 10\n3 5\n6 8\n9 10\n3 3 10\n1 2\n3 5\n6 7\n3 3 10\n1 2\n3 5\n6 8\n3 4 10\n1 2\n6 7\n8 9\n',
  expected: 'YES\nYES\nNO\nYES\n',
  marks: [0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4],
};

test('lines marked by Codeforces decide where a case begins', () => {
  const plan = splitTest(SHOWER, { marks: SHOWER.marks });
  assert.equal(plan.total, 4);
  assert.equal(plan.known, true);
  assert.deepEqual(plan.cases[2], { number: 3, input: '1\n3 3 10\n1 2\n3 5\n6 8\n', expected: 'NO\n' });
  // Cases of different length are no problem with marks.
  assert.deepEqual(groupInput('2\n1\n5\n3\n1\n2\n3\n', { marks: [0, 1, 1, 2, 2, 2, 2] }), [['1', '5'], ['3', '1', '2', '3']]);
});

test('marks that do not fit are not trusted', () => {
  const input = '2\n1\n2\n';
  assert.deepEqual(groupInput(input, { marks: [0, 1, 2] }), [['1'], ['2']]);
  for (const marks of [[1, 1, 2], [0, 1, 1], [0, 2, 1], [0, 1, 3], [0, NaN, NaN], [0, 0, 1]]) assert.equal(groupInput(input, { marks }), null, String(marks));
  assert.equal(groupInput('3\n1\n2\n', { marks: [0, 1, 2] }), null);
  assert.equal(groupInput('2 7\n1\n2\n', { marks: [0, 1, 2] }), null);
  assert.equal(groupInput('1\n5\n', { marks: [0, 1] }), null);
});

test('without marks only certain cases are split', () => {
  assert.deepEqual(groupInput('3\n1 2\n3 4\n5 6\n', { statement: MULTI }), [['1 2'], ['3 4'], ['5 6']]);
  // The same input could be 3 points when the statement does not speak of test cases.
  assert.equal(groupInput('3\n1 2\n3 4\n5 6\n', { statement: 'The first line contains n, the number of points.' }), null);
  assert.deepEqual(groupInput('2\n3\n1 2 3\n2\n7 8\n', { statement: MULTI }), [['3', '1 2 3'], ['2', '7 8']]);
  // Four lines for two cases, but the first has one line and the second three.
  assert.equal(groupInput('2\n0 9\n2 9\n1 2\n3 4\n', { statement: `${MULTI} Then n lines follow, each with two integers.` }), null);
  assert.equal(groupInput('2\n1\n5 5 5\n3\n7\n', { statement: MULTI }), null);
  assert.equal(groupInput('2\n1\n2\n3\n', { statement: MULTI }), null);
  assert.equal(groupInput('2\nab\n\n', { statement: MULTI }), null);
  assert.equal(groupInput('', { statement: MULTI }), null);
});

test('AtCoder: one line for each case is certain, several are not', () => {
  const statement = 'You are given T test cases. Solve each of them. T case_1 \\vdots case_T';
  assert.equal(groupInput('2\n3 4\n5 6\n', { statement }).length, 2);
  assert.equal(groupInput('2\n3 4\n5 6\n1 2\n3 4\n', { statement }), null);
});

test('one line of output for each case', () => {
  assert.deepEqual(groupOutput('YES\nNO\n', 2), ['YES\n', 'NO\n']);
  assert.deepEqual(groupOutput('1 2\n\n3\n', 3), ['1 2\n', '\n', '3\n']);
});

test('output with details below YES', () => {
  assert.deepEqual(groupOutput('YES\n1 2\nNO\nYES\n3\n', 3), ['YES\n1 2\n', 'NO\n', 'YES\n3\n']);
  assert.equal(groupOutput('YES\n1 2\n-1\nYES\n3\n', 3), null);
  assert.equal(groupOutput('YES\nNO\nNO\n', 2), null);
});

test('a fixed number of lines needs the statement to say so', () => {
  const output = '2\n1 2\n1\n5\n';
  assert.equal(groupOutput(output, 2), null);
  assert.deepEqual(groupOutput(output, 2, 'For each test case, print two lines.'), ['2\n1 2\n', '1\n5\n']);
  assert.deepEqual(groupOutput(output, 2, 'For each test case, print two lines. If there are multiple answers, print any.')?.length, 2);
  assert.equal(groupOutput(output, 2, 'If there is an answer, print two lines. Otherwise, print -1.'), null);
  assert.equal(groupOutput(output, 2, 'For each test case, print three lines.'), null);
});

test('answers are never guessed', () => {
  assert.equal(groupOutput('5\n', 2), null);
  assert.equal(groupOutput('', 2), null);
  assert.equal(groupOutput('Case #1: 5\nCase #2: 6\n', 2), null);
  assert.equal(groupOutput('5\n6\n', 2, 'Print nothing if there is no answer.'), null);
  assert.equal(groupOutput('5\n6\n', 2, 'If the set is empty, print an empty line.'), null);
  const plan = splitTest({ input: '2\n1\n2\n', expected: '3\n1 2 3\n-1\n' }, { marks: [0, 1, 2] });
  assert.equal(plan.known, false);
  assert.deepEqual(plan.cases.map((c) => c.expected), ['', '']);
});

test('interactive problems are left alone', () => {
  assert.equal(splitTest({ input: '2\n1\n2\n', expected: '1\n2\n' }, { marks: [0, 1, 2], statement: 'This is an interactive problem.' }), null);
});

test('only the first cases of a very long sample', () => {
  const t = 100;
  const numbers = Array.from({ length: t }, (_, i) => i);
  const plan = splitTest({ input: `${t}\n${numbers.join('\n')}\n`, expected: `${numbers.join('\n')}\n` }, { statement: MULTI });
  assert.equal(plan.total, t);
  assert.equal(plan.cases.length, MAX_CASES);
  assert.deepEqual(plan.cases[59], { number: 60, input: '1\n59\n', expected: '59\n' });
});

test('the cases go below their sample, and never twice', () => {
  const sample = { id: 'sample-1', name: 'Sample 1', input: '2\n1\n2\n', expected: '1\n2\n', isSample: true };
  const own = { id: 'custom-1', name: 'Custom 1', input: '1\n9\n', expected: '', isSample: false };
  const plan = splitTest(sample, { statement: MULTI });
  const once = withCases([sample, own], [{ test: sample, plan }]);
  assert.deepEqual(once.map((t) => t.name), ['Sample 1', 'Sample 1, case 1', 'Sample 1, case 2', 'Custom 1']);
  assert.equal(new Set(once.map((t) => t.id)).size, 4);
  assert.ok(once.slice(1, 3).every((t) => !t.isSample));
  assert.equal(once[0], sample);
  assert.ok(isSplit(once, sample, plan) && !isSplit([sample], sample, plan));
  assert.deepEqual(withCases(once, [{ test: sample, plan }]), once);
  assert.equal(isSplit(once.filter((t) => t.id !== 'sample-1-case-2'), sample, plan), false);
});

test('after a failed sample: one offer, or the split itself', async () => {
  globalThis.document = { querySelector: (s) => (s === '.problem-statement' ? { textContent: MULTI } : null), querySelectorAll: () => [] };
  const sample = { id: 'sample-1', name: 'Sample 1', input: '2\n1\n2\n', expected: '1\n2\n', isSample: true };
  const make = (settings) => {
    const log = [];
    const tests = {
      tests: [sample], results: new Map(), runId: null, open: new Set(), console: { on: false },
      get: (id) => tests.tests.find((t) => t.id === id),
      replaceTests: (next, message) => { tests.tests = next; log.push(message); },
      run: () => log.push('run'), show: (id) => log.push(`show ${id}`), say: (text) => log.push(text),
    };
    const panel = { settings: { debugMode: false, autoSplitSamples: false, ...settings }, tests, features: { refresh() {} }, offer(options) { this.toast(options); return true; }, toast: ({ title, action }) => log.push([title, action?.label]) };
    return { feature: splitSamples(panel), tests, log };
  };
  const ended = (tests, verdicts, extra = {}) => ({ completed: true, onlyId: null, language: 'cpp', tests: tests.tests, results: new Map(tests.tests.map((t, i) => [t.id, { verdict: verdicts[i] }])), ...extra });
  const settle = () => new Promise((resolve) => { setTimeout(resolve, 5); });

  const manual = make();
  manual.feature.onRunDone(ended(manual.tests, ['WA']));
  assert.deepEqual(manual.log, [['Sample 1 holds 2 test cases', 'Split it']]);
  manual.feature.onRunDone(ended(manual.tests, ['WA']));
  assert.equal(manual.log.length, 1);

  // A crash belongs to debug mode, unless that is on or cannot be used.
  const crash = make();
  crash.feature.onRunDone(ended(crash.tests, ['RE']));
  assert.deepEqual(crash.log, []);
  crash.feature.onRunDone(ended(crash.tests, ['RE'], { language: 'python' }));
  assert.equal(crash.log.length, 1);

  const auto = make({ autoSplitSamples: true });
  const run = ended(auto.tests, ['WA']);
  assert.equal(auto.feature.willSplit(run), true);
  auto.feature.onRunDone(run);
  await settle();
  assert.deepEqual(auto.log, ['Sample 1 split into 2 cases', 'run']);
  auto.feature.onRunDone(ended(auto.tests, ['WA', 'AC', 'WA']));
  await settle();
  assert.deepEqual(auto.log.slice(2), ['show sample-1-case-2', 'Wrong answer on Sample 1, case 2']);
  assert.equal(auto.feature.testsMenu().length, 0);

  const leaking = make({ autoSplitSamples: true });
  leaking.feature.onRunDone(ended(leaking.tests, ['WA']));
  await settle();
  leaking.feature.onRunDone(ended(leaking.tests, ['WA', 'AC', 'AC']));
  assert.deepEqual(leaking.log.at(-1), ['Every case passes on its own', undefined]);
  delete globalThis.document;
});
