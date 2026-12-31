/** Compiles and runs programs with the two workers. One compiler, and a few programs at a time. */
import { browserFailure, checkArgs, COMPILER, diagnosticsIn, hasMain, programArgs, readable, SOURCE } from './compile.js';
import { MAX_OUTPUT_BYTES } from './shared/judging.js';

/** Seconds are usual. On a computer that is busy with other things it can take ten times as long. */
const COMPILE_LIMIT_MS = 60_000;
/** The clock starts in the worker and the news of it takes a moment. */
const CLOCK_SLACK_MS = 150;
/** Each program has memory of its own, which the browser only takes back now and then. */
const RUNS_PER_WORKER = 25;
/** Beyond the limit a program gets some more memory, so that its use can be told instead of only its crash. */
const memoryFor = (limitBytes) => limitBytes * 1.25 + 32 * 1024 * 1024 + 256 * 1024 * 1024;

const worker = (file) => new Worker(new URL(file, import.meta.url), { type: 'module' });

// ---- Compiling ----

let compiler = null;
const waiting = new Map(); // id -> resolve
let lastId = 0;

function stopCompiler(why) {
  compiler?.terminate();
  compiler = null;
  for (const resolve of waiting.values()) resolve({ ok: false, broken: true, said: why });
  waiting.clear();
}

function ask(message) {
  if (!compiler) {
    compiler = worker('./compileWorker.js');
    compiler.onmessage = ({ data }) => {
      waiting.get(data.id)?.(data);
      waiting.delete(data.id);
    };
    compiler.onerror = (e) => stopCompiler(`The built-in compiler could not start: ${e.message || 'unknown reason'}`);
  }
  const id = lastId += 1;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    compiler.postMessage({ id, ...message });
  });
}

/**
 * Returns `{ ok, plan, stderr, diagnostics, elapsedMs }` like the runner's compileProgram. `plan` is for runProgram.
 * `controller` is `{ cancelled, stops }`; what is in `stops` is called when the run is cancelled.
 */
export async function compileProgram({ language, code, settings = {}, tool = false, memoryLimitBytes = 1024 ** 3, controller }) {
  const plan = { language, fileName: SOURCE[language], debug: Boolean(settings.debugMode) && !tool, compilerLabel: COMPILER, args: [], module: null };
  if (!SOURCE[language]) return { ok: false, plan, stderr: 'The built-in compiler knows C++ and C. Other languages need the local runner.', diagnostics: [], elapsedMs: 0 };
  if (!hasMain(code)) return { ok: false, plan, stderr: 'There is no main() in this code.', diagnostics: [], elapsedMs: 0 };
  const since = performance.now();
  const stop = () => stopCompiler('Stopped');
  controller?.stops.add(stop);
  const timer = setTimeout(() => stopCompiler(`Compiling was stopped after ${COMPILE_LIMIT_MS / 1000} seconds. Either this computer is very busy at the moment, or the code takes very long to compile.`), COMPILE_LIMIT_MS);
  const res = await ask({ args: programArgs({ language, settings, tool }), files: { [plan.fileName]: String(code) }, memoryBytes: memoryFor(memoryLimitBytes) });
  clearTimeout(timer);
  controller?.stops.delete(stop);
  const stderr = readable(res.said);
  return {
    ok: res.ok && Boolean(res.module),
    plan: { ...plan, module: res.module },
    stderr: stderr || (res.ok ? '' : 'Compilation failed.'),
    diagnostics: diagnosticsIn(stderr, language),
    elapsedMs: Math.round(performance.now() - since),
  };
}

/** Mistakes in a code, without making a program of it. */
export async function check({ language, code, settings }) {
  const res = await ask({ args: checkArgs({ language, settings }), files: { [SOURCE[language]]: String(code) }, memoryBytes: 0 });
  return res.broken ? { ok: false } : { ok: true, diagnostics: diagnosticsIn(res.said, language) };
}

// ---- Running ----

const idle = [];

function takeWorker() {
  return idle.pop() || { worker: worker('./runWorker.js'), runs: 0 };
}

/** Starts one that will be needed in a moment. */
export function warmUp() {
  if (!idle.length) idle.push(takeWorker());
}

/**
 * Runs a program. `live` is for the console: `{ onOutput(isError, text), onWaiting(isWaiting), start(send) }`, and then there is no
 * time limit here. Resolves to what runTests in shared/testing.js wants.
 */
export function runProgram(plan, input, { timeoutMs, controller, files = {}, args = plan.args, live = null, maxOutput = MAX_OUTPUT_BYTES }) {
  return new Promise((resolve) => {
    const from = takeWorker();
    let timer = null;
    const done = (result, reusable = false) => {
      clearTimeout(timer);
      controller?.stops.delete(cancel);
      from.runs += 1;
      if (reusable && from.runs < RUNS_PER_WORKER) idle.push(from);
      else from.worker.terminate();
      resolve({ stdout: '', stderr: '', exitCode: null, signal: null, trap: '', elapsedMs: 0, memoryBytes: null, timedOut: false, outputLimited: false, ...result });
    };
    const cancel = (why = {}) => done({ cancelled: true, ...why });
    controller?.stops.add(cancel);
    from.worker.onerror = (e) => done({ trap: e.message || 'the program could not be started' });
    from.worker.onmessage = ({ data }) => {
      if (data.type === 'start') {
        if (live) live.start((message) => from.worker.postMessage(message), cancel);
        else timer = setTimeout(() => done({ timedOut: true, elapsedMs: timeoutMs }), timeoutMs + CLOCK_SLACK_MS);
      } else if (data.type === 'output') live.onOutput(data.isError, data.text);
      else if (data.type === 'waiting' || data.type === 'going') live.onWaiting(data.type === 'waiting');
      else if (data.type === 'end') {
        const { result } = data;
        const late = !live && result.elapsedMs > timeoutMs;
        // After a crash something of it may still be there
        done(late ? { ...result, timedOut: true, elapsedMs: timeoutMs } : result, result.exitCode !== null);
      }
    };
    from.worker.postMessage({ module: plan.module, args, files, input: input ?? '', live: Boolean(live), maxOutput });
  });
}

export const failure = browserFailure;
export const isIdle = () => waiting.size === 0;
