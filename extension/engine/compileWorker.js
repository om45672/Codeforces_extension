/**
 * The compiler. Takes `{ id, args, files, memoryBytes }` and answers `{ id, ok, said, module }`: what the compiler said, and
 * the program when `args` ask for one, with room for deep recursion and at most `memoryBytes` besides its stack.
 */
import { runClang } from './llvm/bundle.js';
import { deepenStack, limitMemory } from './deepStack.js';

let queue = Promise.resolve();

async function compile({ id, args, files, memoryBytes }) {
  const decoder = new TextDecoder();
  let said = '';
  try {
    const made = await runClang(args, files, { stderr: (bytes) => { if (bytes) said += decoder.decode(bytes, { stream: true }); }, stdout: () => {}, fetchProgress: () => {} });
    const program = made?.['program.wasm'];
    postMessage({ id, ok: true, said, module: program ? await WebAssembly.compile(limitMemory(deepenStack(program), memoryBytes)) : null });
  } catch (error) {
    // Clang ending with an error has said why. Anything else is a failure of the compiler itself.
    const broken = !/^Exited with status/.test(error?.message || '');
    const tooDeep = error instanceof RangeError && /call stack/.test(error.message);
    postMessage({ id, ok: false, broken, said: tooDeep ? 'This code is nested too deeply for the built-in compiler.' : said || String(error?.message || error) });
  }
}

onmessage = ({ data }) => { queue = queue.then(() => compile(data)); };
