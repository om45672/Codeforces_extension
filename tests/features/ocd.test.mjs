import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import './helpers.mjs';
import { parsePage } from './mini-dom.mjs';
import { withSite } from '../../dev-extension.mjs';
import { contestOf } from '../../extension/src/contest.js';
import { closedBecause } from '../../extension/src/features/insight.js';
import { ocdReports } from '../../extension/src/features/ocd.js';
import { judgeFetch } from '../../extension/src/judgeFetch.js';
import { hasProblem, problemUrl, readMessage, siteProblem } from '../../extension/src/ocd/protocol.js';
import { statementHtml } from '../../extension/src/ocd/statement.js';
import { readPage } from '../../extension/src/sites.js';
import { cleanRecord, describeProblem } from '../../extension/src/state/practice.js';
import { forRound, latestEnd, withRound } from '../../extension/src/state/rounds.js';

const HOUR = 60 * 60 * 1000;
const MANIFEST = JSON.parse(fs.readFileSync(new URL('../../extension/manifest.json', import.meta.url), 'utf8'));
const SITE = 'https://ocd-repo.vercel.app';
globalThis.CSS ??= { escape: (text) => text };
const plain = (value) => JSON.parse(JSON.stringify(value));

// ---- What the page may say ----

const envelope = (message) => ({ source: 'ocd-site', v: 2, ...message });
const openA = { type: 'open', platform: 'Codeforces', contestId: '1800', problem: 'a', round: null };

test('the page can say hello, open a problem, close it and keep somebody in a contest, and nothing else', () => {
  assert.deepEqual(readMessage(envelope({ type: 'hello', extra: 1 })), { type: 'hello' });
  assert.deepEqual(readMessage(envelope({ type: 'close' })), { type: 'close' });
  assert.deepEqual(readMessage(envelope({ ...openA, code: 'x' })), { ...openA, problem: 'A' });
  assert.deepEqual(readMessage(envelope({ ...openA, round: { id: 3, title: 'Week 1', endsAt: '2030-01-01T00:00:00Z' } })).round, { id: 3, title: 'Week 1', endsAt: Date.UTC(2030, 0, 1), label: null });
  for (const bad of [null, 'hello', 5, {}, { type: 'hello' }, { ...envelope({ type: 'hello' }), v: 1 }, { ...envelope({ type: 'hello' }), source: 'cf-side-editor' }]) assert.equal(readMessage(bad), null);
  for (const type of ['run', 'submit', 'cfse:submit', 'cfse:native-run', '__proto__', undefined]) assert.equal(readMessage(envelope({ type })), null);
});

test('every part of a problem is checked, and the address is built here', () => {
  const bad = [
    { platform: 'Evil' }, { platform: 'toString' }, { platform: ['Codeforces'] }, { contestId: 1800 }, { contestId: '1800/../..' }, { contestId: '' }, { contestId: '12345678' }, { problem: 'A/B' }, { problem: 'A?x=1' },
    { problem: ['A'] }, { problem: '' }, { platform: 'AtCoder', contestId: 'abc300', problem: '../x' }, { platform: 'AtCoder', contestId: 'abc 300' },
    { round: 5 }, { round: { id: 0, title: '', endsAt: '2030-01-01' } }, { round: { id: 1, title: 'x', endsAt: 'soon' } }, { round: { id: 1, title: 'x', endsAt: 1e15 } }, { round: { id: 1, endsAt: '2030-01-01' } }, { round: { id: 1, title: 'x', endsAt: '2030-01-01', label: 'A<b>' } },
  ];
  for (const part of bad) assert.equal(readMessage(envelope({ ...openA, ...part })), null, JSON.stringify(part));
  assert.equal(problemUrl({ platform: 'Codeforces', contestId: '1800', problem: 'A' }), 'https://codeforces.com/problemset/problem/1800/A');
  assert.equal(problemUrl({ platform: 'Codeforces', contestId: '100001', problem: 'B' }), 'https://codeforces.com/gym/100001/problem/B');
  assert.equal(problemUrl({ platform: 'AtCoder', contestId: 'abc042', problem: 'arc058_a' }), 'https://atcoder.jp/contests/abc042/tasks/arc058_a');
});

test('what the site calls a problem', () => {
  assert.deepEqual(siteProblem({ id: 'codeforces' }, { kind: 'problemset', contestId: '1800', index: 'A' }), { platform: 'Codeforces', problemId: '1800A' });
  assert.deepEqual(siteProblem({ id: 'atcoder' }, { kind: 'atcoder', contestId: 'ABC300', taskId: 'abc300_a' }), { platform: 'AtCoder', problemId: 'abc300/abc300_a' });
  for (const kind of ['group', 'edu']) assert.equal(siteProblem({ id: 'codeforces' }, { kind, contestId: '1', index: 'A' }), null);
});

// ---- Pages of the judges that are in no window ----

