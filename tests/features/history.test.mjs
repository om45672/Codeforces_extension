import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import {
  changeVersions, codeHistory, describeVersion, diffLines, foldSame, formatAgo, recordSubmission, recordVerdict, renderDiff, templateOf, trimVersions,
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
const version = (code, id = `${ids + 1}`) => ({ id: `v${(ids += 1)}`, at: ids, language: 'cpp', code, submission: { id, url: 'u' } });
const codes = (versions) => versions.map((v) => v.code);

test('every submission is a version, once, and finds its verdict', () => {
  let versions = recordSubmission([], version('a', 's7'));
  assert.equal(recordSubmission(versions, version('a', 's7')), versions);
  versions = recordSubmission(versions, version('a', 's8'));
  assert.equal(versions.length, 2);
  versions = recordVerdict(versions, 's7', { verdict: 'WA', label: 'Wrong answer on test 2' });
  assert.deepEqual(versions.map(describeVersion), ['Submitted, wrong answer on test 2', 'Submitted']);
  assert.equal(versions[0].submission.url, 'u');
});

test('trimming drops the oldest and never the newest', () => {
  const versions = ['a', 'b', 'c'].map((code) => version(code));
  assert.deepEqual(codes(trimVersions(versions, { count: 2 })), ['b', 'c']);
  assert.equal(trimVersions(Array.from({ length: 80 }, (_, i) => version(`${i}`))).length, 60);
  assert.deepEqual(codes(trimVersions([version('x'.repeat(900)), version('y'.repeat(900))], { size: 1000 })), ['y'.repeat(900)]);
});

test('writes queue up and read what another tab has written', async () => {
  await Promise.all(['a', 'b', 'c'].map((code) => changeVersions('p', (all) => recordSubmission(all, version(code)))));
  stored['cfse:history:p'].versions.push(version('from another tab'));
  await changeVersions('p', (all) => recordSubmission(all, version('d')));
  assert.deepEqual(codes(stored['cfse:history:p'].versions), ['a', 'b', 'c', 'from another tab', 'd']);
});

test('versions that were never submitted, from earlier releases, are left out', async () => {
  stored['cfse:history:p'] = { versions: [{ id: 'x', at: 1, language: 'cpp', code: 'typed' }, { id: 'y', at: 2, language: 'cpp', code: 'ran', run: { passed: 1, total: 1 } }, version('sent')] };
  await changeVersions('p', (all) => recordSubmission(all, version('new')));
  assert.deepEqual(codes(stored['cfse:history:p'].versions), ['sent', 'new']);
});

test('only submitting keeps a version', async () => {
  const feature = codeHistory({ settings: {}, problem: { key: 'p' } });
  for (const hook of ['start', 'onCodeChange', 'onRunStart', 'onRunDone', 'beforeSubmit']) assert.equal(feature[hook], undefined);
  await feature.onSubmitted({ id: '9', url: 'u', code: 'mine', language: 'cpp' });
  await feature.onVerdict({ id: '9', verdict: 'AC', label: 'Accepted', accepted: true });
  assert.deepEqual((await feature.submissions()).map((v) => [v.code, v.submission.verdict]), [['mine', 'AC']]);
});

test('one failed write does not stop the next', async () => {
  await assert.rejects(changeVersions('p', () => { throw new Error('no'); }));
  await changeVersions('p', (all) => recordSubmission(all, version('a')));
  assert.equal(stored['cfse:history:p'].versions.length, 1);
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

test('when a version was sent, in words', () => {
  const now = new Date(2026, 5, 5, 12).getTime();
  assert.deepEqual([10, 60 * 12, 3600 * 3].map((s) => formatAgo(now - s * 1000, now)), ['just now', '12 min ago', '3 h ago']);
  assert.match(formatAgo(now - 86400000 * 3, now), /^2 Jun.*12:00$/);
});
