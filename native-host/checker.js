import path from 'node:path';
import { removeFolder } from './platform.js';
import { compareOutputs, normalizeNewlines, runProgram } from './runner.js';
import { prepareTool, readVerdict, writeTestFiles } from './testlib/tool.js';

const CHECKER_TIMEOUT_MS = 15000;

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

/**
 * Decides whether an output is right when more than one answer is.
 * Takes `request.checker`: `{ kind: 'builtin', name: 'case' | 'lines' | 'tokens' | 'numbers', tolerance? }`,
 * `{ kind: 'custom', language, code }` or null. Returns null when there is none, else `{ ok: true, check, needsAnswer }`
 * where `check({ input, output, answer })` resolves to `{ ok, reason, failed }`, or `{ ok: false, error, diagnostics }`
 * when the checker itself cannot be used. With `failed` the checker broke, and the output may be right or wrong.
 * With `needsAnswer` it can say nothing without an expected output. `context` is `{ dir, settings, controller }`.
 */
export async function prepareChecker(checker, context) {
  if (!checker) return null;
  if (checker.kind === 'builtin') {
    const compare = Object.hasOwn(BUILTINS, checker.name) ? BUILTINS[checker.name] : null;
    if (!compare) return { ok: false, error: `There is no checker called "${checker.name}".`, diagnostics: [] };
    return { ok: true, needsAnswer: true, check: async ({ output, answer }) => ({ failed: false, ...compare(answer ?? '', output ?? '', checker) }) };
  }

  const tool = await prepareTool('checker', checker, context);
  if (!tool.ok) return tool;
  const { plan } = tool;
  let count = 0;
  const check = async ({ input, output, answer }) => {
    count += 1;
    const dir = path.join(context.dir, `check-${count}`);
    try {
      const files = writeTestFiles(dir, { input, output, answer });
      const res = await runProgram({ ...plan, dir, args: [...plan.args, ...files.map((file) => path.basename(file))] }, '', { timeoutMs: CHECKER_TIMEOUT_MS, controller: context.controller, measureMemory: false });
      if (res.timedOut) return { ok: false, failed: true, reason: `The checker did not finish within ${CHECKER_TIMEOUT_MS / 1000} seconds, so this says nothing about your program.` };
      return { failed: false, ...readVerdict(res, { part: 'checker', language: plan.language, answer }) };
    } finally {
      await removeFolder(dir);
    }
  };
  return { ok: true, needsAnswer: false, check };
}
