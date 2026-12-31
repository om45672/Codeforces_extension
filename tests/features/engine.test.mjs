/**
 * The compiler inside the extension, here with Node in place of the browser. The parts that need the compiler itself are skipped
 * without `npm run compiler`, or with a Node that cannot suspend WebAssembly (before version 25).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { browserFailure, checkArgs, diagnosticsIn, hasMain, headerFor, PRECOMPILED, programArgs, readable, refusesHeader, withHeader } from '../../extension/engine/compile.js';
import { connectStacks, deepenStack, limitMemory } from '../../extension/engine/deepStack.js';
import { fetchUnpacked, unxz } from '../../extension/engine/unpack.js';
import { importsFor, Output, systemCalls } from '../../extension/engine/wasi.js';

const at = (file) => new URL(`../../${file}`, import.meta.url);
const canSuspend = typeof WebAssembly.promising === 'function';
const hasCompiler = fs.existsSync(at('extension/engine/llvm/bundle.js'));
const needsSuspend = { skip: canSuspend ? false : 'this Node cannot suspend WebAssembly' };
const needsCompiler = { skip: canSuspend && hasCompiler ? false : 'needs `npm run compiler` and a new Node' };

test('the extension has the same judging code as the runner', () => {
  const names = fs.readdirSync(at('native-host/shared/'));
  assert.deepEqual(fs.readdirSync(at('extension/engine/shared/')), names);
  for (const name of names) assert.ok(fs.readFileSync(at(`extension/engine/shared/${name}`), 'utf8').endsWith(fs.readFileSync(at(`native-host/shared/${name}`), 'utf8')), `${name}: run node build.mjs`);
});

// ---- Deep recursion ----

/** (module (func $f (export "f") (param i32) (result i32) (if (result i32) (local.get 0) (then (i32.add (i32.const 1) (call $f (i32.sub (local.get 0) (i32.const 1))))) (else (i32.const 0))))) */
const RECURSIVE = Uint8Array.from([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 6, 1, 0x60, 1, 0x7f, 1, 0x7f, 3, 2, 1, 0, 7, 5, 1, 1, 102, 0, 0,
  10, 22, 1, 20, 0, 0x20, 0, 0x04, 0x7f, 0x41, 1, 0x20, 0, 0x41, 1, 0x6b, 0x10, 0, 0x6a, 0x05, 0x41, 0, 0x0b, 0x0b,
]);

test('a function that calls itself can do so a million times', needsSuspend, async () => {
  const plain = new WebAssembly.Instance(new WebAssembly.Module(RECURSIVE)).exports;
  assert.throws(() => plain.f(1_000_000), RangeError);
  for (const options of [{}, { sparse: 4 }]) {
    const { exports } = new WebAssembly.Instance(new WebAssembly.Module(deepenStack(RECURSIVE, options)));
    connectStacks(exports, { most: 2000 });
    const f = WebAssembly.promising(exports.f);
    assert.equal(await f(10), 10);
    assert.equal(await f(1_000_000), 1_000_000);
    assert.equal(await f(200_000), 200_000);
  }
});

test('recursion without an end is noticed', needsSuspend, async () => {
  const { exports } = new WebAssembly.Instance(new WebAssembly.Module(deepenStack(RECURSIVE)));
  await new Promise((resolve) => {
    connectStacks(exports, { most: 20, onFull: resolve });
    WebAssembly.promising(exports.f)(-1);
  });
  const other = new WebAssembly.Instance(new WebAssembly.Module(deepenStack(RECURSIVE))).exports;
  connectStacks(other, { most: 20 });
  await assert.rejects(WebAssembly.promising(other.f)(-1), RangeError);
});

test('a module without recursion, or without memory, stays as it is', () => {
  const leaf = Uint8Array.from([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 0x60, 0, 1, 0x7f, 3, 2, 1, 0, 10, 6, 1, 4, 0, 0x41, 7, 0x0b]);
  assert.equal(deepenStack(leaf), leaf);
  assert.equal(limitMemory(leaf, 1), leaf);
});

