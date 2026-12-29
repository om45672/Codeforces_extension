import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { run, usesGccHeaders } from './helpers.mjs';

const { debugEnv, debugFlags, explainReport, sanitizerOption } = await import('../../native-host/sanitize.js');
const { compileFlags, detectToolchains } = await import('../../native-host/runner.js');
const { debugMode, wantsDebugRun } = await import('../../extension/src/features/debug.js');

const GCC = { path: '/opt/homebrew/bin/g++-16', isGcc: true };
const SOURCE = '/var/folders/x/T/cf-side-editor-1/solution/solution.cpp';
const explain = (stderr) => explainReport(stderr, 'solution.cpp');
const reasonOf = (message) => explain(`${SOURCE}:7:4: runtime error: ${message}\n`).reason;

test('flags follow the compiler and leave the last word to the user', () => {
  const mac = { platform: 'darwin', can: () => true };
  const gcc = debugFlags({ language: 'cpp', compiler: GCC }, mac);
  assert.ok(gcc.includes('-D_GLIBCXX_DEBUG') && gcc.includes('-fno-sanitize-recover=all'));
  // Its name contains "g++", which has been mistaken for GCC.
  const clang = debugFlags({ language: 'cpp', compiler: { path: '/opt/homebrew/opt/llvm/bin/clang++', isGcc: true } }, mac);
  assert.ok(clang.some((f) => f.includes('_LIBCPP_HARDENING_MODE')) && !clang.some((f) => /GLIBCXX|tree-ccp/.test(f)));
  assert.ok(!debugFlags({ language: 'c', compiler: GCC }, mac).some((f) => f.startsWith('-D')));
  const all = compileFlags({ language: 'cpp', compiler: GCC, settings: { debugMode: true, compileFlags: '-O0' } });
  assert.ok(all.indexOf('-O2') < all.indexOf('-O1') && all.indexOf('-O1') < all.indexOf('-O0'));
  assert.ok(!compileFlags({ language: 'cpp', compiler: GCC, settings: {} }).includes('-O1'));
});

/** What `debugFlags` settles for when the compiler refuses every flag that `refused` matches. */
const settled = (refused, compiler = { path: 'C:\\msys64\\ucrt64\\bin\\g++.exe', isGcc: true }, platform = 'win32') => debugFlags({ language: 'cpp', compiler }, { platform, can: (...flags) => !flags.some((f) => refused.test(f)) });

test('a compiler that lacks some of the checks gets the others', () => {
  // GCC for Windows: no library for the sanitizers at all.
  const runtime = (flags) => flags.some((f) => /-fsanitize=.*address/.test(f)) || (flags.some((f) => /^-fsanitize=undefined/.test(f)) && !flags.some((f) => /trap/.test(f)));
  const mingw = (known) => debugFlags({ language: 'cpp', compiler: { path: 'C:\\mingw64\\bin\\g++.exe', isGcc: true } }, { platform: 'win32', can: (...flags) => !runtime(flags) && flags.every(known) });
  const newer = mingw(() => true);
  assert.ok(newer.includes('-fsanitize-trap=all') && newer.includes('-ftrivial-auto-var-init=pattern') && newer.includes('-D_GLIBCXX_DEBUG') && newer.includes('-fno-tree-ccp'), newer.join(' '));
  assert.ok(!newer.some((f) => /address|recover/.test(f)) && newer.some((f) => /^-fno-sanitize=.*vptr/.test(f)));
  const older = mingw((f) => !/^-fsanitize-trap|trivial/.test(f));
  assert.ok(older.includes('-fsanitize-undefined-trap-on-error') && !older.some((f) => /trivial|trap=/.test(f)), older.join(' '));

  assert.ok(settled(/^$/).includes('-fsanitize=address,undefined,float-cast-overflow'));
  const gcc11 = settled(/trivial/, { path: '/usr/bin/g++-11', isGcc: true }, 'linux');
  assert.ok(gcc11.includes('-fsanitize=address,undefined,float-cast-overflow') && !gcc11.some((f) => /trivial/.test(f)));
  const withoutAsan = settled(/address/, { path: '/usr/bin/g++', isGcc: true }, 'linux');
  assert.ok(withoutAsan.includes('-fsanitize=undefined,float-cast-overflow') && withoutAsan.includes('-fno-sanitize-recover=all') && !withoutAsan.some((f) => /trap/.test(f)));
  assert.ok(!settled(/sanitize/).some((f) => /sanitize/.test(f)));
  // clang takes the standard library of GCC on Linux, and its own in some packages for Windows. Each ignores the macro of the other.
  const clang = settled(/^$/, { path: '/usr/bin/clang++-19', isGcc: false }, 'linux');
  assert.ok(clang.includes('-D_GLIBCXX_DEBUG') && clang.some((f) => f.includes('_LIBCPP_HARDENING_MODE')) && !clang.includes('-fno-tree-ccp'));
});