const CODEFORCES = `<!DOCTYPE html><html><head><title>Problem - A - Codeforces</title></head><body>
<div id="header"><div class="lang-chooser"><a href="/profile/some%20one">some one</a> | <a href="/x/logout">Logout</a></div></div>
<div id="sidebar"><div class="roundbox sidebox"><span class="tag-box" title="Difficulty">*800</span></div>
<select name="programTypeId"><option value="89">GNU G++20</option></select></div>
<div class="problemindexholder"><div class="ttypography"><div class="problem-statement"><div class="header"><div class="title">A. Is It a Cat?</div>
<div class="time-limit"><div class="property-title">time limit per test</div>2 seconds</div><div class="memory-limit"><div class="property-title">memory limit per test</div>512 megabytes</div></div>
<div><p>You see $$$n &lt; 5$$$ and <a href="/blog/entry/1">a link</a>.</p><img class="tex-graphics" src="/predownloaded/1.png"><script>alert(1)</script></div>
<div class="input-specification"><div class="section-title">Input</div><p>One line.</p></div>
<div class="sample-tests"><div class="section-title">Example</div><div class="sample-test">
<div class="input"><div class="title">Input<div class="input-output-copier">Copy</div></div><pre><div class="test-example-line test-example-line-even test-example-line-0">2</div><div class="test-example-line test-example-line-odd test-example-line-1">4 &lt;</div></pre></div>
<div class="output"><div class="title">Output</div><pre>YES<br>NO<br></pre></div></div></div></div></div></div></body></html>`;

test('Codeforces: a page is read without a window, and its statement can go elsewhere', () => {
  assert.equal(typeof document, 'undefined');
  const url = 'https://codeforces.com/problemset/problem/1800/A';
  const doc = parsePage(CODEFORCES);
  const { site, problem } = readPage(doc, url);
  assert.equal(site.id, 'codeforces');
  const { key, title, timeLimitText, memoryLimitText, handle, sidebarCompilers } = problem;
  assert.deepEqual({ key, title, timeLimitText, memoryLimitText, handle, sidebarCompilers }, {
    key: 'contest:1800:A', title: 'A. Is It a Cat?', timeLimitText: '2 seconds', memoryLimitText: '512 megabytes', handle: 'some one', sidebarCompilers: [{ value: '89', label: 'GNU G++20' }],
  });
  assert.deepEqual(problem.samples.map((s) => [s.input, s.expected]), [['2\n4 <\n', 'YES\nNO\n']]);
  assert.equal(key, readPage(doc, 'https://codeforces.com/contest/1800/problem/A').problem.key, 'drafts are shared with the page of the contest');

  const statement = statementHtml(doc, url);
  assert.ok(statement.includes('$$$n &lt; 5$$$'), 'formulas stay');
  assert.ok(statement.includes('href="https://codeforces.com/blog/entry/1"') && statement.includes('src="https://codeforces.com/predownloaded/1.png"'));
  assert.ok(statement.includes('<pre>2\n4 &lt;\n</pre>') && statement.includes('<pre>YES\nNO\n</pre>'));
  assert.doesNotMatch(statement, /Is It a Cat|time limit|script|Copy|test-example-line/);
  assert.ok(doc.querySelector('.problem-statement .header') && doc.querySelector('.test-example-line'), 'the page itself is left as it was, for the features');
});

const atcoder = (user, body) => `<html><head><title>A - Sum</title><script>var LANG = "en"; var userScreenName = "${user}";</script></head><body><div id="main-container">
<span class="h2">A - Sum <a class="btn" href="/contests/abc001/tasks/abc001_1/editorial">Editorial</a></span><p>Time Limit: 2 sec / Memory Limit: 1024 MiB</p>
<div id="task-statement">${body}</div></div></body></html>`;
const TRANSLATED = `<span class="lang"><span class="lang-ja"><p>日本語</p><section><h3>入力例 1</h3><pre>1 2
</pre></section></span><span class="lang-en"><p>Given <var>A \\le 5</var>.</p><img src="/img/a.png"><section><h3>Sample Input 1</h3><pre>1 2
</pre></section><section><h3>Sample Output 1</h3><pre>3
</pre></section></span></span>`;

test('AtCoder: the English part, or everything when there is none, and who is signed in', () => {
  const url = 'https://atcoder.jp/contests/abc001/tasks/abc001_1';
  const doc = parsePage(atcoder('tourist', TRANSLATED));
  const { site, problem } = readPage(doc, url);
  assert.deepEqual([site.id, problem.title, problem.handle, problem.timeLimitText, problem.key], ['atcoder', 'A. Sum', 'tourist', '2 sec', 'atcoder:abc001:abc001_1']);
  assert.deepEqual(problem.samples.map((s) => [s.input, s.expected]), [['1 2\n', '3\n']]);
  const statement = statementHtml(doc, url);
  assert.ok(statement.startsWith('<p>Given <var>A \\le 5</var>.</p><img src="https://atcoder.jp/img/a.png">'));
  assert.doesNotMatch(statement, /日本語/);
  const guest = parsePage(atcoder('', '<p>問題</p>'));
  assert.equal(readPage(guest, url).problem.handle, null);
  assert.equal(statementHtml(guest, url), '<p>問題</p>');
});

test('a page without a statement is no problem', () => {
  assert.equal(readPage(parsePage('<html><body><p>Not here</p></body></html>'), 'https://codeforces.com/problemset/problem/1/A'), null);
  assert.equal(readPage(parsePage(CODEFORCES), `${SITE}/solve/codeforces/1800/A`), null, 'the address counts, not the looks');
});

// ---- Contests of the site ----

