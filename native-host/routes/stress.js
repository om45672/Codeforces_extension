import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepareChecker } from '../checker.js';
import { removeFolder } from '../platform.js';
import { compileProgram, failureOf, keepAwake, runProgram, truncateText } from '../runner.js';
import { DEBUG_TIME_FACTOR } from '../sanitize.js';
import { stressTest } from '../shared/testing.js';

const withSeed = (plan, seed) => ({ ...plan, args: [...plan.args, String(seed)] });

/** The text without the path of `dir` and the folder of the program in it, which can have spaces and both kinds of slashes. */
export const withoutFolder = (text, dir) => text
  .replaceAll(new RegExp(`${dir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\\|\//g, '[\\\\/]')}[\\\\/]\\w+[\\\\/]`, 'gi'), '')
  .replaceAll(/\S*cf-side-editor-stress-[^\\/\s]+[\\/]\w+[\\/]/g, '');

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
  const { runId, settings = {} } = request;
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

    const plans = Object.fromEntries(builds.map(({ part, plan }) => [part, plan]));
    await stressTest(request, {
      plans, withSeed, checker, failureOf, send, readable,
      timeFactor: plans.solution.debug ? DEBUG_TIME_FACTOR : 1,
      run: (plan, input, limits) => runProgram(plan, input, { ...limits, controller }),
      isCancelled: () => controller.cancelled,
    });
  } finally {
    endHeartbeat();
    if (controller.cancelled) send('run_cancelled');
    controller.tmpDir = null;
    await removeFolder(tmpDir);
  }
}

export const stressRoutes = [{ method: 'POST', path: '/stress', stream: true, handle: runStress }];
