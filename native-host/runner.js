import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepareChecker } from './checker.js';
import { prepareInteractor } from './interactive.js';
import { DEBUG_TIME_FACTOR, debugEnv, debugFlags, explainReport } from './sanitize.js';

const MAX_PREVIEW_BYTES = 48 * 1024;
const MAX_OUTPUT_BYTES = 32 * 1024 * 1024; // 32 MB safety cap to stop runaway prints
/**
 * How much longer than its limit a program may take by the clock. macOS checks a new program when it first starts
 * and holds a crashed one while it writes a report, and neither is the program's fault. Endless loops do not get
 * this far: they are stopped by the processor time they use.
 */
const CLOCK_SLACK_MS = 5000;
/** Judges give the stack as much room as the memory limit. macOS gives 8 MB, too little for deep recursion. */
const STACK_BYTES = 256 * 1024 * 1024;
const MAX_KEPT_OUTPUT_BYTES = 64 * 1024 * 1024;
export const DATA_DIR = process.env.CFSE_DATA_DIR || path.join(os.homedir(), '.cf-side-editor');
const DEFAULT_SOLUTIONS_DIR = path.join(DATA_DIR, 'solutions');
export const HEADERS_DIR = path.join(DATA_DIR, 'headers');
const TEMPLATES_FILE = path.join(DATA_DIR, 'templates.json');
const SNIPPETS_FILE = path.join(DATA_DIR, 'snippets.json');

const CPP_CANDIDATES = [
  '/opt/homebrew/bin/g++-16',
  '/opt/homebrew/bin/g++-15',
  '/opt/homebrew/bin/g++-14',
  '/opt/homebrew/bin/g++-13',
  '/opt/homebrew/opt/llvm/bin/clang++',
  '/usr/local/bin/g++',
  '/usr/bin/g++',
  '/usr/bin/clang++',
];

const C_CANDIDATES = [
  '/opt/homebrew/bin/gcc-16',
  '/opt/homebrew/bin/gcc-15',
  '/opt/homebrew/bin/gcc-14',
  '/opt/homebrew/bin/gcc-13',
  '/opt/homebrew/opt/llvm/bin/clang',
  '/usr/local/bin/gcc',
  '/usr/bin/gcc',
  '/usr/bin/clang',
];

const PYTHON_CANDIDATES = [
  '/opt/homebrew/bin/python3',
  '/usr/local/bin/python3',
  '/usr/bin/python3',
];

const JAVA_CANDIDATES = [
  { javac: '/opt/homebrew/opt/openjdk/bin/javac', java: '/opt/homebrew/opt/openjdk/bin/java' },
  { javac: '/usr/bin/javac', java: '/usr/bin/java' },
];