test('a contest of the site closes hints until it ends, whichever way it is opened', async () => {
  const now = Date.now();
  let rounds = withRound({}, 'contest:4:A', { id: 1, endsAt: now + HOUR }, now);
  assert.equal(latestEnd(rounds, 'contest:4:A', now), now + HOUR);
  assert.equal(latestEnd(rounds, 'contest:4:A1', now), 0);
  rounds = withRound(rounds, 'contest:4:A', { id: 2, endsAt: now - 1 }, now);
  assert.equal(latestEnd(rounds, 'contest:4:A', now), now + HOUR, 'one that is over does not open what another still closes');
  rounds = withRound(rounds, 'contest:4:A', { id: 1, endsAt: now + 2 * HOUR }, now);
  assert.equal(latestEnd(rounds, 'contest:4:A', now), now + 2 * HOUR, 'it can be made longer');
  assert.deepEqual(withRound(rounds, 'x', { id: 9, endsAt: now + 9 * HOUR }, now + 3 * HOUR), { 'x#9': now + 9 * HOUR }, 'old ones are forgotten');

  globalThis.chrome = { storage: { local: { get: (_keys, done) => done({ 'cfse:ocdRounds': rounds }) } } };
  try {
    const contest = await contestOf({ site: { id: 'codeforces' }, problem: { key: 'contest:4:A', kind: 'problemset', contestId: '4' } });
    assert.deepEqual([contest.phase, contest.endsAt], ['running', now + 2 * HOUR]);
    assert.notEqual(closedBecause(contest, true), '', 'and nobody can open them anyway');
    const inRound = await contestOf({ site: { id: 'codeforces' }, problem: forRound({ key: 'contest:4:A', kind: 'problemset', contestId: '4' }, { id: 1 }) });
    assert.deepEqual([inRound.phase, inRound.round], ['running', true], 'the panel in the contest knows it as well');
  } finally {
    delete globalThis.chrome;
  }
});

test('what is kept for a problem in a contest is kept apart from the problem itself', () => {
  const problem = { key: 'contest:4:A', title: 'A. Watermelon', contestId: '4', index: 'A', problemUrl: 'https://codeforces.com/problemset/problem/4/A' };
  assert.equal(forRound(problem, null), problem);
  const keys = [problem, forRound(problem, { id: 1 }), forRound(problem, { id: 12 })].map((p) => p.key);
  assert.equal(new Set(keys).size, 3);
  assert.equal(forRound(problem, { id: 1 }).title, problem.title);
  for (const key of keys) assert.equal(cleanRecord({ ...describeProblem({ site: { id: 'codeforces' }, problem: { ...problem, key } }) })?.key, key, 'notes can be kept under it');
});

test('what keeps somebody in a contest is checked too', () => {
  const round = { id: 3, title: 'Week 1', endsAt: '2030-01-01T00:00:00Z', label: 'B' };
  assert.equal(readMessage(envelope({ ...openA, round })).round.label, 'B');
  assert.deepEqual(readMessage(envelope({ type: 'lock', round, url: 'https://evil.example' })), { type: 'lock', id: 3, endsAt: Date.UTC(2030, 0, 1) });
  assert.deepEqual(readMessage(envelope({ type: 'unlock' })), { type: 'unlock' });
  assert.deepEqual(readMessage(envelope({ type: 'sign-in', platform: 'Codeforces', url: 'https://evil.example' })), { type: 'sign-in', platform: 'Codeforces' });
  for (const bad of [{ type: 'lock' }, { type: 'lock', round: null }, { type: 'sign-in' }, { type: 'sign-in', platform: 'toString' }]) assert.equal(readMessage(envelope(bad)), null);
  assert.ok(['/solve/codeforces/4/A', '/rounds/3/solve/A'].every(hasProblem) && !['/rounds/3', '/rounds/new', '/dashboard'].some(hasProblem));
});

// ---- Telling the site ----

function fakePanel({ hosted = false, settings = {}, used = true } = {}) {
  const sent = [];
  globalThis.chrome = { storage: { local: { get: (_keys, done) => done(used ? { 'cfse:ocd': { site: SITE } } : {}) } } };
  return {
    sent,
    panel: {
      hosted, settings, site: { id: 'codeforces' }, problem: { kind: 'problemset', contestId: '4', index: 'A' }, toast: () => {},
      page: { tell: (message) => sent.push(message) }, send: async (message) => { sent.push(message); return { ok: true }; },
    },
  };
}
const JOB = { id: '77', code: 'secret', sentCode: 'secret', url: 'https://codeforces.com/contest/4/submission/77' };

test('on the site its page hears of a submission and of its verdict, never of the code', async () => {
  const { panel, sent } = fakePanel({ hosted: true });
  const feature = ocdReports(panel);
  feature.onSubmitted(JOB);
  await feature.onVerdict({ ...JOB, verdict: 'WA', label: 'Wrong answer on test 3', accepted: false });
  assert.deepEqual(sent.map((m) => m.submission), [
    { platform: 'Codeforces', problemId: '4A', submissionId: '77', verdict: 'pending', label: 'In queue', url: JOB.url },
    { platform: 'Codeforces', problemId: '4A', submissionId: '77', verdict: 'WA', label: 'Wrong answer on test 3', url: JOB.url },
  ]);
  assert.doesNotMatch(JSON.stringify(sent), /secret/);
});

