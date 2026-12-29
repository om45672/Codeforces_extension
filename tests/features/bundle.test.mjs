import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { dataDir } from './helpers.mjs';
import { bundle, bundleWith, byteLength, directives, evaluate, headerBundling, includesOf } from '../../extension/src/features/bundle.js';

const { bundleRoutes, isInside, readHeaders } = await import('../../native-host/routes/bundle.js');
const { compilerEnv } = await import('../../native-host/llvm.js');
const { detectToolchains } = await import('../../native-host/runner.js');
const headers = path.join(dataDir, 'headers');
const put = (name, text) => { fs.mkdirSync(path.dirname(path.join(headers, name)), { recursive: true }); fs.writeFileSync(path.join(headers, name), text); };
const active = (code) => includesOf(code).filter((d) => d.kind === 'include').map((d) => [d.name, d.active]);
const JUDGE = { LOCAL: false, ONLINE_JUDGE: true };

/** Compiles like a judge: no LOCAL, no headers folder. Returns what the program prints. */
function judge(code, { language = 'cpp', flags = [] } = {}) {
  const dir = fs.mkdtempSync(path.join(dataDir, 'judge-'));
  const source = path.join(dir, language === 'cpp' ? 'a.cpp' : 'a.c');
  fs.writeFileSync(source, code);
  const compiler = detectToolchains()[language].default;
  const env = compilerEnv(compiler); // on Windows both need the DLLs beside the compiler
  execFileSync(compiler, ['-w', '-DONLINE_JUDGE', ...flags, source, '-o', path.join(dir, 'a')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  return execFileSync(path.join(dir, 'a'), { env, encoding: 'utf8' }).trim();
}

test('only real preprocessor lines count', () => {
  const code = [
    '// #include "a.h"', '/* #include "b.h"', '#include "c.h"', '*/ #include "real1.h"', 'const char* s = "\\', '#include \\"d.h\\"";',
    'auto r = R"x(', '#include "e.h"', ')" )x"; int million = 1\'000\'000; char q = \'"\';', '  #  include /* why */ "real2.h" // yes', '#inc\\', 'lude "real3.h"',
    '// a comment that goes on \\', '#include "f.h"', '#error don\'t', '#include "real4.h"',
  ].join('\n');
  assert.deepEqual(active(code).map(([name]) => name), ['real1.h', 'real2.h', 'real3.h', 'real4.h']);
  const [first] = directives('int a;\n#include "x.h"\nint b;');
  assert.equal('int a;\n#include "x.h"\nint b;'.slice(first.from, first.to), '#include "x.h"\n');
});

test('conditions', () => {
  const cases = {
    'defined(LOCAL)': false, 'defined LOCAL': false, '!defined(LOCAL)': true, LOCAL: false, '!LOCAL': true, 0: false, 1: true, '0x': null,
    'defined(ONLINE_JUDGE)': true, 'defined(LOCAL) && X > 3': false, 'X > 3 && defined(LOCAL)': false, 'defined(LOCAL) || X': null, '!defined(LOCAL) || X': true,
    '__cplusplus >= 202002L': null, '__has_include("a.h") && defined(LOCAL)': false, '__has_include(<bits/stdc++.h>)': null, '!(defined(LOCAL) || 0)': true, constructor: null, '': null, '(((': null,
  };
  for (const [text, value] of Object.entries(cases)) assert.equal(evaluate(text, JUDGE), value, text);
});

test('includes that the judge skips are told apart', () => {
  const cases = [
    ['#ifdef LOCAL\n#include "a.h"\n#else\n#include "b.h"\n#endif\n#include "c.h"', [['a.h', false], ['b.h', true], ['c.h', true]]],
    ['#ifndef LOCAL\n#include "a.h"\n#else\n#include "b.h"\n#endif', [['a.h', true], ['b.h', false]]],
    ['#ifndef ONLINE_JUDGE\n#include "a.h"\n#endif', [['a.h', false]]],
    ['#ifdef ONLINE_JUDGE\n#include "a.h"\n#else\n#include "b.h"\n#endif', [['a.h', true], ['b.h', false]]],
    ['#if defined(LOCAL) \\\n && 1\n#include "a.h"\n#elif X\n#include "b.h"\n#else\n#include "c.h"\n#endif', [['a.h', false], ['b.h', null], ['c.h', null]]],
    ['#ifdef LOCAL\n#ifdef X\n#include "a.h"\n#else\n#include "b.h"\n#endif\n#endif', [['a.h', false], ['b.h', false]]],
    ['#ifdef X\n#ifdef LOCAL\n#include "a.h"\n#endif\n#include "b.h"\n#endif', [['a.h', false], ['b.h', null]]],
    ['#define LOCAL\n#ifdef LOCAL\n#include "a.h"\n#endif', [['a.h', true]]],
    ['#endif\n#else\n#include "a.h"', [['a.h', true]]],
  ];
  for (const [code, expected] of cases) assert.deepEqual(active(code), expected, code);
});

test('headers of headers, each once, in the order the compiler would see them', () => {
  const files = { 'a.h': '#pragma once\n#include "b.h"\nint a = b;', 'b.h': '#pragma once\nint b = 1;\n' };
  const { code, included, missing, wanted } = bundle('#include "a.h"\n#include "b.h"\nint main(){}', files);
  assert.equal(code, 'int b = 1;\nint a = b;\nint main(){}');
  assert.deepEqual([included, missing, wanted], [['a.h', 'b.h'], [], []]);
});

test('what is not in the folder stays, and headers of the compiler are no news', () => {
  const code = '#include "gone.h"\n#include "vector"\n#include "stdio.h"\n#include "bits/stdc++.h"\n#include <x.h>\n#include "atcoder/dsu"\n';
  const files = { 'gone.h': null, vector: null, 'stdio.h': null, 'atcoder/dsu': 'x' };
  const result = bundle(code, files, { judgeHas: (name) => name.startsWith('atcoder/') });
  assert.equal(result.code, code);
  assert.deepEqual([result.missing, result.included, result.wanted], [['gone.h'], [], []]);
});

test('a header beside the one that includes it is found first, and none outside the folder', () => {
  const files = { 'lib/a.h': '#include "b.h"\n#include "../c.h"\n', 'lib/b.h': 'int near;\n', 'b.h': 'int far;\n', 'c.h': 'int c;\n' };
  assert.equal(bundle('#include "lib/a.h"\n', files).code, 'int near;\nint c;\n');
  assert.deepEqual(bundle('#include "../../secret.h"\n#include "/etc/hosts"\n', {}).wanted, []);
});

test('a header that includes itself ends', () => {
  assert.equal(bundle('#include "a.h"\n', { 'a.h': '#include "b.h"\nint a;\n', 'b.h': '#include "a.h"\nint b;\n' }).code, 'int b;\nint a;\n');
});

test('the result compiles without the folder, also where a condition cannot be told', () => {
  put('debug.h', '#pragma once\r\n#include <iostream>\r\n#define debug(x) std::cerr << #x << (x)\r\n');
  put('dsu.h', '#ifndef DSU_H\n#define DSU_H\n#include <vector>\n#include "math/mod.h"\nstruct Dsu { std::vector<int> p; Dsu(int n) : p(n, -1) {} int find(int x) { return p[x] < 0 ? x : p[x] = find(p[x]); }\n  void unite(int a, int b) { a = find(a); b = find(b); if (a != b) p[b] = a; } };\n#endif');
  put('math/mod.h', '#pragma once\n#include "../debug.h"\nconst int MOD = 7; // no newline');
  const code = '#include <cstdio>\n#ifdef SOMETHING\n#include "math/mod.h"\n#endif\n#include "dsu.h"\n#include "math/mod.h"\n#ifdef LOCAL\n#include "only-here.h"\n#endif\nint main() { Dsu d(3); d.unite(0, 2); printf("%d %d\\n", d.find(2), MOD); }\n';
  return bundleWith(code, async (names) => readHeaders({ names }).files).then(({ code: result, included, missing }) => {
    assert.deepEqual([included.sort(), missing], [['debug.h', 'dsu.h', 'math/mod.h'], []]);
    assert.ok(result.includes('#include "only-here.h"'));
    assert.equal(judge(result), '0 7');
    assert.equal(judge(result, { flags: ['-DSOMETHING'] }), '0 7');
    assert.throws(() => judge(code), 'without the bundling it does not compile');
  });
});

test('plain C', async () => {
  put('fast.h', '#ifndef FAST_H\n#define FAST_H\nstatic int twice(int x) { return 2 * x; }\n#endif\n');
  const { code } = await bundleWith('#include <stdio.h>\n#include "fast.h"\nint main(void) { printf("%d\\n", twice(21)); return 0; }\n', async (names) => readHeaders({ names }).files);
  assert.equal(judge(code, { language: 'c' }), '42');
});

test('the runner reads nothing outside the headers folder', async () => {
  fs.writeFileSync(path.join(dataDir, 'secret.h'), 'secret');
  const { files } = await bundleRoutes[0].handle({ body: { names: ['../secret.h', '/etc/hosts', 'math', '', 'dsu.h', 'gone.h'] } });
  assert.deepEqual(Object.entries(files).map(([name, text]) => [name, typeof text === 'string']), [['../secret.h', false], ['/etc/hosts', false], ['math', false], ['', false], ['dsu.h', true], ['gone.h', false]]);
});

test('inside a folder on Windows: any case, any slash, no other drive', () => {
  const inside = (name) => isInside('C:\\Users\\Me\\headers', path.win32.resolve('c:\\users\\me\\headers', name), path.win32);
  for (const name of ['dsu.h', 'math/mod.h', 'math\\mod.h', '..dots.h']) assert.equal(inside(name), true, name);
  for (const name of ['', '.', '..\\secret.h', '../headers2/x.h', 'D:\\x.h', 'D:x.h', '\\x.h', '\\\\server\\share\\x.h']) assert.equal(inside(name), false, name);
});

function fakePanel(answer, { site = 'codeforces', settings = {} } = {}) {
  const toasts = [];
  return { toasts, asked: 0, site: { id: site, name: site }, settings: { language: 'cpp', bundleHeaders: true, ...settings }, toast: (t) => toasts.push(t), async daemon(_path, { names }) { this.asked += 1; return answer(names); } };
}
const fromDisk = (names) => ({ ok: true, ...readHeaders({ names }) });
const CODE = '#include "fast.h"\nint main(){}\n';

test('submitting: the text is changed, the user is told, and troubles never stop a submission', async () => {
  let panel = fakePanel(fromDisk);
  const sent = await headerBundling(panel).transformSubmit(CODE, { language: 'cpp' });
  assert.ok(sent.includes('twice') && !sent.includes('#include "fast.h"'));
  assert.equal(panel.toasts[0].title, 'Included fast.h');

  panel = fakePanel(() => ({ ok: false, hostMissing: true, error: 'offline' }));
  assert.equal(await headerBundling(panel).transformSubmit(CODE, { language: 'cpp' }), CODE);
  assert.match(panel.toasts[0].description, /runner is off/);
  assert.equal(await headerBundling(panel).transformSubmit('#include <vector>\n', { language: 'cpp' }), '#include <vector>\n');
  assert.equal(panel.toasts.length, 1, 'offline does not matter without own headers');

  panel = fakePanel(fromDisk);
  assert.equal(await headerBundling(panel).transformSubmit('#include "gone.h"\n', { language: 'cpp' }), '#include "gone.h"\n');
  assert.match(panel.toasts[0].title, /gone\.h may be missing/);

  panel = fakePanel(fromDisk, { settings: { bundleHeaders: false } });
  assert.equal(await headerBundling(panel).transformSubmit(CODE, { language: 'cpp' }), CODE);
  assert.equal(await headerBundling(fakePanel(fromDisk)).transformSubmit(CODE, { language: 'python' }), CODE);
  assert.equal(panel.asked, 0);
});

test('a result longer than the judge takes is not sent', async () => {
  put('table.h', `const char* T = "${'é'.repeat(40 * 1024)}";\n`);
  const code = '#include "table.h"\nint main(){}\n';
  const cf = fakePanel(fromDisk);
  assert.equal(await headerBundling(cf).transformSubmit(code, { language: 'cpp' }), code);
  assert.match(cf.toasts[0].description, /64 KB/);
  const sent = await headerBundling(fakePanel(fromDisk, { site: 'atcoder' })).transformSubmit(code, { language: 'cpp' });
  assert.ok(byteLength(sent) > 80 * 1024);
});
