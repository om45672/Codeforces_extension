// Copied from native-host/shared/testing.js by build.mjs. Do not edit.
import { byteLength, compareOutputs, truncateText } from './judging.js';

/** Running a compiled program on tests, for the runner and the extension. How it is run is up to them, see judging.js. */

/** The generator and the brute force may be slow. Past this they are most likely stuck. */
const HELPER_LIMIT_MS = 10_000;
const HELPER_MEMORY_BYTES = 1024 * 1024 * 1024;
/** After a failure: how long to look for a shorter input that fails too. */
const SEARCH_SEEDS = 200;
const SEARCH_MS = 3000;
const PROGRESS_MS = 100;
/** A failing input up to this length is sent whole, because it can become a test. */
const MAX_TEST_BYTES = 1_000_000;

const between = (low, value, high) => Math.max(low, Math.min(high, value));

/**
 * Runs all tests of a request and sends `test_start`, `test_result` and `run_complete`.
 *   run(input, { timeoutMs, memoryLimitBytes })  resolves to `{ stdout, stderr, exitCode, signal, elapsedMs, memoryBytes, timedOut, outputLimited }`
 *   checker                                      what prepareChecker gave, or null
 *   failureOf(result, { plan, timeoutMs, memoryLimitBytes })  see judging.js
 *   isCancelled()                                also tells the page
 *   keepOutput(testId, text)                     for an output too long to send
 */
export async function runTests(request, { run, checker, plan, timeFactor = 1, failureOf, emit, isCancelled, keepOutput }) {
  const { runId, tests = [], compareMode = 'tokens', floatEps = 1e-6 } = request;
  const limit = Math.max(100, Math.min(30000, Number(request.timeLimitMs) || 2000));
  const timeoutMs = limit * timeFactor;
  const memoryLimitBytes = Math.max(16, Number(request.memoryLimitMb) || 256) * 1024 * 1024;
  let passedCount = 0;
  let overallVerdict = tests.length === 0 ? 'NO_TESTS' : 'AC';
  let maxTimeMs = 0;
  let maxMemoryBytes = 0;

  for (let i = 0; i < tests.length; i++) {
    if (isCancelled()) return;
    const test = tests[i];
    const testId = test.id ?? String(i);
    emit({ type: 'test_start', runId, index: i, testId });

    const res = await run(test.input, { timeoutMs, memoryLimitBytes });
    if (isCancelled()) return;

    const elapsedMs = Math.round(res.elapsedMs);
    maxTimeMs = Math.max(maxTimeMs, elapsedMs);
    maxMemoryBytes = Math.max(maxMemoryBytes, res.memoryBytes || 0);

    const expected = typeof test.expected === 'string' ? test.expected : '';
    let result = failureOf(res, { plan, timeoutMs, memoryLimitBytes });
    if (!result && checker && (expected || !checker.needsAnswer)) {
      const { ok, reason, failed } = await checker.check({ input: test.input ?? '', output: res.stdout, answer: expected });
      if (isCancelled()) return;
      result = { verdict: failed ? 'WARN' : ok ? 'AC' : 'WA', reason, failed };
    }
    if (!result && !checker && expected) {
      const { ok, reason } = compareOutputs(expected, res.stdout, compareMode, floatEps);
      result = { verdict: ok ? 'AC' : 'WA', reason };
    }
    result ||= { verdict: 'RAN', reason: 'No expected output provided' };
    const { verdict, reason = '', diagnostics = [] } = result;

    if (verdict === 'AC' || verdict === 'RAN') passedCount++;
    else if (overallVerdict === 'AC') overallVerdict = verdict;

    const actual = truncateText(res.stdout);
    if (actual.truncated) keepOutput(testId, res.stdout);
    const stderr = truncateText(res.stderr);
    emit({
      type: 'test_result',
      runId,
      index: i,
      testId,
      verdict,
      reason,
      elapsedMs,
      memoryBytes: res.memoryBytes,
      exitCode: res.exitCode,
      signal: res.signal,
      actual: actual.text,
      actualTruncated: actual.truncated,
      stderr: stderr.text,
      stderrTruncated: stderr.truncated,
      diagnostics,
      // The checker broke. The solution may be right or wrong.
      ...(result.failed ? { judgeFailed: true } : {}),
    });
  }

  emit({ type: 'run_complete', runId, overallVerdict, passedCount, totalCount: tests.length, maxTimeMs, maxMemoryBytes: maxMemoryBytes || null });
}

/** Tells inputs apart. Two different ones almost never get the same number. */
function fingerprint(text) {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  return `${a >>> 0}.${b >>> 0}.${text.length}`;
}

/** What went wrong with the generator or the brute force, as a sentence. */
function helperTrouble(result, plan, failureOf) {
  const failure = failureOf(result, { plan, timeoutMs: HELPER_LIMIT_MS });
  if (!failure) return null;
  const reason = { TLE: `Took longer than ${HELPER_LIMIT_MS / 1000} seconds`, OLE: 'Printed far too much' }[failure.verdict] || failure.reason;
  return { reason, output: truncateText(result.stderr).text, diagnostics: failure.diagnostics };
}

/**
 * Runs the solution and a brute force on random inputs until they disagree. `plans` are the compiled programs.
 *   run(plan, input, { timeoutMs, memoryLimitBytes, measureMemory })  as for runTests
 *   withSeed(plan, seed)     the same program with the seed as its argument
 *   send(type, fields)       see the events of runStress
 *   readable(text)           output of a program as it can be shown
 */