test('elsewhere only an accepted one is reported, by people who use the site and want that', async () => {
  const accepted = { ...JOB, verdict: 'AC', label: 'Accepted', accepted: true };
  const reported = async (options, job = accepted) => {
    const { panel, sent } = fakePanel(options);
    const feature = ocdReports(panel);
    await feature.start();
    feature.onSubmitted(job);
    await feature.onVerdict(job);
    return { sent, settings: feature.settings().length };
  };
  assert.deepEqual(await reported({}), { sent: [{ type: 'cfse:ocd-solved', report: { platform: 'Codeforces', problem_id: '4A', submission_id: '77', verdict: 'AC' } }], settings: 1 });
  assert.deepEqual(await reported({}, { ...accepted, verdict: 'WA', accepted: false }), { sent: [], settings: 1 });
  assert.deepEqual(await reported({ settings: { reportToOcd: false } }), { sent: [], settings: 1 });
  assert.deepEqual(await reported({ used: false }), { sent: [], settings: 0 });
  delete globalThis.chrome;
});

// ---- The background worker ----

/** The scripts for the site in a made-up browser. `answers` are what fetch gives, in turn; the clock is `at.now`. */
function worker({ answers = [], stored = {}, manifest = MANIFEST, tabs = {}, windows = {} } = {}) {
  const local = { ...stored };
  const session = {};
  const calls = [];
  const told = [];
  const at = { now: Date.parse('2026-01-01T00:00:00Z'), alarm: null, listeners: [] };
  const events = {};
  const on = (name) => ({ addListener: (listener) => { events[name] = listener; } });
  const area = (data) => ({ get: async (key) => plain({ [key]: data[key] ?? null }), set: async (items) => { Object.assign(data, plain(items)); }, remove: async (key) => { delete data[key]; } });
  class Clock extends Date { static now() { return at.now; } }
  const self = {};
  const context = vm.createContext({
    self, URL, AbortSignal, Promise, console, Date: Clock,
    setTimeout: (done, ms) => { at.now += ms; queueMicrotask(done); },
    fetch: async (url, options) => {
      calls.push({ url, options });
      const answer = await answers.shift();
      if (!answer || answer instanceof Error) throw answer || new Error('offline');
      return { status: 200, url, redirected: false, headers: { get: (name) => answer.headers?.[name] || null }, text: async () => answer.text || '', json: async () => { if (!answer.body) throw new SyntaxError('no'); return answer.body; }, ...answer.response };
    },
    chrome: {
      runtime: { id: 'me', getManifest: () => manifest, onStartup: { addListener() {} } },
      storage: { local: area(local), session: area(session) },
      alarms: { create: async (_name, { when }) => { at.alarm = when; }, clear: async () => { at.alarm = null; }, onAlarm: { addListener: (listener) => at.listeners.push(listener) } },
      tabs: { query: async () => [{ id: 9 }], sendMessage: async (id, message) => { told.push([id, message]); }, onActivated: on('activated'), onUpdated: on('updated'), onRemoved: on('removed'), get: async (id) => ({ id }), ...tabs },
      windows: { WINDOW_ID_NONE: -1, update: async () => {}, get: async () => ({ focused: true }), onFocusChanged: on('focused'), ...windows },
      scripting: { executeScript: async (job) => [{ result: await tabs.run(job) }] },
    },
  });
  for (const file of ['sites', 'lock', 'judge', 'ocd']) vm.runInContext(fs.readFileSync(new URL(`../../extension/background/${file}.js`, import.meta.url), 'utf8'), context);
  const from = (url, more) => ({ id: 'me', frameId: 0, tab: { id: 1 }, url, origin: new URL(url).origin, ...more });
  return {
    local, session, calls, told, at, self, from, events,
    ask: async (type, message = {}, url = `${SITE}/dashboard`, more = {}) => plain(await self.cfseHandlers[type]({ type, ...message }, from(url, more))),
    queue: () => local['cfse:ocdQueue'] || [],
    ring: async (now = at.alarm) => { at.now = Math.max(at.now, now); at.listeners.forEach((l) => l({ name: 'cfse-ocd-reports' })); for (let i = 0; i < 80; i += 1) await null; await new Promise((r) => { setTimeout(r, 5); }); },
  };
}
const TASK = 'https://atcoder.jp/contests/abc300/tasks/abc300_a';
const report = (id) => ({ platform: 'AtCoder', problem_id: 'abc300/abc300_a', submission_id: String(id), verdict: 'AC' });
const said = (status, body) => ({ response: { status }, body });
const confirmed = (completed = 0) => said(200, { status: 'confirmed', completed });
const USED = { 'cfse:ocd': { site: SITE, at: 0 } };

test('the manifest names the site and the one of developers, and a copy for development adds another', () => {
  const LOCAL = 'http://localhost:3000';
  const sites = (manifest) => plain(worker({ manifest }).self.cfseSites.ocd).sort();
  assert.deepEqual(sites(MANIFEST), [LOCAL, SITE]);
  const dev = withSite(MANIFEST, 'http://localhost:3100');
  assert.deepEqual(sites(dev), [LOCAL, 'http://localhost:3100', SITE]);
  for (const site of [LOCAL, SITE, 'http://localhost:3100']) {
    assert.ok(dev.host_permissions.includes(`${site}/*`));
    for (const page of ['solve/*', 'rounds/*/solve/*']) assert.ok(dev.content_scripts.at(-1).matches.includes(`${site}/${page}`));
  }
  assert.deepEqual(withSite(MANIFEST, LOCAL).host_permissions, MANIFEST.host_permissions, 'nothing is in it twice');
});

