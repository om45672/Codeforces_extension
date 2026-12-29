import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepareChecker } from './checker.js';
import { runConsole } from './console.js';
import { endedByTimeLimit, measureHelper, withLimits } from './measure.js';
import { COMPUTER, EXE, IS_LINUX, IS_MAC, IS_WINDOWS, OWN_GROUP, UTF8_ENV, crashReason, expandHome, killTree, pathWith, removeFolder, startProgram, whyRefused } from './platform.js';
import { DEBUG_TIME_FACTOR, debugEnv, debugFlags, explainReport } from './sanitize.js';
import { brokenHeaderFlags, findToolchains, installHint, stackFlags, standardFor } from './toolchains.js';

const MAX_PREVIEW_BYTES = 48 * 1024;
const MAX_OUTPUT_BYTES = 32 * 1024 * 1024; // 32 MB safety cap to stop runaway prints
/**
 * How much longer than its limit a program may take by the clock. macOS checks a new program when it first starts
 * and holds a crashed one while it writes a report, and neither is the program's fault. Endless loops do not get
 * this far: they are stopped by the processor time they use.
 */
const CLOCK_SLACK_MS = 5000;
/** Judges give the stack as much room as the memory limit. Systems give 8 MB or less, too little for deep recursion. */
const STACK_BYTES = 256 * 1024 * 1024;
/** Seconds are usual. On a computer that is busy with other things it can take ten times as long. */
const COMPILE_LIMIT_MS = 60_000;
/** Chrome stops the extension's background worker after 30 seconds without any event, and the run with it. */
const HEARTBEAT_MS = 15_000;
const MAX_KEPT_OUTPUT_BYTES = 64 * 1024 * 1024;
export const DATA_DIR = process.env.CFSE_DATA_DIR || path.join(os.homedir(), '.cf-side-editor');
const DEFAULT_SOLUTIONS_DIR = path.join(DATA_DIR, 'solutions');
export const HEADERS_DIR = path.join(DATA_DIR, 'headers');
const TEMPLATES_FILE = path.join(DATA_DIR, 'templates.json');
const SNIPPETS_FILE = path.join(DATA_DIR, 'snippets.json');

let cachedToolchains = null;

export function detectToolchains(forceRefresh = false) {
  if (!cachedToolchains || forceRefresh) {
    cachedToolchains = {
      ...findToolchains(),
      hasUsrBinTime: fs.existsSync('/usr/bin/time'),
      dataDir: DATA_DIR,
      headersDir: HEADERS_DIR,
      defaultSolutionsDir: DEFAULT_SOLUTIONS_DIR,
    };
  }
  return cachedToolchains;
}

/** The program that measures others, on systems where it is needed and can be made. */
export const helperHere = () => measureHelper(detectToolchains(false), path.join(DATA_DIR, 'bin'));

/** Stack for a program. The checks of the debug mode need more of it. */
export const stackBytesOf = (plan) => STACK_BYTES * (plan.debug ? 2 : 1);

export function truncateText(text, maxBytes = MAX_PREVIEW_BYTES) {
  if (typeof text !== 'string') return { text: '', truncated: false };
  const buf = Buffer.from(text, 'utf8');
  if (buf.length <= maxBytes) return { text, truncated: false };
  // Avoid cutting in the middle of a multi-byte UTF-8 character
  let end = maxBytes;
  while (end > 0 && (buf[end] & 0b11000000) === 0b10000000) end--;
  return {
    text: buf.subarray(0, end).toString('utf8') + `\n… [truncated, ${buf.length} bytes total]`,
    truncated: true,
  };
}

