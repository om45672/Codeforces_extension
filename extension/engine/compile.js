/** What the compiler is asked for, and what its messages and the end of a program mean. Nothing here needs a browser. */
import { failureOf, parseDiagnostics, splitFlags } from './shared/judging.js';
import { explainReport } from './shared/reports.js';

export const COMPILER = 'the built-in Clang';
/** How much longer a program may take with the checks of the debug mode on. */
export const DEBUG_TIME_FACTOR = 5;
const STACK_BYTES = 256 * 1024 * 1024;
const LIB = '/usr/lib/cfse';
const WASI = 'wasi-emulated';

/** The checks of the debug mode. What they find is said by vendor/compiler/support/undefined.c. */
const CHECKS = ['-g', '-O1', '-fsanitize=undefined,float-cast-overflow', '-fno-sanitize-recover=all', '-fno-sanitize=object-size,nonnull-attribute,vptr,function,alignment', '-ftrivial-auto-var-init=pattern'];
const LIBRARY_CHECKS = ['-D_LIBCPP_HARDENING_MODE=_LIBCPP_HARDENING_MODE_DEBUG'];

/** Flags for one kind of processor or for the linker of one system. They would stop the compiler, and change no result. */
const NOT_HERE = /^(-m(?!llvm)|-static|-Wl,|-fopenmp|-fsanitize|-flto|-pthread|-l)/;

export const SOURCE = { cpp: 'solution.cpp', c: 'solution.c' };

const common = (language, settings) => {
  const cpp = language === 'cpp';
  return [
    cpp ? 'clang++' : 'clang',
    `-std=${cpp ? settings.cppStd || 'c++23' : settings.cStd || 'c17'}`, '-O2', '-Wall', '-Wextra',
    // GCC says nothing about these either, and has them in every version of the language
    '-Wno-unused-result', '-Wno-unknown-pragmas', '-Wno-ignored-pragmas', '-Wno-unknown-attributes', '-Wno-ignored-attributes',
    ...(cpp ? ['-Wno-deprecated-declarations', '-Wno-unqualified-std-cast-call', '-fwasm-exceptions', '-mllvm', '-wasm-use-legacy-eh=false'] : []),
    // Generators and checkers use it, whatever they are run for
    '-idirafter', '/usr/share/testlib',
    ...['SIGNAL', 'PROCESS_CLOCKS', 'MMAN', 'GETPID'].map((name) => `-D_WASI_EMULATED_${name}`),
    ...(settings.defineLocal === false ? [] : ['-DLOCAL']),
  ];
};

const ownFlags = (settings) => splitFlags(settings.compileFlags).filter((flag) => !NOT_HERE.test(flag));

/** Arguments that make `program.wasm`. With `tool` it is a checker. */
export function programArgs({ language, settings = {}, tool = false }) {
  const cpp = language === 'cpp';
  const debug = Boolean(settings.debugMode) && !tool;
  return [
    ...common(language, settings),
    ...(debug ? [...CHECKS, ...(cpp ? LIBRARY_CHECKS : [])] : []),
    ...(tool ? ['-O1', '-w'] : ownFlags(settings)),
    SOURCE[language],
    ...(cpp ? [`${LIB}/uncaught.o`, '-Wl,--wrap=__main_void', '-lunwind'] : []), ...(debug ? [`${LIB}/undefined.o`] : []),
    '-lm', '-lc-printscan-long-double', ...['signal', 'process-clocks', 'mman', 'getpid'].map((name) => `-l${WASI}-${name}`),
    // Judges give the stack as much room as the memory limit. In front of everything else, so that running over its end is noticed.
    `-Wl,-z,stack-size=${STACK_BYTES},--stack-first,-s`,
    '-o', 'program.wasm',
  ];
}

/** Arguments that only look for mistakes. */
export const checkArgs = ({ language, settings = {} }) => [...common(language, settings), ...ownFlags(settings), '-fsyntax-only', SOURCE[language]];

export const diagnosticsIn = (said, language) => parseDiagnostics(said, language, SOURCE[language]);

/** Clang counts its mistakes, names the linker at the end and misses the processor a pragma asks for. The linker's own messages are what helps. */
export const readable = (said) => said
  .replace(/^clang(\+\+)?: error: linker command failed.*\n?/m, '')
  .replace(/^wasm-ld: error: \S*?: undefined symbol: (.+)$/gm, 'Declared but never defined: $1')
  .replace(/^'\S+' is not a recognized (?:feature|processor) for this target.*\n?/gm, '')
  .replace(/^\d+ (?:warning|error)s?(?: and \d+ errors?)? generated\.\n?/m, '')
  .trim();

/** The linker would leave out main() without a word. */
export const hasMain = (code) => /\bmain\b/.test(code);

const TRAPS = [
  [/unreachable/, 'The program called abort(), or reached the end of a function that has to return something'],
  [/memory access out of bounds/, 'Uses memory that does not belong to the program: an index far outside an array, or a pointer that was never set'],
  [/divide by zero/, 'Division by zero'],
  [/divide result unrepresentable|integer overflow/, 'Integer overflow in a division'],
  [/stack overflow|call stack size/i, 'The stack is full: the recursion never ends, or is too deep'],
  [/table index|null function|signature mismatch/, 'Called a function pointer that does not point to a function'],
  [/unrepresentable|float/, 'A number is too large for the type it was converted to'],
];

/** As in judging.js, for a program that ended in the browser. */
export function browserFailure(res, about) {
  if (!res.timedOut && !res.outputLimited && (res.trap || res.exitCode)) {
    const fail = (verdict, reason, diagnostics = []) => ({ verdict, reason, diagnostics });
    const { memoryLimitBytes = Infinity, plan } = about;
    if (/uncaught exception of type std::bad_alloc|bad_array_new_length/.test(res.stderr) && Number.isFinite(memoryLimitBytes)) return fail('MLE', `Asked for more than the ${Math.round(memoryLimitBytes / (1024 * 1024))} MB of this problem, or for a negative size`);
    // What a program prints itself can look like a report, so only a crash is explained by one
    const report = res.trap && explainReport(res.stderr, plan.fileName);
    if (report) return fail('RE', report.reason, report.diagnostics);
    if (res.trap) return fail('RE', TRAPS.find(([pattern]) => pattern.test(res.trap))?.[1] || `The program crashed: ${res.trap}`);
  }
  return failureOf({ ...res, signal: null }, about);
}