test('paths with a colon are kept whole in the options of a sanitizer', () => {
  assert.equal(sanitizerOption('external_symbolizer_path', 'C:\\Program Files\\LLVM\\bin\\llvm-symbolizer.exe'), 'external_symbolizer_path="C:\\Program Files\\LLVM\\bin\\llvm-symbolizer.exe"');
  assert.equal(sanitizerOption('external_symbolizer_path', '/usr/bin/llvm-symbolizer'), 'external_symbolizer_path=/usr/bin/llvm-symbolizer');
});

test('the environment names a symbolizer only where it exists', () => {
  assert.doesNotMatch(debugEnv({ language: 'cpp', compiler: GCC }).ASAN_OPTIONS, /symbolizer_path/);
  assert.doesNotMatch(debugEnv({ language: 'cpp', compiler: { path: '/nowhere/clang++' } }).ASAN_OPTIONS, /symbolizer_path/);
  assert.match(debugEnv({ language: 'cpp', compiler: GCC }).ASAN_OPTIONS, /handle_abort=1/);
});

test('undefined behaviour in plain words', () => {
  assert.equal(reasonOf("signed integer overflow: 2147483647 + 1 cannot be represented in type 'int'"), 'Integer overflow: 2147483647 + 1 does not fit in int (line 7)');
  assert.equal(reasonOf("signed integer overflow: 5 * 5000000000000000000 cannot be represented in type 'long long int'"), 'Integer overflow: 5 * 5000000000000000000 does not fit in long long (line 7)');
  assert.equal(reasonOf("negation of -2147483648 cannot be represented in type 'int'; cast to an unsigned type to negate this value to itself"), 'Integer overflow: -(-2147483648) does not fit in int (line 7)');
  assert.equal(reasonOf("index 5 out of bounds for type 'int [5]'"), 'Index 5 is outside the array, which has 5 elements (line 7)');
  assert.equal(reasonOf("index 7 out of bounds for type 'char[6][5]'"), 'Index 7 is outside the array, which has 6 elements (line 7)');
  assert.equal(reasonOf('division by zero'), 'Division by zero (line 7)');
  assert.equal(reasonOf("shift exponent 35 is too large for 32-bit type 'int'"), 'Shift by 35 bits, but int only has 32 (line 7)');
  assert.equal(reasonOf("member access within null pointer of type 'struct N'"), 'Uses a null pointer (line 7)');
  assert.equal(reasonOf("load of value 254, which is not a valid value for type 'bool'"), 'Uses a bool that was never set: it holds 254 (line 7)');
  assert.equal(reasonOf('something new'), 'Something new (line 7)');
});

test('values of variables that were never set are recognised', () => {
  for (const value of ['-16843010', '-1431655766', '-1094795586', '-16843000', '-72340172838076674']) {
    assert.match(reasonOf(`index ${value} out of bounds for type 'int [5]'`), /comes from a variable that was never set/, value);
  }
  assert.doesNotMatch(reasonOf("index 1000000007 out of bounds for type 'int [5]'"), /never set/);
});