export function normalizeNewlines(s) {
  return String(s ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function tokenize(s) {
  return normalizeNewlines(s).trim().split(/\s+/).filter(Boolean);
}

function splitTrimmedLines(s) {
  const lines = normalizeNewlines(s).split('\n').map((l) => l.trimEnd());
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

function isFloatToken(tok) {
  return /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(tok);
}

export function compareOutputs(expectedRaw, actualRaw, mode = 'tokens', floatEps = 1e-6) {
  const expected = normalizeNewlines(expectedRaw);
  const actual = normalizeNewlines(actualRaw);

  if (mode === 'exact') {
    const ok = expected === actual;
    return { ok, reason: ok ? '' : 'Exact output mismatch' };
  }

  if (mode === 'lines') {
    const expLines = splitTrimmedLines(expected);
    const actLines = splitTrimmedLines(actual);
    const len = Math.max(expLines.length, actLines.length);
    for (let i = 0; i < len; i++) {
      if (expLines[i] !== actLines[i]) {
        return {
          ok: false,
          reason: `Line ${i + 1} differs`,
          diffIndex: i,
        };
      }
    }
    return { ok: true, reason: '' };
  }

  if (mode === 'float') {
    const expTok = tokenize(expected);
    const actTok = tokenize(actual);
    if (expTok.length !== actTok.length) {
      return {
        ok: false,
        reason: `Token count mismatch: expected ${expTok.length}, got ${actTok.length}`,
      };
    }
    const eps = Number.isFinite(Number(floatEps)) && Number(floatEps) > 0 ? Number(floatEps) : 1e-6;
    for (let i = 0; i < expTok.length; i++) {
      const e = expTok[i];
      const a = actTok[i];
      if (e === a) continue;
      if (isFloatToken(e) && isFloatToken(a)) {
        const ef = Number(e);
        const af = Number(a);
        const absDiff = Math.abs(ef - af);
        const relDiff = absDiff / Math.max(1, Math.abs(ef));
        if (Number.isFinite(af) && (absDiff <= eps || relDiff <= eps)) continue;
        return {
          ok: false,
          reason: `Token ${i + 1}: expected ${e}, got ${a} (diff ${absDiff.toExponential(2)})`,
        };
      }
      return {
        ok: false,
        reason: `Token ${i + 1}: expected "${e}", got "${a}"`,
      };
    }
    return { ok: true, reason: '' };
  }

  // Default: 'tokens' (standard Codeforces whitespace-insensitive checker)
  const expTok = tokenize(expected);
  const actTok = tokenize(actual);
  if (expTok.length !== actTok.length) {
    return {
      ok: false,
      reason: `Token count mismatch: expected ${expTok.length}, got ${actTok.length}`,
    };
  }
  for (let i = 0; i < expTok.length; i++) {
    if (expTok[i] !== actTok[i]) {
      return {
        ok: false,
        reason: `Token ${i + 1}: expected "${expTok[i].slice(0, 40)}", got "${actTok[i].slice(0, 40)}"`,
      };
    }
  }
  return { ok: true, reason: '' };
}

export function parseDiagnostics(stderrText, language, sourceFileName) {
  const diags = [];
  const text = String(stderrText || '');
  // Compilers on Windows write C:\folder\solution.cpp:3:5, and some mix both kinds of slashes.
  const nameOf = (file) => file.split(/[\\/]/).pop();
  const baseName = nameOf(sourceFileName || '');

  if (language === 'cpp' || language === 'c') {
    const regex = /^(.+?):(\d+):(?:(\d+):)?\s*(fatal error|error|warning|note):\s*(.+)$/gm;
    let m;
    while ((m = regex.exec(text)) !== null) {
      const file = nameOf(m[1]);
      if (baseName && file !== baseName) continue;
      const severity = m[4] === 'note' ? 'info' : m[4] === 'warning' ? 'warning' : 'error';
      diags.push({
        line: Number(m[2]),
        col: m[3] ? Number(m[3]) : 1,
        severity,
        message: m[5].trim(),
      });
      if (diags.length >= 40) break;
    }
  } else if (language === 'python') {
    const regex = /File "[^"]+", line (\d+)/g;
    let lastLine = null;
    let m;
    while ((m = regex.exec(text)) !== null) {
      lastLine = Number(m[1]);
    }
    const lines = text.trim().split('\n');
    const msg = lines[lines.length - 1] || 'Python error';
    if (lastLine) {
      diags.push({ line: lastLine, col: 1, severity: 'error', message: msg });
    }
  } else if (language === 'java') {
    const regex = /^(.+\.java):(\d+):\s*(error|warning):\s*(.+)$/gm;
    let m;
    while ((m = regex.exec(text)) !== null) {
      diags.push({
        line: Number(m[2]),
        col: 1,
        severity: m[3] === 'warning' ? 'warning' : 'error',
        message: m[4].trim(),
      });
      if (diags.length >= 40) break;
    }
  }

  return diags;
}

export function splitFlags(flagStr) {
  if (!flagStr || typeof flagStr !== 'string') return [];
  const out = [];
  const regex = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = regex.exec(flagStr)) !== null) {
    out.push(m[1] ?? m[2] ?? m[3]);
  }
  return out;
}

