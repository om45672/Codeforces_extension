/**
 * Runs the user's C++ and C inside the browser, for everyone without the local runner. It answers the same requests with the
 * same events (native-host/runner.js, routes/stress.js and console.js say which), so the panel hardly notices the difference.
 * background/engine.js opens this page out of sight and passes everything on. Nothing leaves the computer.
 */
import { DEBUG_TIME_FACTOR } from './compile.js';
import { check, compileProgram, failure, isIdle, prepare, runProgram, warmUp } from './programs.js';
import { builtinChecker, readVerdict, truncateText } from './shared/judging.js';
import { runTests, stressTest } from './shared/testing.js';

const CHECKER_LIMIT_MS = 15_000;
/** The compiler takes a lot of memory. It is gone after this long without a request, and back in half a second. */
const IDLE_MS = 2 * 60 * 1000;
const MAX_KEPT_CHARS = 64 * 1024 * 1024;
const CONSOLE = { computingMs: 30_000, idleMs: 30 * 60 * 1000, maxOutput: 1024 * 1024, batchMs: 25 };
const TOOLS = ['cpp', 'c'];

let active = null; // the controller of the run
let session = null; // the console that is waiting for input: { runId, send }
const longOutputs = new Map();

const memoryLimitOf = (request) => Math.max(16, Number(request.memoryLimitMb) || 256) * 1024 * 1024;

function cancel() {
  if (!active) return false;
  active.cancelled = true;
  for (const stop of [...active.stops]) stop();
  return true;
}

// ---- Checkers ----

const checkers = new Map(); // code -> plan, as testlib takes seconds to compile

/** As prepareChecker in native-host/checker.js. */
async function prepareChecker(checker, controller) {
  if (!checker) return null;
  if (checker.kind === 'builtin') return builtinChecker(checker);
  const { language = 'cpp', code = '' } = checker;
  const failed = (error, diagnostics = []) => ({ ok: false, error, diagnostics });
  if (!TOOLS.includes(language)) return failed('A checker in Python needs the local runner. With the built-in compiler, write it in C++.');
  if (!code.trim()) return failed('The checker is empty.');
  let plan = checkers.get(code);
  if (!plan) {
    const build = await compileProgram({ language, code, tool: true, controller });
    if (!build.ok) return failed(build.stderr.replaceAll(build.plan.fileName, 'checker.cpp'), build.diagnostics);
    ({ plan } = build);
    if (checkers.size > 8) checkers.clear();
    checkers.set(code, plan);
  }
  const names = ['input.txt', 'output.txt', 'answer.txt'];
  return {
    ok: true,
    needsAnswer: false,
    async check({ input, output, answer }) {
      const res = await runProgram(plan, '', { timeoutMs: CHECKER_LIMIT_MS, controller, args: names, files: Object.fromEntries([input, output, answer].map((text, i) => [names[i], String(text ?? '')])) });
      if (res.timedOut) return { ok: false, failed: true, reason: `The checker did not finish within ${CHECKER_LIMIT_MS / 1000} seconds, so this says nothing about your program.` };
      const crash = res.trap && failure(res, { plan, timeoutMs: CHECKER_LIMIT_MS });
      return { failed: false, ...readVerdict({ ...res, ...(crash ? { exitCode: 3, stderr: crash.reason } : {}) }, { part: 'checker', language, answer }) };
    },
  };
}

// ---- Runs ----