test('memory gets a limit, but never less than the program starts with', () => {
  const memory = Uint8Array.from([0, 97, 115, 109, 1, 0, 0, 0, 5, 3, 1, 0, 3, 7, 5, 1, 1, 109, 2, 0]);
  const pages = (bytes) => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.m;
  const m = pages(limitMemory(memory, 5 * 65536));
  assert.equal(m.grow(2), 3);
  assert.throws(() => m.grow(1), RangeError);
  assert.throws(() => pages(limitMemory(memory, 1)).grow(1), RangeError);
});

// ---- Messages ----

test('arguments: what only works elsewhere is left out', () => {
  const args = programArgs({ language: 'cpp', settings: { cppStd: 'c++20', compileFlags: '-O3 -march=native -DX=1 -Wl,-stack_size,0x1000 -fsanitize=address -static' } });
  for (const wanted of ['-std=c++20', '-O3', '-DX=1', '-DLOCAL', '-fwasm-exceptions', 'solution.cpp']) assert.ok(args.includes(wanted), wanted);
  assert.ok(!args.some((a) => /march|stack_size|sanitize|-static/.test(a)));
  assert.ok(!programArgs({ language: 'c', settings: { defineLocal: false } }).some((a) => /DLOCAL|exceptions|c\+\+/.test(a)));
  assert.ok(programArgs({ language: 'cpp', settings: { debugMode: true } }).some((a) => a.startsWith('-fsanitize=undefined')));
  assert.ok(!programArgs({ language: 'cpp', settings: { debugMode: true }, tool: true }).some((a) => a.startsWith('-fsanitize')), 'a checker is not debugged');
  assert.ok(checkArgs({ language: 'cpp' }).includes('-fsyntax-only'));
  assert.ok(hasMain('signed main() {}') && !hasMain('int domain() {}'));
});

test('messages of the compiler are those a person needs', () => {
  assert.equal(readable("'+avx2' is not a recognized feature for this target (ignoring feature)\nsolution.cpp:3:5: error: no\n1 error generated.\n"), 'solution.cpp:3:5: error: no');
  assert.equal(readable('wasm-ld: error: /tmp/a.o: undefined symbol: solve(int)\nclang++: error: linker command failed with exit code 1 (use -v to see invocation)\n'), 'Declared but never defined: solve(int)');
  assert.deepEqual(diagnosticsIn('solution.cpp:3:5: error: no\n', 'cpp'), [{ line: 3, col: 5, severity: 'error', message: 'no' }]);
});

test('the end of a program in plain words', () => {
  const about = { plan: { language: 'cpp', fileName: 'solution.cpp' }, timeoutMs: 1000, memoryLimitBytes: 256 * 1024 * 1024 };
  const end = (res) => browserFailure({ stdout: '', stderr: '', exitCode: null, trap: '', memoryBytes: 0, elapsedMs: 1, ...res }, about);
  assert.equal(end({ exitCode: 0 }), null);
  assert.deepEqual([end({ exitCode: 3 }).verdict, end({ exitCode: 3 }).reason], ['RE', 'Exited with code 3']);
  assert.match(end({ trap: 'memory access out of bounds' }).reason, /index far outside an array/);
  assert.match(end({ trap: 'stack overflow' }).reason, /^The stack is full/);
  assert.equal(end({ trap: 'divide by zero' }).reason, 'Division by zero');
  assert.equal(end({ timedOut: true }).verdict, 'TLE');
  assert.equal(end({ outputLimited: true }).verdict, 'OLE');
  assert.equal(end({ trap: 'unreachable', stderr: 'terminating due to uncaught exception of type std::bad_alloc: std::bad_alloc' }).verdict, 'MLE');
});

test('files of a program are only in its memory, and growing one is quick', () => {
  const memory = new WebAssembly.Memory({ initial: 2 });
  const calls = systemCalls({ memory: () => memory, files: { 'a.txt': 'hey' }, read: () => 0, write() {}, exit() {} });
  const bytes = new Uint8Array(memory.buffer);
  const view = new DataView(memory.buffer);
  const open = (name, how) => {
    bytes.set(new TextEncoder().encode(name), 100);
    const answer = calls.path_open(3, 0, 100, name.length, how, 0n, 0n, 0, 200);
    return answer ? -answer : view.getUint32(200, true);
  };
  assert.equal(open('none.txt', 0), -44);
  const file = open('./b.txt', 1);
  view.setUint32(300, 65536, true);
  view.setUint32(304, 4096, true);
  bytes.fill(65, 65536, 65536 + 4096);
  for (let i = 0; i < 5000; i++) calls.fd_write(file, 300, 1, 200);
  assert.equal(calls.fd_seek(file, 0n, 2, 200), 0);
  assert.equal(view.getBigUint64(200, true), 20_480_000n);
  calls.fd_seek(file, 20_479_999n, 0, 200);
  bytes[65536] = 0;
  calls.fd_read(file, 300, 1, 200);
  assert.deepEqual([view.getUint32(200, true), bytes[65536]], [1, 65]);
});

