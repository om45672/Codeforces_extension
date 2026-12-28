#!/usr/bin/env node
/**
 * Records what the real local runner says about the programs of this demo, into recordings/runner.json.
 * It calls the functions of native-host directly, in a process with a home folder of its own: no server, no port,
 * and nothing of an installed runner is read or changed. Takes a few minutes. Needs macOS, g++ and clangd.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEMO = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(DEMO, '..', '..');

if (!process.env.CFSE_DEMO_HOME) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cfse-demo-')));
  fs.mkdirSync(path.join(home, 'tmp'));
  const env = { ...process.env, CFSE_DEMO_HOME: home, HOME: home, ZDOTDIR: home, TMPDIR: path.join(home, 'tmp'), CFSE_DATA_DIR: path.join(home, '.cf-side-editor') };
  const { status } = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], { env, stdio: 'inherit' });
  fs.rmSync(home, { recursive: true, force: true });
  process.exit(status ?? 1);
}

const HOME = process.env.CFSE_DEMO_HOME;
const { compileProgram, createController, detectToolchains, executeRun } = await import(path.join(ROOT, 'native-host/runner.js'));
const { runConsole, sendInput } = await import(path.join(ROOT, 'native-host/console.js'));
const { runStress } = await import(path.join(ROOT, 'native-host/routes/stress.js'));
const { clangdService } = await import(path.join(ROOT, 'native-host/lsp.js'));
const { splitTest } = await import(path.join(ROOT, 'extension/src/features/split.js'));
const { DEFAULT_TEMPLATES, expandTemplatePlaceholders } = await import(path.join(ROOT, 'extension/src/state/defaults.js'));

const read = (name) => fs.readFileSync(path.join(DEMO, 'content', name), 'utf8');
const SOLUTIONS = ['buggy', 'fixed', 'crash', 'overflow', 'brute'];
const codes = Object.fromEntries([...SOLUTIONS, 'generator', 'lift'].map((name) => [name, read(`${name}.cpp`)]));
codes.template = expandTemplatePlaceholders(DEFAULT_TEMPLATES[0].code, {}).code;

/** Events with the milliseconds since the start in front. */
function recorder() {
  const startedAt = performance.now();
  const events = [];
  return { events, emit: ({ runId, ...event }) => events.push([Math.round(performance.now() - startedAt), event]) };
}

async function record(handle, request) {
  const { events, emit } = recorder();
  await handle({ runId: 'demo', settings: {}, ...request }, emit, createController());
  return events;
}

// ---- The tests: the samples as they are in the page, their single cases, and a few small ones of the judge ----