function parseMaxRssBytes(timeOutput) {
  if (!timeOutput) return null;
  const match = timeOutput.match(/(\d+)\s+maximum resident set size/i);
  if (!match) return null;
  const bytes = Number(match[1]);
  return Number.isFinite(bytes) ? bytes : null;
}

/** Processor time in milliseconds. Unlike the clock it leaves out waiting, as judges do. */
function parseCpuMs(timeOutput) {
  const match = (timeOutput || '').match(/([\d.]+)\s+user\s+([\d.]+)\s+sys/);
  return match ? Math.round((Number(match[1]) + Number(match[2])) * 1000) : null;
}

/** What `/usr/bin/time -l` printed: `{ cpuMs, memoryBytes }`, null for what it does not say. */
export const parseTimeReport = (text) => ({ cpuMs: parseCpuMs(text), memoryBytes: parseMaxRssBytes(text) });

function detectJavaClassName(code) {
  const pubMatch = code.match(/\bpublic\s+class\s+([A-Za-z_][A-Za-z0-9_]*)/);
  if (pubMatch) return pubMatch[1];
  const anyMatch = code.match(/\bclass\s+([A-Za-z_][A-Za-z0-9_]*)/);
  return anyMatch ? anyMatch[1] : 'Main';
}

/** Sends an event now and then until the function it returns is called. Nothing has to be done with the event. */
export function keepAwake(emit, runId, everyMs = HEARTBEAT_MS) {
  const timer = setInterval(() => emit({ type: 'run_alive', runId }), everyMs);
  return () => clearInterval(timer);
}

/** What a run is cancelled through. Several processes can belong to one run. */
export function createController() {
  return { cancelled: false, onCancel: null, hooks: new Set(), tmpDir: null };
}

/** Calls `hook` when the run is cancelled. Returns a function that takes it back. */
export function whenCancelled(controller, hook) {
  controller.hooks ??= new Set();
  controller.hooks.add(hook);
  controller.onCancel = () => { for (const each of [...controller.hooks]) each(); };
  return () => controller.hooks.delete(hook);
}

/**
 * `measureMemory`: hold it to `cpuLimitMs` and find out what it used. `stackBytes` is for programs on Linux,
 * where the size of the stack is up to whoever starts them, and `helper` is what helperHere() gave.
 */
