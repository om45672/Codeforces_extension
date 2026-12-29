import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import './features/helpers.mjs'; // first, so that nothing below touches the user's own files
import {
  detectToolchains,
  compareOutputs,
  parseDiagnostics,
  truncateText,
} from '../native-host/runner.js';
import { createRunnerServer } from '../native-host/server.js';
import { clangdService } from '../native-host/lsp.js';
import {
  getCompletionContext,
  getLocalSuggestions,
  mergeSuggestions,
} from '../extension/src/editor/autocomplete.js';
import {
  parseVscodeSnippets,
  toSnippetTemplate,
  getActiveSnippetItems,
} from '../extension/src/editor/snippets.js';
import {
  matchProblemUrl,
  parseTimeLimitMs,
  parseMemoryLimitMb,
} from '../extension/src/cf/parser.js';
import { matchTaskUrl, splitTaskTitle } from '../extension/src/ac/parser.js';
import { describeSubmission, readStatus } from '../extension/src/ac/submitter.js';
import { CM } from '../extension/src/vendor/codemirror.js';
import { THEMES } from '../extension/src/ui/themes.js';
import { LOOKS, lookOf, themeFor } from '../extension/src/ui/theme.js';
import { contrast, hexToRgb, readableColor } from '../extension/src/ui/readability.js';
import { isLimited } from '../extension/src/ui/variableHints.js';
import { expandTemplatePlaceholders, pickBestCfProgramType } from '../extension/src/state/defaults.js';
import { slugifyFilename } from '../extension/src/state/storage.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const HOST_JS = path.resolve(ROOT, '../native-host/host.js');

function sendNative(proc, obj) {
  const buf = Buffer.from(JSON.stringify(obj), 'utf8');
  const hdr = Buffer.allocUnsafe(4);
  hdr.writeUInt32LE(buf.length, 0);
  proc.stdin.write(Buffer.concat([hdr, buf]));
}

function createHostClient() {
  const proc = spawn(process.execPath, [HOST_JS], { stdio: ['pipe', 'pipe', 'pipe'] });
  let buffer = Buffer.alloc(0);
  const listeners = [];

  proc.stdout.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 4) {
      const len = buffer.readUInt32LE(0);
      if (buffer.length < 4 + len) break;
      const msg = JSON.parse(buffer.subarray(4, 4 + len).toString('utf8'));
      buffer = buffer.subarray(4 + len);
      for (const fn of [...listeners]) fn(msg);
    }
  });

  const collectRun = (req, expectedTerminalTypes) =>
    new Promise((resolve, reject) => {
      const events = [];
      const timer = setTimeout(() => {
        reject(new Error(`Timed out waiting for ${expectedTerminalTypes.join('/')} (got ${events.map((e) => e.type).join(',')})`));
      }, 20000);
      const handler = (msg) => {
        if (msg.id !== req.id) return;
        events.push(msg);
        if (expectedTerminalTypes.includes(msg.type)) {
          clearTimeout(timer);
          const idx = listeners.indexOf(handler);
          if (idx !== -1) listeners.splice(idx, 1);
          resolve(events);
        }
      };
      listeners.push(handler);
      sendNative(proc, req);
    });

  return {
    proc,
    collectRun,
    close: () =>
      new Promise((resolve) => {
        proc.once('close', resolve);
        proc.stdin.end();
      }),
  };
}

let passed = 0;
async function test(name, fn) {
  await fn();
  console.log(`PASS  ${name}`);
  passed++;
}

