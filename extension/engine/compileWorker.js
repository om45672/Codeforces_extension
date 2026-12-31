/**
 * The compiler. The first message is `{ modules }`, the compiler itself: programs.js keeps it, so that a new worker starts at once.
 *   in   { id, args, files, memoryBytes, header }   `header`: see headerFor in compile.js
 *        { id, make: header }                       compiles a header ahead, for the next time. `ok`: it is kept
 *   out  { id, ok, said, broken, module, lacksHeader }
 * `said` is what the compiler said. `module` is the program when `args` ask for one, with room for deep recursion and at most
 * `memoryBytes` besides its stack. `lacksHeader`: there is no header for these flags yet, and making one would help.
 */
import { PRECOMPILED, refusesHeader, withHeader } from './compile.js';
import { runClang, useModules } from './llvm/bundle.js';
import { deepenStack, limitMemory } from './deepStack.js';
import { dropHeader, findHeader, keepHeader } from './headers.js';

let start;
const started = new Promise((resolve) => { start = resolve; });
// Without arguments it only loads its files
let queue = started.then(() => runClang(null, {}, { fetchProgress() {} })).catch(() => {});

/** Resolves to `{ ok, said, broken, files }`. */
async function clang(args, files) {
  const decoder = new TextDecoder();
  let said = '';
  try {
    const made = await runClang(args, files, { stderr: (bytes) => { if (bytes) said += decoder.decode(bytes, { stream: true }); }, stdout: () => {}, fetchProgress: () => {} });
    return { ok: true, said, broken: false, files: made };
  } catch (error) {
    // Clang ending with an error has said why. Anything else is a failure of the compiler itself.
    const broken = !/^Exited with status/.test(error?.message || '');
    const tooDeep = error instanceof RangeError && /call stack/.test(error.message);
    // An internal check of Clang that failed, or a mistake in it. It has no text of its own, see slim.mjs.
    const crashed = error instanceof WebAssembly.RuntimeError;
    const why = crashed ? 'The built-in compiler crashed on this code. This is a mistake in the compiler, but changing the code it stops at usually helps. The local runner uses another one.' : String(error?.message || error);
    return { ok: false, broken, said: tooDeep ? 'This code is nested too deeply for the built-in compiler.' : said || why, files: null };
  }
}

async function compile({ args, files, memoryBytes, header }) {
  const ready = header && await findHeader(header.key).catch(() => null);
  let res = ready && await clang(withHeader(args), { ...files, [PRECOMPILED]: ready });
  // A header must never be the reason why something does not compile
  const isRefused = Boolean(res) && refusesHeader(res.said);
  if (isRefused) await dropHeader(header.key).catch(() => {});
  if (!res || res.broken || isRefused) res = await clang(args, files);
  const program = res.files?.['program.wasm'];
  return { ok: res.ok, said: res.said, broken: res.broken, module: program ? await WebAssembly.compile(limitMemory(deepenStack(program), memoryBytes)) : null, lacksHeader: Boolean(header) && (!ready || isRefused) };
}

async function make({ key, args }) {
  const { ok, files } = await clang(args, {});
  return { ok: ok && await keepHeader(key, files[PRECOMPILED]) };
}

async function handle({ id, ...job }) {
  const res = await (job.make ? make(job.make) : compile(job)).catch((error) => ({ ok: false, broken: true, said: String(error?.message || error) }));
  postMessage({ id, ...res });
}

onmessage = ({ data }) => {
  if (data.modules) {
    useModules(data.modules);
    start();
  } else queue = queue.then(() => handle(data));
};