export async function stressTest(request, { plans, run, withSeed, checker, timeFactor = 1, failureOf, send, isCancelled, readable = (text) => truncateText(String(text || '')).text }) {
  const { compareMode = 'tokens', floatEps = 1e-6 } = request;
  const { solution, brute, generator } = plans;
  const runs = between(1, Math.round(Number(request.runs)) || 500, 100_000);
  const budgetMs = between(1, Number(request.seconds) || 60, 3600) * 1000;
  const searchMs = between(0, Number(request.searchMs ?? SEARCH_MS), SEARCH_MS);
  const firstSeed = Math.max(1, Math.round(Number(request.firstSeed)) || 1);
  const limitMs = between(100, Number(request.timeLimitMs) || 2000, 30_000) * timeFactor;
  const memoryLimitBytes = Math.max(16, Number(request.memoryLimitMb) || 256) * 1024 * 1024;
  const startedAt = performance.now();
  const elapsed = () => Math.round(performance.now() - startedAt);
  const inputs = new Set();

  /**
   * One random test: `{ trouble }` when a helper or the checker failed, `{ failure }` when the solution did, `{}` when all is well.
   * While searching, inputs that are not shorter are skipped, and nothing runs past `until`.
   */
  const trial = async (seed, { shorterThan = Infinity, until = Infinity } = {}) => {
    const atMost = (ms) => between(1, until - performance.now(), ms);
    const helper = (plan, input) => run(plan, input, { timeoutMs: atMost(HELPER_LIMIT_MS), memoryLimitBytes: HELPER_MEMORY_BYTES, measureMemory: false });

    const made = await helper(withSeed(generator, seed), `${seed}\n`);
    if (isCancelled()) return {};
    const input = made.stdout;
    const trouble = helperTrouble(made, generator, failureOf) || (input.trim() ? null : { reason: 'Printed nothing', output: truncateText(made.stderr).text, diagnostics: [] });
    if (trouble) return { trouble: { part: 'generator', seed, ...trouble } };
    if (input.length >= shorterThan) return {};
    inputs.add(fingerprint(input));

    const judge = () => run(solution, input, { timeoutMs: atMost(limitMs), memoryLimitBytes });
    let [right, result] = await Promise.all([helper(brute, input), judge()]);
    if (isCancelled()) return {};
    const shown = truncateText(input).text;
    const bruteTrouble = helperTrouble(right, brute, failureOf);
    if (bruteTrouble) return { trouble: { part: 'brute', seed, input: shown, ...bruteTrouble } };

    // One slow start among hundreds of runs says more about the computer than about the program.
    if (result.timedOut && until === Infinity) result = await judge();
    if (isCancelled() || (result.timedOut && performance.now() >= until)) return {};
    let failure = failureOf(result, { plan: solution, timeoutMs: limitMs, memoryLimitBytes });
    if (!failure) {
      if (!right.stdout.trim() && result.stdout.trim()) {
        return { trouble: { part: 'brute', seed, input: shown, reason: 'Printed nothing', output: truncateText(right.stderr).text, diagnostics: [] } };
      }
      const { ok, failed, reason } = checker
        ? await checker.check({ input, output: result.stdout, answer: right.stdout })
        : compareOutputs(right.stdout, result.stdout, compareMode, floatEps);
      if (isCancelled() || ok) return {};
      // A checker that breaks says nothing about the solution.
      if (failed) return { trouble: { part: 'checker', seed, input: shown, reason, output: '', diagnostics: [] } };
      failure = { verdict: 'WA', reason, diagnostics: [] };
    }
    const complete = byteLength(input) <= MAX_TEST_BYTES && byteLength(right.stdout) <= MAX_TEST_BYTES;
    return {
      failure: {
        seed,
        ...failure,
        input: complete ? input : shown,
        expected: complete ? right.stdout : truncateText(right.stdout).text,
        actual: truncateText(result.stdout).text,
        stderr: readable(result.stderr),
        size: input.length,
        complete,
      },
    };
  };

  let done = 0;
  let reportedAt = -Infinity;
  for (let seed = firstSeed; done < runs && elapsed() < budgetMs; seed += 1) {
    const { trouble, failure } = await trial(seed);
    if (isCancelled()) return;
    if (trouble) {
      send('stress_error', { stage: 'run', input: '', ...trouble, output: readable(trouble.output) });
      return;
    }
    done += 1;
    if (failure) {
      let best = failure;
      send('stress_found', { ...best, done, searching: true });
      const until = performance.now() + searchMs;
      for (let next = seed + 1; next <= seed + SEARCH_SEEDS && performance.now() < until; next += 1) {
        const { failure: shorter } = await trial(next, { shorterThan: best.size, until });
        if (isCancelled()) return;
        if (shorter) best = shorter;
      }
      send('stress_found', { ...best, done, searching: false });
      return;
    }
    if (elapsed() - reportedAt >= PROGRESS_MS) {
      reportedAt = elapsed();
      send('stress_progress', { done, runs, elapsedMs: reportedAt });
    }
  }
  send('stress_done', { done, elapsedMs: elapsed(), different: inputs.size, nextSeed: firstSeed + done });
}