test('output has a limit and keeps what came before it', () => {
  const out = new Output(5);
  assert.equal(out.add(Uint8Array.from([97, 98, 99])), true);
  assert.equal(out.add(Uint8Array.from([100, 101, 102])), false);
  assert.equal(out.text(), 'abcde');
});

// ---- The packed files ----

test('the packed compiler opens, and a damaged one is noticed', needsCompiler, () => {
  const file = (name) => new Uint8Array(fs.readFileSync(at(`extension/engine/llvm/${name}`)));
  const { sizes } = JSON.parse(fs.readFileSync(at('extension/engine/llvm/about.json'), 'utf8'));
  const decoder = new WebAssembly.Module(file('unxz.wasm'));
  const packed = file('llvm-resources.tar.xz');
  const size = sizes['llvm-resources.tar'];
  assert.equal(Buffer.from(unxz(decoder, packed, size).subarray(257, 262)).toString(), 'ustar');
  const damaged = packed.slice();
  damaged[packed.length >> 1] ^= 1;
  assert.throws(() => unxz(decoder, damaged, size), /damaged/);
  assert.throws(() => unxz(decoder, packed.subarray(0, 1000), size), /damaged/);
});

test('what was unpacked is kept until the next version, and a full disk does not matter', needsCompiler, async () => {
  const load = async (url) => { asked.push(url.pathname.split('/').at(-1)); return new Response(fs.readFileSync(url)); };
  let asked = [];
  const stores = new Map([['cfse-compiler-old', new Map()], ['another', new Map()]]);
  let isFull = true;
  globalThis.location = { protocol: 'chrome-extension:' };
  globalThis.caches = {
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name);
      return {
        match: async (key) => store.get(key)?.clone(),
        async put(key, response) { if (isFull) throw new Error('QuotaExceededError'); store.set(key, response); },
      };
    },
  };
  try {
    const open = async () => { asked = []; return (await (await fetchUnpacked('llvm-resources.tar', load)).arrayBuffer()).byteLength; };
    const size = await open();
    assert.ok(!stores.has('cfse-compiler-old') && stores.has('another'));
    isFull = false;
    assert.equal(await open(), size);
    assert.ok(asked.includes('llvm-resources.tar.xz'), 'nothing was kept, so it is unpacked again');
    assert.equal(await open(), size);
    assert.deepEqual(asked, ['about.json']);
  } finally {
    delete globalThis.location;
    delete globalThis.caches;
  }
});

// ---- Headers compiled ahead ----

test('code gets a header compiled ahead only when it begins with that one', () => {
  const nameFor = (code, more = {}) => headerFor({ language: 'cpp', code, settings: {}, ...more })?.key.split(' ')[0];
  for (const code of [
    '#include <bits/stdc++.h>\nint main() {}',
    '\ufeff\n// mine\n/* and\n * more */\n#pragma GCC optimize("O3")\n#  include<bits/stdc++.h>',
    '#include <iostream>\n#include <ext/pb_ds/assoc_container.hpp> // set\n#include <bits/stdc++.h>\n',
  ]) assert.equal(nameFor(code), 'std', code);
  assert.equal(nameFor('#include <vector>\n#include <iostream>\nint main() {}'), 'iostream');
  assert.equal(nameFor('#include "testlib.h"\n'), 'testlib');
  for (const code of ['#define int long long\n#include <bits/stdc++.h>', '#include <vector>\n#include <cstdio>\n', '// #include <bits/stdc++.h>\n#include <map>', 'int main() {}', '#ifdef X\n#include <iostream>\n#endif', '']) assert.equal(nameFor(code), undefined, code);
  assert.equal(nameFor('#include <bits/stdc++.h>\n', { language: 'c' }), undefined);
  const keyOf = (settings, tool) => headerFor({ language: 'cpp', code: '#include <iostream>\n', settings, tool }).key;
  const keys = [keyOf({}), keyOf({ cppStd: 'c++17' }), keyOf({ debugMode: true }), keyOf({ defineLocal: false }), keyOf({ compileFlags: '-DX=1' }), keyOf({}, true)];
  assert.equal(new Set(keys).size, keys.length, 'other flags need another header');
  assert.equal(keyOf({ cppStd: 'c++23', compileFlags: '-static' }), keys[0]);
});

