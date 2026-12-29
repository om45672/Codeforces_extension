import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { eventsOf } from './helpers.mjs';
import { errorOutcome, progressOf, starterCode, statusText, varietyNote } from '../../extension/src/features/stress.js';
import { DEFAULT_TEMPLATES } from '../../extension/src/state/defaults.js';

const { createController, detectToolchains } = await import('../../native-host/runner.js');
const { ROUTES } = await import('../../native-host/routes/index.js');
const { handle: runStress } = ROUTES.find((r) => r.path === '/stress');

const cpp = (code) => ({ language: 'cpp', code });
const python = (code) => ({ language: 'python', code });
const MAX = (print) => cpp(`#include <cstdio>\nint main(){ int n, best = 0; scanf("%d", &n); while (n--) { int x; scanf("%d", &x); if (x > best) best = x; } ${print} }`);
const RIGHT = MAX('printf("%d\\n", best);');
const WRONG = MAX('printf("%d\\n", best > 8 ? 8 : best);');
const generator = cpp('#include <cstdio>\n#include <random>\nint main(int, char** v){ std::mt19937 rng(atoi(v[1])); int n = rng() % 6 + 1; printf("%d\\n", n); while (n--) printf("%d ", (int)(rng() % 10 + 1)); puts(""); }');
const stress = (fields) => eventsOf(runStress, { solution: RIGHT, brute: RIGHT, generator, runs: 20, seconds: 20, searchMs: 300, ...fields });

test('programs that agree finish all runs, on different inputs', async () => {
  const events = await stress({ runs: 30 });
  assert.deepEqual(events.slice(0, 2).map((e) => e.type), ['stress_start', 'stress_compiled']);
  const last = events.at(-1);
  assert.equal(last.type, 'stress_done', JSON.stringify(last));
  assert.equal(last.done, 30);
  assert.equal(last.nextSeed, 31);
  assert.ok(last.different > 20, String(last.different));
  assert.ok(events.every((e) => e.runId === 'test'));
});

test('a wrong answer is found, made shorter, and is the same every time', async () => {
  const find = async () => (await stress({ solution: WRONG, runs: 200, searchMs: 3000 })).filter((e) => e.type === 'stress_found');
  const [first, last] = await find();
  assert.equal(first.searching, true);
  assert.equal(last.searching, false);
  assert.equal(last.verdict, 'WA');
  assert.ok(last.size <= first.size);
  assert.equal(last.input.trim().split(/\s+/)[0], '1', last.input); // one number is enough to be wrong
  assert.ok(Number(last.expected) > 8);
  assert.equal(last.actual, '8\n');
  assert.equal((await find())[0].input, first.input);
});

test('crashes and endless loops of the solution are failures of the solution', async () => {
  const crash = (await stress({ solution: cpp('#include <cstdlib>\nint main(){ abort(); }') })).at(-1);
  assert.deepEqual([crash.type, crash.verdict], ['stress_found', 'RE'], JSON.stringify(crash));
  assert.ok(crash.expected.trim());
  const loop = (await stress({ solution: cpp('int main(){ for (volatile int i = 0;; i = i + 1); }'), timeLimitMs: 200 })).at(-1);
  assert.deepEqual([loop.type, loop.verdict], ['stress_found', 'TLE'], JSON.stringify(loop));
});

test('mistakes of the helpers are not blamed on the solution', async () => {
  const failing = cpp('int main(){ return 5; }'); // 3 is what abort() gives on Windows
  const silent = cpp('int main(){}');
  const last = async (fields) => (await stress(fields)).at(-1);
  const brute = await last({ brute: failing });
  assert.deepEqual([brute.type, brute.part, brute.stage], ['stress_error', 'brute', 'run']);
  assert.ok(brute.input.trim(), 'shows the input it failed on');
  assert.match((await last({ brute: silent })).reason, /Printed nothing/);
  const broken = await last({ generator: failing });
  assert.deepEqual([broken.part, broken.reason], ['generator', 'Exited with code 5']);
  assert.match((await last({ generator: silent })).reason, /Printed nothing/);
});

test('a checker decides what is right, and is blamed itself when it breaks', async () => {
  const last = async (fields) => (await stress(fields)).at(-1);
  // Anything counts as right for this one, so the wrong solution goes through.
  assert.equal((await last({ solution: WRONG, checker: { kind: 'custom', ...cpp('int main(){ return 0; }') } })).type, 'stress_done');
  const broken = await last({ checker: { kind: 'custom', ...cpp('int main(){ return 3; }') } });
  assert.deepEqual([broken.type, broken.part, broken.stage], ['stress_error', 'checker', 'run'], JSON.stringify(broken));
  assert.ok(broken.input.trim());
  const { title, note } = errorOutcome(broken);
  assert.equal(title, 'The checker failed on test 1');
  assert.match(note, /checker itself failed, so this says nothing about your program: it ended with code 3/);
  const unusable = await last({ checker: { kind: 'custom', ...cpp('int main(){ return x; }') } });
  assert.deepEqual([unusable.part, unusable.stage], ['checker', 'compile']);
});

