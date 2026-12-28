import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { LEVEL_COLORS, UNSURE, clipDifficulty, closedBecause, gateOf, levelOf, readTagBoxes } from '../../extension/src/features/insight.js';
import { contrast, hexToRgb } from '../../extension/src/ui/readability.js';
import { THEMES } from '../../extension/src/ui/themes.js';

const tag = (textContent, title = '') => ({ textContent, getAttribute: () => title });

test('Low difficulties are clipped the way AtCoder Problems does', () => {
  assert.equal(clipDifficulty(534), 534);
  assert.equal(clipDifficulty(400), 400);
  assert.equal(clipDifficulty(-1147), 8);
  assert.equal(clipDifficulty(-305), 69);
});

test('Ratings get the name and colour of their level', () => {
  assert.deepEqual(levelOf('codeforces', 800), { name: 'newbie', color: 'grey' });
  assert.deepEqual(levelOf('codeforces', 1899), { name: 'expert', color: 'blue' });
  assert.equal(levelOf('codeforces', 1900).name, 'candidate master');
  assert.equal(levelOf('codeforces', 3500).color, 'red');
  assert.equal(levelOf('atcoder', 399).name, 'grey');
  assert.equal(levelOf('atcoder', 400).name, 'brown');
  assert.equal(levelOf('atcoder', 2800).name, 'red');
});

test('Every level colour is readable in every theme', () => {
  const mix = (a, b, share) => a.map((c, i) => c * share + b[i] * (1 - share));
  for (const { id, vars } of THEMES) {
    for (const [name, css] of Object.entries(LEVEL_COLORS)) {
      const [first, second] = [...css.matchAll(/var\(--([\w-]+)\)/g)].map((m) => hexToRgb(vars[m[1]]));
      const color = second ? mix(first, second, Number(/(\d+)%/.exec(css)[1]) / 100) : first;
      for (const surface of ['popover', 'card']) assert.ok(contrast(color, hexToRgb(vars[surface])) >= 4.5, `${id}: ${name} on ${surface}`);
    }
  }
});

test('Nothing is shown before and during a contest, real or virtual', () => {
  assert.match(closedBecause({ phase: 'before' }), /before/);
  assert.match(closedBecause({ phase: 'running', endsAt: Date.now() + 1000 }), /until the contest is over/);
  assert.match(closedBecause({ phase: 'running', virtual: true, endsAt: Date.now() + 1000 }), /virtual/);
  assert.equal(closedBecause({ phase: 'over' }), '');
  // "Show anyway" is for contests that cannot be read, not for those that are on.
  for (const contest of [{ phase: 'before' }, { phase: 'running' }, { phase: 'running', virtual: true }]) assert.notEqual(closedBecause(contest, true), '');
});

test('A passed end is not enough: system tests may still run', () => {
  assert.notEqual(closedBecause({ phase: 'running', endsAt: Date.now() - 1000 }), '');
  assert.notEqual(closedBecause({ phase: 'running', endsAt: null }), '');
  assert.notEqual(closedBecause({ phase: 'running', virtual: true, endsAt: Date.now() - 1000 }), '');
});

test('A contest that cannot be read counts as possibly running, until the user goes on', () => {
  for (const contest of [{ phase: 'unknown' }, {}, null, undefined]) {
    assert.equal(closedBecause(contest), UNSURE);
    assert.equal(closedBecause(contest, true), '');
  }
});

test('One "Show anyway" opens every section, and another try can find out more', async () => {
  // Without a document or a network, contest.js answers 'unknown', as it does when Codeforces does not answer.
  const panel = { site: { id: 'codeforces' }, problem: { kind: 'contest', contestId: '1' }, toasts: [], toast(t) { this.toasts.push(t); } };
  const gate = gateOf(panel);
  assert.equal(gateOf(panel), gate);
  let changes = 0;
  gate.onChange(() => { changes += 1; });
  assert.equal(await gate.check(), UNSURE);
  assert.equal(await gate.retry(), UNSURE);
  assert.match(String(gate.markup()), /Show anyway[\s\S]*Check again/);
  let went = 0;
  gate.tell(() => { went += 1; });
  assert.equal(panel.toasts[0].action.label, 'Show anyway');
  assert.equal(await gate.check(), UNSURE);
  await panel.toasts[0].action.run();
  assert.deepEqual([went, gate.closed, changes], [1, '', 2]);
  assert.equal(await gate.check(), '');
  assert.doesNotMatch(String(gateOf({ ...panel, site: { id: 'atcoder' } }).markup()), /Check again/);
});

