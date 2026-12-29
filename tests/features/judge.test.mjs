import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { run, usesGccHeaders } from './helpers.mjs';

const { createController, detectToolchains } = await import('../../native-host/runner.js');
const { prepareChecker } = await import('../../native-host/checker.js');
const { STARTERS, acceptsSeveralAnswers } = await import('../../extension/src/features/judge.js');

const tools = detectToolchains(false);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfse-judge-test-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const context = (settings = {}) => ({ dir: path.join(dir, String(Math.random())), settings, controller: createController() });
const noPython = !tools.python.available && 'no Python here';
const noCpp = !tools.cpp.available && 'no C++ compiler here';

const builtin = async (name, answer, output, extra = {}) => (await prepareChecker({ kind: 'builtin', name, ...extra }, context())).check({ input: '', output, answer });

test('no checker, and one that does not exist', async () => {
  assert.equal(await prepareChecker(null, context()), null);
  assert.equal((await prepareChecker({ kind: 'builtin', name: 'constructor' }, context())).ok, false);
});

test('built-in checkers', async () => {
  assert.equal((await builtin('case', 'YES\nNo\n', 'yes\nNO\n')).ok, true);
  assert.deepEqual(await builtin('case', 'YES NO', 'yes yes'), { ok: false, failed: false, reason: 'Word 2: expected "NO", got "yes"' });
  assert.match((await builtin('case', 'YES NO', 'yes')).reason, /Expected 2 words, got 1/);
  assert.equal((await builtin('lines', '2\n1 2\n3 4\n', '2\n3  4\n1 2 \n\n')).ok, true);
  assert.match((await builtin('lines', '1 2\n3 4', '3 4\n2 1')).reason, /"2 1" is not in the expected output/);
  assert.match((await builtin('lines', 'a\nb', 'a\na')).reason, /"a" comes up too often/);
  assert.match((await builtin('lines', 'a\nb', 'a')).reason, /"b" is missing/);
  assert.equal((await builtin('tokens', '1 2 3', '3\n1\n2')).ok, true);
  assert.equal((await builtin('tokens', '1 2 2', '1 1 2')).ok, false);
  assert.equal((await builtin('numbers', '1.0', '1.005', { tolerance: 0.01 })).ok, true);
  assert.equal((await builtin('numbers', '1.0', '1.005', { tolerance: 1e-6 })).ok, false);
});

const PRINT = (text) => ({ language: 'python', code: `print(${JSON.stringify(text)})` });
const resultOf = (events) => events.find((e) => e.type === 'test_result') || assert.fail(JSON.stringify(events));

test('a run uses the checker', { skip: noPython }, async () => {
  const tests = [{ id: 'a', input: '', expected: '1 2' }];
  const checker = { kind: 'builtin', name: 'tokens' };
  assert.equal(resultOf(await run({ ...PRINT('2 1'), tests })).verdict, 'WA');
  assert.equal(resultOf(await run({ ...PRINT('2 1'), tests, checker })).verdict, 'AC');
  assert.equal(resultOf(await run({ ...PRINT('2 1'), tests: [{ id: 'a', input: '', expected: '' }], checker })).verdict, 'RAN', 'nothing to compare with');
});

test('a Python checker', { skip: noPython }, async () => {
  const code = `import sys
want = int(open(sys.argv[1]).read())
a, b = map(int, open(sys.argv[2]).read().split())
if a + b != want: sys.exit(f"{a} + {b} is not {want}")`;
  const checker = { kind: 'custom', language: 'python', code };
  const of = async (text) => resultOf(await run({ ...PRINT(text), tests: [{ id: 'a', input: '5', expected: '1 4' }], checker }));
  assert.equal((await of('2 3')).verdict, 'AC');
  assert.deepEqual([(await of('2 2')).verdict, (await of('2 2')).reason], ['WA', '2 + 2 is not 5']);
  const broken = await of('x y');
  assert.deepEqual([broken.verdict, broken.judgeFailed], ['WARN', true]);
  assert.match(broken.reason, /checker itself failed.*ValueError/);
});

// One of each kind that is here.
const gcc = tools.cpp.options.find((o) => o.isGcc);
const clang = tools.cpp.options.findLast((o) => !o.isGcc && usesGccHeaders(o));
for (const { path: compiler } of [gcc, clang].filter(Boolean)) {
  test(`a testlib checker with ${compiler}`, async () => {
    // A comment of its own makes sure that it is really compiled here and not found in the cache.
    const checker = { kind: 'custom', language: 'cpp', code: `${STARTERS.checker.cpp}\n// ${Math.random()}` };
    const settings = { cppCompiler: compiler, compileFlags: '-DBROKEN -std=nonsense', debugMode: true };
    const ready = await prepareChecker(checker, context(settings));
    assert.equal(ready.ok, true, ready.error);
    assert.deepEqual(await ready.check({ input: '5\n', output: '2 3\n', answer: '1 4\n' }), { ok: true, failed: false, reason: '2 + 3 = 5' });
    const wrong = await ready.check({ input: '5\n', output: '3 3\n', answer: '1 4\n' });
    assert.deepEqual([wrong.ok, wrong.failed], [false, false]);
    const format = await ready.check({ input: '5\n', output: 'hello\n', answer: '1 4\n' });
    assert.deepEqual([format.ok, format.failed], [false, false]);
    const failed = await ready.check({ input: 'oops\n', output: '2 3\n', answer: '' });
    assert.equal(failed.failed, true);
    assert.match(failed.reason, /no expected output/);
    const startedAt = Date.now();
    assert.equal((await prepareChecker(checker, context(settings))).ok, true);
    assert.ok(Date.now() - startedAt < 300, 'the second time it comes from the cache');
  });
}

test('a checker that does not compile', { skip: noCpp }, async () => {
  const events = await run({ ...PRINT('1'), tests: [{ id: 'a', input: '', expected: '1' }], checker: { kind: 'custom', language: 'cpp', code: 'int main() { return x; }' } });
  const error = events.find((e) => e.type === 'compile_error');
  assert.equal(error.part, 'checker');
  assert.match(error.output, /checker\.cpp:1/);
  assert.equal(events.some((e) => e.type === 'test_result'), false);
});

test('a checker that crashes is not the fault of the solution', { skip: noCpp }, async () => {
  const checker = await prepareChecker({ kind: 'custom', language: 'cpp', code: '#include <cstdlib>\nint main() { abort(); }' }, context());
  const res = await checker.check({ input: '', output: '1', answer: '1' });
  assert.equal(res.failed, true);
  assert.match(res.reason, process.platform === 'win32' ? /abort\(\)/ : /SIGABRT/);
});

test('the Python starter works too', { skip: noPython }, async () => {
  const checker = await prepareChecker({ kind: 'custom', language: 'python', code: STARTERS.checker.python }, context());
  assert.equal((await checker.check({ input: '5\n', output: '2 3\n', answer: '1 4\n' })).ok, true);
  const wrong = await checker.check({ input: '5\n', output: '3 3\n', answer: '1 4\n' });
  assert.deepEqual([wrong.ok, wrong.failed], [false, false]);
});

test('statements', () => {
  for (const text of ['If there are multiple answers, print any.', 'If there are several solutions, output any of them.', 'If multiple solutions exist, any of them will be accepted.', 'You may print them in any order.', 'You can output the answer in any case (upper or lower).']) {
    assert.ok(acceptsSeveralAnswers(text), text);
  }
  for (const text of ['Print the answer modulo 998244353.', 'You can perform any of the operations any number of times.', 'Choose any two elements.']) {
    assert.equal(acceptsSeveralAnswers(text), null, text);
  }
});
