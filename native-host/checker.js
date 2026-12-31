import path from 'node:path';
import { removeFolder } from './platform.js';
import { endOf, runProgram } from './runner.js';
import { builtinChecker, readVerdict } from './shared/judging.js';
import { prepareTool, writeTestFiles } from './testlib/tool.js';

const CHECKER_TIMEOUT_MS = 15000;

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
  if (checker.kind === 'builtin') return builtinChecker(checker);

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
      return { failed: false, ...readVerdict(res, { part: 'checker', language: plan.language, answer, endOf }) };
    } finally {
      await removeFolder(dir);
    }
  };
  return { ok: true, needsAnswer: false, check };
}
