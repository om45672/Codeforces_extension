/**
 * Makes the compiler of the extension small without changing what it can do. compiler.mjs calls it.
 *
 * The Clang we get is built with the internal checks of LLVM's developers: 200,000 places that stop the compiler with the name of
 * a source file when LLVM has a bug. Official releases have none of them. Here each still stops the compiler, but without its
 * text. Then wasm-opt tidies up, and xz packs the result far better than a zip can. extension/engine/unpack.js opens it again.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { instruction, Reader, readSections, SECTION } from './extension/engine/deepStack.js';

const [CALL, CONST, UNREACHABLE, NOP] = [0x10, 0x41, 0x00, 0x01];
const SOURCE_FILE = /\/llvm-src\/\S+\.(cpp|h|inc|def|td)$/;

/** Only what the compiler uses already, so it needs no newer browser. */
const FEATURES = ['--mvp-features', ...['bulk-memory', 'bulk-memory-opt', 'sign-ext', 'nontrapping-float-to-int', 'mutable-globals', 'multivalue', 'reference-types', 'exception-handling', 'call-indirect-overlong', 'extended-const'].map((name) => `--enable-${name}`)];
/** -Oz takes many times as long, and what it makes is larger once it is packed. */
const PASSES = ['dce', 'vacuum', 'duplicate-function-elimination', 'optimize-instructions', 'simplify-locals', 'remove-unused-brs', 'vacuum', 'coalesce-locals', 'reorder-locals', 'merge-blocks', 'vacuum', 'remove-unused-module-elements'].map((name) => `--${name}`);

function signed(bytes, pos) {
  let value = 0;
  let shift = 0;
  let byte;
  do {
    byte = bytes[pos++];
    value |= (byte & 0x7f) << shift;
    shift += 7;
  } while (byte & 0x80);
  if (shift < 32 && byte & 0x40) value |= -1 << shift;
  return value >>> 0;
}

/** The fixed offset of an instruction that reads or writes memory, whose operands start at `pos`. */
function offsetAt(bytes, pos) {
  const r = new Reader(bytes, pos);
  if (r.u32() & 0x40) r.leb();
  return r.u32();
}

/** Takes the text out of the internal checks, in place. Returns how many there were. */
export function removeAssertions(bytes) {
  const sections = readSections(bytes);
  const data = sections.get(SECTION.data);
  const segments = [];
  const r = new Reader(bytes, data.pos, data.end);
  for (let n = r.u32(); n; n--) {
    if (r.u32() !== 0) throw new Error('Unknown WebAssembly data segment');
    const from = signed(bytes, r.pos + 1);
    r.constExpr();
    const length = r.u32();
    segments.push({ from, to: from + length, pos: r.pos });
    r.pos += length;
  }
  const placeOf = (address) => {
    const s = segments.find(({ from, to }) => address >= from && address < to);
    return s ? s.pos + address - s.from : -1;
  };
  const textAt = (address) => {
    const start = placeOf(address);
    return start < 0 ? '' : Buffer.from(bytes.subarray(start, bytes.indexOf(0, start))).toString('latin1');
  };
  const isSource = new Map();
  const isSourceFile = (address) => {
    if (!isSource.has(address)) isSource.set(address, SOURCE_FILE.test(textAt(address)));
    return isSource.get(address);
  };

  // Every address the rest of the program mentions, by its place in the file
  const used = new Uint8Array(bytes.length);
  const use = (address) => {
    const place = placeOf(address);
    if (place >= 0) used[place] = 1;
  };
  const texts = new Set();
  let count = 0;
  const code = sections.get(SECTION.code);
  const c = new Reader(bytes, code.pos, code.end);
  c.list(() => {
    const size = c.u32();
    const end = c.pos + size;
    c.list(() => { c.u32(); c.byte(); });
    let constants = [];
    while (c.pos < end) {
      const at = c.pos;
      const op = instruction(c, () => {});
      if (op === CONST) {
        constants.push({ at, value: signed(bytes, at + 1) });
        continue;
      }
      if (op === CALL && bytes[c.pos] === UNREACHABLE) {
        // __assert_fail(what, file, line, function) or llvm_unreachable_internal(what, file, line)
        const taken = [4, 3].find((n) => constants.length >= n && isSourceFile(constants.at(1 - n).value));
        if (taken) {
          const args = constants.splice(-taken);
          for (const { value } of args) if (placeOf(value) >= 0) texts.add(value);
          bytes[args[0].at] = UNREACHABLE;
          bytes.fill(NOP, args[0].at + 1, c.pos);
          count += 1;
        }
      }
      for (const { value } of constants) use(value);
      constants = [];
      if (op >= 0x28 && op <= 0x3e) use(offsetAt(bytes, at + 1));
      else if (op === 0xfd || op === 0xfe) {
        const sub = new Reader(bytes, at + 1);
        sub.u32();
        if (sub.pos < c.pos) use(offsetAt(bytes, sub.pos));
      }
    }
  });
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  for (const { from, to, pos } of segments) for (let a = (from + 3) & ~3; a + 4 <= to; a += 4) use(view.getUint32(pos + a - from, true));

  // The linker lets a text start in the middle of a longer one, so all of that has to be unused.
  for (const address of texts) {
    let start = placeOf(address);
    const end = bytes.indexOf(0, start);
    const first = start;
    while (bytes[start - 1]) start -= 1;
    if (!used.subarray(start, end + 1).includes(1)) bytes.fill(0, first, end);
  }
  return count;
}

/** Makes the compiler itself smaller, in its file. `wasmOpt` is the script of the package binaryen. */
export function slimDown(file, wasmOpt) {
  const bytes = new Uint8Array(fs.readFileSync(file));
  const count = removeAssertions(bytes);
  if (count < 200_000) throw new Error(`Only ${count} internal checks found: this is another build of Clang`);
  fs.writeFileSync(file, bytes);
  console.log('Optimizing the compiler, which takes two or three minutes');
  execFileSync(process.execPath, [wasmOpt, ...FEATURES, file, ...PASSES, '-o', file], { stdio: ['ignore', 'inherit', 'inherit'] });
}

/** `xz` comes with Unix, also on Windows, where MSYS2 has it. The decoder knows this checksum only. */
export const pack = (bytes) => execFileSync('xz', ['--format=xz', '--check=crc32', '--lzma2=preset=9e,lc=4,pb=0', '--threads=1', '--stdout'], { input: bytes, maxBuffer: 2 ** 30, env: { ...process.env, XZ_OPT: '', XZ_DEFAULTS: '' } });