test('says which program does not compile, without the temporary folder', async () => {
  for (const part of ['solution', 'brute', 'generator']) {
    const last = (await stress({ [part]: cpp('int main() { return x; }') })).at(-1);
    assert.deepEqual([last.type, last.part, last.stage], ['stress_error', part, 'compile']);
    assert.equal(last.diagnostics[0].line, 1);
    assert.doesNotMatch(last.output, /cf-side-editor-stress/);
  }
});

test('the time given ends a run', async () => {
  const last = (await stress({ runs: 100000, seconds: 1 })).at(-1);
  assert.equal(last.type, 'stress_done');
  assert.ok(last.done > 0 && last.elapsedMs < 5000);
});

test('starters work in every language, and the seed decides what they print', async () => {
  const languages = ['cpp', 'c', 'python', ...(detectToolchains().java.available ? ['java'] : [])];
  await Promise.all(languages.map(async (language) => {
    const { code } = starterCode('generator', language, DEFAULT_TEMPLATES, {});
    const last = (await stress({ generator: { language, code }, runs: 12 })).at(-1);
    assert.equal(last.type, 'stress_done', `${language}: ${JSON.stringify(last)}`);
    assert.ok(last.different > 8, `${language}: ${last.different}`);
  }));
  const brute = starterCode('brute', 'cpp', DEFAULT_TEMPLATES, {});
  assert.equal(brute.code.slice(0, brute.cursorOffset).split('\n').at(-1), '    ');
  assert.doesNotMatch(brute.code, /{{/);
  assert.match(starterCode('brute', 'python', [], {}).code, /^# A slow/);
});

test('Python solutions, and inputs that never change', async () => {
  const code = 'n = int(input())\nprint(max(map(int, input().split())))\n';
  const last = (await stress({ solution: python(code), generator: python('print(2)\nprint(3, 4)\n'), runs: 12 })).at(-1);
  assert.deepEqual([last.type, last.different], ['stress_done', 1]);
});

test('cancelling stops everything at once, while compiling and while running', async () => {
  for (const type of ['stress_start', 'stress_compiled']) {
    const events = [];
    const controller = createController();
    const cancel = () => { controller.cancelled = true; controller.onCancel?.(); };
    const startedAt = Date.now();
    let cancelledAt = 0;
    let folder = '';
    await runStress({ runId: 'c', solution: cpp('int main(){ for (volatile int i = 0;; i = i + 1); }'), brute: RIGHT, generator, runs: 5, seconds: 60, timeLimitMs: 30000 }, (e) => {
      events.push(e.type);
      folder ||= controller.tmpDir;
      if (e.type === type) setTimeout(() => { cancelledAt = Date.now(); cancel(); }, 150);
    }, controller);
    assert.equal(events.at(-1), 'run_cancelled', String(Date.now() - startedAt));
    assert.ok(Date.now() - cancelledAt < 2000);
    assert.ok(folder && !fs.existsSync(folder), 'cleans up');
  }
});

test('the texts of the sheet', () => {
  const job = { phase: 'running', done: 132, runs: 500, elapsedMs: 6000, seconds: 60 };
  assert.equal(statusText(job), '132 of 500 tests agree');
  assert.equal(progressOf(job), 26);
  assert.equal(progressOf({ ...job, elapsedMs: 45000 }), 75);
  assert.equal(statusText(null, { kind: 'agree', done: 500, runs: 500, elapsedMs: 13000 }), 'All 500 tests agree, in 13 seconds');
  assert.equal(statusText(null, { kind: 'agree', done: 80, runs: 500, elapsedMs: 60000 }), 'Time is up. All 80 tests so far agree, in 60 seconds');
  assert.equal(statusText(null, { kind: 'stopped', done: 0 }), 'Stopped');
  assert.equal(statusText(null, { kind: 'stopped', done: 7 }), 'Stopped. All 7 tests so far agreed');
  assert.equal(varietyNote({ done: 500, different: 400 }), '');
  assert.match(varietyNote({ done: 500, different: 1 }), /same input every time/);
  const error = errorOutcome({ part: 'generator', stage: 'run', seed: 4, reason: 'Exited with code 3' });
  assert.equal(error.title, 'The generator failed on test 4');
  assert.match(error.note, /^Exited with code 3\. This is a mistake in the generator, not in your solution\.$/);
});