test('only our own scripts on known pages get a page of a judge, and only of a judge', async () => {
  const page = { text: '<p>hi</p>', headers: { date: 'now' } };
  const w = worker({ answers: [page, page] });
  const url = 'https://codeforces.com/problemset/problem/4/A';
  assert.deepEqual(await w.ask('cfse:judge-page', { url }), { ok: true, page: { status: 200, url, redirected: false, date: 'now', text: '<p>hi</p>', checked: false } });
  assert.equal((await w.ask('cfse:judge-page', { url }, TASK)).ok, true);
  assert.equal(w.calls[0].options.credentials, 'include');
  assert.equal(w.calls[0].options.method, undefined);
  const refused = [
    [{ url: 'https://evil.example/' }], [{ url: 'http://codeforces.com/' }], [{ url: 'https://codeforces.com.evil.example/' }], [{ url: 'https://codeforces.com@evil.example/' }], [{ url: 'https://evil.example/https://atcoder.jp/' }], [{ url: 5 }], [{}],
    [{ url }, 'https://evil.example/'], [{ url }, 'http://ocd-repo.vercel.app/'], [{ url }, `${SITE}.evil.example/`],
    [{ url }, undefined, { tab: undefined }], [{ url }, undefined, { id: 'another extension' }], [{ url }, undefined, { frameId: 3 }], [{ url }, undefined, { origin: 'https://evil.example' }],
  ];
  for (const args of refused) assert.equal((await w.ask('cfse:judge-page', ...args)).code, 'refused', JSON.stringify(args));
  assert.equal(w.calls.length, 2);
  const away = worker({ answers: [{ response: { url: 'https://evil.example/' }, text: 'x' }] });
  assert.equal((await away.ask('cfse:judge-page', { url })).ok, false, 'nor what a judge redirects to elsewhere');
});

/** Tabs that show Cloudflare's check for `checks` looks. */
function fakeTabs(checks) {
  const log = [];
  let open = null;
  return {
    log,
    create: async ({ url, active }) => { log.push(`open ${active}`); open = { id: 5, url, windowId: 1 }; return open; },
    get: async () => { if (!open) throw new Error('no tab'); return open; },
    update: async (_id, change) => { log.push(`update ${JSON.stringify(change)}`); return open; },
    remove: async () => { log.push('close'); open = null; },
    run: async ({ args }) => {
      if (args.length) { log.push(`read ${args[0]}`); return { status: 200, url: args[0], redirected: false, date: '', text: 'the real page' }; }
      checks -= 1;
      return { ready: true, check: checks >= 0, origin: 'https://codeforces.com' };
    },
  };
}
const CHECK = () => ({ response: { status: 403 }, text: '<title>Just a moment...</title>' });

test('behind a browser check, one tab in the background reads for everybody and closes', async () => {
  const tabs = fakeTabs(3);
  const w = worker({ answers: [CHECK(), CHECK()], tabs });
  const [a, b] = ['4/A', '4/B'].map((p) => `https://codeforces.com/problemset/problem/${p}`);
  const pages = await Promise.all([w.ask('cfse:judge-page', { url: a, tab: true }), w.ask('cfse:judge-page', { url: b, tab: true })]);
  assert.deepEqual(pages.map((p) => [p.page.url, p.page.text]), [[a, 'the real page'], [b, 'the real page']]);
  assert.deepEqual(tabs.log, ['open false', `read ${a}`, `read ${b}`, 'close']);
});

test('a check that does not pass is for the user, whose tab stays and is used again', async () => {
  const tabs = fakeTabs(45);
  const w = worker({ answers: [CHECK(), CHECK()], tabs });
  const url = 'https://codeforces.com/problemset/problem/4/A';
  const failed = await w.ask('cfse:judge-page', { url, tab: true });
  assert.deepEqual([failed.ok, failed.code], [false, 'verification_required']);
  assert.deepEqual(tabs.log, ['open false', 'update {"active":true}']);
  assert.equal((await w.ask('cfse:judge-page', { url, tab: true })).page.text, 'the real page');
  assert.deepEqual(tabs.log.slice(2), [`read ${url}`], 'no second tab, and it is not closed');
});

test('a page that is still a check in the tab is never taken for the page of the problem', async () => {
  const url = 'https://codeforces.com/problemset/problem/4/A';
  for (const page of [{ text: '<p>Please wait. Your browser is being checked.</p>' }, { text: '<script>document.cookie="RCPC="+x</script>' }, { text: '', checked: true }]) {
    const tabs = fakeTabs(0);
    const run = tabs.run;
    tabs.run = async (job) => { const found = await run(job); return job.args.length ? { ...found, ...page } : found; };
    const w = worker({ answers: [{ text: '<p>Your browser is being checked. It may take a few seconds...</p>' }], tabs });
    assert.equal((await w.ask('cfse:judge-page', { url, tab: true })).code, 'verification_required');
    assert.deepEqual(tabs.log.slice(1), [`read ${url}`, `update ${JSON.stringify({ active: true, url })}`], 'the user gets the page with the check');
  }
});

test('the site can go to a problem without loading the page: the panel is brought to that page only', async () => {
  const jobs = [];
  const w = worker({ tabs: { run: async (job) => { jobs.push(plain(job)); } } });
  const url = `${SITE}/rounds/12`;
  assert.deepEqual(await w.ask('cfse:ocd-solve', {}, url, { documentId: 'D' }), { ok: true });
  assert.deepEqual(jobs, [{ target: { tabId: 1, documentIds: ['D'] }, files: ['dist/content.js'], injectImmediately: true }]);
  for (const [from, more] of [[TASK], ['https://evil.example/'], [url, { frameId: 2 }], [url, { tab: undefined }], [url, { id: 'another extension' }], [url, { documentId: undefined }]]) {
    assert.equal((await w.ask('cfse:ocd-solve', {}, from, { documentId: 'D', ...more })).ok, false);
  }
  assert.equal(jobs.length, 1);
});

