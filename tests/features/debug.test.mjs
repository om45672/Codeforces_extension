import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { run } from './helpers.mjs';

const { debugEnv, debugFlags, explainReport } = await import('../../native-host/sanitize.js');
const { compileFlags, detectToolchains } = await import('../../native-host/runner.js');
const { debugMode, wantsDebugRun } = await import('../../extension/src/features/debug.js');

const GCC = { path: '/opt/homebrew/bin/g++-16', isGcc: true };
const SOURCE = '/var/folders/x/T/cf-side-editor-1/solution/solution.cpp';
const explain = (stderr) => explainReport(stderr, 'solution.cpp');
const reasonOf = (message) => explain(`${SOURCE}:7:4: runtime error: ${message}\n`).reason;

test('flags follow the compiler and leave the last word to the user', () => {
  const gcc = debugFlags({ language: 'cpp', compiler: GCC });
  assert.ok(gcc.includes('-D_GLIBCXX_DEBUG') && gcc.includes('-fno-sanitize-recover=all'));
  // Its name contains "g++", which has been mistaken for GCC.
  const clang = debugFlags({ language: 'cpp', compiler: { path: '/opt/homebrew/opt/llvm/bin/clang++', isGcc: true } });
  assert.ok(clang.some((f) => f.includes('_LIBCPP_HARDENING_MODE')) && !clang.some((f) => /GLIBCXX|tree-ccp/.test(f)));
  assert.ok(!debugFlags({ language: 'c', compiler: GCC }).some((f) => f.startsWith('-D')));
  const all = compileFlags({ language: 'cpp', compiler: GCC, settings: { debugMode: true, compileFlags: '-O0' } });
  assert.ok(all.indexOf('-O2') < all.indexOf('-O1') && all.indexOf('-O1') < all.indexOf('-O0'));
  assert.ok(!compileFlags({ language: 'cpp', compiler: GCC, settings: {} }).includes('-O1'));
});

test('the environment names a symbolizer only where it exists', () => {
  assert.doesNotMatch(debugEnv({ language: 'cpp', compiler: GCC }).ASAN_OPTIONS, /symbolizer/);
  assert.doesNotMatch(debugEnv({ language: 'cpp', compiler: { path: '/nowhere/clang++' } }).ASAN_OPTIONS, /symbolizer/);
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
const offered = [
  ...tools.cpp.options.map((o) => ['cpp', 'cppCompiler', o.path, VECTOR, /outside the vector.*\(line 6\)$/]),
  ...tools.c.options.map((o) => ['c', 'cCompiler', o.path, UNSET, /never set \(line 6\)$/]),
];
for (const [language, setting, compiler, code, expected] of offered) {
  test(`debug run with ${compiler}`, { concurrency: true }, async () => {
    assert.ok(fs.existsSync(compiler));
    const events = await run({ language, code, tests: [{ id: 'a', input: '5\n', expected: '1' }], settings: { [setting]: compiler, debugMode: true } });
    const result = events.find((e) => e.type === 'test_result');
    assert.ok(result, JSON.stringify(events));
    assert.equal(result.verdict, 'RE');
    assert.match(result.reason, expected);
    assert.equal(result.diagnostics[0].line, 6);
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
