import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { compilerEnv, findLlvm } from './llvm.js';
import { EXE, IS_LINUX } from './platform.js';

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

// ---- Reports in plain words ----

const oneLine = (text) => text.replace(/\s+/g, ' ').trim();
const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const elements = (n) => (Number(n) === 0 ? 'which is empty' : `which has ${n} element${Number(n) === 1 ? '' : 's'}`);
/** GCC writes `long long int`, people write `long long`. */
const typeName = (type) => type.replace(/\b(long|short)( unsigned)? int\b/g, '$1$2').replace(/^(?:struct|class) /, '');

/** What -ftrivial-auto-var-init and ASan's malloc leave in memory nobody wrote to: 0xFE (GCC), 0xAA (clang), 0xBE (malloc). */
const UNSET = ['fe', 'aa', 'be'].flatMap((byte) => [32, 64].flatMap((bits) => {
  const value = BigInt(`0x${byte.repeat(bits / 8)}`);
  return [value, BigInt.asIntN(bits, value)];
}));
const withUnsetHint = (text) => {
  // A little arithmetic may have been done with it since, such as adding a loop counter.
  const fromUnset = (n) => n.length > 8 && UNSET.some((u) => BigInt(n) - u < 1000000n && u - BigInt(n) < 1000000n);
  return (text.match(/-?\d+/g) || []).some(fromUnset) ? `${text}. A number like that comes from a variable that was never set` : text;
};

const UNDEFINED = [
  [/^signed integer overflow: (.+) cannot be represented in type '(.+)'/, (m) => `Integer overflow: ${m[1]} does not fit in ${typeName(m[2])}`],
  [/^negation of (\S+) cannot be represented in type '(.+?)'/, (m) => `Integer overflow: -(${m[1]}) does not fit in ${typeName(m[2])}`],
  [/^division of (\S+) by (\S+) cannot be represented in type '(.+)'/, (m) => `Integer overflow: ${m[1]} / ${m[2]} does not fit in ${typeName(m[3])}`],
  [/^left shift of (\S+) by (\S+) places cannot be represented in type '(.+)'/, (m) => `Integer overflow: ${m[1]} << ${m[2]} does not fit in ${typeName(m[3])}`],
  [/^division by zero/, () => 'Division by zero'],
  [/^shift exponent (-\d+) is negative/, (m) => `Shift by a negative number of bits: ${m[1]}`],
  [/^shift exponent (\d+) is too large for (\d+)-bit type '(.+)'/, (m) => `Shift by ${m[1]} bits, but ${typeName(m[3])} only has ${m[2]}`],
  [/^left shift of negative value (\S+)/, (m) => `Shifts a negative number: ${m[1]}`],
  [/^index (-?\d+) out of bounds for type '[^'[]*\[(\d+)\]/, (m) => `Index ${m[1]} is outside the array, ${elements(m[2])}`],
  [/^index (-?\d+) out of bounds/, (m) => `Index ${m[1]} is outside the array`],
  [/\bnull pointer/, () => 'Uses a null pointer'],
  [/^(?:pointer index expression|addition of unsigned offset|subtraction of unsigned offset|applying)/, () => 'A pointer was moved far outside its array'],
  [/misaligned address/, () => 'Uses a pointer or iterator that does not point to a proper value'],
  [/^load of value (\S+?),? which is not a valid value for type '(.+)'/, (m) => `Uses a ${typeName(m[2])} that was never set: it holds ${m[1]}`],
  [/^execution reached the end of a value-returning function/, () => 'A function ends without returning a value'],
  [/^execution reached an unreachable program point/, () => 'Reached code that was marked as unreachable'],
  [/^variable length array bound evaluates to non-positive value (\S+)/, (m) => `An array has a size of ${m[1]}`],
  [/^(\S+) is outside the range of representable values of type '(.+)'/, (m) => `${m[1]} does not fit in ${typeName(m[2])}`],
  [/^passing zero to (?:__builtin_)?(\w+?)(?:\(\))?,/, (m) => `__builtin_${m[1]}(0) has no defined result`],
];