const page = fs.readFileSync(path.join(DEMO, 'index.html'), 'utf8');
const statement = page.slice(page.indexOf('id="problem-C"'), page.indexOf('id="problem-E"'));
const texts = [...statement.matchAll(/<pre>([\s\S]*?)<\/pre>/g)].map(([, pre]) => ({
  text: [...pre.matchAll(/<div class="test-example-line[^>]*>([^<]*)<\/div>/g)].map((m) => `${m[1]}\n`).join('') || `${pre.trim()}\n`,
  marks: [...pre.matchAll(/test-example-line-(\d+)/g)].map((m) => Number(m[1])),
}));
const samples = [];
for (let i = 0; i + 1 < texts.length; i += 2) samples.push({ input: texts[i].text, expected: texts[i + 1].text, marks: texts[i].marks });
const cases = samples.flatMap((sample) => splitTest(sample, { marks: sample.marks }).cases.map(({ input, expected }) => ({ input, expected })));

let seed = 20;
const random = (low, high) => { seed = (seed * 48271) % 2147483647; return low + (seed % (high - low + 1)); };
const numbers = (n, low, high) => Array.from({ length: n }, () => random(low, high)).join(' ');
const small = [
  '4\n5 3\n2 -7 4 4 -1\n2 2\n-6 9\n4 1\n-2 -8 -3 -5\n6 4\n1 1 -9 3 3 2\n',
  `5\n${Array.from({ length: 5 }, () => { const n = random(3, 8); return `${n} ${random(1, n)}\n${numbers(n, -9, 9)}\n`; }).join('')}`,
].map((input) => ({ input }));
const big = [
  `200\n${Array.from({ length: 200 }, () => `1000 ${random(1, 1000)}\n${numbers(1000, -1e6, 1e6)}\n`).join('')}`,
  `1\n200000 3\n${numbers(200000, -1e9, 1e9)}\n`,
  `1\n200000 100000\n${numbers(200000, -1e9, -1)}\n`,
].map((input) => ({ input }));

const withIds = (tests) => tests.map(({ input, expected = '' }, i) => ({ id: String(i), input, expected }));
const results = (events) => events.filter(([, e]) => e.type === 'test_result').map(([, e]) => e);
// The expected answers of the judge's tests come from the fixed solution, checked against the brute force below.
for (const list of [small, big]) results(await record(executeRun, { code: codes.fixed, tests: withIds(list) })).forEach((r, i) => { list[i].full = r.actual; });
for (const test of small) test.expected = test.full;
const answers = async (code, input) => {
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR, 'answer-'));
  const { plan } = await compileProgram({ language: 'cpp', code, dir, controller: createController() });
  return execFileSync(plan.cmd, { input, maxBuffer: 1 << 28 }).toString();
};
for (const test of [...small, ...big]) {
  const [fixed, brute] = [await answers(codes.fixed, test.input), await answers(codes.brute, test.input)];
  if (fixed !== brute) throw new Error('The fixed solution and the brute force disagree');
  test.expected = fixed;
}

// ---- Stress tests, first because the input they find is a test as well ----

const stress = {};
for (const name of ['buggy', 'crash', 'fixed']) {
  stress[name] = await record(runStress, { ...Object.fromEntries([['solution', name], ['brute', 'brute'], ['generator', 'generator']].map(([part, code]) => [part, { language: 'cpp', code: codes[code] }])), runs: 500, seconds: 60 });
  console.log(`stress ${name}: ${stress[name].at(-1)[1].type}`);
}
const found = Object.values(stress).flat().filter(([, e]) => e.type === 'stress_found' && !e.searching).map(([, { input, expected }]) => ({ input, expected }));

const tests = [];
for (const { input, expected } of [...samples, ...cases, ...found, ...small]) if (!tests.some((t) => t.input === input)) tests.push({ input, expected });

// ---- Runs, and how the judge's tests go ----

const TIME_LIMIT_MS = 2000;
const runs = {};
const judged = {};
const judgeTests = [...samples, ...small, ...big];
/** Judges show the start of a long test, with three dots. */
const cut = (text) => (text.length > 250 ? `${text.slice(0, 250)}...` : text);
for (const name of [...SOLUTIONS, 'template']) {
  for (const debugMode of [false, true]) {
    const events = await record(executeRun, { code: codes[name], tests: withIds(tests), timeLimitMs: TIME_LIMIT_MS, settings: { debugMode } });
    runs[`${name}${debugMode ? ':debug' : ''}`] = { compile: events.filter(([, e]) => e.type.startsWith('compile')), results: results(events) };
    console.log(`${name}${debugMode ? ', debug mode' : ''}: ${results(events).map((r) => r.verdict).join(' ')}`);
  }
  const all = results(await record(executeRun, { code: codes[name], tests: withIds(judgeTests), timeLimitMs: TIME_LIMIT_MS }));
  const failed = all.findIndex((r) => r.verdict !== 'AC');
  const counted = failed === -1 ? all : all.slice(0, failed + 1);
  judged[name] = {
    verdict: failed === -1 ? 'AC' : all[failed].verdict,
    test: failed + 1,
    timeMs: Math.max(...counted.map((r) => r.elapsedMs)),
    memoryBytes: Math.max(...counted.map((r) => r.memoryBytes || 0)),
    tests: counted.map((r) => ({ verdict: r.verdict, output: cut(r.actual), reason: r.reason })),
  };
  console.log(`  judge: ${judged[name].verdict} ${judged[name].test}`);
}

