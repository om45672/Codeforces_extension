/**
 * Puts the C++ compiler into the extension, at extension/engine/llvm/: Clang and LLD as WebAssembly, the C and C++ standard
 * libraries for programs that run in the browser, pb_ds of GCC and testlib. `npm run compiler` does it once; later builds keep it.
 *
 *   @yowasp/clang (npm)       clang and wasm-ld 22, compiled to WebAssembly
 *   wasi-sdk (GitHub)         libc and libc++ with exceptions, from the same version of LLVM
 *   vendor/gcc                pb_ds, unchanged
 *   vendor/compiler           bits/stdc++.h and what else solutions expect of GCC, the support library of the engine, and what
 *                             unpacks the compiler in the browser
 *   binaryen (npm)            wasm-opt, which slim.mjs uses. It does not end up in the extension
 *
 * The result is about 15 MB, so it is not in git: this script pins every download by its checksum. Without it the extension
 * still works, and runs code with the local runner only. Headers compiled ahead, 20 MB each, are not part of it: the extension
 * makes them on the user's computer, see headers.js.
 */
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { HEADERS } from './extension/engine/compile.js';
import { deepenStack } from './extension/engine/deepStack.js';
import { pack, slimDown } from './slim.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
export const COMPILER_DIR = path.join(ROOT, 'extension', 'engine', 'llvm');
const CACHE = path.join(ROOT, 'node_modules', '.cache', 'cf-side-editor');
const TARGET = 'wasm32-wasip1';

const DOWNLOADS = {
  clang: {
    url: 'https://registry.npmjs.org/@yowasp/clang/-/clang-22.0.0-git20695-13.tgz',
    sha256: '1fb5582be2ef27b0d2452ea5972b59bbc64b6cbbf99c33c4ac3510c60f3f56d6',
  },
  sysroot: {
    url: 'https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-33/wasi-sysroot-33.0+m.tar.gz',
    sha256: '063bc1b56582b9923e08ac9b89e58789618d851763f01530b3ff20b9e5df0ca3',
  },
  binaryen: {
    url: 'https://registry.npmjs.org/binaryen/-/binaryen-134.0.0.tgz',
    sha256: '2b6d8f751d06b3631dc3ee7ffc91d5d76c13eb6352fb3743e98858036cb9705e',
  },
};
/** Clang's own headers that are not for one kind of processor or graphics card. */
const CLANG_HEADERS = /^(__float_|__std|__stddef|float\.h|stddef|stdarg|stdbool|stdint|stdalign|stdatomic|stdnoreturn|stdckdint|stdcountof|limits\.h|iso646|inttypes|tgmath|varargs|wasm_simd128|builtins)/;
const LIBRARIES = ['crt1-command.o', 'libc.a', 'libc-printscan-long-double.a', 'libm.a', 'libpthread.a', 'libwasi-emulated-getpid.a', 'libwasi-emulated-mman.a', 'libwasi-emulated-process-clocks.a', 'libwasi-emulated-signal.a'];

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

/** Unpacks a download into a new folder and returns that. The archive itself is kept for the next time. */
async function fetchArchive(name, staging) {
  const { url, sha256: expected } = DOWNLOADS[name];
  const file = path.join(CACHE, `${name}-${expected.slice(0, 16)}.tgz`);
  if (!fs.existsSync(file) || sha256(fs.readFileSync(file)) !== expected) {
    console.log(`Downloading ${url}`);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    const bytes = Buffer.from(await res.arrayBuffer());
    if (sha256(bytes) !== expected) throw new Error(`${url} is not the file it should be: ${sha256(bytes)}`);
    fs.mkdirSync(CACHE, { recursive: true });
    fs.writeFileSync(file, bytes);
  }
  const dir = path.join(staging, name);
  fs.mkdirSync(dir);
  execFileSync('tar', ['-xzf', file, '-C', dir, '--strip-components=1']);
  return dir;
}

function replaceOnce(file, from, to) {
  const text = fs.readFileSync(file, 'utf8');
  if (text.split(from).length !== 2) throw new Error(`${path.basename(file)} has changed: ${from}`);
  fs.writeFileSync(file, text.replace(from, () => to));
}