test('a header that Clang refuses is not a mistake in the code', () => {
  assert.ok(refusesHeader("error: OptimizationLevel differs in precompiled file 'header.pch' vs. current file\n1 error generated.\n"));
  assert.ok(!refusesHeader('solution.cpp:1:9: error: no member named PCH\n    1 | error: PCH\n'));
});

// ---- The compiler ----

const headers = new Map(); // key -> bytes, made here as the extension makes them

async function headerOf(runClang, request) {
  const { key, args } = headerFor(request);
  if (!headers.has(key)) headers.set(key, (await runClang(args, {}, { fetchProgress() {} }))[PRECOMPILED]);
  return headers.get(key);
}

/** With `ahead` it uses a header that was compiled before. */
async function compile(code, settings = {}, language = 'cpp', ahead = false) {
  const { runClang } = await import('../../extension/engine/llvm/bundle.js');
  let said = '';
  const decoder = new TextDecoder();
  const stderr = (bytes) => { if (bytes) said += decoder.decode(bytes, { stream: true }); };
  const args = programArgs({ language, settings });
  const header = ahead && await headerOf(runClang, { language, code, settings });
  const files = await runClang(header ? withHeader(args) : args, { [language === 'c' ? 'solution.c' : 'solution.cpp']: code, ...(header ? { [PRECOMPILED]: header } : {}) }, { stderr, fetchProgress() {} }).catch((error) => { throw new Error(`${error.message}\n${said}`); });
  return WebAssembly.compile(limitMemory(deepenStack(files['program.wasm']), 1024 ** 3));
}

async function execute(module, input = '') {
  const out = new Output(1e6);
  const err = new Output(1e6);
  const source = new TextEncoder().encode(input);
  let done = 0;
  let memory;
  const calls = systemCalls({
    memory: () => memory,
    args: ['solution'],
    read(target) {
      const piece = source.subarray(done, done + target.length);
      target.set(piece);
      done += piece.length;
      return piece.length;
    },
    write: (isError, bytes) => { (isError ? err : out).add(bytes); },
    exit(code) { throw new Error(`exit ${code}`); },
  });
  const { exports } = await WebAssembly.instantiate(module, importsFor(module, calls));
  ({ memory } = exports);
  connectStacks(exports);
  let trap = '';
  await WebAssembly.promising(exports._start)().catch((error) => { trap = error.message; });
  return { out: out.text(), err: err.text(), trap };
}

test('a DFS over a path of a million nodes, and an exception through a deep recursion', needsCompiler, async () => {
  const program = await compile(`#include <bits/stdc++.h>
using namespace std;
vector<int> g[1000001];
long long sum;
void dfs(int u, int p, int d) { sum += d; for (int v : g[u]) if (v != p) dfs(v, u, d + 1); }
int down(int n) { if (!n) throw runtime_error("deep"); return down(n - 1) + 1; }
int main() {
  int n; cin >> n;
  for (int i = 1; i < n; i++) g[i].push_back(i + 1), g[i + 1].push_back(i);
  dfs(1, 0, 0);
  cout << sum << "\\n";
  function<int(int)> f = [&](int k) { return k ? f(k - 1) + 1 : 0; };
  cout << f(300000) << "\\n";
  try { down(100000); } catch (exception &e) { cout << e.what() << "\\n"; }
}`);
  assert.deepEqual(await execute(program, '1000000\n'), { out: '499999500000\n300000\ndeep\n', err: '', trap: '' });
});