const GCC_VECTOR = `dbg 5/opt/homebrew/Cellar/gcc/16.2.0/include/c++/16/debug/vector:523:
In function:
    constexpr std::debug::vector<_Tp, _Allocator>::reference std::
    debug::vector<_Tp, _Allocator>::operator[](size_type) [with _Tp = int]

Error: attempt to subscript container with out-of-bounds index 5, but 
container only holds 5 elements.

Objects involved in the operation:
    sequence "this" @ 0x16ef3e680 {
      type = std::debug::vector<int, std::allocator<int> >;
    }
AddressSanitizer:DEADLYSIGNAL
=================================================================
==15056==ERROR: AddressSanitizer: ABRT on unknown address 0x00018ccf65e8 (pc 0x00018ccf65e8 bp 0x00016ef3e300 sp 0x00016ef3e2e0 T0)
    #0 0x00018ccf65e8 in __pthread_kill+0x8 (libsystem_kernel.dylib:arm64e+0x95e8)
    #3 0x000100ec19a8 in std::__debug::vector<int, std::allocator<int>>::operator[](unsigned long) vector:523
    #4 0x000100ec2a58 in main solution.cpp:6
    #5 0x00018c973dfc in start+0x1b4c (dyld:arm64e+0x1fdfc)
`;

test('assertions of the standard library point to the line that called it', () => {
  const report = explain(GCC_VECTOR);
  assert.equal(report.reason, 'Index 5 is outside the vector, which has 5 elements (line 6)');
  assert.deepEqual(report.diagnostics, [{ line: 6, col: 1, severity: 'error', message: 'Index 5 is outside the vector, which has 5 elements' }]);
  const stack = '==1==ERROR: AddressSanitizer: ABRT on unknown address 0x1\n    #4 0x0001 in main /a/b/solution.cpp:8:25\n';
  assert.equal(explain(`vector.h:414: libc++ Hardening assertion __n < size() failed: vector[] index out of bounds\n${stack}`).reason, 'Index outside the vector (line 8)');
  assert.equal(explain(`/c++/16/bits/basic_string.h:1393: constexpr reference operator[](size_type): Assertion '__pos <= size()' failed.\n${stack}`).reason, 'Index outside the string (line 8)');
  assert.equal(explain(`terminate called after throwing an instance of 'std::out_of_range'\n  what():  vector::_M_range_check: __n (which is 5) >= this->size() (which is 5)\n${stack}`).reason, 'Index 5 is outside the vector, which has 5 elements (line 8)');
  assert.equal(explain(`libc++abi: terminating due to uncaught exception of type std::runtime_error: oh no\n${stack}`).reason, 'Nothing catches this exception: runtime_error: oh no (line 8)');
  assert.equal(explain(`Assertion failed: (n == 6), function main, file solution.cpp, line 5.\n${stack}`).reason, 'This assert failed: n == 6 (line 5)');
});

test('memory errors: what, where, and where it was freed', () => {
  const freed = explain(`=================================================================
==15307==ERROR: AddressSanitizer: heap-use-after-free on address 0x603000001c00 at pc 0x1 bp 0x2 sp 0x3
READ of size 4 at 0x603000001c00 thread T0
    #0 0x000100e30c68 in main solution.cpp:8
0x603000001c00 is located 0 bytes inside of 20-byte region [0x603000001c00,0x603000001c14)
freed by thread T0 here:
    #0 0x0001018fa62c in _ZdaPv+0x60 (libasan.8.dylib:arm64+0x4e62c)
    #1 0x000100e30ab8 in main solution.cpp:7
previously allocated by thread T0 here:
    #1 0x000100e30ab8 in main solution.cpp:5
`);
  assert.equal(freed.reason, 'Reads memory that was already freed (line 8)');
  assert.deepEqual(freed.diagnostics.map((d) => [d.line, d.severity]), [[8, 'error'], [7, 'info']]);
  const global = explain(`==1==ERROR: AddressSanitizer: global-buffer-overflow on address 0x1 at pc 0x1
WRITE of size 24 at 0x1 thread T0
    #0 0x0001 in memset+0x1 (libasan.8.dylib:arm64+0x1)
    #1 0x0002 in main solution.cpp:6
0x1 is located 44 bytes before global variable 'n' defined in 'solution.cpp:3' (0x1) of size 4
0x1 is located 0 bytes after global variable 'a' defined in 'solution.cpp:4' (0x1) of size 20
`);
  assert.equal(global.reason, 'Writes past the end of a (line 6)');
  assert.match(explain('==1==ERROR: AddressSanitizer: stack-overflow on address 0x1 (pc 0x1)\n    #0 0x1 in f(int) solution.cpp:3\n').reason, /^The stack is full: .*\(line 3\)$/);
  assert.equal(explain('==1==ERROR: AddressSanitizer: SEGV on unknown address 0x000000000008 (pc 0x1)\n    #0 0x1 in main solution.cpp:3\n').reason, 'Uses a null pointer (line 3)');
});