const copy = (from, to, filter = () => true) => fs.cpSync(from, to, { recursive: true, dereference: true, filter: (f) => filter(path.relative(from, f)) });

/** The folder that the compiler sees as /usr. */
function assemble(usr, { clang, sysroot }) {
  const own = path.join(usr, 'include');
  const cxx = path.join(own, 'c++', 'v1');
  const libc = path.join(own, TARGET);
  const lib = path.join(usr, 'lib', TARGET);
  for (const dir of [own, lib, path.join(usr, 'lib', 'wasm32-unknown-wasip1')]) fs.mkdirSync(dir, { recursive: true });

  const original = path.join(clang, 'original');
  fs.mkdirSync(original);
  execFileSync('tar', ['-xf', path.join(clang, 'gen', 'llvm-resources.tar'), '-C', original]);
  for (const name of fs.readdirSync(path.join(original, 'include'))) if (CLANG_HEADERS.test(name)) copy(path.join(original, 'include', name), path.join(own, name));
  copy(path.join(original, 'lib', 'wasm32-unknown-wasip1', 'libclang_rt.builtins.a'), path.join(usr, 'lib', 'wasm32-unknown-wasip1', 'libclang_rt.builtins.a'));

  const headers = path.join(sysroot, 'include', TARGET);
  copy(headers, libc, (f) => !/^(eh|noeh)(\/|\\|$)/.test(f));
  copy(path.join(headers, 'eh', 'c++', 'v1'), cxx, (f) => !/^__cxx03(\/|\\|$)/.test(f));
  for (const name of fs.readdirSync(path.join(headers, 'eh'))) if (name.endsWith('.h')) copy(path.join(headers, 'eh', name), path.join(libc, name));
  for (const name of LIBRARIES) copy(path.join(sysroot, 'lib', TARGET, name), path.join(lib, name));
  for (const name of ['libc++.a', 'libc++abi.a', 'libunwind.a']) copy(path.join(sysroot, 'lib', TARGET, 'eh', name), path.join(lib, name));

  copy(path.join(ROOT, 'vendor', 'gcc', 'ext'), path.join(cxx, 'ext'));
  for (const name of fs.readdirSync(path.join(ROOT, 'vendor', 'compiler', 'include'))) {
    // Intrinsics are for C too, everything else is for C++
    copy(path.join(ROOT, 'vendor', 'compiler', 'include', name), path.join(name.endsWith('.h') ? own : cxx, name));
  }
  copy(path.join(ROOT, 'native-host', 'testlib', 'testlib.h'), path.join(usr, 'share', 'testlib', 'testlib.h'));

  // What newer versions of C++ removed, such as random_shuffle and unary_function, GCC still has in all of them.
  const removed = new Set(filesUnder(cxx).filter((f) => !f.startsWith('ext/')).flatMap((f) => fs.readFileSync(path.join(cxx, f), 'utf8').match(/_LIBCPP_ENABLE_CXX\d+_REMOVED_\w+/g) || []));
  if (!removed.has('_LIBCPP_ENABLE_CXX17_REMOVED_RANDOM_SHUFFLE')) throw new Error('libc++ has other names for what was removed');
  const config = path.join(cxx, '__config_site');
  fs.appendFileSync(config, `\n${[...removed].sort().map((name) => `#define ${name}\n`).join('')}`);

  // GCC's bitset can look for the next bit that is set.
  replaceOnce(path.join(cxx, 'bitset'), '  // element access:\n  // TODO(LLVM 24)', `  _LIBCPP_HIDE_FROM_ABI size_t _Find_first() const _NOEXCEPT { return __find_from(0); }
  _LIBCPP_HIDE_FROM_ABI size_t _Find_next(size_t __pos) const _NOEXCEPT { return __pos + 1 < _Size ? __find_from(__pos + 1) : _Size; }
  _LIBCPP_HIDE_FROM_ABI size_t __find_from(size_t __pos) const _NOEXCEPT {
    return std::find(__base::__make_iter(__pos), __base::__make_iter(_Size), true) - __base::__make_iter(0);
  }

  // element access:\n  // TODO(LLVM 24)`);
  // Some programs ask for a bigger stack. They have one already.
  replaceOnce(path.join(libc, 'sys', 'resource.h'), '#include <__header_sys_resource.h>', `#include <__header_sys_resource.h>
typedef unsigned long long rlim_t;
struct rlimit { rlim_t rlim_cur, rlim_max; };
#define RLIM_INFINITY (~0ULL)
#define RLIMIT_STACK 3
#define RLIMIT_AS 9
static inline int getrlimit(int __what, struct rlimit *__limit) { (void)__what; __limit->rlim_cur = __limit->rlim_max = 268435456; return 0; }
static inline int setrlimit(int __what, const struct rlimit *__limit) { (void)__what; (void)__limit; return 0; }`);
}

/**
 * Clang recurses deeply itself, and a worker has half a megabyte of stack: too little for some solutions of 20 lines. So it gets
 * stacks that grow, like the programs it makes. And the files it writes grow by doubling: an object file holds every zero of a
 * global array, and one of 100 MB took minutes when each piece of 4 KB made a new copy.
 */
function improve(gen) {
  const core = path.join(gen, 'llvm.core.wasm');
  fs.writeFileSync(core, deepenStack(new Uint8Array(fs.readFileSync(core)), { sparse: 4 }));
  const bundle = path.join(gen, 'bundle.js');
  const patch = (from, to) => replaceOnce(bundle, from, to);
  const text = fs.readFileSync(bundle, 'utf8');
  fs.writeFileSync(bundle, `import { connectStacks } from '../deepStack.js';\nimport { fetchUnpacked } from '../unpack.js';\n${text}`);
  patch('await fetch3(new URL("./llvm.core.wasm", import.meta.url))', 'await fetchUnpacked("llvm.core.wasm", fetch3)');
  patch('await fetch3(new URL("./llvm-resources.tar", import.meta.url))', 'await fetchUnpacked("llvm-resources.tar", fetch3)');
  // The page keeps the compiled modules, see programs.js
  patch('var modules = async (fetch3) => ({', 'var given = null;\nexport const useModules = (modules2) => { given = modules2; };\nvar modules = async (fetch3) => given ?? ({');
  patch('    run023Run = exports2["wasi:cli/run@0.2.3#run"];\n', '    connectStacks(exports1);\n    run023Run = WebAssembly.promising(exports2["wasi:cli/run@0.2.3#run"]);\n');
  patch('    function run() {\n', '    async function run() {\n');
  patch('const ret = run023Run();', 'const ret = await run023Run();');
  patch('const runCommand = (wasmCommand) => {', 'const runCommand = async (wasmCommand) => {');
  patch('        wasmCommand.run.run();', '        await wasmCommand.run.run();');
  patch(`    const newData = new Uint8Array(Math.max(this.file.data.length, offset + contents.length));
    newData.set(this.file.data);
    newData.subarray(offset).set(contents);
    this.file.data = newData;
`, `    const end = offset + contents.length;
    const { data } = this.file;
    if (end > data.length) {
      let room = this.file.room;
      if (!room || room.buffer !== data.buffer || room.length < end) {
        room = new Uint8Array(Math.max(end, data.length * 2));
        room.set(data);
        this.file.room = room;
      } else room.fill(0, data.length, end);
      this.file.data = room.subarray(0, end);
    }
    this.file.data.set(contents, offset);
`);
}

/** The libraries come with a lot of data for debuggers, which linking (`-s` in compile.js) would drop from every program. */
async function stripLibraries(usr, runLLVM) {
  for (const file of filesUnder(usr).filter((f) => /\.(a|o)$/.test(f))) {
    const full = path.join(usr, file);
    let said = '';
    // It writes the file and then cannot set its permissions, which do not exist here. Any other message is a real one.
    const out = await runLLVM(['strip', '--strip-debug', '-o', 'out', 'library'], { library: new Uint8Array(fs.readFileSync(full)) }, { stderr: (b) => { if (b) said += Buffer.from(b).toString(); }, fetchProgress() {}, decodeASCII: false }).catch((err) => err.files);
    if (said.replace(/^strip: error: 'out': Function not implemented\s*$/, '') || !out?.out?.length) throw new Error(`${file} could not be stripped: ${said}`);
    fs.writeFileSync(full, out.out);
  }
}

/** The decoder for what slim.mjs packs, also made by this compiler. */
async function makeDecoder(runClang) {
  const from = path.join(ROOT, 'vendor', 'compiler', 'unxz');
  const files = Object.fromEntries(fs.readdirSync(from).map((name) => [name, fs.readFileSync(path.join(from, name), 'utf8')]));
  const args = ['clang', '-O2', '-Wall', '-mbulk-memory', '-nostartfiles', '-nodefaultlibs', '-DXZ_DEC_SINGLE', '-Wl,--no-entry,-s', 'unxz.c', '-o', 'unxz.wasm'];
  return (await runClang(args, files, { fetchProgress() {} }))['unxz.wasm'];
}

function filesUnder(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap((e) => (e.isDirectory() ? filesUnder(path.join(dir, e.name), base) : [path.relative(base, path.join(dir, e.name)).replaceAll('\\', '/')]));
}

const asTree = (dir) => {
  const root = {};
  for (const file of filesUnder(dir)) {
    const parts = file.split('/');
    let at = root;
    for (const part of parts.slice(0, -1)) at = at[part] ??= {};
    at[parts.at(-1)] = new Uint8Array(fs.readFileSync(path.join(dir, file)));
  }
  return root;
};

/** A plain tar with nothing in it that differs from one computer to the next. */
function tar(dir) {
  const parts = [];
  const add = (name, bytes, folder) => {
    const header = Buffer.alloc(512);
    let prefix = '';
    if (name.length > 100) {
      const cut = name.lastIndexOf('/', name.length - 2);
      prefix = name.slice(0, cut);
      name = name.slice(cut + 1);
      if (name.length > 100 || prefix.length > 155) throw new Error(`Name too long for tar: ${prefix}/${name}`);
    }
    header.write(name, 0);
    header.write(folder ? '0000755\0' : '0000644\0', 100);
    header.write('0000000\0', 108);
    header.write('0000000\0', 116);
    header.write(`${bytes.length.toString(8).padStart(11, '0')}\0`, 124);
    header.write('00000000000\0', 136);
    header.write('        ', 148);
    header.write(folder ? '5' : '0', 156);
    header.write('ustar\0', 257);
    header.write('00', 263);
    header.write(prefix, 345);
    header.write(`${header.reduce((sum, b) => sum + b, 0).toString(8).padStart(6, '0')}\0 `, 148);
    parts.push(header, bytes, Buffer.alloc((512 - (bytes.length % 512)) % 512));
  };
  const folders = new Set();
  for (const file of filesUnder(dir)) {
    const steps = file.split('/').slice(0, -1);
    steps.forEach((_, i) => {
      const folder = steps.slice(0, i + 1).join('/');
      if (!folders.has(folder)) add(folder, Buffer.alloc(0), true);
      folders.add(folder);
    });
    add(file, fs.readFileSync(path.join(dir, file)), false);
  }
  return Buffer.concat([...parts, Buffer.alloc(1024)]);
}

/** What the compiler is made of. A build with something else is made again. */
export function recipe() {
  const hash = crypto.createHash('sha256').update(JSON.stringify([DOWNLOADS, HEADERS])).update(fs.readFileSync(fileURLToPath(import.meta.url))).update(fs.readFileSync(path.join(ROOT, 'slim.mjs')));
  for (const dir of ['vendor/gcc/ext', 'vendor/compiler']) for (const file of filesUnder(path.join(ROOT, dir)).filter((f) => !f.endsWith('.md'))) hash.update(file).update(fs.readFileSync(path.join(ROOT, dir, file)));
  return hash.update(fs.readFileSync(path.join(ROOT, 'extension/engine/deepStack.js'))).update(fs.readFileSync(path.join(ROOT, 'native-host/testlib/testlib.h'))).digest('hex');
}

const ABOUT = path.join(COMPILER_DIR, 'about.json');
export const hasCompiler = () => fs.existsSync(ABOUT) && JSON.parse(fs.readFileSync(ABOUT, 'utf8')).recipe === recipe();

export async function makeCompiler() {
  if (hasCompiler()) return;
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'cfse-compiler-'));
  try {
    const clang = await fetchArchive('clang', staging);
    const sysroot = await fetchArchive('sysroot', staging);
    const usr = path.join(staging, 'usr');
    assemble(usr, { clang, sysroot });

    // The support library is compiled by the very compiler it is for.
    const { runClang, runLLVM } = await import(pathToFileURL(path.join(clang, 'gen', 'bundle.js')).href);
    const support = path.join(ROOT, 'vendor', 'compiler', 'support');
    const own = asTree(usr);
    for (const file of fs.readdirSync(support)) {
      const cxx = file.endsWith('.cc');
      const args = [cxx ? 'clang++' : 'clang', '-O2', '-Wall', '-c', ...(cxx ? ['-fwasm-exceptions', '-mllvm', '-wasm-use-legacy-eh=false', '-nostdinc++', '-isystem', 'own/include/c++/v1'] : []), '-nostdlibinc', '-isystem', `own/include/${TARGET}`, file, '-o', 'out.o'];
      let said = '';
      const out = await runClang(args, { own, [file]: fs.readFileSync(path.join(support, file), 'utf8') }, { stderr: (b) => { if (b) said += Buffer.from(b).toString(); }, fetchProgress() {} }).catch((err) => { throw new Error(`${file}: ${err.message}\n${said}`); });
      if (said.trim()) console.log(said);
      fs.mkdirSync(path.join(usr, 'lib', 'cfse'), { recursive: true });
      fs.writeFileSync(path.join(usr, 'lib', 'cfse', file.replace(/\.\w+$/, '.o')), out['out.o']);
    }

    for (const [name, header] of Object.entries(HEADERS)) fs.writeFileSync(path.join(usr, 'lib', 'cfse', `ahead-${name}.h`), `#include ${header}\n`);
    await stripLibraries(usr, runLLVM);
    const decoder = await makeDecoder(runClang);

    slimDown(path.join(clang, 'gen', 'llvm.core.wasm'), path.join(await fetchArchive('binaryen', staging), 'bin', 'wasm-opt'));
    improve(path.join(clang, 'gen'));
    fs.rmSync(COMPILER_DIR, { recursive: true, force: true });
    fs.mkdirSync(COMPILER_DIR, { recursive: true });
    for (const file of fs.readdirSync(path.join(clang, 'gen'))) if (/^bundle\.js$|\.core\d\.wasm$/.test(file)) fs.copyFileSync(path.join(clang, 'gen', file), path.join(COMPILER_DIR, file));
    fs.writeFileSync(path.join(COMPILER_DIR, 'unxz.wasm'), decoder);
    const large = { 'llvm.core.wasm': fs.readFileSync(path.join(clang, 'gen', 'llvm.core.wasm')), 'llvm-resources.tar': tar(usr) };
    for (const [name, bytes] of Object.entries(large)) fs.writeFileSync(path.join(COMPILER_DIR, `${name}.xz`), pack(bytes));
    const sizes = Object.fromEntries(Object.entries(large).map(([name, bytes]) => [name, bytes.length]));
    fs.writeFileSync(ABOUT, `${JSON.stringify({ compiler: 'Clang 22', recipe: recipe(), sizes }, null, 2)}\n`);
    const size = fs.readdirSync(COMPILER_DIR).reduce((sum, f) => sum + fs.statSync(path.join(COMPILER_DIR, f)).size, 0);
    console.log(`Made ${path.relative(process.cwd(), COMPILER_DIR)} (${(size / 1e6).toFixed(0)} MB)`);
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await makeCompiler();