function runSubprocess({ cmd, args, cwd, stdinData, timeoutMs, cpuLimitMs = 0, stackBytes = 0, helper = null, controller, measureMemory, env = {} }) {
  return new Promise((resolve) => {
    const startNs = process.hrtime.bigint();
    let stdoutChunks = [];
    let stdoutBytes = 0;
    let stderrChunks = [];
    let stderrBytes = 0;
    let timedOut = false;
    let outputLimited = false;
    let cancelled = false;
    let settled = false;

    const cpuSeconds = Math.ceil(cpuLimitMs / 1000);
    const byTime = measureMemory && IS_MAC;
    const errFile = byTime
      ? path.join(cwd, `.err_${process.hrtime.bigint()}.txt`)
      : null;

    // On macOS, /usr/bin/time -l writes resource usage to its stderr.
    // Wrapping via sh redirects only the target program's stderr to errFile so
    // program stderr and time metrics never mix.
    const start = byTime
      ? { cmd: '/usr/bin/time', args: ['-l', 'sh', '-c', `${cpuLimitMs ? `ulimit -t ${cpuSeconds}; ` : ''}exec "$@" 2>"$0"`, errFile, cmd, ...args] }
      : !IS_MAC && (measureMemory || stackBytes)
        ? withLimits({ helper, dir: cwd, cmd, args, stackBytes, cpuSeconds: measureMemory ? cpuSeconds : 0 })
        : { cmd, args };

    const notStarted = (message) => ({
      exitCode: -1, signal: null, stdout: '', stderr: message, startError: message, elapsedMs: Number(process.hrtime.bigint() - startNs) / 1e6,
      cpuMs: null, memoryBytes: null, timedOut: false, outputLimited: false, cancelled,
    });

    let child;
    try {
      child = startProgram(start.cmd, start.args, {
        cwd,
        ...OWN_GROUP,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env, ...UTF8_ENV, ...env },
      });
    } catch (err) {
      resolve(notStarted(err.message));
      return;
    }
    const stop = () => {
      killTree(child);
      // Something it started can live on where killTree does not find it. Do not wait until that closes the output.
      if (child.exitCode === null && child.signalCode === null) return;
      child.stdout.destroy();
      child.stderr.destroy();
    };

    const onCancel = () => {
      if (settled) return;
      cancelled = true;
      stop();
    };
    const forgetCancel = whenCancelled(controller, onCancel);

    const timer = timeoutMs > 0
      ? setTimeout(() => {
        if (settled) return;
        timedOut = true;
        stop();
      }, timeoutMs)
      : null;

    if (controller.cancelled) {
      onCancel();
    }

    child.stdout.on('data', (chunk) => {
      if (outputLimited) return;
      stdoutBytes += chunk.length;
      if (stdoutBytes > MAX_OUTPUT_BYTES) {
        outputLimited = true;
        stdoutChunks.push(chunk.subarray(0, Math.max(0, MAX_OUTPUT_BYTES - (stdoutBytes - chunk.length))));
        stop();
        return;
      }
      stdoutChunks.push(chunk);
    });

    child.stderr.on('data', (chunk) => {
      if (stderrBytes > 2 * 1024 * 1024) return;
      stderrBytes += chunk.length;
      stderrChunks.push(chunk);
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      forgetCancel();
      resolve(notStarted(err.message));
    });

    child.on('close', (code, signal) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      forgetCancel();
      const elapsedMs = Number(process.hrtime.bigint() - startNs) / 1e6;
      const rawStderr = Buffer.concat(stderrChunks).toString('utf8');
      let programStderr = rawStderr;
      let memoryBytes = null;
      let cpuMs = null;

      const used = start.report?.();
      const refused = code === 127 && start.report && !used ? whyRefused(rawStderr) : '';
      if (refused) {
        resolve(notStarted(refused));
        return;
      }
      if (byTime) {
        cpuMs = parseCpuMs(rawStderr);
        memoryBytes = parseMaxRssBytes(rawStderr);
        if (errFile && fs.existsSync(errFile)) {
          try {
            const buf = fs.readFileSync(errFile);
            programStderr = buf.subarray(0, 512 * 1024).toString('utf8');
          } catch {
            programStderr = '';
          }
          try { fs.unlinkSync(errFile); } catch { /* ignore */ }
        } else {
          programStderr = '';
        }
      } else if (measureMemory && used) {
        ({ cpuMs, memoryBytes } = used);
      }

      // Programs on Windows write \r\n for every \n.
      const clean = (text) => (IS_WINDOWS ? text.replaceAll('\r\n', '\n') : text);
      resolve({
        exitCode: code,
        signal,
        stdout: clean(Buffer.concat(stdoutChunks).toString('utf8')),
        stderr: clean(programStderr),
        elapsedMs,
        cpuMs,
        memoryBytes,
        timedOut,
        outputLimited,
        cancelled,
      });
    });

    // Write stdin cleanly, swallowing EPIPE if process exits early without reading stdin
    child.stdin.on('error', () => { /* ignore EPIPE */ });
    if (stdinData !== undefined && stdinData !== null) {
      child.stdin.end(String(stdinData));
    } else {
      child.stdin.end();
    }
  });
}

/**
 * The usual flags with the user's own after them. Compilers go by the last of two flags that contradict
 * each other, so -O3 or -std=c++20 typed in the settings wins, and nothing else is lost.
 */
export function compileFlags({ language, settings = {}, compiler, platform = process.platform }) {
  const std = language === 'c' ? settings.cStd || 'c17' : settings.cppStd || 'c++23';
  return [
    `-std=${standardFor(std, language, compiler, platform)}`, '-O2', '-Wall', '-Wextra',
    ...(settings.defineLocal === false ? [] : ['-DLOCAL']),
    ...(settings.debugMode ? debugFlags({ language, compiler }, { platform }) : []),
    ...stackFlags(stackBytesOf({ debug: settings.debugMode }), compiler, platform),
    ...(language === 'cpp' ? brokenHeaderFlags(compiler, platform) : []),
    '-I', HEADERS_DIR,
    ...splitFlags(settings.compileFlags),
  ];
}

