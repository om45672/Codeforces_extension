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
  for (const name of ['buggy', 'fixed', 'crash', 'skips', 'brute', 'generator', 'guess']) assert.equal(recordings.codes[name], read('content', `${name}.cpp`), `${name}.cpp changed: run site/demo/record.mjs`);
  const page = read('index.html');
  const samples = [...page.slice(page.indexOf('id="problem-C"'), page.indexOf('id="problem-E"')).matchAll(/<pre>([^<]*)<\/pre>/g)].map((m) => m[1]);
  assert.deepEqual(samples, recordings.tests.slice(0, 2).flatMap((t) => [t.input, t.expected]), 'the samples changed: run site/demo/record.mjs');
  const limit = /time limit per test<\/div>(\d+) second/.exec(page.slice(page.indexOf('id="problem-C"')));
  assert.equal(Number(limit[1]) * 1000, recordings.timeLimitMs, 'the time limit is not the one of the recordings');
});

test('demo: the recordings tell the story of the scenes', () => {
  assert.deepEqual(verdicts('buggy'), ['AC', 'WA']);
  assert.deepEqual(verdicts('fixed'), ['AC', 'AC']);
  assert.deepEqual(verdicts('crash'), ['RE', 'RE']);
  assert.match(recordings.runs['crash:debug'].results[0].reason, /outside the vector.*\(line 9\)/);
  assert.equal(recordings.judge.codes.skips.verdict, 'WA');
  assert.ok(recordings.judge.codes.skips.test > 2, 'it passes the samples and fails later');
  assert.equal(recordings.judge.codes.fixed.verdict, 'AC');
  const events = recordings.stress.buggy.map(([, e]) => e);
  assert.deepEqual([...new Set(events.map((e) => e.type))].sort(), ['stress_compiled', 'stress_found', 'stress_progress', 'stress_start']);
  const last = events.at(-1);
  assert.equal(last.searching, false);
  assert.ok(recordings.tests.some((t) => t.input === last.input && t.expected === last.expected), 'the found input can be added to the tests');
  for (const run of Object.values(recordings.runs)) assert.equal(run.results.length, recordings.tests.length);
});

test('demo: the guessing program finds every number', () => {
  for (let number = 1; number <= 100; number += 1) {
    const said = [];
    for (;;) {
      const [text, waits] = recordings.console.guess[said.join(' ')];
      if (!waits) {
        assert.equal(text, `! ${number}\n`);
        break;
      }
      const asked = Number(text.slice(2));
      said.push(asked < number ? 'higher' : asked > number ? 'lower' : 'yes');
    }
    assert.ok(said.length <= 7);
  }
});

test('demo: it answers every message of the panel', () => {
  const sources = fs.readdirSync(path.join(ROOT, 'extension', 'src'), { recursive: true })
    .filter((f) => f.endsWith('.js') && !f.startsWith('ocd')) // the demo is no page of the OCD site
    .map((f) => fs.readFileSync(path.join(ROOT, 'extension', 'src', f), 'utf8')).join('\n');
  const sent = new Set([...sources.matchAll(/type: (?:stream \? )?'(cfse:[\w-]+)'(?: : '(cfse:[\w-]+)')?/g)].flatMap((m) => [m[1], m[2]]).filter(Boolean));
  const app = read('src', 'app.js');
  const missing = [...sent].filter((type) => !app.includes(`'${type}'`));
  assert.ok(sent.size > 10);
  assert.deepEqual(missing, []);
});

test('demo: the arrow knows what comes next, whoever does it', async () => {
  globalThis.RECORDINGS = recordings; // the build puts them in
  globalThis.addEventListener ||= () => {};
  const { Steps } = await import('../../site/demo/src/steps.js');
  const { buggy, fixed } = recordings.codes;
  let code = buggy;
  let dialog = null;
  const tests = { runId: '', tests: [{ id: 1 }, { id: 2 }], results: new Map() };
  const submission = {};
  const panel = { hostReady: true, isOpen: true, tests, submission, settings: { language: 'cpp' }, editor: { getValue: () => code }, root: { querySelector: () => dialog } };
  const app = { panel, index: 'C' };
  let playing = false;
  const steps = new Steps(app, () => playing);
  const run = (...said) => {
    tests.results.clear();
    tests.runId = 'r';
    assert.equal(steps.read(), 'busy');
    tests.runId = '';
    said.forEach((verdict, i) => tests.results.set(i + 1, { verdict }));
    return steps.read();
  };

  assert.equal(steps.read(), 'run');
  assert.equal(run('AC', 'WA'), 'fix');
  code = buggy.replace('int best = 0;', 'int best = a[;');
  assert.equal(steps.read(), 'typing');
  code = fixed;
  assert.equal(steps.read(), 'again', 'the old results are not those of the fixed code');
  assert.equal(run('AC', 'AC'), 'submit');
  submission.state = { running: true };
  assert.equal(steps.read(), 'busy');
  Object.assign(submission, { job: { code }, state: { running: false, title: 'Accepted' } });
  assert.equal(steps.read(), 'done');

  code = `${fixed}// mine`;
  assert.equal(steps.read(), 'typing');
  assert.equal(run(), 'lost', 'there is no recording of it');
  code = buggy;
  assert.equal(steps.read(), 'run');
  dialog = {};
  assert.equal(steps.read(), 'busy');
  dialog = null;
  playing = true;
  assert.equal(steps.read(), 'busy');
  playing = false;
  app.index = 'D';
  assert.equal(steps.read(), 'busy', 'it is about problem C only');
});
