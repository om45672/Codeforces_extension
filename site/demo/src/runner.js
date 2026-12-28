/**
 * Plays back what the real local runner said about the programs of this demo (see record.mjs). It never makes a verdict
 * up: code or tests that were not recorded get an error that says so.
 */
const { codes, tests, runs, stress, console: talks, lint, toolchains, timeLimitMs, files } = RECORDINGS;

const NEEDS_INSTALL = 'This is a demo without a compiler.';
const NOT_THIS_CODE = `${NEEDS_INSTALL} It has recordings of real runs for its own example only, and your code is not one of them, so there is no result to show. Install CF Side Editor to run your own code.`;
const NOT_THESE_TESTS = `${NEEDS_INSTALL} It has recordings of real runs for the samples of this problem only, not for a test of your own. "Reset to samples" brings them back, or install CF Side Editor to run any test.`;
const NOT_THIS_WAY = `${NEEDS_INSTALL} Its recordings were made with the settings the extension starts with, and one of them is different now, so there is no result to show.`;
const NOT_THESE_INPUTS = `${NEEDS_INSTALL} It has one recorded stress test for this code, and it has already played. The real one would go on with new inputs now.`;
const NOT_THESE_PROGRAMS = `${NEEDS_INSTALL} It has recordings of stress tests for its own example, with this brute force and this generator only. Install CF Side Editor to use your own.`;
const NOT_THIS_ANSWER = 'This is a demo without a compiler. It has recordings of every conversation in which the porter answers up, down or here, but not of this one.';

const essence = (code) => String(code).replace(/[ \t]+$/gm, '').trimEnd();
const names = new Map(Object.entries(codes).map(([name, code]) => [essence(code), name]));

/** The name of a recorded program, or undefined. Spaces at the end of a line change nothing. */
export const nameOf = (code) => names.get(essence(code));
export const codeOf = (name) => codes[name];
export const recordedTests = tests;

const COMPARED = { cppStd: ['', 'c++23'], cppCompiler: ['', toolchains.cpp.default], compileFlags: [''], defineLocal: [true] };
const isUsual = (settings = {}) => Object.entries(COMPARED).every(([key, values]) => settings[key] === undefined || values.includes(settings[key]));
const between = (low, value, high) => Math.max(low, Math.min(high, value));