/** C has its mathematics in a library of its own, but not with Visual Studio, where asking for it is an error. */
export const mathLibrary = (language, compiler) => (language === 'c' && !/msvc/.test(compiler?.target || '') ? ['-lm'] : []);

/** Compilers on Windows, and what they make, need the DLLs next to the compiler, and not the ones of another in PATH. */
export const compilerEnv = (compiler) => (IS_WINDOWS && compiler ? pathWith(path.dirname(compiler.path)) : {});

/**
 * Compilers start in `dir` and get plain names. Many a GCC for Windows cannot read a path with letters the language of
 * the system does not have, as in the name of a user.
 */
function resolveCompileCommand({ language, fileName, dir, settings, toolchains }) {
  const program = `solution${EXE}`;
  if (language === 'cpp' || language === 'c') {
    const [tools, requested, name] = language === 'cpp' ? [toolchains.cpp, settings.cppCompiler, 'C++'] : [toolchains.c, settings.cCompiler, 'C'];
    const compiler = tools.options.find((o) => o.path === requested) || tools.options.find((o) => o.path === tools.default);
    if (!compiler) throw new Error(`No ${name} compiler found on this ${COMPUTER}.${installHint(`${name} compiler`)}`);
    fs.mkdirSync(HEADERS_DIR, { recursive: true });
    return {
      cmd: compiler.path,
      args: [...compileFlags({ language, settings, compiler }), fileName, '-o', program, ...mathLibrary(language, compiler)],
      runCmd: path.join(dir, program),
      runArgs: [],
      compileEnv: compilerEnv(compiler),
      env: { ...compilerEnv(compiler), ...(settings.debugMode ? debugEnv({ language, compiler }) : {}) },
      compilerLabel: path.basename(compiler.path, EXE),
    };
  }

  if (language === 'python') {
    const valid = toolchains.python.options.find((o) => o.path === settings.pythonBin);
    const pythonBin = valid?.path || toolchains.python.default;
    if (!pythonBin) throw new Error(`No Python 3 interpreter found on this ${COMPUTER}.${installHint('Python')}`);
    return { cmd: null, args: [], runCmd: pythonBin, runArgs: ['-u', path.join(dir, fileName)], env: {}, compilerLabel: path.basename(pythonBin, EXE) };
  }

  if (language === 'java') {
    if (!toolchains.java.available) throw new Error(`${IS_MAC ? 'Java runtime' : 'Java'} is not installed on this ${COMPUTER}.${installHint('Java')}`);
    return {
      cmd: toolchains.java.javac,
      args: ['-encoding', 'UTF-8', '-d', '.', fileName],
      runCmd: toolchains.java.java,
      runArgs: [`-Xss${STACK_BYTES / (1024 * 1024)}m`, '-cp', '.', path.basename(fileName, '.java')],
      env: {},
      compilerLabel: 'javac',
    };
  }

  throw new Error(`Unsupported language: ${language}`);
}

const tooSlow = (limitMs) => `Compiling was stopped after ${Math.round(limitMs / 1000)} seconds. Either this computer is very busy at the moment, or the code takes very long to compile. This does not mean that there is a mistake in it. Try again, best after closing programs that keep the computer busy.`;

/** What is installed. Looks again when the language is missing, as it may have been installed since. */
function toolchainsWith(language) {
  return detectToolchains(detectToolchains(false)[language]?.available === false);
}

const EXTENSIONS = { cpp: '.cpp', c: '.c', python: '.py', java: '.java' };

/**
 * Writes a program into `dir` and compiles it. Programs of one run need a `dir` each.
 * Returns `{ ok, plan, stderr, diagnostics, elapsedMs, cancelled }`; `plan` is what `runProgram` takes.
 * Throws when the compiler is missing.
 */