test('Tag boxes are split into rating and tags', () => {
  assert.deepEqual(readTagBoxes([tag(' greedy\n'), tag('two   pointers'), tag('*1500', 'Difficulty')]), { rating: 1500, tags: ['greedy', 'two pointers'] });
  assert.deepEqual(readTagBoxes([tag('*special', 'Special')]), { rating: 0, tags: ['*special'] });
  assert.equal(readTagBoxes([]), null);
});

// ---- The background worker ----

function worker(answers, stored = {}) {
  const calls = [];
  const self = {};
  const context = vm.createContext({
    self, AbortSignal, Date, Map, URL, setTimeout,
    fetch: async (url, options) => { calls.push({ url, options }); const a = answers.shift(); if (a instanceof Error) throw a; return { ok: true, status: 200, json: async () => a, ...a?.response }; },
    chrome: { storage: { local: { get: async (key) => ({ [key]: stored[key] }), set: async (items) => { Object.assign(stored, items); } } } },
  });
  vm.runInContext(fs.readFileSync(new URL('../../extension/background/practice.js', import.meta.url), 'utf8'), context);
  return { calls, stored, ask: async (msg) => JSON.parse(JSON.stringify(await self.cfseHandlers['cfse:problem-rating'](msg))) };
}
const problems = { status: 'OK', result: { problems: [
  { contestId: 1999, index: 'C', name: 'Showering', rating: 800, tags: ['greedy'] },
  { contestId: 1500, index: 'A', name: 'Going Home', rating: 1800, tags: ['hashing', 'math'] },
  { contestId: 2000, index: 'A', name: 'New', tags: [] },
] } };

test('The worker downloads the list once for tabs that ask together, and keeps it', async () => {
  const w = worker([problems]);
  const ask = () => w.ask({ site: 'codeforces', contestId: '1999', index: 'C', name: 'Showering' });
  assert.deepEqual(await Promise.all([ask(), ask()]), Array(2).fill({ ok: true, found: { rating: 800, tags: ['greedy'] } }));
  await ask();
  assert.equal(w.calls.length, 1);
  assert.equal(w.calls[0].options.cache, 'no-cache');
});

test('A problem shared by two divisions is found under the other one', async () => {
  const w = worker([problems]);
  assert.equal((await w.ask({ site: 'codeforces', contestId: '1501', index: 'C', name: 'Going Home' })).found.rating, 1800);
  assert.equal((await w.ask({ site: 'codeforces', contestId: '1400', index: 'C', name: 'Going Home' })).found, null);
  assert.deepEqual((await w.ask({ site: 'codeforces', contestId: '2000', index: 'A', name: 'New' })).found, { rating: 0, tags: [] });
});

test('AtCoder estimates keep the experimental mark, and tasks without one are unknown', async () => {
  const w = worker([{ abc300_c: { difficulty: 534, is_experimental: false }, abc001_1: { difficulty: -305, is_experimental: true }, agc001_a: { is_experimental: false } }]);
  assert.deepEqual((await w.ask({ site: 'atcoder', taskId: 'abc300_c' })).found, { rating: 534, experimental: false, tags: [] });
  assert.equal((await w.ask({ site: 'atcoder', taskId: 'abc001_1' })).found.experimental, true);
  assert.equal((await w.ask({ site: 'atcoder', taskId: 'agc001_a' })).found, null);
});

test('A failed download uses the old list, or says what went wrong and tries again next time', async () => {
  const old = { 'cfse:ratings:codeforces': { at: 0, list: { '1999C': [900, ['old'], 'Showering'] } } };
  const msg = { site: 'codeforces', contestId: '1999', index: 'C' };
  assert.equal((await worker([new Error('offline')], old).ask(msg)).found.rating, 900);
  const w = worker([{ status: 'FAILED', comment: 'Call limit exceeded' }, problems]);
  await assert.rejects(w.ask(msg), /Codeforces did not send its list \(Call limit exceeded\)/);
  assert.equal((await w.ask(msg)).found.rating, 800);
  await assert.rejects(worker([{ response: { ok: false, status: 503 } }]).ask(msg), /HTTP 503/);
});
