import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { compilerEnv, findLlvm } from './llvm.js';
import { EXE, IS_LINUX } from './platform.js';

export { explainReport } from './shared/reports.js';

/** Debug mode: extra checks compiled into the program, and their reports in plain words. */

/** How much longer a program may take with the checks on. */
export const DEBUG_TIME_FACTOR = 5;

/** `clang++` has `g++` in its name too, so this looks at the start of it. */
const isGcc = (compiler) => Boolean(compiler?.isGcc) && !/clang/.test(baseName(compiler.path));

/** The name of a file on this system or another: reports from Windows have both kinds of slashes. */
const baseName = (file) => path.win32.basename(file);

/**
 * In GCC's debug mode, trees and hash tables of pb_ds check themselves completely on every operation, which makes
 * 1000 insertions take minutes. These headers stand in front of the real ones and leave those checks out.
 */
let pbDsDir = '';
const PB_DS_HEADERS = ['assoc_container', 'hash_policy', 'list_update_policy', 'priority_queue', 'tag_and_trait', 'tree_policy', 'trie_policy'];
const PB_DS_MACROS = ['_GLIBCXX_DEBUG', '_GLIBCXX_DEBUG_ASSERT', '_GLIBCXX_DEBUG_ONLY'];
const pbDsHeader = (name) => [
  '#pragma GCC system_header',
  '#include <bits/stdc++.h>',
  '#include <debug/debug.h>',
  ...PB_DS_MACROS.flatMap((macro) => [`#pragma push_macro("${macro}")`, `#undef ${macro}`]),
  '#define _GLIBCXX_DEBUG_ASSERT(condition)',
  '#define _GLIBCXX_DEBUG_ONLY(statement)',
  `#include_next <ext/pb_ds/${name}.hpp>`,
  ...PB_DS_MACROS.map((macro) => `#pragma pop_macro("${macro}")`),
  '',
].join('\n');

/** Writes the headers, again if the system has cleaned up its temporary folder. Returns where they are. */
function pbDsHeaders() {
  // All users of a Linux share /tmp, so there nobody else may know the name in advance and put other headers in it.
  if (!pbDsDir || !fs.existsSync(pbDsDir)) pbDsDir = IS_LINUX ? fs.mkdtempSync(path.join(os.tmpdir(), 'cfse-debug-headers-')) : path.join(os.tmpdir(), 'cfse-debug-headers');
  const dir = path.join(pbDsDir, 'ext', 'pb_ds');
  for (const name of PB_DS_HEADERS) {
    const file = path.join(dir, `${name}.hpp`);
    const text = pbDsHeader(name);
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) continue;
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, text);
  }
  return pbDsDir;
}

// ---- What a compiler can do ----

/** Has an index and a sum to check. Without any, the linker does not notice that the library of the checks is missing. */
const CHECKED = 'int main(void) { volatile int n = 1; int a[3] = {0, 0, 0}; a[n] = n + 1; return a[n] - 2; }\n';
const tried = new Map();
/** GCC 15 has checks of the memory that never get going on macOS 26. */
const START_LIMIT_MS = 8000;

/**
 * Whether a program built with these flags starts. Versions of compilers know different flags, Linux has the libraries of the
 * checks in packages of their own, GCC for Windows has none, and some of them do not start on some kernels: trying tells it all.
 */
function works(compiler, language, flags) {
  const key = [compiler.path, language, ...flags].join('\n');
  if (!tried.has(key)) tried.set(key, tryFlags(compiler.path, language, flags));
  return tried.get(key);
}

function tryFlags(compiler, language, flags) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfse-flags-'));
  const options = { cwd: dir, env: compilerEnv(compiler), stdio: 'ignore', timeout: 20_000, windowsHide: true };
  try {
    const source = path.join(dir, language === 'c' ? 'try.c' : 'try.cpp');
    const program = path.join(dir, `try${EXE}`);
    fs.writeFileSync(source, CHECKED);
    return spawnSync(compiler, [...flags, source, '-o', program], options).status === 0 && spawnSync(program, { ...options, timeout: START_LIMIT_MS }).status === 0;
  } finally {
    // Windows holds on to a program for a moment after its end.
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); } catch { /* the system empties this folder */ }
  }
}