/** Assertions of GCC's debug mode. `container` is the name of the container, if the report has it. */
const LIBSTDCXX = [
  [/out-of-bounds index (-?\d+), but container only holds (\d+) elements/, (m, container) => `Index ${m[1]} is outside the ${container}, ${elements(m[2])}`],
  [/access an element in an empty container/, (m, container) => `Takes an element from an empty ${container}`],
  [/dereference a past-the-end iterator/, () => 'Reads *end(): the iterator is past the last element'],
  [/singular iterator|singular value-initialized iterator/, () => 'Uses an iterator that was never set, or is no longer valid because its container changed'],
  [/increment a past-the-end iterator/, () => 'Moves an iterator past end()'],
  [/decrement a (?:dereferenceable \()?start-of-sequence/, () => 'Moves an iterator before begin()'],
  [/erase from container with a past-the-end/, () => 'Erases end(), which is not an element'],
  [/attempt to (?:advance|subscript)/, () => 'Moves an iterator outside its container'],
  [/iterator range .*are not (?:sorted|partitioned)/, () => 'The range is not sorted, and this function needs it sorted'],
  [/irreflexive requirements/, () => 'The comparison says that an element is less than itself. Use <, not <='],
  [/requires a valid iterator range/, () => 'The two iterators are not a valid range'],
];

const EXCEPTIONS = [
  [/out_of_range: (\w+)\b.*\(which is (\d+)\) >=? this->size\(\) \(which is (\d+)\)/, (m) => `Index ${m[2]} is outside the ${m[1] === 'basic_string' ? 'string' : m[1]}, ${elements(m[3])}`],
  [/out_of_range: (?:_Map_base::at|(?:unordered_)?map::at)/, () => 'at() was asked for a key that is not in the map'],
  [/(?:invalid_argument): (sto\w+)/, (m) => `${m[1]} was given text that is not a number`],
  [/(?:out_of_range): (sto\w+)/, (m) => `${m[1]} was given a number that is too large`],
  [/out_of_range: (vector|basic_string|string|deque|array|bitset)\b/, (m) => `A position outside the ${m[1] === 'basic_string' ? 'string' : m[1]} was asked for`],
  [/length_error/, () => 'A container was given a size that is negative or far too large'],
  [/bad_alloc|bad_array_new_length/, () => 'Asked for more memory than there is. The size may be negative or never set'],
];

/** The container a header of the standard library is about: debug/vector, basic_string.h, stl_queue.h. */
const containerOf = (file) => {
  const name = baseName(file).replace(/^(?:basic|stl)_|(?:_base)?\.h$/g, '');
  return ['vector', 'bvector', 'deque', 'array', 'string', 'string_view', 'bitset', 'queue', 'stack', 'list', 'span'].includes(name) ? name.replace('bvector', 'vector') : '';
};

const translate = (table, text, ...more) => {
  for (const [pattern, say] of table) {
    const m = pattern.exec(text);
    if (m) return say(m, ...more);
  }
  return '';
};

function explainMemory(kind, report) {
  const access = /^(READ|WRITE) of size/m.exec(report)?.[1];
  const uses = { READ: 'Reads', WRITE: 'Writes' }[access] || 'Uses';
  if (/-overflow$|-underflow$/.test(kind) && !/^stack-overflow$/.test(kind)) {
    if (kind === 'container-overflow') return `${uses} an element that is not in the container`;
    // The report lists every variable nearby. The closest one is meant, and of two as close the one that ends there.
    const near = [...report.matchAll(/is located (\d+) bytes (before|after|to the left of|to the right of) (?:global variable '(.+?)')?/g)]
      .map(([, distance, side, name]) => ({ distance: Number(distance), before: /before|left/.test(side), name }))
      .sort((a, b) => a.distance - b.distance || a.before - b.before)[0];
    const local = /'([^']+)'(?: \(line \d+\))? <== Memory access at offset \d+ (under|over)flows/.exec(report);
    const before = local ? local[2] === 'under' : near ? near.before : /-underflow$/.test(kind);
    return `${uses} ${before ? 'before the start' : 'past the end'} of ${local?.[1] || near?.name || 'an array'}`;
  }
  switch (kind) {
    case 'stack-overflow': return 'The stack is full: the recursion never ends, or is too deep for debug mode';
    case 'heap-use-after-free': return `${uses} memory that was already freed`;
    case 'stack-use-after-return': case 'stack-use-after-scope': return `${uses} a local variable that no longer exists`;
    case 'attempting': return /double-free/.test(report) ? 'Frees the same memory twice' : 'Frees memory that new or malloc did not give out';
    case 'alloc-dealloc-mismatch': return 'Memory is freed in another way than it was made. Pair new with delete, new[] with delete[], malloc with free';
    case 'requested': case 'allocation-size-too-big': case 'calloc-overflow': case 'out-of-memory':
      return 'Asked for more memory than there is. The size may be negative or never set';
    case 'memcpy-param-overlap': case 'strcpy-param-overlap': return 'Copies memory onto itself. Use memmove';
    case 'negative-size-param': return 'A memory function was given a negative size';
    case 'ABRT': return 'The program called abort()';
    case 'illegal-instruction': return TRAPPED;
    case 'int-divide-by-zero': case 'FPE': return 'Division by zero';
    case 'SEGV': case 'BUS': case 'access-violation': {
      const address = /on unknown address (0x[0-9a-f]+)/.exec(report)?.[1];
      return address && Number(address) < 4096 ? 'Uses a null pointer' : `${uses} memory that does not belong to the program`;
    }
    default: return `Memory error: ${kind.replaceAll('-', ' ')}`;
  }
}

