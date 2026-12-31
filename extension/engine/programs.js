/**
 * Compiles and runs programs with the two workers. One compiler, and a few programs at a time.
 *
 * A run never waits for what goes on in the background: checking code while it is typed, and preparing for the next run. That
 * is simply stopped. It costs little, as the compiler itself, with everything the browser has optimized in it, stays here.
 */
import { browserFailure, checkArgs, COMPILER, diagnosticsIn, hasMain, headerFor, HEADERS, programArgs, readable, SOURCE, USUAL_CODE } from './compile.js';
import { hasHeader } from './headers.js';
import { MAX_OUTPUT_BYTES } from './shared/judging.js';
import { fetchUnpacked, forgetUnpacked } from './unpack.js';

/** A second is usual. On a computer that is busy with other things it can take ten times as long. */
const COMPILE_LIMIT_MS = 60_000;
/** The clock starts in the worker and the news of it takes a moment. */
const CLOCK_SLACK_MS = 150;
/** Each program has memory of its own, which the browser only takes back now and then. */
const RUNS_PER_WORKER = 25;
/** Compiled programs to keep, for running the same code again. */
const MOST_BUILT = 12;
/** Workers without work are closed after this time, which gives back most of the memory. A new one starts in a moment. */
const REST_MS = 30_000;
/** Compiling a header ahead waits until the program has run. */
const MAKE_AFTER_MS = 2000;
/** A header that disappears from the browser again and again, or that Clang refuses each time, is not worth more. */
const MOST_MADE = 5;
/** Beyond the limit a program gets some more memory, so that its use can be told instead of only its crash. */
const memoryFor = (limitBytes) => limitBytes * 1.25 + 32 * 1024 * 1024 + 256 * 1024 * 1024;

const worker = (file) => new Worker(new URL(file, import.meta.url), { type: 'module' });

// ---- Compiling ----

let modules = null; // a promise of the compiler itself
let compiler = null; // the worker
const waiting = new Map(); // id -> { resolve, isBackground }
let lastId = 0;

const compileModules = () => Promise.all(['llvm.core.wasm', 'llvm.core2.wasm', 'llvm.core3.wasm', 'llvm.core4.wasm'].map(async (name) => [name, await WebAssembly.compileStreaming(
    name === 'llvm.core.wasm' ? fetchUnpacked(name, fetch) : fetch(new URL(`./llvm/${name}`, import.meta.url)),
  )])).then(Object.fromEntries);

function loadModules() {
  // What was unpacked can be damaged on the disk. Then it is unpacked again, once
  modules ??= compileModules().catch(async () => {
    await forgetUnpacked();
    return compileModules();
  });
  modules.catch(() => { modules = null; });
  return modules;
}

function stopCompiler(why) {
  compiler?.terminate();
  compiler = null;
  for (const { resolve } of waiting.values()) resolve({ ok: false, broken: true, said: why });
  waiting.clear();
}

function stopBackground() {
  if (waiting.size && [...waiting.values()].every((job) => job.isBackground)) stopCompiler('Stopped');
}

function startCompiler() {
  const started = compiler = worker('./compileWorker.js');
  const failed = (error) => { if (compiler === started) stopCompiler(`The built-in compiler could not start: ${error?.message || 'unknown reason'}`); };
  started.onmessage = ({ data }) => {
    waiting.get(data.id)?.resolve(data);
    waiting.delete(data.id);
    // Each compilation leaves more than 100 MB behind, which the browser would only take back after some more of them
    if (!waiting.size) {
      stopCompiler('');
      startCompiler();
    }
    restLater();
  };
  started.onerror = failed;
  loadModules().then((loaded) => started.postMessage({ modules: loaded }), failed);
}

function ask(message, { isBackground = false } = {}) {
  if (!isBackground) stopBackground();
  if (!compiler) startCompiler();
  const id = lastId += 1;
  let timer;
  return new Promise((resolve) => {
    waiting.set(id, { resolve, isBackground });
    timer = setTimeout(() => stopCompiler(`Compiling was stopped after ${COMPILE_LIMIT_MS / 1000} seconds. Either this computer is very busy at the moment, or the code takes very long to compile.`), COMPILE_LIMIT_MS);
    compiler.postMessage({ id, ...message });
  }).finally(() => clearTimeout(timer));
}

const jobFor = (request) => ({
  args: programArgs(request),
  files: { [SOURCE[request.language]]: request.code },
  memoryBytes: memoryFor(request.memoryLimitBytes),
  header: headerFor(request),
});

