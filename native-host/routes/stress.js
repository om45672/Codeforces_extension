import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepareChecker } from '../checker.js';
import { removeFolder } from '../platform.js';
import { compareOutputs, compileProgram, failureOf, keepAwake, runProgram, truncateText } from '../runner.js';
import { DEBUG_TIME_FACTOR } from '../sanitize.js';

/** The generator and the brute force may be slow. Past this they are most likely stuck. */
const HELPER_LIMIT_MS = 10_000;
/** After a failure: how long to look for a shorter input that fails too. */
const SEARCH_SEEDS = 200;
const SEARCH_MS = 3000;
const PROGRESS_MS = 100;
/** A failing input up to this length is sent whole, because it can become a test. */
const MAX_TEST_BYTES = 1_000_000;

const between = (low, value, high) => Math.max(low, Math.min(high, value));
const withSeed = (plan, seed) => ({ ...plan, args: [...plan.args, String(seed)] });

/** The text without the path of `dir` and the folder of the program in it, which can have spaces and both kinds of slashes. */
export const withoutFolder = (text, dir) => text
  .replaceAll(new RegExp(`${dir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\\|\//g, '[\\\\/]')}[\\\\/]\\w+[\\\\/]`, 'gi'), '')
  .replaceAll(/\S*cf-side-editor-stress-[^\\/\s]+[\\/]\w+[\\/]/g, '');

/** What went wrong with the generator or the brute force, as a sentence. */
function helperTrouble(result, plan) {
  const failure = failureOf(result, { plan, timeoutMs: HELPER_LIMIT_MS });
  if (!failure) return null;
  const reason = { TLE: `Took longer than ${HELPER_LIMIT_MS / 1000} seconds`, OLE: 'Printed far too much' }[failure.verdict] || failure.reason;
  return { reason, output: truncateText(result.stderr).text, diagnostics: failure.diagnostics };
}

/**
 * Runs the solution and a brute force on random inputs until they disagree.
 * Takes `{ runId, solution, brute, generator, runs, seconds, firstSeed, searchMs, timeLimitMs, memoryLimitMb, compareMode, floatEps, checker, settings }`,
 * the three programs as `{ language, code }`. The generator gets the seed as its first argument and on stdin. Sends
 *   stress_start
 *   stress_compiled
 *   stress_progress  { done, runs, elapsedMs }
 *   stress_found     { seed, done, verdict, reason, input, expected, actual, stderr, size, complete, searching }: the solution failed;
 *                    sent again with `searching: false` after the search for a shorter input
 *   stress_done      { done, elapsedMs, different, nextSeed }: no difference in the runs or the time given
 *   stress_error     { part, stage: 'compile'|'run', seed, input, reason, output, diagnostics }: a program cannot be used
 *   run_cancelled
 */