test('pb_ds, and what else GCC has and Clang has not', needsCompiler, async () => {
  const program = await compile(`#pragma GCC optimize("O3")
#pragma GCC target("avx2")
#include <bits/stdc++.h>
#include <ext/pb_ds/assoc_container.hpp>
#include <ext/pb_ds/tree_policy.hpp>
using namespace std;
using namespace __gnu_pbds;
template <class T> using ordered_set = tree<T, null_type, less<T>, rb_tree_tag, tree_order_statistics_node_update>;
int main() {
  ordered_set<int> s;
  for (int i = 0; i < 1000; i++) s.insert(i * 3);
  cout << s.order_of_key(10) << ' ' << *s.find_by_order(5) << '\\n';
  gp_hash_table<int, int> h; h[7] = 8; cout << h[7] << '\\n';
  bitset<100> b; b[40] = b[90] = 1; cout << b._Find_first() << ' ' << b._Find_next(40) << '\\n';
  vector<int> v(9); iota(v.begin(), v.end(), 0); random_shuffle(v.begin(), v.end()); cout << accumulate(v.begin(), v.end(), 0) << ' ' << __gcd(12, 18) << '\\n';
}`, { cppStd: 'c++17' });
  assert.equal((await execute(program)).out, '4 15\n8\n40 90\n36 6\n');
});

test('the debug mode says what is wrong and where', needsCompiler, async () => {
  const [overflow, index] = [await compile('#include <iostream>\nint main() { int x; std::cin >> x;\nstd::cout << x + 1; }', { debugMode: true }), await compile('#include <vector>\nint main() { std::vector<int> v(3); return v[3]; }', { debugMode: true })];
  const about = { plan: { language: 'cpp', fileName: 'solution.cpp', debug: true }, timeoutMs: 1000 };
  const why = async (program, input) => {
    const { err, trap } = await execute(program, input);
    return browserFailure({ stderr: err, trap, exitCode: null }, about);
  };
  const { reason, diagnostics } = await why(overflow, '2147483647');
  assert.match(reason, /^Integer overflow/);
  assert.equal(diagnostics[0].line, 3);
  assert.match((await why(index)).reason, /outside the vector/);
});

test('C, and mistakes in the code', needsCompiler, async () => {
  assert.equal((await execute(await compile('#include <stdio.h>\nint main(void) { int a; scanf("%d", &a); printf("%d %.2Lf", a * 2, 1.5L); }', {}, 'c'), '21')).out, '42 1.50');
  await assert.rejects(compile('int main() { return x; }'), /solution\.cpp:1:21: error: use of undeclared identifier 'x'/);
});

test('a header compiled ahead changes nothing but the time', needsCompiler, async () => {
  const code = `#include <bits/stdc++.h>
#include <ext/pb_ds/assoc_container.hpp>
#include <ext/pb_ds/tree_policy.hpp>
using namespace std;
using namespace __gnu_pbds;
template <> struct std::hash<pair<int, int>> { size_t operator()(const pair<int, int> &p) const { return p.first * 31 + p.second; } };
int main() {
  tree<int, null_type, less<int>, rb_tree_tag, tree_order_statistics_node_update> s;
  for (int i = 0; i < 9; i++) s.insert(i * 3);
  unordered_map<pair<int, int>, int> m; m[{1, 2}] = 3;
  int a; while (cin >> a) cout << s.order_of_key(a) + m[{1, 2}] << '\\n';
#ifdef LOCAL
  cout << "local\\n";
#endif
}`;
  for (const cppStd of ['c++17', 'c++20', 'c++23']) {
    const [plain, ahead] = [await compile(code, { cppStd }), await compile(code, { cppStd }, 'cpp', true)];
    assert.deepEqual(await execute(ahead, '5 100'), { out: '5\n12\nlocal\n', err: '', trap: '' });
    assert.deepEqual(await execute(plain, '5 100'), await execute(ahead, '5 100'));
  }
  const messages = async (wrong, ahead) => compile(wrong, {}, 'cpp', ahead).then(() => '', (error) => error.message);
  for (const wrong of ['#include <bits/stdc++.h>\nint main() { std::vector<int> v; v.push_bakc(1); return x; }', '#include <iostream>\nstruct A {};\nint main() { A a; std::cin >> a; sqrtt(2); std::sort(1); }']) {
    const said = await messages(wrong, true);
    assert.match(said, /solution\.cpp:\d+:\d+: error/);
    assert.equal(said, await messages(wrong, false));
  }
});