const built = new Map(); // what was asked for -> what the compiler answered, the latest at the end

async function build(job) {
  const key = JSON.stringify([job.args, job.files, job.memoryBytes]);
  const res = built.get(key) || await ask(job);
  built.delete(key);
  if (!res.broken) built.set(key, res);
  if (built.size > MOST_BUILT) built.delete(built.keys().next().value);
  if (res.lacksHeader) makeLater(job.header);
  return res;
}

const wanted = new Map(); // key -> header, what still has to be made
const made = new Map(); // key -> how often. One that is gone again is made again, but not for ever
let making = null;

function makeLater(...headers) {
  for (const header of headers) if ((made.get(header.key) || 0) < MOST_MADE) wanted.set(header.key, header);
  clearTimeout(making);
  if (wanted.size) making = setTimeout(makeWanted, MAKE_AFTER_MS);
}

/** A run that comes in between stops it. The rest is made after that. */
async function makeWanted() {
  for (const [key, header] of wanted) {
    if (waiting.size || running) return makeLater();
    if (!await hasHeader(key)) {
      const res = await ask({ make: header }, { isBackground: true });
      if (res.said === 'Stopped') return makeLater();
      made.set(key, res.ok ? (made.get(key) || 0) + 1 : MOST_MADE);
    }
    wanted.delete(key);
  }
}

/**
 * After an installation or an update: unpacks the compiler and makes the headers of most solutions, so that the first run does
 * not have to.
 */
export function prepare(settings = {}) {
  for (const name of ['std', 'iostream']) {
    const header = headerFor({ language: 'cpp', code: `#include ${HEADERS[name]}\n`, settings });
    wanted.set(header.key, header);
  }
  return makeWanted();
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
  keepWorkerReady();
  const res = await build(jobFor({ language, code: String(code), settings, tool, memoryLimitBytes }));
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

/** Mistakes in a code, without making a program of it. `outdated`: a run came in between, which finds the same ones. */
export async function check({ language, code, settings }) {
  const res = await ask({ args: checkArgs({ language, settings }), files: { [SOURCE[language]]: String(code) }, memoryBytes: 0, header: headerFor({ language, code: String(code), settings }) }, { isBackground: true });
  return res.broken ? { ok: false, outdated: res.said === 'Stopped' } : { ok: true, diagnostics: diagnosticsIn(res.said, language) };
}

let warmFor = '';

/**
 * Does now what the next run would have to wait for: it loads the compiler, and has it compile something, because code of the
 * browser is slow the first time. Asking again costs nothing. `settings` are those of the run.
 */
export function warmUp(settings = {}) {
  keepWorkerReady();
  const job = jobFor({ language: 'cpp', code: USUAL_CODE, settings, memoryLimitBytes: 0 });
  if (warmFor === job.header.key || waiting.size) return;
  warmFor = job.header.key;
  void ask(job, { isBackground: true }).then((res) => { if (res.lacksHeader) makeLater(job.header); });
}

let resting = null;

function restLater() {
  clearTimeout(resting);
  resting = setTimeout(() => {
    if (waiting.size) return;
    stopCompiler('');
    for (const { worker: unused } of idle.splice(0)) unused.terminate();
  }, REST_MS);
}

// ---- Running ----

const idle = [];
let running = 0; // programs, whose time is measured

function takeWorker() {
  return idle.pop() || { worker: worker('./runWorker.js'), runs: 0 };
}

/** Starts one that will be needed in a moment. */
function keepWorkerReady() {
  if (!idle.length) idle.push(takeWorker());
  restLater();
}

/**
 * Runs a program. `live` is for the console: `{ onOutput(isError, text), onWaiting(isWaiting), start(send) }`, and then there is no
 * time limit here. Resolves to what runTests in shared/testing.js wants.
 */
export function runProgram(plan, input, { timeoutMs, controller, files = {}, args = plan.args, live = null, maxOutput = MAX_OUTPUT_BYTES }) {
  return new Promise((resolve) => {
    const from = takeWorker();
    let timer = null;
    let isDone = false;
    running += 1;
    stopBackground();
    const done = (result, reusable = false) => {
      if (isDone) return;
      isDone = true;
      clearTimeout(timer);
      running -= 1;
      if (wanted.size) makeLater(); // from now on
      controller?.stops.delete(cancel);
      from.runs += 1;
      if (reusable && from.runs < RUNS_PER_WORKER) idle.push(from);
      else from.worker.terminate();
      restLater();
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