test('reports from Linux', () => {
  assert.equal(explain("solution: /tmp/cf-side-editor-1/solution/solution.cpp:4: int main(): Assertion `n == 6' failed.\nAddressSanitizer:DEADLYSIGNAL\n").reason, 'This assert failed: n == 6 (line 4)');
  assert.equal(explain(`/usr/lib/gcc/aarch64-linux-gnu/14/../../../../include/c++/14/bits/basic_string.h:1396: reference std::basic_string<char>::operator[](size_type): Assertion '__pos <= size()' failed.
==9==ERROR: AddressSanitizer: ABRT on unknown address 0x03e800000009 (pc 0x1 bp 0x2 sp 0x3 T0)
    #0 0xffff in __pthread_kill_implementation nptl/pthread_kill.c:44
    #5 0xaaaa in main /tmp/cf-side-editor-1/solution/solution.cpp:4:12
`).reason, 'Index outside the string (line 4)');
});

test('reports from Windows: backslashes, drives and line breaks', () => {
  const file = 'C:\\Users\\Jane Doe\\AppData\\Local\\Temp\\cf-side-editor-1\\solution\\solution.cpp';
  assert.equal(explain(`${file}:12:5: runtime error: division by zero\r\n`).reason, 'Division by zero (line 12)');
  // GCC there names the line only in what assert() prints, and everything else without a stack.
  assert.equal(explain(`Assertion failed: n == 6, file ${file}, line 5\r\n`).reason, 'This assert failed: n == 6 (line 5)');
  const vector = GCC_VECTOR.slice(0, GCC_VECTOR.indexOf('AddressSanitizer')).replace(/dbg 5.*?include/, 'dbg 5C:/msys64/ucrt64/include').replaceAll('\n', '\r\n');
  assert.deepEqual(explain(vector), { reason: 'Index 5 is outside the vector, which has 5 elements', diagnostics: [] });
  assert.equal(explain(vector.replaceAll('/', '\\')).reason, 'Index 5 is outside the vector, which has 5 elements');
  const asan = explain(`==4==ERROR: AddressSanitizer: access-violation on unknown address 0x000000000000 (pc 0x7ff6 bp 0x1 sp 0x2 T0)\r\n    #0 0x7ff6bb101234 in main ${file}:7:10\r\n`);
  assert.equal(asan.reason, 'Uses a null pointer (line 7)');
  assert.deepEqual(asan.diagnostics.map((d) => [d.line, d.col]), [[7, 10]]);
});

test('a crash without a report is explained by how the program ended', () => {
  const ended = (exitCode, signal = null) => explainReport('', 'solution.cpp', { exitCode, signal })?.reason;
  assert.match(ended(3221225501), /check of the debug mode/);
  assert.match(ended(0xc0000005 | 0), /does not belong to the program/, 'some report it as a negative number');
  assert.match(ended(3221225725), /recursion/);
  assert.equal(ended(3221225620), 'Division by zero');
  assert.match(ended(null, 'SIGILL'), /check of the debug mode/);
  assert.equal(ended(1), undefined);
  assert.equal(ended(null, 'SIGKILL'), undefined);
  assert.equal(explainReport(`${SOURCE}:7:4: runtime error: division by zero\n`, 'solution.cpp', { exitCode: 1 }).reason, 'Division by zero (line 7)');
});

test('what the program prints itself is not taken for a report', () => {
  assert.equal(explain(''), null);
  assert.equal(explain('Error: something.\nx = 5\n'), null);
  assert.equal(explain('line 5: runtime error'), null);
  const started = Date.now();
  assert.equal(explain('1'.repeat(500_000)), null);
  assert.equal(explain('/a:1'.repeat(120_000)), null);
  assert.ok(Date.now() - started < 3000);
});