test('what nobody clicked on opens no tab, such as the updates of a verdict', async () => {
  const tabs = fakeTabs(0);
  const w = worker({ answers: [CHECK(), new Error('offline')], tabs });
  assert.equal((await w.ask('cfse:judge-page', { url: 'https://codeforces.com/contest/4/my' })).page.status, 403);
  assert.equal((await w.ask('cfse:judge-page', { url: 'https://codeforces.com/contest/4/my', tab: true })).code, 'network', 'nor does a lost connection');
  assert.deepEqual(tabs.log, []);
});

test('on the site, pages of the judges come through the worker and look like answers of fetch', async () => {
  const asked = [];
  let answer = { ok: true, page: { status: 200, url: 'https://codeforces.com/enter', redirected: true, date: 'Thu, 01 Jan 2026 00:00:00 GMT', text: '{"a":1}' } };
  globalThis.location = { href: `${SITE}/solve/codeforces/4/A` };
  globalThis.chrome = { runtime: { sendMessage: async (message) => { asked.push(message); return answer; } } };
  try {
    const res = await judgeFetch('https://codeforces.com/x', { tab: true });
    assert.deepEqual([res.ok, res.redirected, res.url, res.headers.get('date'), await res.json()], [true, true, 'https://codeforces.com/enter', 'Thu, 01 Jan 2026 00:00:00 GMT', { a: 1 }]);
    assert.deepEqual(asked, [{ type: 'cfse:judge-page', url: 'https://codeforces.com/x', cache: 'no-store', timeoutMs: 10000, tab: true }]);
    answer = { ok: false, code: 'verification_required', error: 'no' };
    await assert.rejects(judgeFetch('https://codeforces.com/x'), { code: 'verification_required' });
  } finally {
    delete globalThis.location;
    delete globalThis.chrome;
  }
});

// ---- The list of reports ----

test('nothing is kept or sent for people who do not use the site, or do not want it', async () => {
  const w = worker({ answers: [confirmed()] });
  assert.deepEqual(await w.ask('cfse:ocd-solved', { report: report(1) }, TASK), { ok: false });
  assert.equal((await w.ask('cfse:ocd-hello', {}, TASK)).ok, false, 'a judge is not the site');
  assert.deepEqual([w.calls.length, w.queue().length], [0, 0]);
  assert.equal((await w.ask('cfse:ocd-hello')).ok, true);
  assert.equal((await w.ask('cfse:ocd-solved', { report: report(1) }, TASK)).ok, true);
  assert.equal(w.calls.length, 1);
  w.local['cfse:settings'] = { reportToOcd: false };
  assert.equal((await w.ask('cfse:ocd-solved', { report: report(2) }, TASK)).ok, false);
  assert.equal(w.calls.length, 1);
});

test('a confirmed solution is sent once, with nothing but its numbers, and pages of the site hear of it', async () => {
  const w = worker({ answers: [confirmed(2)], stored: USED });
  assert.deepEqual(await w.ask('cfse:ocd-solved', { report: { ...report(1), code: 'secret' } }, TASK), { ok: true, completed: 2 });
  const [{ url, options }] = w.calls;
  assert.deepEqual([url, options.method, options.credentials, JSON.parse(options.body)], [`${SITE}/api/submissions`, 'POST', 'include', report(1)]);
  assert.deepEqual([w.queue(), w.at.alarm], [[], null]);
  assert.deepEqual(plain(w.told), [[9, { type: 'cfse:ocd-synced', completed: 2 }]]);
  for (const bad of [{ platform: 'Evil' }, { problem_id: '../x' }, { problem_id: '' }, { submission_id: '1;' }, { submission_id: undefined }]) assert.equal((await w.ask('cfse:ocd-solved', { report: { ...report(1), ...bad } }, TASK)).ok, false, JSON.stringify(bad));
  assert.equal((await w.ask('cfse:ocd-solved', { report: report(3) })).ok, false, 'pages of the site report by themselves');
});

test('what the site cannot take yet is tried again, less and less often, and dropped after two days', async () => {
  for (const later of [new Error('offline'), said(401, {}), said(403, {}), said(500, {}), said(200, { status: 'waiting' }), said(200, null)]) {
    const w = worker({ answers: [later, confirmed()], stored: USED });
    await w.ask('cfse:ocd-solved', { report: report(1) }, TASK);
    assert.equal(w.queue().length, 1);
    assert.equal(w.at.alarm, w.at.now + 60000);
    await w.ring();
    assert.deepEqual([w.calls.length, w.queue().length, w.at.alarm], [2, 0, null]);
  }
  for (const final of [said(400, {}), said(404, {}), said(200, { status: 'rejected' })]) {
    const w = worker({ answers: [final], stored: USED });
    await w.ask('cfse:ocd-solved', { report: report(1) }, TASK);
    assert.equal(w.queue().length, 0);
  }
  const w = worker({ stored: USED });
  await w.ask('cfse:ocd-solved', { report: report(1) }, TASK);
  const start = w.at.now;
  const pauses = [];
  while (w.at.alarm) {
    pauses.push((w.at.alarm - w.at.now) / 60000);
    await w.ring();
  }
  assert.deepEqual(pauses.slice(0, 5), [1, 2, 4, 8, 16]);
  assert.ok(Math.max(...pauses) === 180 && pauses.length < 30);
  assert.ok(w.at.now - start >= 48 * HOUR && w.at.now - start < 52 * HOUR);
});

