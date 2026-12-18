import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MAX_PREVIEW_BYTES = 48 * 1024;
const MAX_OUTPUT_BYTES = 32 * 1024 * 1024; // 32 MB safety cap to stop runaway prints
const DEFAULT_SOLUTIONS_DIR = path.join(os.homedir(), '.cf-side-editor', 'solutions');
const DATA_DIR = path.join(os.homedir(), '.cf-side-editor');
const HEADERS_DIR = path.join(DATA_DIR, 'headers');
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
      const isGcc = /g\+\+/.test(path.basename(candidate)) && !/Apple clang/i.test(info.version);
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

function splitFlags(flagStr) {
  if (!flagStr || typeof flagStr !== 'string') return [];
  const out = [];
  const regex = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = regex.exec(flagStr)) !== null) {
    out.push(m[1] ?? m[2] ?? m[3]);
  }
  return out;
}

function safeKillGroup(child, signal = 'SIGKILL') {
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

function detectJavaClassName(code) {
  const pubMatch = code.match(/\bpublic\s+class\s+([A-Za-z_][A-Za-z0-9_]*)/);
  if (pubMatch) return pubMatch[1];
  const anyMatch = code.match(/\bclass\s+([A-Za-z_][A-Za-z0-9_]*)/);
  return anyMatch ? anyMatch[1] : 'Main';
}

function runSubprocess({ cmd, args, cwd, stdinData, timeoutMs, controller, measureMemory }) {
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
      ? ['-l', 'sh', '-c', 'exec "$@" 2>"$0"', errFile, cmd, ...args]
      : args;

    const child = spawn(actualCmd, actualArgs, {
      cwd,
      detached: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8' },
    });

    controller.activeChild = child;

    const onCancel = () => {
      if (settled) return;
      cancelled = true;
      safeKillGroup(child, 'SIGKILL');
    };
    controller.onCancel = onCancel;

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
      controller.activeChild = null;
      controller.onCancel = null;
      const elapsedMs = Number(process.hrtime.bigint() - startNs) / 1e6;
      resolve({
        exitCode: -1,
        signal: null,
        stdout: '',
        stderr: err.message,
        elapsedMs,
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
      controller.activeChild = null;
      controller.onCancel = null;
      const elapsedMs = Number(process.hrtime.bigint() - startNs) / 1e6;
      const rawStderr = Buffer.concat(stderrChunks).toString('utf8');
      let programStderr = rawStderr;
      let memoryBytes = null;

      if (measureMemory) {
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

function resolveCompileCommand({ language, sourcePath, outPath, tmpDir, settings, toolchains }) {
  const customFlags = splitFlags(settings?.compileFlags || '');
  const includeLocal = settings?.defineLocal !== false;
  fs.mkdirSync(HEADERS_DIR, { recursive: true });
  const headerFlag = ['-I', HEADERS_DIR];

  if (language === 'cpp') {
    const requested = settings?.cppCompiler;
    const valid = toolchains.cpp.options.find((o) => o.path === requested);
    const compiler = valid?.path || toolchains.cpp.default;
    if (!compiler) throw new Error('No C++ compiler found on this Mac.');
    const std = settings?.cppStd || 'c++23';
    const baseFlags = customFlags.length > 0
      ? [...customFlags, ...headerFlag]
      : ['-std=' + std, '-O2', '-Wall', '-Wextra', ...(includeLocal ? ['-DLOCAL'] : []), ...headerFlag];
    return {
      cmd: compiler,
      args: [...baseFlags, sourcePath, '-o', outPath],
      runCmd: outPath,
      runArgs: [],
      compilerLabel: path.basename(compiler),
    };
  }

  if (language === 'c') {
    const requested = settings?.cCompiler;
    const valid = toolchains.c.options.find((o) => o.path === requested);
    const compiler = valid?.path || toolchains.c.default;
    if (!compiler) throw new Error('No C compiler found on this Mac.');
    const std = settings?.cStd || 'c17';
    const baseFlags = customFlags.length > 0
      ? [...customFlags, ...headerFlag]
      : ['-std=' + std, '-O2', '-Wall', '-Wextra', ...(includeLocal ? ['-DLOCAL'] : []), ...headerFlag];
    return {
      cmd: compiler,
      args: [...baseFlags, sourcePath, '-o', outPath, '-lm'],
      runCmd: outPath,
      runArgs: [],
      compilerLabel: path.basename(compiler),
    };
  }

  if (language === 'python') {
    const requested = settings?.pythonBin;
    const valid = toolchains.python.options.find((o) => o.path === requested);
    const pythonBin = valid?.path || toolchains.python.default;
    if (!pythonBin) throw new Error('No Python 3 interpreter found on this Mac.');
    return {
      cmd: null,
      args: [],
      runCmd: pythonBin,
      runArgs: ['-u', sourcePath],
      compilerLabel: path.basename(pythonBin),
    };
  }

  if (language === 'java') {
    if (!toolchains.java.available) {
      throw new Error('Java runtime is not installed on this Mac.');
    }
    const className = path.basename(sourcePath, '.java');
    return {
      cmd: toolchains.java.javac,
      args: ['-encoding', 'UTF-8', '-d', tmpDir, sourcePath],
      runCmd: toolchains.java.java,
      runArgs: ['-cp', tmpDir, className],
      compilerLabel: 'javac',
    };
  }

  throw new Error(`Unsupported language: ${language}`);
}

export async function executeRun(request, emit, controller) {
  const {
    runId,
    language = 'cpp',
    code = '',
    tests = [],
    timeLimitMs = 2000,
    memoryLimitMb = 256,
    compareMode = 'tokens',
    floatEps = 1e-6,
    settings = {},
  } = request;

  const toolchains = detectToolchains(false);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-side-editor-'));
  controller.tmpDir = tmpDir;

  const extMap = { cpp: '.cpp', c: '.c', python: '.py', java: '.java' };
  const fileName = language === 'java'
    ? `${detectJavaClassName(code)}.java`
    : `solution${extMap[language] || '.cpp'}`;
  const sourcePath = path.join(tmpDir, fileName);
  const outPath = path.join(tmpDir, 'solution');

  try {
    fs.writeFileSync(sourcePath, String(code), 'utf8');

    const plan = resolveCompileCommand({
      language,
      sourcePath,
      outPath,
      tmpDir,
      settings,
      toolchains,
    });

    if (plan.cmd) {
      emit({ type: 'compile_start', runId, compiler: plan.compilerLabel });
      const compileRes = await runSubprocess({
        cmd: plan.cmd,
        args: plan.args,
        cwd: tmpDir,
        stdinData: '',
        timeoutMs: 25000,
        controller,
        measureMemory: false,
      });

      if (controller.cancelled || compileRes.cancelled) {
        emit({ type: 'run_cancelled', runId });
        return;
      }

      if (compileRes.timedOut || compileRes.exitCode !== 0) {
        const stderr = compileRes.timedOut
          ? 'Compilation timed out after 25s.'
          : (compileRes.stderr || compileRes.stdout || 'Compilation failed.');
        const truncated = truncateText(stderr);
        const diagnostics = parseDiagnostics(stderr, language, fileName);
        emit({
          type: 'compile_error',
          runId,
          compiler: plan.compilerLabel,
          elapsedMs: Math.round(compileRes.elapsedMs),
          output: truncated.text,
          truncated: truncated.truncated,
          diagnostics,
        });
        return;
      }

      const warnText = (compileRes.stderr || '').trim();
      const warnTruncated = truncateText(warnText);
      const warnings = warnText ? parseDiagnostics(warnText, language, fileName) : [];
      emit({
        type: 'compile_done',
        runId,
        compiler: plan.compilerLabel,
        elapsedMs: Math.round(compileRes.elapsedMs),
        warnings: warnTruncated.text,
        diagnostics: warnings,
      });
    } else {
      emit({
        type: 'compile_done',
        runId,
        compiler: plan.compilerLabel,
        elapsedMs: 0,
        warnings: '',
        diagnostics: [],
      });
    }

    const effectiveTL = Math.max(100, Math.min(30000, Number(timeLimitMs) || 2000));
    const effectiveMLBytes = Math.max(16, Number(memoryLimitMb) || 256) * 1024 * 1024;
    let passedCount = 0;
    let overallVerdict = tests.length === 0 ? 'NO_TESTS' : 'AC';
    let maxTimeMs = 0;
    let maxMemoryBytes = 0;

    for (let i = 0; i < tests.length; i++) {
      if (controller.cancelled) {
        emit({ type: 'run_cancelled', runId });
        return;
      }

      const test = tests[i];
      const testId = test.id ?? String(i);
      emit({ type: 'test_start', runId, index: i, testId });

      const execRes = await runSubprocess({
        cmd: plan.runCmd,
        args: plan.runArgs,
        cwd: tmpDir,
        stdinData: test.input ?? '',
        timeoutMs: effectiveTL,
        controller,
        measureMemory: toolchains.hasUsrBinTime,
      });

      if (controller.cancelled || execRes.cancelled) {
        emit({ type: 'run_cancelled', runId });
        return;
      }

      const elapsedMs = Math.round(execRes.elapsedMs);
      const memoryBytes = execRes.memoryBytes;
      maxTimeMs = Math.max(maxTimeMs, elapsedMs);
      if (memoryBytes !== null) maxMemoryBytes = Math.max(maxMemoryBytes, memoryBytes);

      const hasExpected = typeof test.expected === 'string' && test.expected.length > 0;
      let verdict = 'AC';
      let reason = '';
      let diagnostics = [];

      if (execRes.timedOut) {
        verdict = 'TLE';
        reason = `Exceeded time limit (${effectiveTL} ms)`;
      } else if (execRes.outputLimited) {
        verdict = 'OLE';
        reason = `Output exceeded ${Math.round(MAX_OUTPUT_BYTES / (1024 * 1024))} MB`;
      } else if (execRes.signal || execRes.exitCode !== 0) {
        verdict = 'RE';
        reason = execRes.signal
          ? `Terminated by signal ${execRes.signal}`
          : `Exited with code ${execRes.exitCode}`;
        if (language === 'python' && execRes.stderr) {
          diagnostics = parseDiagnostics(execRes.stderr, language, fileName);
        }
      } else if (memoryBytes !== null && memoryBytes > effectiveMLBytes) {
        verdict = 'MLE';
        reason = `Peak memory ${(memoryBytes / (1024 * 1024)).toFixed(1)} MB exceeded ${memoryLimitMb} MB`;
      } else if (hasExpected) {
        const cmp = compareOutputs(test.expected, execRes.stdout, compareMode, floatEps);
        if (!cmp.ok) {
          verdict = 'WA';
          reason = cmp.reason;
        }
      } else {
        verdict = 'RAN';
        reason = 'No expected output provided';
      }

      if (verdict === 'AC' || verdict === 'RAN') {
        passedCount++;
      } else if (overallVerdict === 'AC') {
        overallVerdict = verdict;
      }

      const actualPreview = truncateText(execRes.stdout);
      const stderrPreview = truncateText(execRes.stderr);

      emit({
        type: 'test_result',
        runId,
        index: i,
        testId,
        verdict,
        reason,
        elapsedMs,
        memoryBytes,
        exitCode: execRes.exitCode,
        signal: execRes.signal,
        actual: actualPreview.text,
        actualTruncated: actualPreview.truncated,
        stderr: stderrPreview.text,
        stderrTruncated: stderrPreview.truncated,
        diagnostics,
      });
    }

    emit({
      type: 'run_complete',
      runId,
      overallVerdict,
      passedCount,
      totalCount: tests.length,
      maxTimeMs,
      maxMemoryBytes: maxMemoryBytes || null,
    });
  } catch (err) {
    emit({
      type: 'run_error',
      runId,
      error: err?.message || String(err),
    });
  } finally {
    controller.tmpDir = null;
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup failures
    }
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
