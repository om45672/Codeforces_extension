import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import './helpers.mjs';
import { clangdService } from '../../native-host/lsp.js';

const skip = !clangdService.isAvailable() && 'clangd is not installed here';
after(() => clangdService.shutdown());

const program = (line) => `#include <bits/stdc++.h>\nusing namespace std;\nint main() {\n    int n = 1;\n    ${line}\n    return n;\n}\n`;
const complete = (line) => clangdService.complete({ code: program(line), line: 4, character: 4 + line.length });
const errorsIn = ({ diagnostics }) => diagnostics.filter((d) => d.severity === 'error').length;

test('the very first suggestions know the standard library', { skip }, async () => {
  const { items } = await clangdService.complete({ code: program('vector<int> v; v.'), line: 4, character: 21 });
  // The list is short and in alphabetical order, so it ends before push_back.
  for (const name of ['begin', 'clear']) assert.ok(items.some((item) => item.matchText === name), JSON.stringify(items));
});

test('a corrected mistake is gone with the next check, also when suggestions were asked for the same text', { skip }, async () => {
  assert.equal(errorsIn(await clangdService.lint({ code: program('n++;') })), 0);
  for (const [wrong, right] of [['nn++;', 'n++;'], ['n++', 'n += 2;']]) {
    await complete(wrong);
    assert.equal(errorsIn(await clangdService.lint({ code: program(wrong) })), 1, wrong);
    await complete(right);
    const begun = performance.now();
    const answer = await clangdService.lint({ code: program(right) });
    assert.equal(answer.ok, true);
    assert.equal(errorsIn(answer), 0, right);
    // It used to wait out a limit of 3.2 seconds here, as clangd says nothing about a text it knows.
    assert.ok(performance.now() - begun < 2500, `took ${Math.round(performance.now() - begun)} ms`);
  }
});

test('the same text can be checked again', { skip }, async () => {
  const code = program('nn++;');
  for (let i = 0; i < 3; i += 1) assert.equal(errorsIn(await clangdService.lint({ code })), 1);
});

test('a check never gets the answer for another text', { skip }, async () => {
  const [first, second, third] = await Promise.all(['nn++;', 'n++;', 'nn--;'].map((line) => clangdService.lint({ code: program(line) })));
  for (const answer of [first, second]) assert.ok(answer.outdated ? !answer.ok : answer.ok);
  if (first.ok) assert.equal(errorsIn(first), 1);
  if (second.ok) assert.equal(errorsIn(second), 0);
  assert.equal(third.ok, true);
  assert.equal(errorsIn(third), 1);
});

test('while typing, only the last request for suggestions matters', { skip }, async () => {
  const answers = await Promise.all(['n', 'n +', 'n + ma'].map(complete));
  const { ok, items } = answers.at(-1);
  // clangd adds loose matches after the good ones
  assert.ok(ok && /^ma/i.test(items[0]?.matchText), JSON.stringify(items));
});

test('going back to an earlier text, as with undo, is answered too', { skip }, async () => {
  for (let i = 0; i < 10; i += 1) {
    const begun = performance.now();
    assert.equal(errorsIn(await clangdService.lint({ code: program('nn--;') })), 1);
    assert.ok(performance.now() - begun < 2500, `took ${Math.round(performance.now() - begun)} ms`);
    await Promise.all(['n', 'n +', 'n + ma'].map(complete));
  }
});

test('whoever waits is told when clangd is stopped', { skip }, async () => {
  const waiting = clangdService.lint({ code: `#include <regex>\n${program('nn++;')}` });
  await new Promise((resolve) => { setTimeout(resolve, 30); });
  clangdService.shutdown();
  const answer = await waiting;
  assert.equal(answer.ok, false);
});

test('no clangd is left behind when it is stopped', { skip }, async () => {
  for (const wait of [0, 40, 400]) {
    clangdService.lint({ code: program('nn++;') });
    await new Promise((resolve) => { setTimeout(resolve, wait); });
    while (!clangdService.proc) await new Promise((resolve) => { setTimeout(resolve, 5); });
    const { proc } = clangdService;
    clangdService.shutdown();
    if (proc.exitCode === null && proc.signalCode === null) await new Promise((resolve) => { proc.once('exit', resolve); });
    assert.notEqual(proc.exitCode ?? proc.signalCode, null);
  }
});