function probeBinary(binPath, args = ['--version']) {
  if (!binPath || !fs.existsSync(binPath)) return null;
  try {
    const out = execFileSync(binPath, args, {
      encoding: 'utf8',
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const firstLine = out.split('\n').map((l) => l.trim()).find(Boolean) || '';
    return { path: binPath, version: firstLine };
  } catch {
    return null;
  }
}

let cachedToolchains = null;

export function detectToolchains(forceRefresh = false) {
  if (cachedToolchains && !forceRefresh) return cachedToolchains;

  const cppOptions = [];
  const seenCpp = new Set();
  for (const candidate of CPP_CANDIDATES) {
    if (seenCpp.has(candidate)) continue;
    const info = probeBinary(candidate, ['--version']);
    if (info) {
      seenCpp.add(candidate);
      const isGcc = /^g\+\+/.test(path.basename(candidate)) && !/Apple clang/i.test(info.version);
      const label = isGcc
        ? `${path.basename(candidate)} (GCC)`
        : /Apple clang/i.test(info.version)
          ? `${path.basename(candidate)} (Apple Clang)`
          : `${path.basename(candidate)} (LLVM Clang)`;
      cppOptions.push({ ...info, label, isGcc });
    }
  }

  const cOptions = [];
  const seenC = new Set();
  for (const candidate of C_CANDIDATES) {
    if (seenC.has(candidate)) continue;
    const info = probeBinary(candidate, ['--version']);
    if (info) {
      seenC.add(candidate);
      const isGcc = /^gcc/.test(path.basename(candidate)) && !/Apple clang/i.test(info.version);
      const label = isGcc
        ? `${path.basename(candidate)} (GCC)`
        : /Apple clang/i.test(info.version)
          ? `${path.basename(candidate)} (Apple Clang)`
          : `${path.basename(candidate)} (LLVM Clang)`;
      cOptions.push({ ...info, label, isGcc });
    }
  }

  const pythonOptions = [];
  const seenPy = new Set();
  for (const candidate of PYTHON_CANDIDATES) {
    if (seenPy.has(candidate)) continue;
    const info = probeBinary(candidate, ['--version']);
    if (info) {
      seenPy.add(candidate);
      pythonOptions.push({ ...info, label: info.version });
    }
  }

  let javaInfo = null;
  for (const pair of JAVA_CANDIDATES) {
    const javacInfo = probeBinary(pair.javac, ['-version']);
    const javaRunInfo = probeBinary(pair.java, ['-version']);
    if (javacInfo && javaRunInfo) {
      javaInfo = {
        available: true,
        javac: pair.javac,
        java: pair.java,
        version: javaRunInfo.version,
      };
      break;
    }
  }

  cachedToolchains = {
    cpp: {
      available: cppOptions.length > 0,
      default: cppOptions[0]?.path || null,
      options: cppOptions,
    },
    c: {
      available: cOptions.length > 0,
      default: cOptions[0]?.path || null,
      options: cOptions,
    },
    python: {
      available: pythonOptions.length > 0,
      default: pythonOptions[0]?.path || null,
      options: pythonOptions,
    },
    java: javaInfo || {
      available: false,
      javac: null,
      java: null,
      version: null,
    },
    hasUsrBinTime: fs.existsSync('/usr/bin/time'),
    dataDir: DATA_DIR,
    headersDir: HEADERS_DIR,
    defaultSolutionsDir: DEFAULT_SOLUTIONS_DIR,
  };
  return cachedToolchains;
}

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
  const baseName = path.basename(sourceFileName || '');

  if (language === 'cpp' || language === 'c') {
    const regex = /^(.+?):(\d+):(?:(\d+):)?\s*(fatal error|error|warning|note):\s*(.+)$/gm;
    let m;
    while ((m = regex.exec(text)) !== null) {
      const file = path.basename(m[1]);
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

export function safeKillGroup(child, signal = 'SIGKILL') {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  try {
    process.kill(-child.pid, signal);
  } catch {
    try {
      child.kill(signal);
    } catch {
      // process already gone
    }
  }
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

function runSubprocess({ cmd, args, cwd, stdinData, timeoutMs, cpuLimitMs = 0, controller, measureMemory, env = {} }) {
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

    const errFile = measureMemory
      ? path.join(cwd, `.err_${process.hrtime.bigint()}.txt`)
      : null;

    // On macOS, /usr/bin/time -l writes resource usage to its stderr.
    // Wrapping via sh redirects only the target program's stderr to errFile so
    // program stderr and time metrics never mix.
    const actualCmd = measureMemory ? '/usr/bin/time' : cmd;
    const actualArgs = measureMemory
      ? ['-l', 'sh', '-c', `${cpuLimitMs ? `ulimit -t ${Math.ceil(cpuLimitMs / 1000)}; ` : ''}exec "$@" 2>"$0"`, errFile, cmd, ...args]
      : args;

    const child = spawn(actualCmd, actualArgs, {
      cwd,
      detached: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8', ...env },
    });

    const onCancel = () => {
      if (settled) return;
      cancelled = true;
      safeKillGroup(child, 'SIGKILL');
    };
    const forgetCancel = whenCancelled(controller, onCancel);

    const timer = timeoutMs > 0
      ? setTimeout(() => {
        if (settled) return;
        timedOut = true;
        safeKillGroup(child, 'SIGKILL');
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
        safeKillGroup(child, 'SIGKILL');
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
      const elapsedMs = Number(process.hrtime.bigint() - startNs) / 1e6;
      resolve({
        exitCode: -1,
        signal: null,
        stdout: '',
        stderr: err.message,
        elapsedMs,
        cpuMs: null,
        memoryBytes: null,
        timedOut: false,
        outputLimited: false,
        cancelled,
      });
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

      if (measureMemory) {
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
      }

      resolve({
        exitCode: code,
        signal,
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: programStderr,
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
export function compileFlags({ language, settings = {}, compiler }) {
  const std = language === 'c' ? settings.cStd || 'c17' : settings.cppStd || 'c++23';
  return [
    `-std=${std}`, '-O2', '-Wall', '-Wextra',
    ...(settings.defineLocal === false ? [] : ['-DLOCAL']),
    ...(settings.debugMode ? debugFlags({ language, compiler }) : []),
    ...(process.platform === 'darwin' ? [`-Wl,-stack_size,0x${(STACK_BYTES * (settings.debugMode ? 2 : 1)).toString(16)}`] : []),
    '-I', HEADERS_DIR,
    ...splitFlags(settings.compileFlags),
  ];
}

function resolveCompileCommand({ language, sourcePath, outPath, dir, settings, toolchains }) {
  if (language === 'cpp' || language === 'c') {
    const [tools, requested, name] = language === 'cpp' ? [toolchains.cpp, settings.cppCompiler, 'C++'] : [toolchains.c, settings.cCompiler, 'C'];
    const compiler = tools.options.find((o) => o.path === requested) || tools.options.find((o) => o.path === tools.default);
    if (!compiler) throw new Error(`No ${name} compiler found on this Mac.`);
    fs.mkdirSync(HEADERS_DIR, { recursive: true });
    return {
      cmd: compiler.path,
      args: [...compileFlags({ language, settings, compiler }), sourcePath, '-o', outPath, ...(language === 'c' ? ['-lm'] : [])],
      runCmd: outPath,
      runArgs: [],
      env: settings.debugMode ? debugEnv({ language, compiler }) : {},
      compilerLabel: path.basename(compiler.path),
    };
  }

  if (language === 'python') {
    const valid = toolchains.python.options.find((o) => o.path === settings.pythonBin);
    const pythonBin = valid?.path || toolchains.python.default;
    if (!pythonBin) throw new Error('No Python 3 interpreter found on this Mac.');
    return { cmd: null, args: [], runCmd: pythonBin, runArgs: ['-u', sourcePath], env: {}, compilerLabel: path.basename(pythonBin) };
  }

  if (language === 'java') {
    if (!toolchains.java.available) throw new Error('Java runtime is not installed on this Mac.');
    return {
      cmd: toolchains.java.javac,
      args: ['-encoding', 'UTF-8', '-d', dir, sourcePath],
      runCmd: toolchains.java.java,
      runArgs: [`-Xss${STACK_BYTES / (1024 * 1024)}m`, '-cp', dir, path.basename(sourcePath, '.java')],
      env: {},
      compilerLabel: 'javac',
    };
  }

  throw new Error(`Unsupported language: ${language}`);
}

const EXTENSIONS = { cpp: '.cpp', c: '.c', python: '.py', java: '.java' };

/**
 * Writes a program into `dir` and compiles it. Programs of one run need a `dir` each.
 * Returns `{ ok, plan, stderr, diagnostics, elapsedMs, cancelled }`; `plan` is what `runProgram` takes.
 * Throws when the compiler is missing.
 */
export async function compileProgram({ language, code, dir, settings = {}, controller, onStart }) {
  fs.mkdirSync(dir, { recursive: true });
  const fileName = language === 'java' ? `${detectJavaClassName(code)}.java` : `solution${EXTENSIONS[language] || '.cpp'}`;
  const sourcePath = path.join(dir, fileName);
  fs.writeFileSync(sourcePath, String(code), 'utf8');
  const command = resolveCompileCommand({ language, sourcePath, outPath: path.join(dir, 'solution'), dir, settings, toolchains: detectToolchains(false) });
  const plan = { language, fileName, dir, cmd: command.runCmd, args: command.runArgs, env: command.env, compilerLabel: command.compilerLabel, debug: Boolean(settings.debugMode) && ['cpp', 'c'].includes(language) };
  if (!command.cmd) return { ok: true, plan, stderr: '', diagnostics: [], elapsedMs: 0, cancelled: false };

  onStart?.(plan);
  const res = await runSubprocess({ cmd: command.cmd, args: command.args, cwd: dir, stdinData: '', timeoutMs: 25000, controller, measureMemory: false });
  const ok = !res.timedOut && !res.cancelled && res.exitCode === 0;
  const stderr = res.timedOut ? 'Compilation timed out after 25s.' : ok ? (res.stderr || '').trim() : res.stderr || res.stdout || 'Compilation failed.';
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
export async function runProgram(plan, input, { timeoutMs, controller, measureMemory = detectToolchains(false).hasUsrBinTime }) {
  const res = await runSubprocess({
    cmd: plan.cmd, args: plan.args, env: plan.env, cwd: plan.dir, stdinData: input ?? '', controller, measureMemory,
    cpuLimitMs: timeoutMs,
    timeoutMs: timeoutMs + (measureMemory ? CLOCK_SLACK_MS : 0),
  });
  // SIGXCPU: the system stopped it for using up its processor time, now and then a few milliseconds early.
  if (res.timedOut || res.signal === 'SIGXCPU' || (res.cpuMs !== null && res.cpuMs > timeoutMs)) return { ...res, elapsedMs: timeoutMs, timedOut: true };
  return res.cpuMs === null ? res : { ...res, elapsedMs: res.cpuMs };
}

/** Why a run failed before its output matters: `{ verdict, reason, diagnostics }`, or null when it ended well. */
export function failureOf(res, { plan, timeoutMs, memoryLimitBytes = Infinity }) {
  const fail = (verdict, reason, diagnostics = []) => ({ verdict, reason, diagnostics });
  if (res.timedOut) return fail('TLE', `Exceeded time limit (${timeoutMs} ms)`);
  if (res.outputLimited) return fail('OLE', `Output exceeded ${Math.round(MAX_OUTPUT_BYTES / (1024 * 1024))} MB`);
  if (res.signal || res.exitCode !== 0) {
    const report = plan.debug ? explainReport(res.stderr, plan.fileName) : null;
    if (report) return fail('RE', report.reason, report.diagnostics);
    return fail(
      'RE',
      res.signal ? `Terminated by signal ${res.signal}` : `Exited with code ${res.exitCode}`,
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

    // A checker or an interactor that does not compile is reported like the solution, with `part` naming it.
    const context = { dir: path.join(tmpDir, 'judge'), settings, controller };
    const checker = await prepareChecker(request.checker, context);
    const interactor = await prepareInteractor(request.interactor, context);
    if (cancelled()) return;
    for (const [part, tool] of [['checker', checker], ['interactor', interactor]]) {
      if (!tool || tool.ok) continue;
      const output = truncateText(tool.error);
      emit({ type: 'compile_error', runId, part, compiler: '', elapsedMs: 0, output: output.text, truncated: output.truncated, diagnostics: tool.diagnostics || [] });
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

      const res = interactor
        ? await interactor.run(plan, test, { timeoutMs, memoryLimitBytes, controller })
        : await runProgram(plan, test.input, { timeoutMs, controller });
      if (cancelled()) return;

      const elapsedMs = Math.round(res.elapsedMs);
      maxTimeMs = Math.max(maxTimeMs, elapsedMs);
      maxMemoryBytes = Math.max(maxMemoryBytes, res.memoryBytes || 0);

      const expected = typeof test.expected === 'string' ? test.expected : '';
      // In a conversation it depends on who ended first whether a failure counts, so the interactor's side decides.
      let result = interactor ? res : failureOf(res, { plan, timeoutMs, memoryLimitBytes });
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
        ...(res.transcript ? { transcript: res.transcript } : {}),
        // The checker or the interactor broke. The solution may be right or wrong.
        ...(result.failed ? { judgeFailed: true } : {}),
      });
    }

    emit({ type: 'run_complete', runId, overallVerdict, passedCount, totalCount: tests.length, maxTimeMs, maxMemoryBytes: maxMemoryBytes || null });
  } catch (err) {
    emit({ type: 'run_error', runId, error: err?.message || String(err) });
  } finally {
    controller.tmpDir = null;
    fs.rmSync(tmpDir, { recursive: true, force: true });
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
    ? directory.trim().replace(/^~(?=\/|$)/, os.homedir())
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
