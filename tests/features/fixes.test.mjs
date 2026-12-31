import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { run, usesGccHeaders } from './helpers.mjs';
import { html, redraw } from '../../extension/src/ui/dom.js';
import { Submission, isShortened } from '../../extension/src/ui/submission.js';

const { compileFlags, fullOutput, detectToolchains } = await import('../../native-host/runner.js');
const DEEP = '#include <cstdio>\n__attribute__((noinline)) long f(int n){ volatile char pad[64]; pad[0]=1; return n ? f(n-1)+pad[0] : 0; }\nint main(){ int n; scanf("%d",&n); printf("%ld\\n", f(n)); }\n';

for (const { path: compiler } of detectToolchains().cpp.options.filter(usesGccHeaders)) {
  test(`deep recursion has room to run (${compiler})`, async () => {
    const events = await run({ code: DEEP, tests: [{ id: 'a', input: '1000000\n', expected: '1000000\n' }], timeLimitMs: 5000, settings: { cppCompiler: compiler } });
    assert.equal(events.at(-1).overallVerdict, 'AC', JSON.stringify(events.at(-2)));
  });
}

test('own compiler flags are added to the usual ones and win over them', async () => {
  const flags = compileFlags({ language: 'cpp', settings: { compileFlags: '-O3 -DX=7', cppStd: 'c++20' } });
  for (const flag of ['-std=c++20', '-DLOCAL', '-Wall']) assert.ok(flags.includes(flag), flag);
  assert.ok(flags.indexOf('-O3') > flags.indexOf('-O2'));
  const code = '#include <cstdio>\nint main(){\n#ifdef LOCAL\nprintf("%d %d\\n", X, (int)(__cplusplus >= 202002L));\n#endif\n}\n';
  const events = await run({ code, tests: [{ id: 'a', input: '', expected: '7 1\n' }], settings: { compileFlags: '-O3 -DX=7', cppStd: 'c++20' } });
  assert.equal(events.at(-1).overallVerdict, 'AC');
});

test('a long output is kept whole for "Use as expected"', async () => {
  const events = await run({ code: '#include <cstdio>\nint main(){ for (int i = 0; i < 50000; i++) printf("%d\\n", i); }\n', tests: [{ id: 'long', input: '', expected: '' }] });
  const result = events.find((e) => e.type === 'test_result');
  assert.equal(result.actualTruncated, true);
  const { ok, output } = fullOutput('long');
  assert.equal(ok, true);
  // Programs on Windows end lines in their own way.
  assert.equal(output.replaceAll('\r\n', '\n'), Array.from({ length: 50000 }, (_, i) => `${i}\n`).join(''));
  assert.equal(fullOutput('other').ok, false);
});

test('tests that Codeforces cut off are recognised', () => {
  assert.equal(isShortened('100\n1 2 3...\n'), true);
  assert.equal(isShortened('100\n1 2 3\n'), false);
  assert.equal(isShortened(undefined), false);
});

test('time is processor time: the first start of a program and waiting do not count, work does', async () => {
  const tests = [{ id: 'a', input: '0\n', expected: '' }, { id: 'b', input: '1\n', expected: '' }];
  const code = '#include <cstdio>\n#include <ctime>\nint main(){ int busy; scanf("%d",&busy); while (busy && clock() < CLOCKS_PER_SEC * 0.6); }\n';
  const events = await run({ code, tests, timeLimitMs: 300 });
  const [quick, slow] = events.filter((e) => e.type === 'test_result');
  assert.equal(quick.verdict, 'RAN');
  assert.ok(quick.elapsedMs < 100, `${quick.elapsedMs} ms`);
  assert.equal(slow.verdict, 'TLE');
});

test('an endless loop is stopped soon after its limit, and a crash is a crash even when the system is slow to report it', async () => {
  const started = Date.now();
  const loop = await run({ code: 'int main(){ volatile long x = 0; for (;;) x++; }', tests: [{ id: 'a', input: '', expected: '1\n' }], timeLimitMs: 1000 });
  assert.equal(loop.at(-1).overallVerdict, 'TLE');
  assert.ok(Date.now() - started < 8000, `${Date.now() - started} ms`);
  const crash = await run({ code: '#include <cstdio>\nint main(){ int *p = nullptr; int n; scanf("%d", &n); printf("%d", p[n]); }', tests: [{ id: 'a', input: '0\n', expected: '1\n' }], timeLimitMs: 200 });
  assert.equal(crash.at(-1).overallVerdict, 'RE', JSON.stringify(crash.at(-2)));
});

test('switches that are off say so, everything else leaves false out', () => {
  assert.equal(String(html`<button aria-pressed="${false}" aria-label="${false}" ${false}>${false}</button>`), '<button aria-pressed="false" aria-label="" ></button>');
  assert.equal(String(html`<a aria-current="${true}" aria-selected="${1 > 2}">`), '<a aria-current="true" aria-selected="false">');
});

test('buttons that did not change stay in place, so a click on them is not lost', () => {
  let draws = 0;
  const el = { set innerHTML(text) { draws += 1; } };
  assert.equal(redraw(el, html`<b>${1}</b>`), true);
  assert.equal(redraw(el, html`<b>${1}</b>`), false);
  assert.equal(draws, 1);
  assert.equal(redraw(el, html`<b>${2}</b>`), true);
  assert.equal(draws, 2);
});

test('the verdict comes into view, but never away from a test being edited', () => {
  globalThis.matchMedia = () => ({ matches: true });
  const scrolls = [];
  const slot = { closest: () => ({ scrollTo: (to) => scrolls.push(to.top) }), addEventListener() {} };
  const panel = { root: { activeElement: null } };
  const submission = new Submission(panel, slot, { addEventListener() {} });
  submission.reveal();
  assert.deepEqual(scrolls, [0]);
  panel.root.activeElement = { closest: () => ({}) };
  submission.reveal();
  assert.deepEqual(scrolls, [0]);
});

test('scripts of a page cannot reach the panel, and the extension asks for no more than it needs', () => {
  const source = (file) => fs.readFileSync(new URL(`../../extension/${file}`, import.meta.url), 'utf8');
  // With an open root, any script on a problem page could put a program into the editor and press Run.
  assert.match(source('src/ui/panel.js'), /attachShadow\(\{ mode: 'closed' \}\)/);
  const manifest = JSON.parse(source('manifest.json'));
  assert.deepEqual(manifest.permissions.toSorted(), ['alarms', 'notifications', 'offscreen', 'scripting', 'storage', 'unlimitedStorage']);
  assert.equal(manifest.web_accessible_resources, undefined, 'local-token.json stays private');
  assert.equal(manifest.externally_connectable, undefined);
});

test('a new user sees a light page with a dark editor in GitHub Dark', async () => {
  const { DEFAULT_SETTINGS } = await import('../../extension/src/state/defaults.js');
  const { lookOf, themeFor } = await import('../../extension/src/ui/theme.js');
  assert.equal(lookOf(DEFAULT_SETTINGS).label, 'Light page, dark editor');
  assert.equal(themeFor(DEFAULT_SETTINGS).name, 'GitHub Dark');
  assert.equal(themeFor({ ...DEFAULT_SETTINGS, darkTheme: 'gone' }).name, 'GitHub Dark');
});