export async function compileProgram({ language, code, dir, settings = {}, controller, onStart, limitMs = COMPILE_LIMIT_MS }) {
  fs.mkdirSync(dir, { recursive: true });
  const fileName = language === 'java' ? `${detectJavaClassName(code)}.java` : `solution${EXTENSIONS[language] || '.cpp'}`;
  fs.writeFileSync(path.join(dir, fileName), String(code), 'utf8');
  const command = resolveCompileCommand({ language, fileName, dir, settings, toolchains: toolchainsWith(language) });
  const plan = { language, fileName, dir, cmd: command.runCmd, args: command.runArgs, env: command.env, compilerLabel: command.compilerLabel, debug: Boolean(settings.debugMode) && ['cpp', 'c'].includes(language) };
  void helperHere(); // compiled meanwhile, the first time
  if (!command.cmd) return { ok: true, plan, stderr: '', diagnostics: [], elapsedMs: 0, cancelled: false };

  onStart?.(plan);
  const res = await runSubprocess({ cmd: command.cmd, args: command.args, cwd: dir, env: command.compileEnv, stdinData: '', timeoutMs: limitMs, controller, measureMemory: false });
  const ok = !res.timedOut && !res.cancelled && res.exitCode === 0;
  const stderr = res.timedOut ? tooSlow(limitMs) : ok ? (res.stderr || '').trim() : res.stderr || res.stdout || 'Compilation failed.';
  return {
    ok,
    plan,
    stderr,
    diagnostics: stderr ? parseDiagnostics(stderr, language, fileName) : [],
    elapsedMs: Math.round(res.elapsedMs),
    cancelled: Boolean(controller.cancelled || res.cancelled),
  };
}

/** Runs a compiled program once. Returns `{ stdout, stderr, exitCode, signal, elapsedMs, memoryBytes, timedOut, outputLimited, cancelled }`. */
export async function runProgram(plan, input, { timeoutMs, controller, measureMemory = true }) {
  const helper = await helperHere();
  // Without a processor time to go by, the clock has to do.
  const measured = measureMemory && (IS_MAC ? detectToolchains(false).hasUsrBinTime : helper !== null);
  const res = await runSubprocess({
    cmd: plan.cmd, args: plan.args, env: plan.env, cwd: plan.dir, stdinData: input ?? '', controller, helper, measureMemory: measured,
    stackBytes: IS_LINUX ? stackBytesOf(plan) : 0,
    cpuLimitMs: timeoutMs,
    timeoutMs: timeoutMs + (measured ? CLOCK_SLACK_MS : 0),
  });
  // The system stops it for using up its processor time now and then a few milliseconds early.
  if (res.timedOut || endedByTimeLimit(res, timeoutMs) || (res.cpuMs !== null && res.cpuMs > timeoutMs)) return { ...res, elapsedMs: timeoutMs, timedOut: true };
  return res.cpuMs === null ? res : { ...res, elapsedMs: res.cpuMs };
}

/** An exit code in words. On Windows a crash has one too, and abort() ends with 3. */
export function endOf(exitCode, { language } = {}, platform = process.platform) {
  const aborted = platform === 'win32' && exitCode === 3 && ['cpp', 'c'].includes(language);
  return crashReason(exitCode, platform) || `Exited with code ${exitCode}${aborted ? ', as abort() and a failed assert do' : ''}`;
}

/** Why a run failed before its output matters: `{ verdict, reason, diagnostics }`, or null when it ended well. */
export function failureOf(res, { plan, timeoutMs, memoryLimitBytes = Infinity }) {
  const fail = (verdict, reason, diagnostics = []) => ({ verdict, reason, diagnostics });
  if (res.startError) return fail('RE', res.startError);
  if (res.timedOut) return fail('TLE', `Exceeded time limit (${timeoutMs} ms)`);
  if (res.outputLimited) return fail('OLE', `Output exceeded ${Math.round(MAX_OUTPUT_BYTES / (1024 * 1024))} MB`);
  if (res.signal || res.exitCode !== 0) {
    const report = plan.debug ? explainReport(res.stderr, plan.fileName, res) : null;
    if (report) return fail('RE', report.reason, report.diagnostics);
    return fail(
      'RE',
      res.signal ? `Terminated by signal ${res.signal}` : endOf(res.exitCode, plan),
      plan.language === 'python' && res.stderr ? parseDiagnostics(res.stderr, 'python', plan.fileName) : []
    );
  }
  // The checks of the debug mode need far more memory than the program itself.
  if (!plan.debug && res.memoryBytes !== null && res.memoryBytes > memoryLimitBytes) {
    return fail('MLE', `Peak memory ${(res.memoryBytes / (1024 * 1024)).toFixed(1)} MB exceeded ${Math.round(memoryLimitBytes / (1024 * 1024))} MB`);
  }
  return null;
}

/** Full outputs of the last run that were too long to send along with the results. */
const longOutputs = new Map();