async function run(request, emit, controller) {
  const { runId, language = 'cpp', code = '', settings = {} } = request;
  const isCancelled = () => controller.cancelled;
  longOutputs.clear();
  emit({ type: 'compile_start', runId, compiler: 'the built-in Clang' });
  const build = await compileProgram({ language, code, settings, memoryLimitBytes: memoryLimitOf(request), controller });
  if (isCancelled()) return;
  const { plan } = build;
  const said = truncateText(build.stderr);
  const compiled = { runId, compiler: plan.compilerLabel, elapsedMs: build.elapsedMs, diagnostics: build.diagnostics };
  if (!build.ok) {
    emit({ type: 'compile_error', ...compiled, output: said.text, truncated: said.truncated });
    return;
  }
  emit({ type: 'compile_done', ...compiled, warnings: said.text });
  if (request.console) {
    await runConsole(plan, { runId, emit, controller });
    return;
  }

  const checker = await prepareChecker(request.checker, controller);
  if (isCancelled()) return;
  if (checker && !checker.ok) {
    const output = truncateText(checker.error);
    emit({ type: 'compile_error', runId, part: 'checker', compiler: '', elapsedMs: 0, output: output.text, truncated: output.truncated, diagnostics: checker.diagnostics });
    return;
  }
  await runTests(request, {
    emit, checker, plan, isCancelled,
    failureOf: failure,
    timeFactor: plan.debug ? DEBUG_TIME_FACTOR : 1,
    run: (input, limits) => runProgram(plan, input, { ...limits, controller }),
    keepOutput(testId, text) {
      const total = [...longOutputs.values()].reduce((sum, t) => sum + t.length, 0);
      if (total + text.length <= MAX_KEPT_CHARS) longOutputs.set(String(testId), text);
    },
  });
}

async function stress(request, emit, controller) {
  const { runId, settings = {} } = request;
  const send = (type, fields = {}) => emit({ type, runId, ...fields });
  send('stress_start');
  const parts = ['solution', 'brute', 'generator'];
  const plans = {};
  for (const part of parts) {
    const { language = 'cpp', code = '' } = request[part] || {};
    const build = await compileProgram({ language, code, settings: part === 'solution' ? settings : { ...settings, debugMode: false }, memoryLimitBytes: part === 'solution' ? memoryLimitOf(request) : undefined, controller });
    if (controller.cancelled) return;
    if (!build.ok) {
      send('stress_error', { part, stage: 'compile', reason: '', output: truncateText(build.stderr).text, diagnostics: build.diagnostics });
      return;
    }
    plans[part] = build.plan;
  }
  const checker = await prepareChecker(request.checker, controller);
  if (controller.cancelled) return;
  if (checker && !checker.ok) {
    send('stress_error', { part: 'checker', stage: 'compile', reason: '', output: truncateText(checker.error).text, diagnostics: checker.diagnostics });
    return;
  }
  send('stress_compiled');
  await stressTest(request, {
    plans, checker, send,
    failureOf: failure,
    timeFactor: plans.solution.debug ? DEBUG_TIME_FACTOR : 1,
    withSeed: (plan, seed) => ({ ...plan, args: [String(seed)] }),
    run: (plan, input, limits) => runProgram(plan, input, { ...limits, controller }),
    isCancelled: () => controller.cancelled,
  });
}

/** As runConsole in native-host/console.js: the user types while the program runs. */
async function runConsole(plan, { runId, emit, controller }) {
  let parts = [];
  let batch = null;
  const flush = () => {
    clearTimeout(batch);
    batch = null;
    if (parts.length) emit({ type: 'console_output', runId, parts });
    parts = [];
  };
  let timer = null;
  let stop = () => {};
  /** Computing and waiting for the user have a limit each. */
  const watch = (isWaiting) => {
    clearTimeout(timer);
    timer = isWaiting
      ? setTimeout(() => stop({ stopped: { verdict: 'TLE', reason: 'Stopped after 30 minutes without any input or output' } }), CONSOLE.idleMs)
      : setTimeout(() => stop({ stopped: { verdict: 'TLE', reason: `Stopped after ${CONSOLE.computingMs / 1000} seconds of computing` } }), CONSOLE.computingMs);
  };
  const res = await runProgram(plan, '', {
    controller,
    maxOutput: CONSOLE.maxOutput,
    live: {
      start(send, end) {
        stop = end;
        session = { runId, send };
        emit({ type: 'console_start', runId });
        watch(false);
      },
      onWaiting: watch,
      onOutput(isError, text) {
        const from = isError ? 'err' : 'out';
        if (parts.at(-1)?.from === from) parts.at(-1).text += text;
        else parts.push({ from, text });
        batch ||= setTimeout(flush, CONSOLE.batchMs);
      },
    },
  });
  clearTimeout(timer);
  session = null;
  flush();
  if (controller.cancelled) return;
  const result = res.stopped || (res.outputLimited ? { verdict: 'OLE', reason: 'Stopped: it printed more than 1 MB' } : failure(res, { plan }));
  emit({ type: 'console_end', runId, verdict: 'RAN', reason: '', diagnostics: [], ...result, elapsedMs: res.stopped ? null : Math.round(res.elapsedMs), memoryBytes: res.memoryBytes });
}