// ---- The console: every conversation that can be had with the lift ----

const compiled = await record((request, emit, controller) => {
  setTimeout(() => sendInput({ runId: 'demo', end: true }), 4000);
  return executeRun(request, emit, controller);
}, { code: codes.lift, tests: [], console: true });
const { plan } = await compileProgram({ language: 'cpp', code: codes.lift, dir: path.join(process.env.TMPDIR, 'lift'), controller: createController() });

/** What the lift prints after each of these answers, and how it ends if it does. After the last answer the input is closed. */
async function talk(answers) {
  const replies = [''];
  let end = null;
  let wake = () => {};
  const events = [];
  const done = runConsole(plan, { runId: 'demo', controller: createController(), emit: (e) => {
    events.push(e);
    if (e.type === 'console_output') replies[replies.length - 1] += e.parts.map((p) => p.text).join('');
    if (e.type === 'console_end') end = { verdict: e.verdict, reason: e.reason, diagnostics: e.diagnostics, elapsedMs: e.elapsedMs, memoryBytes: e.memoryBytes };
    wake();
  } });
  const settled = async () => { while (!end && !replies.at(-1).endsWith('\n')) await new Promise((r) => { wake = r; }); };
  await settled();
  for (const answer of answers) {
    replies.push('');
    sendInput({ runId: 'demo', text: `${answer}\n` });
    await settled();
  }
  const open = !end;
  if (open) sendInput({ runId: 'demo', end: true });
  await done;
  return { said: replies.at(-1), open, end };
}

const lift = {};
let paths = [[]];
while (paths.length) {
  const next = [];
  for (const answers of paths) {
    const { said, open, end } = await talk(answers);
    lift[answers.join(' ')] = [said, open ? 1 : 0, end.elapsedMs, end.memoryBytes, end.verdict];
    if (open) for (const answer of ['up', 'down', 'here']) next.push([...answers, answer]);
  }
  paths = next;
}
console.log(`lift: ${Object.keys(lift).length} conversations`);

// ---- Clangd ----

const lint = {};
for (const name of [...SOLUTIONS, 'lift', 'template']) {
  const answer = await clangdService.lint({ code: codes[name], language: 'cpp', cppStd: 'c++23' });
  if (!answer.ok) throw new Error(`clangd: ${JSON.stringify(answer)}`);
  lint[name] = answer.diagnostics;
  console.log(`lint ${name}: ${answer.diagnostics.length}`);
}
clangdService.shutdown();

const { cpp, c, python, java, ...tools } = detectToolchains(false);
const toolchains = { cpp: { ...cpp, options: cpp.options.filter((o) => o.path === cpp.default) }, c: { ...c, options: c.options.filter((o) => o.path === c.default) }, python: { available: false, default: null, options: [] }, java: { available: false }, ...tools };
const out = {
  note: 'Generated by site/demo/record.mjs from the real local runner. Do not edit: these are its answers.',
  recordedAt: new Date().toISOString().slice(0, 10),
  toolchains, timeLimitMs: TIME_LIMIT_MS, tests, runs, stress,
  judge: { tests: judgeTests.map(({ input, expected }) => ({ input: cut(input), answer: cut(expected) })), codes: judged },
  console: { compile: compiled.filter(([, e]) => e.type.startsWith('compile')), lift },
  lint, codes,
};
const text = JSON.stringify(out, null, 1).replaceAll(`${HOME}/`, '~/').replaceAll(HOME, '~');
const leak = text.match(/\/(?:Users|private|var\/folders)\/[^"\\\s]*/);
if (leak) throw new Error(`A path of this Mac would be published: ${leak[0]}`);
fs.mkdirSync(path.join(DEMO, 'recordings'), { recursive: true });
fs.writeFileSync(path.join(DEMO, 'recordings', 'runner.json'), `${text}\n`);
console.log(`recordings/runner.json: ${(text.length / 1024).toFixed(0)} KB`);
process.exit(0);