const VECTOR = '#include <iostream>\n#include <vector>\nint main() {\n  int n; std::cin >> n;\n  std::vector<int> v(n);\n  std::cout << v[n];\n}\n';
const UNSET = '#include <stdio.h>\nint main(void) {\n  int n; scanf("%d", &n);\n  int k, a[5] = {1};\n  if (n > 9) k = 1;\n  printf("%d", a[k]);\n}\n';
const tools = detectToolchains();
/** Not on Windows, and not with every GCC on a new macOS. */
const checksMemory = (which) => debugFlags(which).some((f) => /^-fsanitize=address/.test(f));
const offered = [
  ...tools.cpp.options.filter(usesGccHeaders).map((o) => ['cpp', 'cppCompiler', o, VECTOR, /outside the vector.*\(line 6\)$/, /outside the vector/]),
  ...tools.c.options.map((o) => ['c', 'cCompiler', o, UNSET, /never set \(line 6\)$/, /check of the debug mode|SIGTRAP|SIGILL|3221225501/]),
];
for (const [language, setting, option, code, precise, silent] of offered) {
  const compiler = option.path;
  test(`debug run with ${compiler}`, { concurrency: true }, async () => {
    assert.ok(fs.existsSync(compiler));
    const events = await run({ language, code, tests: [{ id: 'a', input: '5\n', expected: '1' }], settings: { [setting]: compiler, debugMode: true } });
    const result = events.find((e) => e.type === 'test_result');
    assert.ok(result, JSON.stringify(events));
    assert.equal(result.verdict, 'RE');
    // Where the libraries of the sanitizers are not installed, as with GCC for Windows, nothing knows the line.
    if (debugFlags({ language, compiler: option }).some((f) => /trap/.test(f))) {
      assert.match(result.reason, silent);
      return;
    }
    // The standard library itself notices the index, but only the address sanitizer knows where that was.
    if (language === 'cpp' && !checksMemory({ language, compiler: option })) {
      assert.match(result.reason, silent);
      return;
    }
    assert.match(result.reason, precise);
    assert.equal(result.diagnostics[0].line, 6);
  });
}

const ENDLESS = '#include <cstdio>\nint f(int n) { volatile char b[64]; b[0] = 1; return f(n + 1) + b[0]; }\nint main() { printf("%d", f(1)); }\n';
for (const option of tools.cpp.options.filter(usesGccHeaders)) {
  test(`endless recursion is told soon, and not taken for a slow program, with ${option.path}`, async () => {
    const events = await run({ code: ENDLESS, tests: [{ id: 'a', input: '', expected: '1' }], timeLimitMs: 1000, settings: { cppCompiler: option.path, debugMode: true } });
    const result = events.find((e) => e.type === 'test_result');
    assert.equal(result?.verdict, 'RE', JSON.stringify(events));
    if (checksMemory({ language: 'cpp', compiler: option })) assert.match(result.reason, /^The stack is full/);
  });
}

test('a debug run is offered after crashes in C and C++ only', () => {
  const results = (r) => new Map([['a', r]]);
  const done = { completed: true, language: 'cpp', results: results({ verdict: 'RE', exitCode: null, signal: 'SIGSEGV' }) };
  const settings = { debugMode: false };
  assert.ok(wantsDebugRun(done, settings));
  assert.ok(wantsDebugRun({ ...done, language: 'c' }, settings));
  assert.ok(!wantsDebugRun({ ...done, language: 'python' }, settings));
  assert.ok(!wantsDebugRun({ ...done, completed: false }, settings));
  assert.ok(!wantsDebugRun(done, { debugMode: true }));
  assert.ok(!wantsDebugRun({ ...done, results: results({ verdict: 'WA', exitCode: 0, signal: null }) }, settings));
});

test('the menu shows what is on, and other languages are left alone', () => {
  const panel = { settings: { debugMode: false, language: 'cpp' } };
  const feature = debugMode(panel);
  assert.equal(feature.testsMenu()[0].checked, false);
  assert.equal(feature.chips().length, 0);
  panel.settings.debugMode = true;
  assert.equal(feature.testsMenu()[0].checked, true);
  assert.equal(feature.chips()[0].label, 'Debug mode');
  panel.settings.language = 'python';
  assert.equal(feature.testsMenu().length, 0);
  assert.equal(feature.chips().length, 0);
});
