import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DEMO = path.join(ROOT, 'site', 'demo');
const read = (...parts) => fs.readFileSync(path.join(DEMO, ...parts), 'utf8');
const recordings = JSON.parse(read('recordings', 'runner.json'));
const verdicts = (run) => recordings.runs[run].results.slice(0, 2).map((r) => r.verdict);

test('demo: it builds, and publishes nothing private', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfse-demo-test-'));
  try {
    const out = path.join(dir, 'demo.js');
    execFileSync(process.execPath, [path.join(ROOT, 'site', 'build-demo.mjs'), '--out', out], { stdio: 'pipe' });
    const built = fs.readFileSync(out, 'utf8');
    assert.doesNotMatch(built + read('recordings', 'runner.json'), /\/Users\/|\/private\/|\/var\/folders\//);
    const token = path.join(ROOT, 'extension', 'local-token.json');
    const secrets = fs.existsSync(token) ? Object.values(JSON.parse(fs.readFileSync(token, 'utf8'))).filter((v) => typeof v === 'string' && v.length > 15) : [];
    assert.ok(!secrets.some((secret) => built.includes(secret)), 'the token is in the demo');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('demo: the recordings belong to the programs and samples it shows', () => {
  for (const name of ['buggy', 'fixed', 'crash', 'overflow', 'brute', 'generator', 'lift']) assert.equal(recordings.codes[name], read('content', `${name}.cpp`), `${name}.cpp changed: run site/demo/record.mjs`);
  const lines = [...read('index.html').matchAll(/<div class="test-example-line[^>]*>([^<]*)<\/div>/g)].map((m) => m[1]);
  assert.deepEqual(lines, recordings.tests.slice(0, 2).flatMap((t) => t.input.trimEnd().split('\n')), 'the samples changed: run site/demo/record.mjs');
});

test('demo: the recordings tell the story of the scenes', () => {
  assert.deepEqual(verdicts('buggy'), ['AC', 'WA']);
  assert.deepEqual(verdicts('fixed'), ['AC', 'AC']);
  assert.deepEqual(verdicts('crash'), ['RE', 'RE']);
  assert.match(recordings.runs['crash:debug'].results[0].reason, /outside the vector.*\(line 20\)/);
  assert.equal(recordings.judge.codes.fixed.verdict, 'AC');
  const events = recordings.stress.buggy.map(([, e]) => e);
  assert.deepEqual([...new Set(events.map((e) => e.type))].sort(), ['stress_compiled', 'stress_found', 'stress_progress', 'stress_start']);
  const last = events.at(-1);
  assert.equal(last.searching, false);
  assert.ok(recordings.tests.some((t) => t.input === last.input && t.expected === last.expected), 'the found input can be added to the tests');
  for (const run of Object.values(recordings.runs)) assert.equal(run.results.length, recordings.tests.length);
});

test('demo: the lift finds every floor', () => {
  for (let floor = 1; floor <= 100; floor += 1) {
    const said = [];
    for (;;) {
      const [text, waits] = recordings.console.lift[said.join(' ')];
      if (!waits) {
        assert.equal(text, `! ${floor}\n`);
        break;
      }
      const asked = Number(text.slice(2));
      said.push(asked < floor ? 'up' : asked > floor ? 'down' : 'here');
    }
    assert.ok(said.length <= 7);
  }
});

test('demo: it answers every message of the panel', () => {
  const sources = fs.readdirSync(path.join(ROOT, 'extension', 'src'), { recursive: true }).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(path.join(ROOT, 'extension', 'src', f), 'utf8')).join('\n');
  const sent = new Set([...sources.matchAll(/type: (?:stream \? )?'(cfse:[\w-]+)'(?: : '(cfse:[\w-]+)')?/g)].flatMap((m) => [m[1], m[2]]).filter(Boolean));
  const app = read('src', 'app.js');
  const missing = [...sent].filter((type) => !app.includes(`'${type}'`));
  assert.ok(sent.size > 10);
  assert.deepEqual(missing, []);
});