async function main() {
  // ---- Unit Tests ----
  await test('Toolchain detection finds a C++ compiler and Python 3 here', () => {
    const tc = detectToolchains(true);
    assert.equal(tc.cpp.available, true, 'C++ compiler must be available');
    assert.equal(tc.python.available, true, 'Python 3 must be available');
    console.log(`      cpp=${tc.cpp.default}, c=${tc.c.default}, py=${tc.python.default}, java=${tc.java.available}`);
  });

  await test('compareOutputs modes (tokens, lines, float, exact)', () => {
    assert.equal(compareOutputs('1 2\n3\n', '1   2 \r\n 3 \n\n', 'tokens').ok, true);
    assert.equal(compareOutputs('1 2\n', '1 3\n', 'tokens').ok, false);
    assert.equal(compareOutputs('a b \nc\n', 'a b\nc\n\n', 'lines').ok, true);
    assert.equal(compareOutputs('a  b\n', 'a b\n', 'lines').ok, false);
    assert.equal(compareOutputs('3.1415926\n', '3.141593\n', 'float', 1e-6).ok, true);
    assert.equal(compareOutputs('3.14\n', '3.20\n', 'float', 1e-6).ok, false);
    assert.equal(compareOutputs('abc\n', 'abc\n', 'exact').ok, true);
    assert.equal(compareOutputs('abc\n', 'abc \n', 'exact').ok, false);
  });

  await test('parseDiagnostics extracts GCC and Python errors', () => {
    const gccOut = 'solution.cpp:7:5: error: expected \';\' before \'return\'\nsolution.cpp:3:9: warning: unused variable \'x\'\n';
    const d1 = parseDiagnostics(gccOut, 'cpp', 'solution.cpp');
    assert.equal(d1.length, 2);
    assert.equal(d1[0].line, 7);
    assert.equal(d1[0].col, 5);
    assert.equal(d1[0].severity, 'error');
    assert.equal(d1[1].severity, 'warning');

    const pyOut = 'Traceback (most recent call last):\n  File "/tmp/solution.py", line 4, in <module>\n    print(1/0)\nZeroDivisionError: division by zero\n';
    const d2 = parseDiagnostics(pyOut, 'python', 'solution.py');
    assert.equal(d2.length, 1);
    assert.equal(d2[0].line, 4);
  });

  await test('truncateText preserves UTF-8 safely and caps large outputs', () => {
    const big = 'hello-😀-'.repeat(10000);
    const res = truncateText(big, 1024);
    assert.equal(res.truncated, true);
    assert.ok(Buffer.byteLength(res.text, 'utf8') < 1200);
  });

  await test('Codeforces URL matcher covers contest, problemset, gym, group, edu', () => {
    const u1 = matchProblemUrl('https://codeforces.com/problemset/problem/2000/A');
    assert.equal(u1.kind, 'problemset');
    assert.equal(u1.key, 'contest:2000:A');
    assert.equal(u1.submitUrl, 'https://codeforces.com/problemset/submit');

    const u2 = matchProblemUrl('https://codeforces.com/contest/1999/problem/c1');
    assert.equal(u2.kind, 'contest');
    assert.equal(u2.index, 'C1');
    assert.equal(u2.submitUrl, 'https://codeforces.com/contest/1999/submit');

    const u3 = matchProblemUrl('https://codeforces.com/gym/104500/problem/B');
    assert.equal(u3.kind, 'gym');
    assert.equal(u3.key, 'gym:104500:B');

    const u4 = matchProblemUrl('https://codeforces.com/group/abcXYZ/contest/512345/problem/D');
    assert.equal(u4.kind, 'group');
    assert.equal(u4.groupId, 'abcXYZ');

    const u5 = matchProblemUrl('https://codeforces.com/edu/course/2/lesson/4/1/practice/contest/273169/problem/A');
    assert.equal(u5.kind, 'edu');
    assert.equal(u5.contestId, '273169');

    assert.equal(matchProblemUrl('https://example.com/contest/1/problem/A'), null);
  });

  await test('Time and memory limit parsers', () => {
    assert.equal(parseTimeLimitMs('2 seconds'), 2000);
    assert.equal(parseTimeLimitMs('1.5 seconds'), 1500);
    assert.equal(parseTimeLimitMs('500 milliseconds'), 500);
    assert.equal(parseMemoryLimitMb('256 megabytes'), 256);
    assert.equal(parseMemoryLimitMb('1 gigabyte'), 1024);
  });

  await test('AtCoder tasks: URL, title, limits and file name', () => {
    const task = matchTaskUrl('https://atcoder.jp/contests/abc300/tasks/abc300_a?lang=en');
    assert.equal(task.key, 'atcoder:abc300:abc300_a');
    assert.equal(task.problemUrl, 'https://atcoder.jp/contests/abc300/tasks/abc300_a');
    assert.equal(task.submitUrl, 'https://atcoder.jp/contests/abc300/submit?taskScreenName=abc300_a');
    for (const other of ['/contests/abc300/tasks', '/contests/abc300/tasks/abc300_a/editorial', '/contests/abc300/submit']) assert.equal(matchTaskUrl(`https://atcoder.jp${other}`), null);
    assert.equal(matchTaskUrl('https://codeforces.com/contest/4/problem/A'), null);
    assert.equal(matchProblemUrl('https://atcoder.jp/contests/abc300/tasks/abc300_a'), null);

    assert.deepEqual(splitTaskTitle('\n\tA - N-choice question\n\t'), { index: 'A', name: 'N-choice question' });
    assert.deepEqual(splitTaskTitle('Ex - Fibonacci: Revisited'), { index: 'Ex', name: 'Fibonacci: Revisited' });
    assert.equal(slugifyFilename({ contestId: 'abc300', index: 'Ex', title: 'Ex. Fibonacci: Revisited' }, '.cpp'), 'abc300Ex_fibonacci_revisited.cpp');

    assert.equal(parseTimeLimitMs('2 sec'), 2000);
    assert.equal(parseTimeLimitMs('2.5 sec'), 2500);
    assert.equal(parseTimeLimitMs('1500 msec'), 1500);
    assert.equal(parseMemoryLimitMb('1024 MiB'), 1024);
    assert.equal(parseMemoryLimitMb('64 MB'), 64);
  });

  await test('AtCoder languages: the right one is picked for each language', () => {
    const names = ['C++23 (Clang 21.1.0)', 'C# 13.0 (.NET 9.0.8)', 'C++ IOI-Style(GNU++20) (GCC 14.2.0)', 'C++23 (GCC 15.2.0)', 'C23 (Clang 21.1.0)', 'C23 (GCC 14.2.0)', 'Java24 (OpenJDK 24.0.2)', 'JavaScript (Node.js 22.19.0)', 'Python (CPython 3.13.7)', 'Python (PyPy 3.11-v7.3.20)'];
    const options = names.map((label, i) => ({ value: String(6000 + i), label }));
    const pick = (language) => names[pickBestCfProgramType(options, language, '', 'acMatchPatterns') - 6000];
    assert.equal(pick('cpp'), 'C++23 (GCC 15.2.0)');
    assert.equal(pick('c'), 'C23 (GCC 14.2.0)');
    assert.equal(pick('python'), 'Python (PyPy 3.11-v7.3.20)');
    assert.equal(pick('java'), 'Java24 (OpenJDK 24.0.2)');
  });

  await test('AtCoder verdicts: waiting, judging and judged', () => {
    assert.equal(readStatus('WJ').terminal, false);
    assert.deepEqual([readStatus('3/20').terminal, readStatus('3/20').label], [false, 'Judged 3 of 20']);
    assert.deepEqual([readStatus(' 3/20 WA').terminal, readStatus('3/20 WA').label], [false, 'Judged 3 of 20, wrong answer so far']);
    assert.deepEqual([readStatus('AC').terminal, readStatus('AC').cls], [true, 'ac']);
    assert.equal(readStatus('TLE').cls, 'tle');
    const cells = ['AC', '12 ms', '3592 KiB'].map((textContent) => ({ textContent }));
    const done = describeSubmission(cells, 42, { submissionBaseUrl: 'https://atcoder.jp/contests/abc300/submissions' });
    assert.deepEqual([done.timeMs, done.memoryBytes, done.url], [12, 3592 * 1024, 'https://atcoder.jp/contests/abc300/submissions/42']);
  });

  await test('Template placeholder expansion & CF compiler matcher', () => {
    const out = expandTemplatePlaceholders('// {{CONTEST_ID}}{{INDEX}} {{PROBLEM_NAME}}\n{{CURSOR}}', {
      contestId: '4',
      index: 'A',
      title: 'A. Watermelon',
    });
    assert.equal(out.code, '// 4A A. Watermelon\n');
    assert.equal(out.cursorOffset, out.code.length);

    const opts = [
      { value: '50', label: 'GNU G++14 6.4.0' },
      { value: '89', label: 'GNU G++20 13.2 (64 bit, winlibs)' },
      { value: '91', label: 'GNU G++23 14.2 (64 bit, msys2)' },
      { value: '70', label: 'PyPy 3.10 (7.3.15, 64bit)' },
    ];
    assert.equal(pickBestCfProgramType(opts, 'cpp', ''), '91');
    assert.equal(pickBestCfProgramType(opts, 'cpp', '89'), '89');
    assert.equal(pickBestCfProgramType(opts, 'python', ''), '70');
  });

  await test('Editor grammar and bracket matching ignore strings/comments', () => {
    const doc = '#include <bits/stdc++.h>\nint main() { string s = "}"; return 0; // }\n}';
    let state = CM.EditorState.create({ doc, selection: { anchor: doc.indexOf('{') }, extensions: [CM.cpp()] });
    const nodeAt = (text) => CM.syntaxTree(state).resolveInner(doc.indexOf(text) + 1, 1).name;
    assert.equal(nodeAt('"}"'), 'String');
    assert.equal(nodeAt('// }'), 'LineComment');
    CM.cursorMatchingBracket({ state, dispatch: (tr) => { state = tr.state; } });
    assert.equal(state.selection.main.head, doc.length);
  });

  await test('Every text colour of every theme is readable on every surface', () => {
    const ratio = (vars, text, surface) => contrast(hexToRgb(vars[text]), hexToRgb(vars[surface]));
    const surfaces = ['background', 'card', 'popover', 'well', 'muted', 'accent'];
    const texts = ['foreground', 'muted-foreground', 'primary-text', 'success', 'destructive', 'warning', 'orange', 'info', 'purple', 'cyan'];
    for (const { id, vars } of THEMES) {
      const check = (text, surface, min) => assert.ok(ratio(vars, text, surface) >= min, `${id}: ${text} on ${surface} is ${ratio(vars, text, surface).toFixed(2)}`);
      for (const surface of surfaces) for (const text of texts) check(text, surface, text === 'foreground' ? 7 : 4.5);
      for (const name of Object.keys(vars).filter((n) => /^(tok|br)-/.test(n))) check(name, 'card', 4.5);
      check('primary-foreground', 'primary', 4.5);
      check('line-no', 'card', 3);
    }
  });

  await test('Looks: page and editor can be light and dark independently', () => {
    for (const look of LOOKS) assert.equal(lookOf(look), look);
    const split = LOOKS.find((l) => l.id === 'split');
    assert.equal(split.restylePage, false, 'Codeforces keeps its own light look');
    assert.equal(themeFor(split).type, 'dark', 'the editor is dark');
    assert.equal(themeFor({ theme: 'light', lightTheme: 'no-such-theme' }).type, 'light');
  });

  await test('Readability guard lifts dark text from a dark page and leaves the rest alone', () => {
    const [page, text] = [[26, 27, 38], [205, 210, 234]];
    assert.deepEqual(readableColor([0, 0, 0], page, text), text);
    assert.equal(readableColor([255, 200, 80], page, text), null);
    const navy = readableColor([0, 0, 128], page, text);
    assert.ok(contrast(navy, page) >= 4.5 && navy[2] > navy[0], 'navy stays blue but becomes readable');
  });

  await test('Variable hints tell limited variables from the bounds', () => {
    assert.deepEqual([0, 1, 2].map((at) => isLimited(at, 3)), [false, true, false], '1 <= n <= m limits n');
    assert.deepEqual([0, 1, 2, 3].map((at) => isLimited(at, 4)), [false, true, true, false], '1 <= l <= r <= n limits l and r');
    assert.deepEqual([0, 1].map((at) => isLimited(at, 2)), [true, false], 'n >= 2 limits n');
    assert.equal(isLimited(0, 1), false);
  });

  await test('Autocomplete context, instant STL/doc suggestions, and merge', () => {
    const c1 = getCompletionContext('v.pb', 4);
    assert.equal(c1.isMember, true);
    assert.equal(c1.prefix, 'pb');

    const local = getLocalSuggestions('vector<int> v;\nint myCustomVar = 1;\nv.pu', 40, 'cpp');
    assert.ok(local.items.some((i) => i.matchText === 'push_back'));

    const docRes = getLocalSuggestions('#define OmPatel() ios::sync_with_stdio(0)\nint myCustomVar = 1;\nOmP', 65, 'cpp');
    assert.ok(docRes.items.some((i) => i.label === 'OmPatel' && i.kind === 'macro'));

    // Exact-match snippet stays visible and ranked #1
    const snipItems = [{
      label: 'disjointSet',
      matchText: 'disjointSet',
      snippetBody: 'struct DSU {\n    int n;\n    $0\n};',
      insertText: 'disjointSet',
      detail: 'DSU',
      kind: 'snip',
      source: 'vscode',
    }];
    const snipRes = getLocalSuggestions('disjointSet', 11, 'cpp', snipItems);
    assert.equal(snipRes.items[0].label, 'disjointSet');
    assert.equal(snipRes.items[0].source, 'vscode');

    const merged = mergeSuggestions(
      [{ label: 'push_back()', matchText: 'push_back', insertText: 'push_back()', cursorBack: 1, detail: 'void', kind: 'fn', source: 'clangd' }],
      local.items,
      'pu'
    );
    assert.equal(merged[0].source, 'clangd');
    assert.equal(merged[0].matchText, 'push_back');
    assert.equal(merged.filter((m) => m.matchText === 'push_back').length, 1);
  });

  await test('VS Code JSONC snippet parser & insertion (comments, trailing commas, indent, $0)', () => {
    const jsonc = `{
      // Disjoint Set Union
      "DSU": {
        "prefix": ["disjointSet", "dsu",],
        "body": [
          "struct \${1:DSU} {",
          "    int n;",
          "    $0",
          "};",
        ],
        "description": "Disjoint Set Union",
      }, /* block comment */
      "PyHelper": {
        "prefix": "pyfast",
        "scope": "python",
        "body": "print('ok')",
      },
    }`;
    const pack = parseVscodeSnippets(jsonc, 'cpp.json');
    assert.equal(pack.language, 'cpp');
    assert.equal(pack.snippets.length, 2);

    const cppItems = getActiveSnippetItems([pack], 'cpp');
    assert.ok(cppItems.some((i) => i.label === 'disjointSet'));
    assert.ok(cppItems.some((i) => i.label === 'dsu'));
    assert.ok(!cppItems.some((i) => i.label === 'pyfast'));

    const pyItems = getActiveSnippetItems([pack], 'python');
    assert.ok(pyItems.some((i) => i.label === 'pyfast'));

    const template = toSnippetTemplate(pack.snippets[0].body);
    assert.equal(template, 'struct ${1:DSU} \\{\n    int n;\n    ${2}\n\\};');
    let state = CM.EditorState.create({ doc: '    ', extensions: [CM.indentUnit.of('    ')] });
    CM.snippet(template)({ state, dispatch: (tr) => { state = tr.state; } }, null, 4, 4);
    assert.equal(state.doc.toString(), '    struct DSU {\n        int n;\n        \n    };');
    assert.equal(state.sliceDoc(state.selection.main.from, state.selection.main.to), 'DSU');
  });

  // ---- End-to-End Native Messaging Host Protocol Tests ----
  const host = createHostClient();
  try {
    await test('Native host ping returns toolchains', async () => {
      const events = await host.collectRun({ id: 'p1', action: 'ping' }, ['pong']);
      assert.equal(events[0].ok, true);
      assert.equal(events[0].toolchains.cpp.available, true);
    });

    await test('Native host C++23 AC + stderr separation + memory measurement', async () => {
      const code = `#include <bits/stdc++.h>
using namespace std;
int main() {
    int a, b; cin >> a >> b;
    cerr << "debug_sum=" << (a + b) << '\\n';
    #ifdef LOCAL
    cout << a + b << '\\n';
    #else
    cout << -1 << '\\n';
    #endif
}`;
      const events = await host.collectRun({
        id: 'r_ac',
        runId: 'run1',
        action: 'run',
        language: 'cpp',
        code,
        tests: [
          { id: 't1', input: '2 3\n', expected: '5\n' },
          { id: 't2', input: '10 25\n', expected: '35\n' },
        ],
        timeLimitMs: 2000,
        memoryLimitMb: 256,
        settings: { defineLocal: true },
      }, ['run_complete', 'compile_error', 'run_error']);

      const done = events.at(-1);
      assert.equal(done.type, 'run_complete');
      assert.equal(done.overallVerdict, 'AC');
      assert.equal(done.passedCount, 2);
      const t1 = events.find((e) => e.type === 'test_result' && e.testId === 't1');
      assert.equal(t1.stderr.trim(), 'debug_sum=5');
      assert.ok(t1.actual.trim() === '5');
      if (t1.memoryBytes !== null) assert.ok(t1.memoryBytes > 0);
    });

    await test('Native host C++ WA detection', async () => {
      const events = await host.collectRun({
        id: 'r_wa',
        runId: 'run2',
        action: 'run',
        language: 'cpp',
        code: '#include <iostream>\nint main(){int x; std::cin>>x; std::cout<<x+1<<"\\n";}',
        tests: [{ id: 't1', input: '5\n', expected: '5\n' }],
        timeLimitMs: 2000,
        memoryLimitMb: 256,
      }, ['run_complete', 'compile_error']);

      assert.equal(events.at(-1).overallVerdict, 'WA');
      assert.equal(events.at(-1).passedCount, 0);
    });

    await test('Native host C++ CE returns structured diagnostics', async () => {
      const events = await host.collectRun({
        id: 'r_ce',
        runId: 'run3',
        action: 'run',
        language: 'cpp',
        code: '#include <iostream>\nint main() {\n  int x = "oops"\n  return 0;\n}\n',
        tests: [{ id: 't1', input: '', expected: '' }],
      }, ['compile_error', 'run_complete']);

      const ce = events.at(-1);
      assert.equal(ce.type, 'compile_error');
      assert.ok(ce.diagnostics.length >= 1);
      assert.equal(ce.diagnostics[0].severity, 'error');
    });

    await test('Native host C++ TLE kills infinite loop cleanly', async () => {
      const t0 = Date.now();
      const events = await host.collectRun({
        id: 'r_tle',
        runId: 'run4',
        action: 'run',
        language: 'cpp',
        code: 'int main(){ volatile int x = 0; while(1) x++; }',
        tests: [{ id: 't1', input: '', expected: '0\n' }],
        timeLimitMs: 400,
        memoryLimitMb: 256,
      }, ['run_complete', 'compile_error']);

      const elapsed = Date.now() - t0;
      assert.equal(events.at(-1).overallVerdict, 'TLE');
      assert.ok(elapsed < 4000, `Expected quick kill, took ${elapsed}ms`);
    });

    await test('Native host C++ RE detects non-zero exit', async () => {
      const events = await host.collectRun({
        id: 'r_re',
        runId: 'run5',
        action: 'run',
        language: 'cpp',
        code: '#include <cstdlib>\nint main(){ std::abort(); }',
        tests: [{ id: 't1', input: '', expected: '' }],
        timeLimitMs: 1000,
        memoryLimitMb: 256,
      }, ['run_complete', 'compile_error']);

      assert.equal(events.at(-1).overallVerdict, 'RE');
    });

    await test('Native host Python 3 AC', async () => {
      const events = await host.collectRun({
        id: 'r_py',
        runId: 'run6',
        action: 'run',
        language: 'python',
        code: 'import sys\na, b = map(int, sys.stdin.read().split())\nprint(a * b)\n',
        tests: [{ id: 't1', input: '6 7\n', expected: '42\n' }],
        timeLimitMs: 2000,
        memoryLimitMb: 256,
      }, ['run_complete', 'compile_error', 'run_error']);

      assert.equal(events.at(-1).overallVerdict, 'AC');
    });
  } finally {
    await host.close();
  }

  // ---- Loopback Daemon HTTP/NDJSON Security & Streaming Tests ----
  const testToken = 'test-secret-token-123456';
  const testOrigin = 'chrome-extension://edekhijphildnmmepnonkohkobgidjam';
  const server = createRunnerServer({
    expectedToken: testToken,
    allowedOrigins: new Set([testOrigin]),
    allowedPort: null,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    await test('Daemon rejects missing/wrong token (401) and bad Origin (403)', async () => {
      const rNoTok = await fetch(`${baseUrl}/ping`);
      assert.equal(rNoTok.status, 401);

      const rBadTok = await fetch(`${baseUrl}/ping`, { headers: { 'X-CFSE-Token': 'wrong' } });
      assert.equal(rBadTok.status, 401);

      const rBadOrigin = await fetch(`${baseUrl}/ping`, {
        headers: { 'X-CFSE-Token': testToken, Origin: 'https://evil.example' },
      });
      assert.equal(rBadOrigin.status, 403);
    });

    await test('Daemon /ping succeeds with valid token and extension Origin', async () => {
      const res = await fetch(`${baseUrl}/ping`, {
        headers: { 'X-CFSE-Token': testToken, Origin: testOrigin },
      });
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.ok, true);
      assert.equal(data.mode, 'daemon');
      assert.equal(data.toolchains.cpp.available, true);
    });

    await test('Daemon /run streams NDJSON C++23 AC', async () => {
      const res = await fetch(`${baseUrl}/run`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CFSE-Token': testToken,
          Origin: testOrigin,
        },
        body: JSON.stringify({
          runId: 'daemon_run1',
          language: 'cpp',
          code: '#include <bits/stdc++.h>\nusing namespace std;\nint main(){ int x; cin >> x; cout << (x % 2 == 1 ? "Yes\\n" : "No\\n"); }',
          tests: [
            { id: 't1', input: '1\n', expected: 'Yes\n' },
            { id: 't2', input: '2\n', expected: 'No\n' },
          ],
          timeLimitMs: 1000,
          memoryLimitMb: 256,
        }),
      });
      assert.equal(res.status, 200);
      const text = await res.text();
      const events = text.trim().split('\n').map((l) => JSON.parse(l));
      const done = events.at(-1);
      assert.equal(done.type, 'run_complete');
      assert.equal(done.overallVerdict, 'AC');
      assert.equal(done.passedCount, 2);
    });

    await test('Daemon /complete returns real clangd C++23 STL completions (warm)', async () => {
      const code = '#include <bits/stdc++.h>\nusing namespace std;\nint main() {\n  vector<int> v;\n  v.\n}\n';
      const r1 = await fetch(`${baseUrl}/complete`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CFSE-Token': testToken,
          Origin: testOrigin,
        },
        body: JSON.stringify({ code, line: 4, character: 4, language: 'cpp', cppStd: 'c++23' }),
      });
      assert.equal(r1.status, 200);
      const d1 = await r1.json();
      assert.equal(d1.ok, true);
      assert.equal(d1.available, true);
      assert.ok(d1.items.some((i) => i.matchText === 'clear' || i.matchText === 'begin' || i.matchText === 'push_back'), 'Expected STL vector methods');

      const tWarm = Date.now();
      const r2 = await fetch(`${baseUrl}/complete`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CFSE-Token': testToken,
          Origin: testOrigin,
        },
        body: JSON.stringify({ code: code.replace('v.', 'v.pu'), line: 4, character: 6, language: 'cpp', cppStd: 'c++23' }),
      });
      const d2 = await r2.json();
      const warmMs = Date.now() - tWarm;
      console.log(`      warm clangd completion took ${warmMs}ms (${d2.items.map((i) => i.label).slice(0, 5).join(', ')})`);
      assert.ok(d2.items.some((i) => i.matchText === 'push_back'));
      assert.equal(d2.items.filter((i) => i.matchText === 'push_back').length, 1, 'Expected deduplicated push_back');
      assert.ok(d2.items.every((i) => !i.matchText.startsWith('_')), 'No internal underscore symbols');
    });

    await test('Daemon /lint reports red errors and dotted unused variables', async () => {
      const errCode = '#include <bits/stdc++.h>\nusing namespace std;\nint main() {\n  int x = badVar;\n}\n';
      const rErr = await fetch(`${baseUrl}/lint`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CFSE-Token': testToken, Origin: testOrigin },
        body: JSON.stringify({ code: errCode, language: 'cpp', cppStd: 'c++23' }),
      });
      assert.equal(rErr.status, 200);
      const dErr = await rErr.json();
      assert.equal(dErr.ok, true);
      assert.ok(dErr.diagnostics.some((d) => d.severity === 'error' && d.line === 4), 'Expected undeclared error on line 4');

      const unusedCode = '#include <bits/stdc++.h>\nusing namespace std;\nint main() {\n  int myUnused = 5;\n}\n';
      const rUn = await fetch(`${baseUrl}/lint`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CFSE-Token': testToken, Origin: testOrigin },
        body: JSON.stringify({ code: unusedCode, language: 'cpp', cppStd: 'c++23' }),
      });
      const dUn = await rUn.json();
      assert.equal(dUn.ok, true);
      const u = dUn.diagnostics.find((d) => d.severity === 'unused' && d.line === 4);
      assert.ok(u, 'Expected unused variable diagnostic on line 4');
      assert.equal(u.col, 7);
      assert.equal(u.endCol, 15);
    });

    await test('Daemon /lint recovers after macOS empties its temporary folder', async () => {
      const lint = async () => {
        const res = await fetch(`${baseUrl}/lint`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-CFSE-Token': testToken, Origin: testOrigin },
          body: JSON.stringify({ language: 'cpp', cppStd: 'c++23', code: '#include <bits/stdc++.h>\nint main() { std::cout << 1; }\n' }),
        });
        return (await res.json()).diagnostics.map((d) => d.message);
      };
      assert.deepEqual(await lint(), []);
      for (const name of fs.readdirSync(clangdService.dir)) fs.rmSync(path.join(clangdService.dir, name));
      assert.deepEqual(await lint(), []);
    });

    await test('Daemon custom header save/list/include/delete works for debug.h pattern', async () => {
      const hdrName = '__cfse_test_dbg.h';
      const saveRes = await fetch(`${baseUrl}/headers/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CFSE-Token': testToken, Origin: testOrigin },
        body: JSON.stringify({ name: hdrName, content: '#define debug(x) cerr << "[hdr] " << (x) << "\\n"\n' }),
      });
      assert.equal(saveRes.status, 200);
      try {
        const listRes = await fetch(`${baseUrl}/headers/list`, {
          headers: { 'X-CFSE-Token': testToken, Origin: testOrigin },
        });
        const listed = await listRes.json();
        assert.ok(listed.headers.some((h) => h.name === hdrName));

        const code = `#include <bits/stdc++.h>
using namespace std;
#ifdef ONLINE_JUDGE
#define debug(...) 42
#else
#include "${hdrName}"
#endif
int main() { int v = 99; debug(v); cout << v << "\\n"; }`;

        const runRes = await fetch(`${baseUrl}/run`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-CFSE-Token': testToken, Origin: testOrigin },
          body: JSON.stringify({
            runId: 'hdr_run',
            language: 'cpp',
            code,
            tests: [{ id: 't1', input: '', expected: '99\n' }],
            timeLimitMs: 1000,
            memoryLimitMb: 256,
          }),
        });
        const events = (await runRes.text()).trim().split('\n').map((l) => JSON.parse(l));
        assert.equal(events.at(-1).overallVerdict, 'AC');
        const tr = events.find((e) => e.type === 'test_result');
        assert.equal(tr.stderr.trim(), '[hdr] 99');
      } finally {
        await fetch(`${baseUrl}/headers/delete`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-CFSE-Token': testToken, Origin: testOrigin },
          body: JSON.stringify({ name: hdrName }),
        });
      }
    });
  } finally {
    clangdService.shutdown();
    await new Promise((resolve) => server.close(resolve));
  }

  console.log(`\nAll ${passed} tests passed!`);
  assert.equal(fs.existsSync(HOST_JS), true);
}

main().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