// ASan says the same as object-size, in more detail. Passing null with a length of 0 is harmless on every judge.
const ALL_CHECKS = ['-fsanitize=address,undefined,float-cast-overflow', '-fno-sanitize-recover=all', '-fno-sanitize=object-size,nonnull-attribute'];
const MEMORY_CHECKS = ['-fsanitize=address'];
const UNDEFINED_CHECKS = ['-fsanitize=undefined,float-cast-overflow', '-fno-sanitize-recover=all', '-fno-sanitize=object-size,nonnull-attribute'];
/** Without their library the checks can still stop the program, but not say why. vptr cannot do without it. */
const SILENT_CHECKS = ['-fsanitize-trap=all', '-fsanitize-undefined-trap-on-error']
  .map((trap) => ['-fsanitize=undefined,float-cast-overflow', '-fno-sanitize=object-size,nonnull-attribute,vptr', trap]);
/** Variables that were never set get a senseless value every time, so that they cannot work by luck. GCC knows this since version 12. */
const FILL_UNSET = '-ftrivial-auto-var-init=pattern';

function availableChecks(can) {
  if (can(...ALL_CHECKS, FILL_UNSET)) return [...ALL_CHECKS, FILL_UNSET];
  // Asked by itself first: some versions hang when they start, and each try has to wait for that.
  const memory = can(...MEMORY_CHECKS);
  const checks = memory && can(...ALL_CHECKS) ? ALL_CHECKS : [
    ...(memory ? MEMORY_CHECKS : []),
    ...([UNDEFINED_CHECKS, ...SILENT_CHECKS].find((flags) => can(...flags)) || []),
  ];
  return [...checks, ...(can(FILL_UNSET) ? [FILL_UNSET] : [])];
}

/**
 * Flags added after the usual ones. `compiler` is an option of `detectToolchains()`, with `path` and `isGcc`.
 * Tests say what a compiler `can` do.
 */
export function debugFlags({ language, compiler }, { platform = process.platform, can = (...flags) => works(compiler, language, flags) } = {}) {
  const gcc = isGcc(compiler);
  const mac = platform === 'darwin';
  return [
    '-g', '-O1', '-fno-omit-frame-pointer',
    // Clang for the Mac always has all of them. What an older GCC brings along does not start on every macOS.
    ...(mac && !gcc ? [...ALL_CHECKS, FILL_UNSET] : availableChecks(can)),
    // These passes of GCC see that such a variable was never set, and make up a convenient value instead.
    ...(gcc ? ['-fno-tree-ccp', '-fno-tree-fre'] : []),
    ...(language !== 'cpp' ? [] : [
      // Away from the Mac, clang mostly uses the standard library of GCC. The other one ignores its macro.
      ...(gcc || !mac ? ['-D_GLIBCXX_DEBUG', '-I', pbDsHeaders()] : []),
      ...(gcc ? [] : ['-D_LIBCPP_HARDENING_MODE=_LIBCPP_HARDENING_MODE_DEBUG']),
    ]),
  ];
}

/** clang does not find its own symbolizer everywhere, and without it reports have no line numbers. GCC needs none. */
function findSymbolizer(compiler) {
  const name = `llvm-symbolizer${EXE}`;
  if (isGcc(compiler) || !path.isAbsolute(compiler?.path || '')) return '';
  const beside = path.join(path.dirname(compiler.path), name);
  if (fs.existsSync(beside)) return beside;
  if (process.platform === 'darwin' || !fs.existsSync(compiler.path)) return '';
  // /usr/bin/clang++ of Linux is a link into /usr/lib/llvm-19/bin.
  const real = path.join(path.dirname(fs.realpathSync(compiler.path)), name);
  return fs.existsSync(real) ? real : findLlvm('llvm-symbolizer') || '';
}

/** One option for a sanitizer. `:` ends a value and is part of C:\..., so such values go in quotes. */
export const sanitizerOption = (name, value) => `${name}=${/[\s:,]/.test(value) ? `"${value}"` : value}`;

/** Environment variables for the program. */
export function debugEnv({ compiler }) {
  const symbolizer = findSymbolizer(compiler);
  const common = [
    // Ending with an exit code instead of a crash keeps macOS from writing a crash report, which takes seconds.
    'abort_on_error=0',
    // Where only the tools of GCC are installed, addr2line knows the lines too.
    symbolizer ? sanitizerOption('external_symbolizer_path', symbolizer) : 'allow_addr2line=1',
  ];
  return {
    // handle_abort: the checks of the standard library only call abort(). This adds where they were called from.
    // detect_stack_use_after_return: on by default on Linux, where it makes deep recursion 40 times slower.
    ASAN_OPTIONS: [...common, 'handle_abort=1', 'detect_leaks=0', 'detect_stack_use_after_return=0', 'print_legend=0', 'dump_registers=0'].join(':'),
    UBSAN_OPTIONS: [...common, 'print_stacktrace=1'].join(':'),
  };
}