export async function runStress(request, emit, controller) {
  const { runId, settings = {}, compareMode = 'tokens', floatEps = 1e-6 } = request;
  const runs = between(1, Math.round(Number(request.runs)) || 500, 100_000);
  const budgetMs = between(1, Number(request.seconds) || 60, 3600) * 1000;
  const searchMs = between(0, Number(request.searchMs ?? SEARCH_MS), SEARCH_MS);
  const firstSeed = Math.max(1, Math.round(Number(request.firstSeed)) || 1);
  const send = (type, fields = {}) => emit({ type, runId, ...fields });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-side-editor-stress-'));
  controller.tmpDir = tmpDir;
  const endHeartbeat = keepAwake(emit, runId);

  /** The checks of the debug mode are for the solution. They would only slow the other two down. */
  const compile = async (part) => {
    const { language = 'cpp', code = '' } = request[part] || {};
    try {
      const build = await compileProgram({ language, code, dir: path.join(tmpDir, part), settings: part === 'solution' ? settings : { ...settings, debugMode: false }, controller });
      return { part, ...build };
    } catch (err) {
      return { part, ok: false, stderr: err.message, diagnostics: [] };
    }
  };

  /** The folder of a run means nothing to the reader of a compiler message. */
  const readable = (text) => truncateText(withoutFolder(String(text || ''), tmpDir)).text;

  try {
    send('stress_start');
    const parts = ['solution', 'brute', 'generator'];
    const builds = await Promise.all(parts.map(compile));
    if (controller.cancelled) return;
    const broken = builds.find((b) => !b.ok);
    if (broken) {
      send('stress_error', { part: broken.part, stage: 'compile', reason: '', output: readable(broken.stderr), diagnostics: broken.diagnostics });
      return;
    }
    const checker = await prepareChecker(request.checker, { dir: path.join(tmpDir, 'judge'), settings, controller });
    if (controller.cancelled) return;
    if (checker && !checker.ok) {
      send('stress_error', { part: 'checker', stage: 'compile', reason: '', output: readable(checker.error), diagnostics: checker.diagnostics || [] });
      return;
    }
    send('stress_compiled');

    const [solution, brute, generator] = builds.map((b) => b.plan);
    const limitMs = between(100, Number(request.timeLimitMs) || 2000, 30_000) * (solution.debug ? DEBUG_TIME_FACTOR : 1);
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
      const helper = (plan, input) => runProgram(plan, input, { timeoutMs: atMost(HELPER_LIMIT_MS), controller, measureMemory: false });

      const made = await helper(withSeed(generator, seed), `${seed}\n`);
      if (controller.cancelled) return {};
      const input = made.stdout;
      const trouble = helperTrouble(made, generator) || (input.trim() ? null : { reason: 'Printed nothing', output: truncateText(made.stderr).text, diagnostics: [] });
      if (trouble) return { trouble: { part: 'generator', seed, ...trouble } };
      if (input.length >= shorterThan) return {};
      inputs.add(crypto.createHash('sha1').update(input).digest('base64'));

      const judge = () => runProgram(solution, input, { timeoutMs: atMost(limitMs), controller });
      let [right, result] = await Promise.all([helper(brute, input), judge()]);
      if (controller.cancelled) return {};
      const shown = truncateText(input).text;
      const bruteTrouble = helperTrouble(right, brute);
      if (bruteTrouble) return { trouble: { part: 'brute', seed, input: shown, ...bruteTrouble } };

      // One slow start among hundreds of runs says more about the computer than about the program.
      if (result.timedOut && until === Infinity) result = await judge();
      if (controller.cancelled || (result.timedOut && performance.now() >= until)) return {};
      let failure = failureOf(result, { plan: solution, timeoutMs: limitMs, memoryLimitBytes });
      if (!failure) {
        if (!right.stdout.trim() && result.stdout.trim()) {
          return { trouble: { part: 'brute', seed, input: shown, reason: 'Printed nothing', output: truncateText(right.stderr).text, diagnostics: [] } };
        }
        const { ok, failed, reason } = checker
          ? await checker.check({ input, output: result.stdout, answer: right.stdout })
          : compareOutputs(right.stdout, result.stdout, compareMode, floatEps);
        if (controller.cancelled || ok) return {};
        // A checker that breaks says nothing about the solution.
        if (failed) return { trouble: { part: 'checker', seed, input: shown, reason, output: '', diagnostics: [] } };
        failure = { verdict: 'WA', reason, diagnostics: [] };
      }
      const complete = Buffer.byteLength(input) <= MAX_TEST_BYTES && Buffer.byteLength(right.stdout) <= MAX_TEST_BYTES;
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
      if (controller.cancelled) return;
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
          if (controller.cancelled) return;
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
  } finally {
    endHeartbeat();
    if (controller.cancelled) send('run_cancelled');
    controller.tmpDir = null;
    await removeFolder(tmpDir);
  }
}

export const stressRoutes = [{ method: 'POST', path: '/stress', stream: true, handle: runStress }];