test('without a login only the first is tried, but an error of the site does not hold up the others', async () => {
  const waiting = [1, 2, 3].map((id) => ({ report: report(id), addedAt: Date.parse('2026-01-01T00:00:00Z'), tries: 0, nextAt: 0, takenUntil: 0, unheard: false }));
  const out = worker({ answers: [said(401, {})], stored: { ...USED, 'cfse:ocdQueue': waiting }, });
  await out.ask('cfse:ocd-solved', { report: report(4) }, TASK);
  assert.deepEqual([out.calls.length, out.queue().length], [1, 4]);
  const broken = worker({ answers: [said(500, {}), confirmed(), confirmed(), confirmed()], stored: { ...USED, 'cfse:ocdQueue': waiting } });
  await broken.ask('cfse:ocd-solved', { report: report(4) }, TASK);
  assert.deepEqual([broken.calls.length, broken.queue().map((i) => i.report.submission_id)], [4, ['1']]);
});

test('two never send the same one at the same time', async () => {
  let answer;
  const w = worker({ answers: [new Promise((resolve) => { answer = resolve; }), confirmed()], stored: USED });
  const sending = w.ask('cfse:ocd-solved', { report: report(1) }, TASK);
  await new Promise((r) => { setTimeout(r, 5); });
  assert.deepEqual(await w.ask('cfse:ocd-take'), { ok: true, reports: [] }, 'the worker has it');
  await w.ask('cfse:ocd-solved', { report: report(1) }, TASK);
  assert.equal(w.calls.length, 1);
  answer(said(401, {}));
  await sending;
  assert.deepEqual((await w.ask('cfse:ocd-take')).reports, [report(1)], 'a page of the site need not wait for the pause');
  await w.ring(w.at.now + 2 * 60000);
  assert.equal(w.calls.length, 1, 'now the page has it');
  assert.deepEqual(await w.ask('cfse:ocd-results', { answers: [{ key: 'AtCoder:1', status: 200, body: { status: 'confirmed', completed: 1 } }, { key: 'AtCoder:999', status: 200, body: { status: 'confirmed', completed: 5 } }] }), { ok: true, completed: 1 });
  assert.equal(w.queue().length, 0);
  // The page was closed before it had an answer
  w.local['cfse:ocdQueue'] = [{ report: report(2), addedAt: w.at.now, tries: 1, nextAt: 0, takenUntil: w.at.now + 1000, unheard: false }];
  w.at.alarm = w.at.now + 1000;
  await w.ring();
  assert.deepEqual([w.calls.length, w.queue().length], [2, 0]);
});

test('strangers get nothing out of the list, and it does not grow without end', async () => {
  const waiting = Array.from({ length: 80 }, (_, i) => ({ report: report(i), addedAt: Date.parse('2026-01-01T00:00:00Z'), tries: 1, nextAt: Date.parse('2026-01-01T01:00:00Z'), takenUntil: 0, unheard: false }));
  const w = worker({ stored: { ...USED, 'cfse:ocdQueue': waiting } });
  for (const url of [TASK, 'https://evil.example/']) assert.deepEqual(await w.ask('cfse:ocd-take', {}, url), { ok: false, reports: [] });
  assert.equal((await w.ask('cfse:ocd-results', { answers: [] }, TASK)).ok, false);
  assert.deepEqual((await w.ask('cfse:ocd-take')).reports, [], 'a judge that lags is not asked again by every page');
  assert.equal(w.queue().length, 60);
  assert.equal(w.queue()[0].report.submission_id, '20', 'the newest stay');
});

// ---- Staying in a contest ----

/** A browser with tabs that can be switched. The contest is in tab 1 of window 1. */
function browser() {
  const open = new Map([[1, { url: `${SITE}/rounds/3/solve/A`, windowId: 1 }], [2, { url: 'https://example.com/', windowId: 1 }], [5, { url: 'https://example.org/', windowId: 2 }]]);
  const active = { 1: 1, 2: 5 };
  const seen = { focused: 1 };
  const w = worker({
    tabs: {
      get: async (id) => { if (!open.has(id)) throw new Error('No tab'); return { id, ...open.get(id) }; },
      create: async ({ url }) => { const id = 10 + open.size; open.set(id, { url, windowId: 1 }); return { id }; },
      query: async ({ windowId }) => [{ id: active[windowId] }],
      update: async (id, change) => {
        if (!open.has(id)) throw new Error('No tab');
        if (change.url) open.get(id).url = change.url;
        if (change.active) active[open.get(id).windowId] = id;
        return { id, ...open.get(id) };
      },
    },
    windows: { update: async (id) => { seen.focused = id; }, get: async (id) => ({ focused: seen.focused === id }) },
  });
  const settled = () => new Promise((r) => { setTimeout(r, 5); });
  return {
    ...w, open, active, seen, settled,
    show: async (id) => { const { windowId } = open.get(id); active[windowId] = id; w.events.activated({ tabId: id, windowId }); await settled(); return active[1]; },
    go: async (id, url) => { open.get(id).url = url; w.events.updated(id, { url }, { id, active: active[1] === id, ...open.get(id) }); await settled(); return open.get(id).url; },
    lock: (more, sender) => w.ask('cfse:ocd-lock', { id: 3, endsAt: w.at.now + HOUR, ...more }, `${SITE}/rounds/3`, sender),
  };
}

