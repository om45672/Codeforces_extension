import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import {
  addVersion, changeVersions, describeVersion, diffLines, foldSame, formatAgo, indexEntry, problemsToTrim, recordRun, recordSubmission, recordVerdict,
  renderDiff, replacedMost, summarizeRun, templateOf, trimVersions,
} from '../../extension/src/features/history.js';
import { DEFAULT_TEMPLATES, expandTemplatePlaceholders } from '../../extension/src/state/defaults.js';

let stored;
beforeEach(() => {
  stored = {};
  globalThis.chrome = {
    runtime: { id: 'test' },
    storage: {
      local: {
        get: (keys, done) => setTimeout(() => done(structuredClone(Object.fromEntries(keys.filter((k) => k in stored).map((k) => [k, stored[k]]))))),
        set: (values, done) => setTimeout(() => { Object.assign(stored, structuredClone(values)); done(); }),
      },
    },
  };
});

let ids = 0;
const version = (code, facts = {}) => ({ id: `v${(ids += 1)}`, at: ids, language: 'cpp', code, ...facts });
const codes = (versions) => versions.map((v) => v.code);

test('the same code again is not a new version, but what is new about it is kept', () => {
  const one = addVersion([], version('a'));
  assert.equal(addVersion(one, version('a')), one);
  const ran = addVersion(one, version('a', { run: { passed: 0, total: 0 } }));
  assert.equal(ran.length, 1);
  assert.equal(ran[0].id, one[0].id);
  assert.ok(ran[0].run);
  assert.equal(addVersion(ran, version('a', { language: 'c' })).length, 2);
  const two = addVersion(ran, version('b'));
  assert.equal(addVersion(two, version('a', { reason: 'Before the template' })), two);
  assert.deepEqual(codes(addVersion(two, version('a', { run: {} }))), ['a', 'b', 'a']);
});

test('runs, submissions and verdicts find their version', () => {
  let versions = addVersion([], version('a', { run: { passed: 0, total: 0 } }));
  versions = addVersion(versions, version('b'));
  versions = recordRun(versions, { code: 'a', language: 'cpp', run: { passed: 3, total: 4 } });
  assert.equal(describeVersion(versions[0]), 'Ran, 3 of 4 passed');
  versions = recordSubmission(versions, version('a', { submission: { id: '7', url: 'u' } }));
  assert.deepEqual(codes(versions), ['b', 'a']);
  assert.equal(recordSubmission(versions, version('a', { submission: { id: '7' } })), versions);
  versions = recordVerdict(versions, '7', { verdict: 'WA', label: 'Wrong answer on test 2' });
  assert.equal(describeVersion(versions[1]), 'Submitted, wrong answer on test 2');
  assert.equal(versions[1].submission.url, 'u');
  assert.equal(recordSubmission(versions, version('a', { submission: { id: '8' } })).filter((v) => v.submission).length, 2);
});

test('trimming drops plain versions first, then runs, then submissions, and never the newest', () => {
  const versions = [version('sub', { submission: { id: '1' } }), version('run', { run: {} }), version('plain'), version('plain 2'), version('newest')];
  const left = (count) => codes(trimVersions(versions, { count }));
  assert.deepEqual(left(4), ['sub', 'run', 'plain 2', 'newest']);
  assert.deepEqual(left(3), ['sub', 'run', 'newest']);
  assert.deepEqual(left(2), ['sub', 'newest']);
  assert.deepEqual(left(1), ['newest']);
  assert.equal(trimVersions(Array.from({ length: 80 }, (_, i) => version(`${i}`))).length, 60);
  assert.deepEqual(codes(trimVersions([version('x'.repeat(900)), version('y'.repeat(900))], { size: 1500 })), ['y'.repeat(900)]);
});

test('too much in total: the problems not opened for longest give up what was not submitted', () => {
  const index = { old: { at: 1, size: 100, loose: 60 }, older: { at: 0, size: 100, loose: 0 }, middle: { at: 2, size: 100, loose: 100 }, now: { at: 3, size: 100, loose: 100 } };
  assert.deepEqual(problemsToTrim(index, 'now', 400), []);
  assert.deepEqual(problemsToTrim(index, 'now', 350), ['old']);
  assert.deepEqual(problemsToTrim(index, 'now', 10), ['old', 'middle']);
  const { size, loose } = indexEntry([version('abc'), version('abc', { submission: { id: '1' } })], 5);
  assert.equal(size, loose * 2);
});

test('writes queue up and read what another tab has written', async () => {
  await Promise.all(['a', 'b', 'c'].map((code) => changeVersions('p', (all) => addVersion(all, version(code)))));
  stored['cfse:history:p'].versions.push(version('from another tab'));
  await changeVersions('p', (all) => addVersion(all, version('d')));
  assert.deepEqual(codes(stored['cfse:history:p'].versions), ['a', 'b', 'c', 'from another tab', 'd']);
});

