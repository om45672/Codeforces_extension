import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { eventsOf, run } from './helpers.mjs';

const { createController, detectToolchains, executeRun, runProgram, compileProgram } = await import('../../native-host/runner.js');
const { prepareChecker } = await import('../../native-host/checker.js');
const { Transcript } = await import('../../native-host/interactive.js');
const { STARTERS, acceptsSeveralAnswers, isInteractive } = await import('../../extension/src/features/judge.js');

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

for (const compiler of ['/opt/homebrew/bin/g++-16', '/usr/bin/clang++']) {
  test(`a testlib checker with ${compiler}`, { skip: !fs.existsSync(compiler) && 'not installed' }, async () => {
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
  assert.match(res.reason, /SIGABRT/);
});

test('the transcript joins neighbours and stays small', () => {
  const t = new Transcript();
  t.add('solution', '? 1');
  t.add('solution', '\n');
  t.add('interactor', '<\n');
  assert.deepEqual(t.list(), [{ from: 'solution', text: '? 1\n' }, { from: 'interactor', text: '<\n' }]);
  for (let i = 0; i < 5000; i += 1) t.add(i % 2 ? 'interactor' : 'solution', `${i}\n`);
  const list = t.list();
  assert.ok(list.length < 300);
  assert.equal(list.at(-1).text, '4999\n');
  assert.match(list.find((m) => m.from === 'cut').text, /messages left out/);
  const long = new Transcript();
  long.add('solution', 'x'.repeat(5000));
  long.add('solution', 'y');
  assert.match(long.list()[0].text, /^x{1000}… \(4001 more characters\)$/);
});

// ---- Interactive problems. The interactor of the starter knows a number between 1 and 100. ----

const SOLUTIONS = {
  right: 'lo, hi = 1, 100\nwhile True:\n    m = (lo + hi) // 2\n    print("?", m, flush=True)\n    a = input()\n    if a == "=": break\n    if a == "<": hi = m - 1\n    else: lo = m + 1\nprint("!", m, flush=True)',
  wrong: 'print("!", 1, flush=True)',
  silent: 'import sys\nprint("? 50")\nsys.stdin.readline()',
  stuck: 'import sys\nprint("? 50", flush=True)\nsys.stdin.readline()\nsys.stdin.readline()',
  crash: 'print("? 50", flush=True)\nraise SystemExit(3)',
  early: 'print("? 50", flush=True)',
  loop: 'print("? 50", flush=True)\nwhile True: pass',
  lingers: 'import time\nprint("! 37", flush=True)\ntime.sleep(60)',
};
const talk = async (solution, extra = {}) => resultOf(await run({
  language: 'python', code: SOLUTIONS[solution], tests: [{ id: 'a', input: '37\n', expected: '' }], timeLimitMs: 1000,
  interactor: { language: 'cpp', code: STARTERS.interactor.cpp }, ...extra,
}));

/** Nothing we started may stay behind. */
const leftovers = () => execFileSync('/bin/ps', ['-A', '-o', 'stat=,ppid=,command=']).toString().split('\n')
  .filter((line) => Number(line.trim().split(/\s+/)[1]) === process.pid && !line.includes('/bin/ps'));

test('interactive runs', { skip: noPython || noCpp }, async (t) => {
  await t.test('right', async () => {
    const res = await talk('right');
    assert.equal(res.verdict, 'AC', res.reason);
    assert.deepEqual(res.transcript.slice(0, 2), [{ from: 'solution', text: '? 50\n' }, { from: 'interactor', text: '<\n' }]);
    assert.match(res.transcript.at(-1).text, /^! 37/);
    assert.ok(res.memoryBytes > 0);
  });
  await t.test('wrong', async () => {
    const res = await talk('wrong');
    assert.deepEqual([res.verdict, Boolean(res.judgeFailed)], ['WA', false]);
    assert.match(res.reason, /37/);
  });
  await t.test('no flush, and nothing said yet', async () => {
    const res = await talk('silent');
    assert.equal(res.verdict, 'TLE');
    assert.match(res.reason, /nothing has come from yours yet.*flush=True/);
    assert.deepEqual(res.transcript, []);
  });
  await t.test('both wait', async () => {
    const res = await talk('stuck');
    assert.equal(res.verdict, 'TLE');
    assert.match(res.reason, /The judge spoke last/);
  });
  await t.test('crash', async () => {
    const res = await talk('crash');
    assert.deepEqual([res.verdict, res.reason], ['RE', 'Exited with code 3']);
  });
  await t.test('ends too early', async () => {
    const res = await talk('early');
    assert.equal(res.verdict, 'WA');
    assert.match(res.reason, /Your program ended while the judge was still waiting/);
  });
  await t.test('computes for too long', async () => {
    const res = await talk('loop');
    assert.deepEqual([res.verdict, res.reason], ['TLE', 'Exceeded time limit (1000 ms)']);
  });
  await t.test('does not end', async () => {
    const res = await talk('lingers');
    assert.equal(res.verdict, 'TLE');
    assert.match(res.reason, /judge has finished/);
  });
  await t.test('an interactor that dies', async () => {
    const res = await talk('right', { interactor: { language: 'python', code: 'import sys\nsys.stdin.readline()\nraise ValueError("no")' } });
    assert.deepEqual([res.verdict, res.judgeFailed], ['WARN', true]);
    assert.match(res.reason, /ValueError: no/);
  });
  await t.test('an input the interactor cannot read', async () => {
    const res = await talk('right', { tests: [{ id: 'a', input: '', expected: '' }] });
    assert.deepEqual([res.verdict, res.judgeFailed], ['WARN', true]);
  });
  await t.test('stopping it', async () => {
    const events = [];
    const controller = createController();
    const done = executeRun({ runId: 'x', language: 'python', code: SOLUTIONS.loop, tests: [{ id: 'a', input: '37\n', expected: '' }], timeLimitMs: 20000, interactor: { language: 'cpp', code: STARTERS.interactor.cpp } }, (e) => events.push(e), controller);
    while (!events.some((e) => e.type === 'test_start')) await new Promise((r) => setTimeout(r, 20));
    await new Promise((r) => setTimeout(r, 300));
    controller.cancelled = true;
    controller.onCancel();
    await done;
    assert.equal(events.at(-1).type, 'run_cancelled');
  });
  assert.deepEqual(leftovers(), []);
});

test('the Python starters work too', { skip: noPython }, async () => {
  const checker = await prepareChecker({ kind: 'custom', language: 'python', code: STARTERS.checker.python }, context());
  assert.equal((await checker.check({ input: '5\n', output: '2 3\n', answer: '1 4\n' })).ok, true);
  const wrong = await checker.check({ input: '5\n', output: '3 3\n', answer: '1 4\n' });
  assert.deepEqual([wrong.ok, wrong.failed], [false, false]);
  const interactor = { language: 'python', code: STARTERS.interactor.python };
  assert.equal((await talk('right', { interactor })).verdict, 'AC');
  assert.equal((await talk('wrong', { interactor })).verdict, 'WA');
  assert.equal((await talk('early', { interactor })).verdict, 'WA');
});

test('statements', () => {
  for (const text of ['If there are multiple answers, print any.', 'If there are several solutions, output any of them.', 'If multiple solutions exist, any of them will be accepted.', 'You may print them in any order.', 'You can output the answer in any case (upper or lower).']) {
    assert.ok(acceptsSeveralAnswers(text), text);
  }
  for (const text of ['Print the answer modulo 998244353.', 'You can perform any of the operations any number of times.', 'Choose any two elements.']) {
    assert.equal(acceptsSeveralAnswers(text), null, text);
  }
  assert.equal(isInteractive({ headings: ['Input', 'Interaction'], text: '' }), true);
  assert.equal(isInteractive({ headings: ['Problem Statement'], text: 'This is an interactive task, in which your program and the judge talk.' }), true);
  assert.equal(isInteractive({ headings: ['Input', 'Output'], text: 'Two players interact.' }), false);
});