test('the worker of the compiler: headers, a refused one, and one it makes', needsCompiler, async () => {
  const real = { fetch: globalThis.fetch, postMessage: globalThis.postMessage, caches: globalThis.caches };
  const answers = new Map();
  const stores = new Map([['cfse-headers-old', new Map()], ['another', new Map()]]);
  let isFull = true;
  globalThis.fetch = async (url) => new Response(fs.readFileSync(url));
  globalThis.postMessage = (data) => answers.get(data.id)(data);
  globalThis.onmessage = null;
  globalThis.caches = {
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name);
      return {
        keys: async () => [...store.keys()],
        delete: async (key) => store.delete(key),
        match: async (key) => store.get(key)?.clone(),
        async put(key, response) { if (isFull) throw new Error('QuotaExceededError'); store.set(key, response); },
      };
    },
  };
  try {
    await import('../../extension/engine/compileWorker.js');
    let id = 0;
    const ask = (message) => new Promise((resolve) => { answers.set(id += 1, resolve); globalThis.onmessage({ data: { id, ...message } }); });
    const job = (settings) => {
      const request = { language: 'cpp', code: '#include <iostream>\nint main() { std::cout << X; }', settings: { compileFlags: '-DX=7', ...settings } };
      return { args: programArgs(request), files: { 'solution.cpp': request.code }, memoryBytes: 1e9, header: headerFor(request) };
    };
    const modules = {};
    for (const name of ['llvm.core.wasm', 'llvm.core2.wasm', 'llvm.core3.wasm', 'llvm.core4.wasm']) modules[name] = await WebAssembly.compileStreaming(name === 'llvm.core.wasm' ? fetchUnpacked(name, fetch) : new Response(fs.readFileSync(at(`extension/engine/llvm/${name}`)), { headers: { 'content-type': 'application/wasm' } }));
    globalThis.onmessage({ data: { modules } });
    const first = await ask(job());
    assert.deepEqual([first.ok, first.lacksHeader], [true, true]);
    assert.equal((await execute(first.module)).out, '7');
    assert.deepEqual([...stores.keys()].map((name) => name.replace(/-\w{64}$/, '')), ['another', 'cfse-headers'], 'those of another compiler are gone');
    assert.equal((await ask({ make: job().header })).ok, false, 'on a full disk it is not kept');
    const second = await ask(job());
    assert.deepEqual([second.ok, second.lacksHeader, (await execute(second.module)).out], [true, false, '7']);
    isFull = false;
    for (let i = 0; i < 7; i += 1) [...stores.values()].at(-1).set(`older ${i}`, new Response(''));
    for (const flags of ['-DX=1', '-DX=2']) assert.ok((await ask({ make: job({ compileFlags: flags }).header })).ok);
    assert.equal([...stores.values()].at(-1).size, 8, 'only the latest are kept');
    // The header of the usual flags does not fit these
    const wrong = await ask({ ...job({ compileFlags: '-DX=7 -O1' }), header: job({ compileFlags: '' }).header });
    assert.deepEqual([wrong.ok, wrong.said, (await execute(wrong.module)).out], [true, '', '7']);
  } finally {
    Object.assign(globalThis, real);
  }
});

// ---- What is compiled when ----
// Last, as headers.js remembers the storage it found first

/** Takes the place of a worker of the browser. `answer` gets each job and returns what the worker says, or a promise of it. */
function pretendWorkers(answer) {
  const jobs = [];
  const real = Object.fromEntries(['Worker', 'fetch', 'caches', 'location'].map((name) => [name, globalThis[name]]));
  const { compileStreaming } = WebAssembly;
  globalThis.Worker = class {
    postMessage(message) {
      if (message.modules) return;
      jobs.push({ message, worker: this });
      Promise.resolve(answer(message)).then((said) => { if (said && !this.isGone) this.onmessage({ data: { id: message.id, ok: true, said: '', broken: false, module: {}, ...said } }); });
    }

    terminate() { this.isGone = true; }
  };
  globalThis.fetch = async () => new Response('{}');
  globalThis.location = { protocol: 'chrome-extension:' };
  // The compiler is unpacked, and no header was made yet
  globalThis.caches = { keys: async () => [], open: async () => ({ match: async (key) => (key.startsWith('https://compiler') ? new Response('') : undefined) }) };
  WebAssembly.compileStreaming = async () => null;
  return { jobs, restore() { Object.assign(globalThis, real); WebAssembly.compileStreaming = compileStreaming; } };
}

