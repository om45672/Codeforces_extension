import assert from 'node:assert/strict';
import { test } from 'node:test';
import './helpers.mjs';

const { createController, detectToolchains, executeRun } = await import('../../native-host/runner.js');
const { sendInput } = await import('../../native-host/console.js');
const { isInteractive } = await import('../../extension/src/features/judge.js');

const tools = detectToolchains(false);
const noPython = !tools.python.available && 'no Python here';
const noCpp = !tools.cpp.available && 'no C++ compiler here';
let runs = 0;

/** A run in the console. `until(pattern)` waits for output, `type(text)` answers it. */
function open(language, code) {
  const runId = `run-${runs += 1}`;
  const events = [];
  const controller = createController();
  let wake = () => {};
  const done = executeRun({ runId, language, code, tests: [], console: true }, (e) => { events.push(e); wake(); }, controller).then(() => events.at(-1));
  const text = (from) => events.filter((e) => e.type === 'console_output').flatMap((e) => e.parts).filter((p) => !from || p.from === from).map((p) => p.text).join('');
  const wait = async (ready) => {
    const limit = setTimeout(() => { throw new Error(`Nothing came: ${JSON.stringify(events)}`); }, 15000);
    while (!ready()) await new Promise((resolve) => { wake = resolve; });
    clearTimeout(limit);
  };
  return {
    runId, events, controller, done, text,
    started: () => wait(() => events.some((e) => e.type === 'console_start')),
    until: (pattern) => wait(() => pattern.test(text())),
    type: (line) => sendInput({ runId, text: line }),
    end: () => sendInput({ runId, end: true }),
  };
}

/** Starts a program that stays behind, and prints its number. */
const LEAVE_BEHIND = 'import subprocess, sys\nchild = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"])\nprint("left", child.pid, flush=True)';
const isGone = async (run) => {
  const pid = Number(/left (\d+)/.exec(run.text())[1]);
  for (let tries = 0; tries < 40; tries += 1) {
    try {
      process.kill(pid, 0);
    } catch {
      return true;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  process.kill(pid, 'SIGKILL');
  return false;
};

const GUESS = 'lo, hi = 1, 100\nwhile True:\n    m = (lo + hi) // 2\n    print("?", m, flush=True)\n    a = input()\n    if a == "=": break\n    if a == "<": hi = m - 1\n    else: lo = m + 1\nprint("!", m, flush=True)';

test('the user answers what the program asks', { skip: noPython }, async () => {
  const run = open('python', GUESS);
  await run.until(/^\? 50\n$/);
  assert.deepEqual(run.type('<\n'), { ok: true });
  await run.until(/\? 25\n$/);
  run.type('=\n');
  const end = await run.done;
  assert.equal(run.text(), '? 50\n? 25\n! 25\n');
  assert.deepEqual([end.type, end.verdict], ['console_end', 'RAN']);
  // Other systems than a Mac need a compiler for the program that measures.
  if (process.platform === 'darwin' || tools.c.available || tools.cpp.available) assert.ok(end.memoryBytes > 0);
  assert.equal(run.events.some((e) => /^test_|run_complete/.test(e.type)), false, 'nothing is judged');
  assert.equal(run.type('1\n').ok, false, 'nobody is there any more');
});

test('C++ reads, prints and debugs while it runs', { skip: noCpp }, async () => {
  const run = open('cpp', '#include <iostream>\nint main() { int a, b; while (std::cin >> a >> b) { std::cerr << "got " << a << std::endl; std::cout << a + b << std::endl; } std::cout << "bye"; }');
  await run.started();
  run.type('1 2\n');
  await run.until(/3\n/);
  run.type('3 4\n');
  await run.until(/7\n/);
  run.end();
  assert.equal((await run.done).verdict, 'RAN');
  assert.equal(run.text('out'), '3\n7\nbye');
  assert.equal(run.text('err'), 'got 1\ngot 3\n');
});

test('a crash says why and where', { skip: noPython }, async () => {
  const run = open('python', 'x = input()\nprint(int(x))');
  await run.started();
  run.type('hello\n');
  const end = await run.done;
  assert.deepEqual([end.verdict, end.reason, end.diagnostics[0]?.line], ['RE', 'Exited with code 1', 2]);
  assert.match(run.text('err'), /ValueError/);
});

test('code that does not compile never starts', { skip: noCpp }, async () => {
  const run = open('cpp', 'int main() { return x; }');
  assert.equal((await run.done).type, 'compile_error');
  assert.equal(run.events.some((e) => e.type === 'console_start'), false);
});

test('a program that never stops printing is stopped', { skip: noPython }, async () => {
  const run = open('python', 'while True: print("x" * 1000)');
  assert.equal((await run.done).verdict, 'OLE');
  assert.ok(run.text().length < 1.2 * 1024 * 1024);
});

test('stopping it leaves nothing behind', { skip: noPython }, async () => {
  const run = open('python', `${LEAVE_BEHIND}\ninput()`);
  await run.until(/left \d+\s/);
  run.controller.cancelled = true;
  run.controller.onCancel();
  assert.equal((await run.done).type, 'run_cancelled');
  assert.ok(await isGone(run));
});

test('what a program leaves behind does not keep the run going', { skip: noPython }, async () => {
  const run = open('python', LEAVE_BEHIND);
  assert.equal((await run.done).verdict, 'RAN');
  assert.ok(await isGone(run));
});

test('input only reaches the run it is for', { skip: noPython }, async () => {
  const run = open('python', 'print(input())');
  await run.started();
  assert.equal(sendInput({ runId: 'another', text: 'no\n' }).ok, false);
  run.type('yes\n');
  await run.done;
  assert.equal(run.text(), 'yes\n');
});

test('which statements are interactive', () => {
  for (const statement of [
    { headings: ['Input', 'Interaction'], text: '' },
    { headings: ['Problem Statement'], text: 'This is an interactive task, in which your program and the judge talk.' },
    { headings: ['Протокол взаимодействия'], text: '' },
    { headings: [], text: 'Это интерактивная задача.' },
  ]) assert.equal(isInteractive(statement), true, JSON.stringify(statement));
  assert.equal(isInteractive({ headings: ['Input', 'Output'], text: 'Two players interact.' }), false);
});
