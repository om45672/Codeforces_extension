/**
 * Runs compiled programs, one after the other. engine.js ends the whole worker when one takes too long.
 *   in   { module, args, input, files, live, maxOutput }    `live`: input comes while the program runs
 *        { text } or { end: true }                          more input for a live program
 *   out  { type: 'start' }                                  right before the program begins
 *        { type: 'output', isError, text }                  only from live programs, as the next two
 *        { type: 'waiting' }, { type: 'going' }             for input, and that it came
 *        { type: 'end', result }                            see `finish`
 */
import { connectStacks } from './deepStack.js';
import { importsFor, systemCalls, Output } from './wasi.js';

/** What compile.js asks the linker for. */
const STACK_BYTES = 256 * 1024 * 1024;
/** Each takes up to 1 MB, but only as much as it uses. Judges' 256 MB are full about here too. */
const MAX_STACKS = 1000;
const MAX_ERROR_BYTES = 2 * 1024 * 1024;
/** (module (func (export "stop") unreachable)). A trap goes through every catch in the program, an error from here would not. */
const STOP = new WebAssembly.Module(Uint8Array.from([0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 0x60, 0, 0, 3, 2, 1, 0, 7, 8, 1, 4, 115, 116, 111, 112, 0, 0, 10, 5, 1, 3, 0, 0, 0x0b]));
const { stop } = new WebAssembly.Instance(STOP).exports;

const encoder = new TextEncoder();
let feed = null; // takes the input of a live program

/** The stack grows down from its end, and what was never used is still zero. */
function stackUsed(memory) {
  const words = new BigUint64Array(memory.buffer, 0, STACK_BYTES / 8);
  const step = 65536 / 8;
  let [low, high] = [0, words.length / step]; // the lowest page that was used is in here
  while (low < high) {
    const middle = (low + high) >> 1;
    let used = false;
    for (let i = middle * step; i < (middle + 1) * step && !used; i++) used = words[i] !== 0n;
    if (used) high = middle;
    else low = middle + 1;
  }
  return (words.length / step - low) * 65536;
}

/** Global arrays only count where something was written, as elsewhere. */
function globalsUsed(memory, end) {
  let used = 0;
  for (let at = STACK_BYTES; at < end; at += 65536) {
    const words = new BigUint64Array(memory.buffer, at, 8192);
    for (let i = 0; i < 8192; i++) if (words[i] !== 0n) { used += 65536; break; }
  }
  return used;
}

async function run({ module, args, input = '', files, live, maxOutput }) {
  const out = new Output(maxOutput);
  const err = new Output(MAX_ERROR_BYTES);
  let memory;
  let instance;
  let ended = null; // why the program was stopped from here
  let startedAt = 0;
  let waited = 0;
  const end = (why) => {
    ended = why;
    stop();
  };

  let source = encoder.encode(input);
  let at = 0;
  let closed = !live;
  let wake = null;
  feed = live && ((message) => {
    if (message.text) {
      const more = encoder.encode(message.text);
      const joined = new Uint8Array(source.length - at + more.length);
      joined.set(source.subarray(at));
      joined.set(more, source.length - at);
      source = joined;
      at = 0;
    }
    closed ||= Boolean(message.end);
    wake?.();
  });
  const take = (target) => {
    const length = Math.min(target.length, source.length - at);
    // set() with a subarray is slow for the few bytes that some programs ask for
    if (length < 16) for (let i = 0; i < length; i++) target[i] = source[at + i];
    else target.set(source.subarray(at, at + length));
    at += length;
    return length;
  };
  const waitForInput = async (target) => {
    const since = performance.now();
    const [place, length] = [target.byteOffset, target.length];
    postMessage({ type: 'waiting' });
    while (at >= source.length && !closed) await new Promise((resolve) => { wake = resolve; });
    wake = null;
    waited += performance.now() - since;
    postMessage({ type: 'going' });
    return take(new Uint8Array(memory.buffer, place, length));
  };

  const decoders = live && [new TextDecoder(), new TextDecoder()];
  const calls = systemCalls({
    memory: () => memory,
    args: ['solution', ...(args || [])],
    files,
    // Only a live program can wait, and only for the first piece of what it asks for
    read: (target, more) => (at < source.length || closed || more ? take(target) : waitForInput(target)),
    write(isError, bytes) {
      if (live) {
        const text = decoders[isError ? 1 : 0].decode(bytes, { stream: true });
        if (text) postMessage({ type: 'output', isError, text });
      }
      if (!(isError ? err : out).add(bytes) && !isError) end({ outputLimited: true });
    },
    exit: (exitCode) => end({ exitCode }),
  });

  const least = () => {
    const { buffer } = memory;
    const total = buffer.byteLength;
    return Math.max(0, total - initial) + globalsUsed(memory, initial) + stackUsed(memory);
  };
  let initial = 0;
  const finish = (how) => {
    const elapsedMs = performance.now() - startedAt - waited;
    feed = null;
    postMessage({
      type: 'end',
      result: { exitCode: null, trap: '', outputLimited: false, ...how, stdout: live ? '' : out.text(), stderr: err.text(), elapsedMs, memoryBytes: memory ? least() : null },
    });
  };

  try {
    const imports = importsFor(module, { ...calls, ...(live ? { fd_read: new WebAssembly.Suspending(calls.fd_read) } : {}) });
    instance = await WebAssembly.instantiate(module, imports);
    memory = instance.exports.memory;
    connectStacks(instance.exports, { most: MAX_STACKS, onFull: () => finish({ trap: 'stack overflow' }) });
    initial = memory.buffer.byteLength;
    postMessage({ type: 'start' });
    startedAt = performance.now();
    await WebAssembly.promising(instance.exports._start)();
    finish({ exitCode: 0 });
  } catch (error) {
    finish(ended || { trap: error instanceof WebAssembly.Exception ? 'exception' : String(error?.message || error) });
  }
}

onmessage = ({ data }) => {
  if (data.module) void run(data);
  else feed?.(data);
};