/** The kinds of report. The one that comes first in the output is the cause, the ones after it are consequences. */
const REPORTS = [
  {
    pattern: /(?:([^\s:]{1,300}):(\d+):(\d+)|<unknown>): runtime error: (.+)/,
    explain: (m) => withUnsetHint(translate(UNDEFINED, m[4]) || sentence(m[4])),
    at: (m, fileName) => (m[1] && baseName(m[1]) === fileName ? { line: Number(m[2]), col: Number(m[3]) } : null),
  },
  {
    // Anything could print a line that starts with "Error:". Only the library names its own file before it.
    pattern: /([\\/]\S{1,300}):\d+:\n(?:In function:\n(?: .*\n)+\n)?Error: ([\s\S]+?)\.\s*$/m,
    explain: (m, rest) => {
      // Named by the header that noticed it, as in /usr/include/c++/16/debug/vector:523, or by the objects listed after it.
      const container = containerOf(m[1]) || /type = std::(?:__)?debug::(\w+)</.exec(rest)?.[1] || 'container';
      const message = oneLine(m[2]);
      return withUnsetHint(translate(LIBSTDCXX, message, container) || sentence(message));
    },
  },
  {
    pattern: /([\\/]\S{1,300}):\d+: (.+): Assertion '(.+)' failed\./,
    explain: (m) => {
      const container = containerOf(m[1]) || 'container';
      if (/_M_is_engaged/.test(m[3])) return 'Reads an optional that has no value';
      if (/empty\(\)/.test(m[3])) return `Takes an element from an empty ${container}`;
      if (/^__(?:n|pos) <=? (?:this->)?(?:size\(\)|_Nm|_Nb)/.test(m[3])) return `Index outside the ${container}`;
      return `The standard library stopped the program: ${m[3]} is not true`;
    },
  },
  {
    pattern: /libc\+\+ Hardening assertion (.+?) failed: (.+)/,
    explain: (m) => {
      const empty = /called on an? empty (\w+)/.exec(m[2]);
      if (empty) return `Takes an element from an empty ${empty[1]}`;
      const outside = /^(\w+)\b.*index out of bounds/.exec(m[2]);
      if (outside) return `Index outside the ${outside[1]}`;
      if (/out-of-bounds access in std::array/.test(m[2])) return 'Index outside the array';
      if (/disengaged/.test(m[2])) return 'Reads an optional that has no value';
      if (/strict.weak.order/i.test(m[2])) return 'The comparison is not a proper order. Use <, not <=';
      return `The standard library stopped the program: ${m[2]}`;
    },
  },
  {
    pattern: /terminate called after throwing an instance of '(.+)'(?:\s+what\(\):\s+(.+))?|libc\+\+abi: terminating due to uncaught exception of type (.+)/,
    explain: (m) => {
      const [type, what] = m[3] ? [m[3].split(': ')[0], m[3].split(': ').slice(1).join(': ')] : [m[1], m[2]];
      const thrown = [type.replace(/^std::/, ''), what].filter(Boolean).join(': ');
      return translate(EXCEPTIONS, thrown) || `Nothing catches this exception: ${thrown}`;
    },
  },
  {
    // assert() on the Mac and on Windows
    pattern: /Assertion failed: (?:\((.+)\), function .+|(.+)), file (.+), line (\d+)/,
    explain: (m) => `This assert failed: ${m[1] || m[2]}`,
    at: (m, fileName) => (baseName(m[3]) === fileName ? { line: Number(m[4]), col: 1 } : null),
  },
  {
    // assert() on Linux
    pattern: /([^\s:]{1,300}):(\d+): .+: Assertion `(.+)' failed\./,
    explain: (m) => `This assert failed: ${m[3]}`,
    at: (m, fileName) => (baseName(m[1]) === fileName ? { line: Number(m[2]), col: 1 } : null),
  },
  {
    pattern: /ERROR: AddressSanitizer:? (\S+)/,
    explain: (m, rest) => explainMemory(m[1].replace(/:$/, ''), rest),
  },
];

/** What the end of a program says when no check could say more. Windows gives an exit code of its own to every kind of crash. */
const TRAPPED = 'A check of the debug mode stopped the program: a number was too large for its type, an index was outside an array, or something else was undefined';
const ENDINGS = {
  SIGILL: TRAPPED, SIGTRAP: TRAPPED, 0xc000001d: TRAPPED,
  SIGSEGV: 'Uses memory that does not belong to the program: an index far outside an array, a null pointer, or a recursion that is too deep',
  0xc0000005: 'Uses memory that does not belong to the program: an index far outside an array, or a null pointer',
  0xc00000fd: 'The stack is full: the recursion never ends, or is too deep',
  0xc0000094: 'Division by zero',
  0xc0000374: 'Writes outside the memory that new or malloc gave out, or frees it twice',
  0xc0000409: 'The program called abort()',
};

/** The innermost place in the user's file of the first call stack in `text`. */
function firstFrame(text, fileName) {
  for (const m of text.matchAll(/^\s*#\d+ 0x[0-9a-f]+ in .*?([^\s\\/]+?):(\d+)(?::(\d+))?\s*$/gm)) {
    if (m[1] === fileName) return { line: Number(m[2]), col: Number(m[3]) || 1 };
  }
  return null;
}

/**
 * Turns what the checks printed into `{ reason, diagnostics: [{ line, col, severity, message }] }`, or null.
 * With `exitCode` and `signal` it also explains a crash that nothing was printed about.
 */
export function explainReport(stderr, fileName, { exitCode = null, signal = null } = {}) {
  // The program may have printed a lot itself. Reports come at the end and are much shorter than this.
  const text = String(stderr || '').slice(-200_000).replaceAll('\r\n', '\n');
  let first = null;
  for (const report of REPORTS) {
    const m = report.pattern.exec(text);
    if (m && (!first || m.index < first.m.index)) first = { report, m };
  }
  if (!first) {
    const reason = ENDINGS[signal] || (exitCode !== null && ENDINGS[exitCode >>> 0]);
    return reason ? { reason, diagnostics: [] } : null;
  }
  const { report, m } = first;
  const rest = text.slice(m.index);
  const message = report.explain(m, rest);
  // The stack that follows says where in the user's code it happened, even when a library function noticed it.
  const [happened, freed = ''] = rest.split(/^freed by thread .*$/m);
  const at = report.at?.(m, fileName) || firstFrame(happened, fileName);
  if (!at) return { reason: message, diagnostics: [] };
  const diagnostics = [{ ...at, severity: 'error', message }];
  const freedAt = firstFrame(freed.split(/^previously allocated by .*$/m)[0], fileName);
  if (freedAt && freedAt.line !== at.line) diagnostics.push({ ...freedAt, severity: 'info', message: 'The memory was freed here' });
  return { reason: `${message} (line ${at.line})`, diagnostics };
}