function keepLongOutput(testId, text) {
  const total = [...longOutputs.values()].reduce((sum, t) => sum + t.length, 0);
  if (total + text.length <= MAX_KEPT_OUTPUT_BYTES) longOutputs.set(String(testId), text);
}

export function fullOutput(testId) {
  const text = longOutputs.get(String(testId));
  return text === undefined ? { ok: false, error: 'The full output is gone. Run the test again.' } : { ok: true, output: text };
}

export async function executeRun(request, emit, controller) {
  const { runId, language = 'cpp', code = '', tests = [], compareMode = 'tokens', floatEps = 1e-6, settings = {} } = request;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-side-editor-'));
  controller.tmpDir = tmpDir;
  longOutputs.clear();
  const endHeartbeat = keepAwake(emit, runId);
  const cancelled = () => {
    if (controller.cancelled) emit({ type: 'run_cancelled', runId });
    return controller.cancelled;
  };

  try {
    const build = await compileProgram({
      language, code, settings, controller,
      dir: path.join(tmpDir, 'solution'),
      onStart: (plan) => emit({ type: 'compile_start', runId, compiler: plan.compilerLabel }),
    });
    if (build.cancelled || cancelled()) {
      if (!controller.cancelled) emit({ type: 'run_cancelled', runId });
      return;
    }
    const { plan } = build;
    const compilerOutput = truncateText(build.stderr);
    const compiled = { runId, compiler: plan.compilerLabel, elapsedMs: build.elapsedMs, diagnostics: build.diagnostics };
    if (!build.ok) {
      emit({ type: 'compile_error', ...compiled, output: compilerOutput.text, truncated: compilerOutput.truncated });
      return;
    }
    emit({ type: 'compile_done', ...compiled, warnings: compilerOutput.text });

    // Interactive problems: the user types the input while the program runs, and nothing is judged.
    if (request.console) {
      await runConsole(plan, { runId, emit, controller });
      return;
    }

    // A checker that does not compile is reported like the solution, with `part` naming it.
    const context = { dir: path.join(tmpDir, 'judge'), settings, controller };
    const checker = await prepareChecker(request.checker, context);
    if (cancelled()) return;
    if (checker && !checker.ok) {
      const output = truncateText(checker.error);
      emit({ type: 'compile_error', runId, part: 'checker', compiler: '', elapsedMs: 0, output: output.text, truncated: output.truncated, diagnostics: checker.diagnostics || [] });
      return;
    }

    const limit = Math.max(100, Math.min(30000, Number(request.timeLimitMs) || 2000));
    const timeoutMs = plan.debug ? limit * DEBUG_TIME_FACTOR : limit;
    const memoryLimitBytes = Math.max(16, Number(request.memoryLimitMb) || 256) * 1024 * 1024;
    let passedCount = 0;
    let overallVerdict = tests.length === 0 ? 'NO_TESTS' : 'AC';
    let maxTimeMs = 0;
    let maxMemoryBytes = 0;

    for (let i = 0; i < tests.length; i++) {
      if (cancelled()) return;
      const test = tests[i];
      const testId = test.id ?? String(i);
      emit({ type: 'test_start', runId, index: i, testId });

      const res = await runProgram(plan, test.input, { timeoutMs, controller });
      if (cancelled()) return;

      const elapsedMs = Math.round(res.elapsedMs);
      maxTimeMs = Math.max(maxTimeMs, elapsedMs);
      maxMemoryBytes = Math.max(maxMemoryBytes, res.memoryBytes || 0);

      const expected = typeof test.expected === 'string' ? test.expected : '';
      let result = failureOf(res, { plan, timeoutMs, memoryLimitBytes });
      if (!result && checker && (expected || !checker.needsAnswer)) {
        const { ok, reason, failed } = await checker.check({ input: test.input ?? '', output: res.stdout, answer: expected });
        if (cancelled()) return;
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
      if (actual.truncated) keepLongOutput(testId, res.stdout);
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
  } catch (err) {
    emit({ type: 'run_error', runId, error: err?.message || String(err) });
  } finally {
    endHeartbeat();
    controller.tmpDir = null;
    await removeFolder(tmpDir);
  }
}

export function ensureDataDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export function saveTemplatesToDisk(templates) {
  ensureDataDir();
  const payload = JSON.stringify({ updatedAt: new Date().toISOString(), templates }, null, 2);
  fs.writeFileSync(TEMPLATES_FILE, payload, 'utf8');
  return { path: TEMPLATES_FILE, count: Array.isArray(templates) ? templates.length : 0 };
}

export function loadTemplatesFromDisk() {
  if (!fs.existsSync(TEMPLATES_FILE)) return { exists: false, templates: null, path: TEMPLATES_FILE };
  try {
    const raw = fs.readFileSync(TEMPLATES_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    const templates = Array.isArray(parsed) ? parsed : parsed?.templates;
    return { exists: true, templates: Array.isArray(templates) ? templates : null, path: TEMPLATES_FILE };
  } catch (err) {
    return { exists: true, templates: null, path: TEMPLATES_FILE, error: err.message };
  }
}

export function saveSolutionToDisk({ directory, fileName, code }) {
  const targetDir = directory && directory.trim()
    ? expandHome(directory)
    : DEFAULT_SOLUTIONS_DIR;
  const safeBase = path.basename(fileName || 'solution.cpp').replace(/[^a-zA-Z0-9._-]/g, '_');
  fs.mkdirSync(targetDir, { recursive: true });
  const fullPath = path.join(targetDir, safeBase);
  fs.writeFileSync(fullPath, String(code ?? ''), 'utf8');
  return { path: fullPath };
}

function sanitizeHeaderName(rawName) {
  const base = path.basename(String(rawName || '').trim());
  if (!base || base === '.' || base === '..') {
    throw new Error('Invalid header filename');
  }
  if (!/^[A-Za-z0-9._-]+$/.test(base)) {
    throw new Error('Header filename may only contain letters, digits, dots, underscores, and hyphens');
  }
  return base;
}

export function listHeadersOnDisk() {
  fs.mkdirSync(HEADERS_DIR, { recursive: true });
  const entries = fs.readdirSync(HEADERS_DIR, { withFileTypes: true });
  const headers = [];
  for (const ent of entries) {
    if (!ent.isFile()) continue;
    const full = path.join(HEADERS_DIR, ent.name);
    const stat = fs.statSync(full);
    headers.push({
      name: ent.name,
      size: stat.size,
      updatedAt: stat.mtimeMs,
    });
  }
  headers.sort((a, b) => a.name.localeCompare(b.name));
  return { dir: HEADERS_DIR, headers };
}

export function readHeaderFromDisk(name) {
  const safe = sanitizeHeaderName(name);
  const full = path.join(HEADERS_DIR, safe);
  if (!fs.existsSync(full)) return { exists: false, name: safe, content: '' };
  return { exists: true, name: safe, content: fs.readFileSync(full, 'utf8') };
}

export function saveHeaderToDisk({ name, content }) {
  fs.mkdirSync(HEADERS_DIR, { recursive: true });
  const safe = sanitizeHeaderName(name);
  const full = path.join(HEADERS_DIR, safe);
  fs.writeFileSync(full, String(content ?? ''), 'utf8');
  return { dir: HEADERS_DIR, name: safe, path: full, size: Buffer.byteLength(String(content ?? ''), 'utf8') };
}

export function deleteHeaderFromDisk(name) {
  const safe = sanitizeHeaderName(name);
  const full = path.join(HEADERS_DIR, safe);
  if (fs.existsSync(full)) fs.unlinkSync(full);
  return { dir: HEADERS_DIR, name: safe, deleted: true };
}

export function saveSnippetsToDisk(packs) {
  ensureDataDir();
  const payload = JSON.stringify({ updatedAt: new Date().toISOString(), packs: Array.isArray(packs) ? packs : [] }, null, 2);
  fs.writeFileSync(SNIPPETS_FILE, payload, 'utf8');
  return { path: SNIPPETS_FILE, count: Array.isArray(packs) ? packs.length : 0 };
}

export function loadSnippetsFromDisk() {
  if (!fs.existsSync(SNIPPETS_FILE)) return { exists: false, packs: null, path: SNIPPETS_FILE };
  try {
    const raw = fs.readFileSync(SNIPPETS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    const packs = Array.isArray(parsed) ? parsed : parsed?.packs;
    return { exists: true, packs: Array.isArray(packs) ? packs : null, path: SNIPPETS_FILE };
  } catch (err) {
    return { exists: true, packs: null, path: SNIPPETS_FILE, error: err.message };
  }
}