export function createRunner(send) {
  let current = null; // { runId, stop, said? }
  /** Scenes that only get to where they begin do not make anybody wait. */
  const runner = { hurry: false };

  function begin(runId) {
    cancel();
    const own = { runId, stopped: false, timers: new Set() };
    current = own;
    own.emit = (event) => { if (!own.stopped) send({ runId, ...event }); };
    own.wait = (ms) => new Promise((resolve) => { own.timers.add(setTimeout(() => { if (!own.stopped) resolve(); }, runner.hurry ? ms / 6 : ms)); });
    own.end = () => { if (current === own) current = null; };
    return own;
  }

  function cancel() {
    if (!current) return false;
    const own = current;
    current = null;
    own.emit({ type: 'run_cancelled' });
    own.stopped = true;
    own.timers.forEach(clearTimeout);
    return true;
  }

  async function refuse(own, error) {
    await own.wait(350);
    own.emit({ type: 'run_error', error });
    own.end();
  }

  // Compiling takes a second or more. Here nobody has to sit through all of it.
  async function compile(own, events) {
    const [, start] = events.find(([, e]) => e.type === 'compile_start');
    const [, done] = events.find(([, e]) => e.type !== 'compile_start');
    own.emit(start);
    await own.wait(between(400, done.elapsedMs * 0.5, 800));
    own.emit(done);
  }

  async function run(request) {
    const own = begin(request.runId);
    const name = request.language === 'cpp' ? nameOf(request.code) : undefined;
    if (request.console) {
      if (name !== 'lift') return refuse(own, NOT_THIS_CODE);
      if (!isUsual(request.settings) || request.settings?.debugMode) return refuse(own, NOT_THIS_WAY);
      await compile(own, talks.compile);
      Object.assign(own, { said: [], rest: '' });
      own.emit({ type: 'console_start' });
      await own.wait(60);
      return answer(own);
    }
    const recorded = runs[`${name}${request.settings?.debugMode ? ':debug' : ''}`];
    if (!recorded) return refuse(own, NOT_THIS_CODE);
    if (!isUsual(request.settings) || request.checker || (request.compareMode || 'tokens') !== 'tokens' || request.timeLimitMs !== timeLimitMs) return refuse(own, NOT_THIS_WAY);
    const results = request.tests.map((t) => recorded.results[tests.findIndex((known) => known.input === t.input && known.expected === t.expected)]);
    if (results.includes(undefined)) return refuse(own, NOT_THESE_TESTS);

    await compile(own, recorded.compile);
    for (const [index, result] of results.entries()) {
      const testId = request.tests[index].id;
      await own.wait(120);
      own.emit({ type: 'test_start', index, testId });
      await own.wait(Math.max(260, result.elapsedMs));
      own.emit({ ...result, index, testId });
    }
    // The sums the runner makes at the end, over the tests of this run.
    const bad = results.find((r) => r.verdict !== 'AC' && r.verdict !== 'RAN');
    own.emit({
      type: 'run_complete',
      overallVerdict: bad?.verdict || 'AC',
      passedCount: results.filter((r) => ['AC', 'RAN'].includes(r.verdict)).length,
      totalCount: results.length,
      maxTimeMs: Math.max(0, ...results.map((r) => r.elapsedMs)),
      maxMemoryBytes: Math.max(0, ...results.map((r) => r.memoryBytes || 0)) || null,
    });
    return own.end();
  }

  // ---- The console ----

  /** What the program printed after the answers so far, and its end if that came. */
  function answer(own) {
    const [text, waits, elapsedMs, memoryBytes, verdict] = talks.lift[own.said.join(' ')];
    if (text) own.emit({ type: 'console_output', parts: [{ from: 'out', text }] });
    if (!waits) end(own, { verdict, elapsedMs, memoryBytes });
    return !waits;
  }

  function end(own, { verdict, elapsedMs, memoryBytes }) {
    own.emit({ type: 'console_end', verdict, reason: '', diagnostics: [], elapsedMs, memoryBytes });
    own.end();
  }

  async function input({ runId, text = '', end: closes = false }) {
    const own = current;
    if (!own?.said || own.runId !== runId) return { ok: false, error: 'The program is not running any more.' };
    own.rest += text;
    const words = own.rest.split(/\s+/);
    own.rest = closes ? '' : words.pop();
    // The program has the input at once. What it prints takes a moment to come back.
    own.queue = (own.queue || Promise.resolve()).then(async () => {
      for (const word of words.filter(Boolean)) {
        await own.wait(70);
        own.said.push(word);
        if (!talks.lift[own.said.join(' ')]) {
          own.emit({ type: 'run_error', error: NOT_THIS_ANSWER });
          own.end();
          return;
        }
        if (answer(own)) return;
      }
      if (!closes) return;
      await own.wait(70);
      const [, , elapsedMs, memoryBytes, verdict] = talks.lift[own.said.join(' ')];
      end(own, { verdict, elapsedMs, memoryBytes });
    });
    return { ok: true };
  }

  // ---- Stress tests ----

  async function stressTest(request) {
    const own = begin(request.runId);
    const isOurs = ['brute', 'generator'].every((part) => request[part].language === 'cpp' && nameOf(request[part].code) === part);
    const events = request.solution.language === 'cpp' && stress[nameOf(request.solution.code)];
    if (!events || !isOurs) return refuse(own, NOT_THESE_PROGRAMS);
    const last = events.at(-1)[1];
    const reaches = last.type === 'stress_done' ? request.runs === 500 && request.seconds === 60 : request.runs >= last.done;
    if (request.firstSeed !== 1) return refuse(own, NOT_THESE_INPUTS);
    if (!reaches || !isUsual(request.settings) || request.settings?.debugMode || request.checker || request.compareMode !== 'tokens') return refuse(own, NOT_THIS_WAY);
    const total = last.type === 'stress_done' ? 5000 : 2200;
    const compiledAt = events.find(([, e]) => e.type === 'stress_compiled')[0];
    const foundAt = (events.find(([, e]) => e.type === 'stress_found') || events.at(-1))[0];
    let before = 0;
    for (const [at, event] of events) {
      // Real times, only faster: compiling 0.9 seconds, the tests a few, the search for a shorter input 1.6.
      const shown = at <= compiledAt ? (at / compiledAt) * 900 : at <= foundAt ? 900 + ((at - compiledAt) / (foundAt - compiledAt)) * total : 900 + total + 1600;
      await own.wait(shown - before);
      before = shown;
      own.emit(event);
    }
    return own.end();
  }

  // ---- Everything else the panel asks the runner ----

  const headers = new Map(Object.entries(files));
  const size = (text) => new TextEncoder().encode(text).length;
  const cannot = (what) => ({ ok: false, error: `${what} works once the extension and its local runner are installed.` });

  return Object.assign(runner, {
    cancel,
    ping: () => ({ type: 'pong', ok: true, version: 'demo', mode: 'daemon', platform: 'darwin-arm64', nodeVersion: '', toolchains }),
    run: (request) => { void run(request); return { ok: true, id: request.runId }; },
    lint: ({ code, language }) => {
      const diagnostics = language === 'cpp' && lint[nameOf(code)];
      return diagnostics ? { ok: true, diagnostics } : { ok: false, error: NOT_THIS_CODE };
    },
    headers: {
      list: () => ({ ok: true, dir: toolchains.headersDir, headers: [...headers].map(([name, text]) => ({ name, size: size(text), updatedAt: 0 })).sort((a, b) => a.name.localeCompare(b.name)) }),
      read: ({ name }) => ({ ok: true, exists: headers.has(name), name, content: headers.get(name) || '' }),
      save: ({ name, content }) => { headers.set(name, content); return { ok: true, name, size: size(content) }; },
      delete: ({ name }) => { headers.delete(name); return { ok: true, name, deleted: true }; },
    },
    daemon(path, body, { stream = false } = {}) {
      if (path === '/stress' && stream) {
        void stressTest(body);
        return { ok: true };
      }
      if (path === '/run/input') return input(body);
      if (path === '/bundle/headers') return { ok: true, files: Object.fromEntries(body.names.map((name) => [name, headers.get(name) ?? null])) };
      if (path.startsWith('/vscode')) return cannot('Working on a file in VS Code');
      if (path.startsWith('/github')) return cannot('Keeping solutions on GitHub');
      return cannot('This');
    },
  });
}