test('in a contest other tabs and windows send them back, until it ends or they finish', async () => {
  const b = browser();
  assert.equal(await b.show(2), 2, 'nothing happens without a contest');
  await b.show(1);
  assert.deepEqual(await b.lock(), { ok: true });
  assert.equal(await b.show(2), 1);
  assert.deepEqual(plain(b.told.at(-1)), [1, { type: 'cfse:ocd-lock-event', event: 'blocked' }]);

  b.seen.focused = 2;
  await b.show(5);
  assert.deepEqual([b.active[1], b.seen.focused], [1, 1], 'a tab of another window');
  b.seen.focused = 0;
  await b.show(5);
  assert.equal(b.seen.focused, 0, 'another program is never left for them');

  assert.equal(await b.go(1, 'https://example.com/'), `${SITE}/rounds/3`, 'nor does the tab itself go elsewhere');
  assert.equal(await b.go(1, `${SITE}/login`), `${SITE}/login`, 'but the site may show all its pages');

  const before = [b.told.length, plain(b.session)];
  for (const path of ['solve/B', 'solve/A']) assert.equal(await b.go(1, `${SITE}/rounds/3/${path}`), `${SITE}/rounds/3/${path}`);
  assert.deepEqual([b.told.length, plain(b.session)], before, 'going from problem to problem is no event at all');
  assert.equal(await b.show(2), 1);

  await b.ask('cfse:ocd-unlock', {}, `${SITE}/rounds/3`);
  assert.equal(await b.show(2), 2);
  await b.lock();
  b.at.now += 2 * HOUR;
  assert.equal(await b.show(2), 2, 'it ends by itself with the contest');
});

test('closing the tab ends it as well, and a second tab cannot take over before', async () => {
  const b = browser();
  await b.lock();
  assert.deepEqual(await b.lock({}, { tab: { id: 2 } }), { ok: false, reason: 'other_tab' });
  await b.ask('cfse:ocd-unlock', {}, `${SITE}/rounds/3`, { tab: { id: 2 } });
  assert.equal(await b.show(2), 1, 'nor end it');
  b.open.delete(1);
  assert.deepEqual(await b.lock({}, { tab: { id: 2 } }), { ok: true });
});

test('only the site can ask for it, and not for longer than a contest can be', async () => {
  const b = browser();
  for (const url of ['https://codeforces.com/', 'https://evil.example/']) assert.equal((await b.ask('cfse:ocd-lock', { id: 3, endsAt: b.at.now + HOUR }, url)).ok, false);
  for (const bad of [{ endsAt: b.at.now - 1 }, { endsAt: b.at.now + 30 * 24 * HOUR }, { endsAt: 'soon' }, { id: 0 }, { id: '3' }]) assert.equal((await b.lock(bad)).ok, false, JSON.stringify(bad));
  assert.equal(await b.show(2), 2);
});

test('a tab to sign in or pass a check may be used for that, and for nothing else', async () => {
  const b = browser();
  await b.lock();
  await b.ask('cfse:ocd-sign-in', { platform: 'Codeforces' }, `${SITE}/rounds/3/solve/A`);
  const id = b.active[1];
  assert.equal(b.open.get(id).url, 'https://codeforces.com/enter');
  assert.equal(await b.show(id), id);
  assert.equal(b.told.at(-1)[1].event, 'excused');
  await b.go(id, 'https://codeforces.com/profile/someone');
  assert.equal(b.active[1], 1, 'signed in: back to the contest');
  assert.equal(await b.show(id), 1, 'and it is no way out later');
  assert.equal((await b.ask('cfse:ocd-sign-in', { platform: 'Evil' }, `${SITE}/rounds/3`)).ok, false);

  await b.self.cfseLock.allow(2, 'https://codeforces.com/contest/4/submit');
  b.open.get(2).url = 'https://codeforces.com/contest/4/submit';
  assert.equal(await b.show(2), 2);
  await b.go(2, 'https://codeforces.com/contest/4/my');
  assert.equal(b.active[1], 1);
});

test('who is back in the contest before the page hears of it is not excused for the next time', async () => {
  const b = browser();
  await b.lock();
  await b.self.cfseLock.allow(2, 'https://codeforces.com/enter');
  Object.assign(b.open.get(2), { url: 'https://codeforces.com/enter', active: false });
  await b.show(2);
  assert.equal(b.told.length, 0);
  b.open.get(2).active = true;
  await b.show(2);
  assert.equal(b.told.at(-1)[1].event, 'excused');
});

test('a sign-in page that sends somebody on at once is not counted as leaving, but only once', async () => {
  const b = browser();
  await b.lock();
  await b.self.cfseLock.allow(2, 'https://codeforces.com/enter');
  b.open.get(2).url = 'https://codeforces.com/';
  assert.equal(await b.show(2), 1);
  assert.equal(b.told.length, 0);
  assert.equal(await b.show(2), 1);
  assert.equal(b.told.at(-1)[1].event, 'blocked');
});