async function arrived(jobs, count) {
  for (let i = 0; jobs.length < count; i += 1) {
    assert.ok(i < 1000, `only ${jobs.length} of ${count} jobs`);
    await new Promise(setImmediate);
  }
}

test('a run does not wait for a check, and the same code is compiled once', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { jobs, restore } = pretendWorkers(({ args }) => (args.includes('-fsyntax-only') ? null : {}));
  try {
    const { check, compileProgram, isIdle } = await import('../../extension/engine/programs.js?policy');
    const request = { language: 'cpp', code: '#include <iostream>\nint main() {}', settings: {} };
    const checking = check(request);
    assert.ok((await compileProgram(request)).ok);
    assert.deepEqual(await checking, { ok: false, outdated: true });
    assert.ok(jobs[0].worker.isGone && jobs[1].worker !== jobs[0].worker);
    assert.ok((await compileProgram(request)).ok);
    assert.equal(jobs.length, 2, 'nothing was compiled for the same code');
    await compileProgram({ ...request, settings: { cppStd: 'c++17' } });
    assert.equal(jobs.length, 3);
    assert.ok(isIdle());
  } finally {
    restore();
  }
});

test('a header for unusual flags is made once, after the run', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { jobs, restore } = pretendWorkers(({ make }) => (make ? { ok: false } : { lacksHeader: true }));
  try {
    const { compileProgram } = await import('../../extension/engine/programs.js?making');
    const run = (code) => compileProgram({ language: 'cpp', code: `#include <iostream>\nint main() { ${code} }`, settings: { compileFlags: '-O3' } });
    await run('');
    assert.equal(jobs.length, 1);
    t.mock.timers.tick(5000);
    await arrived(jobs, 2);
    assert.match(jobs[1].message.make.key, /^iostream .*-O3/);
    await new Promise(setImmediate);
    await run('return 0;');
    t.mock.timers.tick(5000);
    assert.equal(jobs.length, 3, 'it failed, so it is not tried again');
  } finally {
    restore();
  }
});

test('after installing, the usual headers are made, and a run does not wait for that', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let prompt = true;
  const { jobs, restore } = pretendWorkers(({ make }) => (!make || prompt ? {} : null));
  try {
    const { compileProgram, prepare } = await import('../../extension/engine/programs.js?prepare');
    await prepare({ cppStd: 'c++20' });
    assert.deepEqual(jobs.map(({ message }) => message.make.key.match(/^(\w+) .*-std=(\S+)/).slice(1)), [['std', 'c++20'], ['iostream', 'c++20']]);
    prompt = false;
    const preparing = prepare({});
    await arrived(jobs, 3);
    assert.ok((await compileProgram({ language: 'cpp', code: 'int main() {}' })).ok);
    await preparing;
    assert.ok(jobs[2].worker.isGone && jobs[3].message.files);
    prompt = true;
    t.mock.timers.tick(5000);
    await arrived(jobs, 6);
    assert.deepEqual(jobs.slice(4).map(({ message }) => message.make.key.split(' ')[0]), ['std', 'iostream']);
  } finally {
    restore();
  }
});

test('a header that is gone is made again, but never while a program runs', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { jobs, restore } = pretendWorkers(({ make }) => (make ? {} : { lacksHeader: true }));
  try {
    const { compileProgram, runProgram } = await import('../../extension/engine/programs.js?again');
    const makes = () => jobs.filter(({ message }) => message.make).length;
    const later = async () => { t.mock.timers.tick(3000); for (let i = 0; i < 50; i += 1) await new Promise(setImmediate); };
    const build = (n) => compileProgram({ language: 'cpp', code: `#include <iostream>\nint main() { return ${n}; }`, settings: { compileFlags: '-DAGAIN' } });
    const { plan } = await build(1);
    const controller = { stops: new Set() };
    const ran = runProgram({ ...plan, module: {} }, '', { timeoutMs: 60_000, controller });
    await later();
    assert.equal(makes(), 0);
    for (const stop of controller.stops) stop();
    await ran;
    await later();
    assert.equal(makes(), 1);
    for (let n = 2; n < 12; n += 1) { await build(n); await later(); }
    assert.equal(makes(), 5, 'not for ever');
  } finally {
    restore();
  }
});