test('the total limit is kept across problems', async () => {
  await changeVersions('first', (all) => [...all, version('x'.repeat(1000)), version('y', { submission: { id: '1' } })]);
  await changeVersions('second', (all) => [...all, version('z'.repeat(1000))], { total: 2000 });
  assert.deepEqual(codes(stored['cfse:history:first'].versions), ['y']);
  assert.equal(stored['cfse:history:second'].versions.length, 1);
});

test('one failed write does not stop the next', async () => {
  await assert.rejects(changeVersions('p', () => { throw new Error('no'); }));
  await changeVersions('p', (all) => addVersion(all, version('a')));
  assert.equal(stored['cfse:history:p'].versions.length, 1);
});

test('only replacing most of the code counts as a jump', () => {
  const code = 'int main() {\n    int a, b;\n    cin >> a >> b;\n    cout << a + b;\n}\n';
  assert.equal(replacedMost(code, ''), true);
  assert.equal(replacedMost(code, '#include <vector>\nvoid other();'), true);
  assert.equal(replacedMost(code, code.replace('a + b', 'a * b')), false);
  assert.equal(replacedMost(code, `${code}${code}`), false);
  assert.equal(replacedMost('int x;', ''), false);
});

test('an untouched template is recognised, also when it was filled in on another day', () => {
  const problem = { title: 'C. Showering', contestId: '1999', index: 'C', problemUrl: 'u' };
  const header = DEFAULT_TEMPLATES.find((t) => t.code.includes('{{DATE}}'));
  const { code } = expandTemplatePlaceholders(header.code, problem);
  assert.equal(templateOf(code.replace(/\d{4}-\d\d-\d\d/, '2020-01-01'), DEFAULT_TEMPLATES, problem), header);
  assert.equal(templateOf(code.replace('solve() {', 'solve() { int x;'), DEFAULT_TEMPLATES, problem), null);
});

test('a difference turns one text into the other', () => {
  const a = 'one\ntwo\nthree\nfour\n';
  const b = 'one\n2\nthree\nfour\nfive\n';
  const lines = diffLines(a, b);
  assert.deepEqual(lines.map((l) => `${l.kind[0]}${l.line} ${l.text}`), ['s1 one', 'r2 two', 'a2 2', 's3 three', 's4 four', 'a5 five']);
  const from = Array.from({ length: 300 }, (_, i) => `line ${(i * 7) % 90}`);
  const to = from.filter((_, i) => i % 5).toSpliced(40, 3, 'new');
  const long = diffLines(from.join('\n'), to.join('\n'));
  assert.deepEqual(long.filter((l) => l.kind !== 'removed').map((l) => l.text), to);
  assert.deepEqual(long.filter((l) => l.kind !== 'added').length, from.length);
  assert.deepEqual(diffLines('', 'x').map((l) => l.kind), ['removed', 'added']);
  const huge = (word) => Array.from({ length: 5000 }, (_, i) => `${word} ${i}`).join('\n');
  assert.equal(diffLines(huge('a'), huge('b')).length, 10000);
});

test('unchanged lines far from a change are folded, and code is escaped', () => {
  const lines = diffLines(Array.from({ length: 20 }, (_, i) => `${i}`).join('\n'), Array.from({ length: 20 }, (_, i) => (i === 10 ? '<b>' : `${i}`)).join('\n'));
  const folded = foldSame(lines);
  assert.deepEqual([folded[0], folded.at(-1)], [{ kind: 'gap', count: 7 }, { kind: 'gap', count: 6 }]);
  const markup = String(renderDiff(lines));
  assert.ok(markup.includes('&lt;b&gt;') && !markup.includes('<b>'));
});

test('what happened to a version, in words', () => {
  const results = new Map([['a', { verdict: 'AC' }], ['b', { verdict: 'WA' }], ['c', { verdict: 'RAN' }]]);
  const tests = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const say = (run) => describeVersion({ run: summarizeRun({ tests, results, completed: true, ...run }) });
  assert.equal(say({}), 'Ran, 1 of 2 passed');
  assert.equal(say({ onlyId: 'a' }), 'Ran one test, passed');
  assert.equal(say({ onlyId: 'c' }), 'Ran');
  assert.equal(say({ completed: false }), 'Ran');
  assert.equal(say({ completed: false, compileFailed: true }), 'Did not compile');
  assert.equal(describeVersion({ reason: 'Before the template' }), 'Before the template');
  assert.equal(describeVersion({}), 'While typing');
  const now = new Date(2026, 5, 5, 12).getTime();
  assert.deepEqual([10, 60 * 12, 3600 * 3].map((s) => formatAgo(now - s * 1000, now)), ['just now', '12 min ago', '3 h ago']);
  assert.match(formatAgo(now - 86400000 * 3, now), /^2 Jun.*12:00$/);
});