// ---- Requests ----

/** Only one run is active: a new one cancels the one before. */
async function start(handle, body, tabId) {
  cancel();
  const controller = { cancelled: false, stops: new Set() };
  active = controller;
  const emit = (event) => { chrome.runtime.sendMessage({ type: 'cfse:engine-event', tabId, event }).catch(() => {}); };
  try {
    await handle(body, emit, controller);
  } catch (error) {
    if (!controller.cancelled) emit({ type: 'run_error', runId: body.runId, error: error?.message || String(error) });
  } finally {
    if (controller.cancelled) emit({ type: 'run_cancelled', runId: body.runId });
    if (active === controller) active = null;
    stayAwhile();
  }
}

let lintsWaiting = 0;
/** While something is being compiled for a run, that comes first. Of several checks in a row only the last one counts. */
async function lint({ language, code, settings }) {
  const turn = lintsWaiting += 1;
  if (active) return { ok: true, outdated: true };
  await Promise.resolve();
  if (turn !== lintsWaiting) return { ok: true, outdated: true };
  const res = await check({ language, code, settings });
  if (res.outdated) return { ok: true, outdated: true };
  return res.ok ? { ok: true, available: true, diagnostics: res.diagnostics } : { ok: false, available: true, diagnostics: [] };
}

const ROUTES = {
  '/run': (body, query, tabId) => { void start(run, body, tabId); return { ok: true }; },
  '/stress': (body, query, tabId) => { void start(stress, body, tabId); return { ok: true }; },
  '/cancel': () => ({ ok: true, cancelled: cancel() }),
  '/lint': lint,
  '/warm-up': ({ settings }) => { warmUp(settings); return { ok: true }; },
  '/prepare': ({ settings }) => { void prepare(settings); return { ok: true }; },
  '/run/input': ({ runId, text = '', end = false }) => {
    if (session?.runId !== runId) return { ok: false, error: 'The program is not running any more.' };
    session.send({ text: String(text), end: Boolean(end) });
    return { ok: true };
  },
  '/run/output': (body, query) => {
    const output = longOutputs.get(query.get('testId') || '');
    return output === undefined ? { ok: false, error: 'The full output is gone. Run the test again.' } : { ok: true, output };
  },
};

let leaving = null;
function stayAwhile() {
  clearTimeout(leaving);
  leaving = setTimeout(() => (active || !isIdle() ? stayAwhile() : window.close()), IDLE_MS);
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  // Pages of the judges send messages too. Only the background worker names this page as the target.
  if (message?.target !== 'cfse-engine' || sender.tab || sender.id !== chrome.runtime.id) return false;
  stayAwhile();
  const [path, query] = String(message.path).split('?');
  const route = Object.hasOwn(ROUTES, path) ? ROUTES[path] : null;
  if (!route) {
    reply({ ok: false, error: `Not found: ${path}` });
    return false;
  }
  Promise.resolve(route(message.body || {}, new URLSearchParams(query), message.tabId)).then(reply, (error) => reply({ ok: false, error: error?.message || String(error) }));
  return true;
});
stayAwhile();
