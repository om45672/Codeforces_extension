// Copied from native-host/shared/judging.js by build.mjs. Do not edit.
/**
 * How outputs are compared and what the end of a program means. Used by the local runner and by the compiler inside the
 * extension, which gets a copy of this folder from build.mjs. So nothing here may need Node or the browser.
 */
import { explainReport } from './reports.js';

const MAX_PREVIEW_BYTES = 48 * 1024;
export const MAX_OUTPUT_BYTES = 32 * 1024 * 1024; // 32 MB safety cap to stop runaway prints
const MAX_REASON_CHARS = 400;

const encoder = new TextEncoder();
export const byteLength = (text) => encoder.encode(text).length;

export function truncateText(text, maxBytes = MAX_PREVIEW_BYTES) {
  if (typeof text !== 'string') return { text: '', truncated: false };
  const bytes = encoder.encode(text);
  if (bytes.length <= maxBytes) return { text, truncated: false };
  // Avoid cutting in the middle of a multi-byte UTF-8 character
  let end = maxBytes;
  while (end > 0 && (bytes[end] & 0b11000000) === 0b10000000) end--;
  return {
    text: `${new TextDecoder().decode(bytes.subarray(0, end))}\n… [truncated, ${bytes.length} bytes total]`,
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

/** An exit code in words. The runner knows more about the ones of its system. */
const plainEnd = (exitCode) => `Exited with code ${exitCode}`;

/** Why a run failed before its output matters: `{ verdict, reason, diagnostics }`, or null when it ended well. */
export function failureOf(res, { plan, timeoutMs, memoryLimitBytes = Infinity, endOf = plainEnd }) {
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

// ---- Checkers ----

const words = (text) => normalizeNewlines(text).split(/\s+/).filter(Boolean);
/** Lines without the ones that are empty, and with single spaces. */
const lines = (text) => normalizeNewlines(text).split('\n').map((line) => words(line).join(' ')).filter(Boolean);
const short = (text) => (text.length > 60 ? `${text.slice(0, 60)}…` : text);

/** Compares two lists in which the order does not matter. `what` names an entry. */
function compareUnordered(expected, actual, what) {
  const left = new Map();
  for (const item of expected) left.set(item, (left.get(item) || 0) + 1);
  for (const item of actual) {
    const count = left.get(item);
    if (count === undefined) return { ok: false, reason: `The ${what} "${short(item)}" is not in the expected output` };
    if (count === 0) return { ok: false, reason: `The ${what} "${short(item)}" comes up too often` };
    left.set(item, count - 1);
  }
  const missing = [...left].find(([, count]) => count > 0);
  return missing ? { ok: false, reason: `The ${what} "${short(missing[0])}" is missing` } : { ok: true, reason: '' };
}

/** `(answer, output, checker) => ({ ok, reason })` */
const BUILTINS = {
  case: (answer, output) => {
    const [expected, actual] = [words(answer), words(output)];
    const at = expected.findIndex((word, i) => word.toLowerCase() !== actual[i]?.toLowerCase());
    if (at !== -1 && at < actual.length) return { ok: false, reason: `Word ${at + 1}: expected "${short(expected[at])}", got "${short(actual[at])}"` };
    if (expected.length !== actual.length) return { ok: false, reason: `Expected ${expected.length} words, got ${actual.length}` };
    return { ok: true, reason: '' };
  },
  lines: (answer, output) => compareUnordered(lines(answer), lines(output), 'line'),
  tokens: (answer, output) => compareUnordered(words(answer), words(output), 'word'),
  numbers: (answer, output, { tolerance }) => compareOutputs(answer, output, 'float', tolerance),
};

/** One of the checkers above, ready to use: see prepareChecker. */
export function builtinChecker(checker) {
  const compare = Object.hasOwn(BUILTINS, checker.name) ? BUILTINS[checker.name] : null;
  if (!compare) return { ok: false, error: `There is no checker called "${checker.name}".`, diagnostics: [] };
  return { ok: true, needsAnswer: true, check: async ({ output, answer }) => ({ failed: false, ...compare(answer ?? '', output ?? '', checker) }) };
}

const sentence = (text) => (text ? text[0].toUpperCase() + text.slice(1) : '');

/**
 * What the end of a checker means, by the exit codes of testlib:
 * `{ ok, reason }`, with `failed: true` when the tool itself broke and says nothing about the solution.
 */
export function readVerdict({ exitCode, signal, stderr = '' }, { part, language, answer, endOf = plainEnd }) {
  const crashed = language === 'python' && /^Traceback \(most recent call last\)|^\s*File ".*", line \d+[\s\S]*Error: /m.test(stderr);
  const text = stderr.trim();
  // The message is the last line of a Python report, and everything testlib prints.
  const full = (crashed ? text.split('\n').pop() : text).replace(/^(ok|wrong answer|FAIL|points)\b:?\s*/, '');
  const message = sentence(full.length > MAX_REASON_CHARS ? `${full.slice(0, MAX_REASON_CHARS)}…` : full);
  if (!signal && !crashed) {
    if (exitCode === 0) return { ok: true, reason: message };
    if (exitCode === 1) return { ok: false, reason: message || `The ${part} says the answer is wrong` };
    if (exitCode === 2) return { ok: false, reason: message || `The ${part} says the output has the wrong format` };
  }
  const why = signal ? `it was stopped by ${signal}` : exitCode === 7 ? 'it gives points, and only right or wrong is supported here' : message || endOf(exitCode, { language }).replace(/^Exited/, 'it ended').replace(/^[A-Z][a-z]/, (start) => start.toLowerCase());
  const hint = String(answer ?? '').trim() ? '' : ' This test has no expected output, which it may need.';
  return { ok: false, failed: true, reason: `The ${part} itself failed, so this says nothing about your program: ${why.replace(/\.$/, '')}.${hint}` };
}
