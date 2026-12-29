import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, test } from 'node:test';
import { dataDir } from './helpers.mjs';
import { Repository, describe as describeProblem, mayPublish, stillHeld } from '../../extension/src/features/github.js';

// A home of its own, so that neither the user's name nor their settings of git take part.
const home = path.join(dataDir, 'home');
fs.mkdirSync(home);
const globalConfig = path.join(home, 'gitconfig');
Object.assign(process.env, { HOME: home, USERPROFILE: home, GIT_CONFIG_GLOBAL: globalConfig, GIT_CONFIG_NOSYSTEM: '1' });
for (const name of Object.keys(process.env)) if (/^GIT_(AUTHOR|COMMITTER)_/.test(name)) delete process.env[name];
const IDENTITY = '[user]\n\tname = Ada\n\temail = ada@example.com\n[init]\n\tdefaultBranch = main\n';
fs.writeFileSync(globalConfig, IDENTITY);

const { explain, gitCandidates, gitEnv, githubRoutes, shownAddress } = await import('../../native-host/routes/github.js');
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const call = async (route, body) => {
  try {
    return { ok: true, ...(await githubRoutes.find((r) => r.path === route).handle({ body })) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
};

let repo;
let remote;
let count = 0;
const solution = (more = {}) => ({ folder: repo, judge: 'codeforces', contest: '1999', index: 'C', name: 'Showering', ext: '.cpp', code: 'int main(){}\n', message: 'Solve 1999C Showering (Codeforces)', ...more });
const FILE = 'codeforces/1999/C_Showering.cpp';
const log = (cwd = repo) => git(cwd, 'log', '--format=%s').split('\n');

beforeEach(() => {
  count += 1;
  repo = path.join(dataDir, `repo ${count}`);
  remote = path.join(dataDir, `remote-${count}.git`);
  fs.mkdirSync(repo);
  git(dataDir, 'init', '--bare', '-q', remote);
  git(repo, 'init', '-q');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'start');
  git(repo, 'remote', 'add', 'origin', remote);
  git(repo, 'push', '-q', '-u', 'origin', 'main');
});

test('one commit with the one file, in the name of the user and nobody else', async () => {
  fs.writeFileSync(path.join(repo, 'staged.txt'), 'staged');
  fs.writeFileSync(path.join(repo, 'loose.txt'), 'loose');
  git(repo, 'add', 'staged.txt');
  const before = fs.readFileSync(path.join(repo, '.git/config'), 'utf8');
  const res = await call('/github/save', solution());
  assert.equal(res.committed, true, res.error);
  assert.equal(res.file, FILE);
  assert.equal(git(repo, 'show', '--format=%an <%ae>|%cn|%s|%b|', '--name-only', 'HEAD'), `Ada <ada@example.com>|Ada|Solve 1999C Showering (Codeforces)||\n\n${FILE}`);
  assert.deepEqual(git(repo, 'status', '--porcelain').split('\n').map((l) => l.trim()).sort(), ['?? loose.txt', 'A  staged.txt'].sort());
  assert.equal(fs.readFileSync(path.join(repo, '.git/config'), 'utf8'), before);
  assert.equal(fs.readFileSync(globalConfig, 'utf8'), IDENTITY);
});

test('the same solution again makes no commit, a better one does', async () => {
  await call('/github/save', solution());
  assert.equal((await call('/github/save', solution())).committed, false);
  assert.equal((await call('/github/save', solution({ code: 'int main(){ return 0; }' }))).committed, true);
  assert.equal(log().length, 3);
  assert.equal(git(repo, 'show', `HEAD:${FILE}`), 'int main(){ return 0; }');
});

test('works in a repository without any commit', async () => {
  repo = path.join(dataDir, 'fresh');
  git(dataDir, 'init', '-q', repo);
  assert.equal((await call('/github/save', solution())).committed, true);
  assert.deepEqual(log(), ['Solve 1999C Showering (Codeforces)']);
});

test('line breaks that git changes are no changes', async () => {
  await call('/github/save', solution({ code: 'int main(){\n}\n' }));
  // What Git for Windows leaves in a file it has written itself.
  git(repo, 'config', 'core.autocrlf', 'true');
  git(repo, 'config', 'core.safecrlf', 'true');
  fs.rmSync(path.join(repo, FILE));
  git(repo, 'checkout', '-q', '--', FILE);
  assert.equal(fs.readFileSync(path.join(repo, FILE), 'utf8'), 'int main(){\r\n}\r\n');
  assert.equal((await call('/github/save', solution({ code: 'int main(){\n}\n' }))).committed, false);
  const better = await call('/github/save', solution({ code: 'int main(){\n  return 0;\n}\n' }));
  assert.equal(better.committed, true, better.error);
  assert.equal(git(repo, 'status', '--porcelain'), '');
  assert.equal((await call('/github/save', solution({ code: 'int main(){\n  return 0;\n}\n' }))).committed, false);
  const other = await call('/github/save', solution({ index: 'D' }));
  assert.equal(other.committed, true, other.error);
  assert.equal(execFileSync('git', ['show', `HEAD:${FILE}`], { cwd: repo, encoding: 'utf8' }), 'int main(){\n  return 0;\n}\n', 'the repository keeps plain ones');
});

test('git is found on every system and answers in English', () => {
  const windows = gitCandidates('win32', { ProgramFiles: 'C:\\Program Files', LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' }, 'C:\\Users\\me');
  assert.equal(windows[0], 'C:\\Program Files\\Git\\cmd\\git.exe');
  assert.ok(windows.includes('C:\\Users\\me\\AppData\\Local\\Programs\\Git\\cmd\\git.exe'));
  assert.ok(gitCandidates('linux', {}).includes('/usr/bin/git'));
  const linux = gitEnv({ PATH: '/snap/bin', LANGUAGE: 'de', LANG: 'de_DE.UTF-8', GIT_DIR: '/x' }, 'linux');
  assert.deepEqual([linux.PATH, linux.LANGUAGE, linux.LC_ALL, linux.GIT_DIR], ['/snap/bin:/usr/local/bin:/usr/bin:/bin', undefined, 'C.UTF-8', undefined]);
  const onWindows = gitEnv({ Path: 'C:\\Windows;C:\\Tools' }, 'win32');
  assert.deepEqual([onWindows.Path, 'PATH' in onWindows], ['C:\\Windows;C:\\Tools', false]);
  const ssh = (env) => [env.SSH_ASKPASS, env.SSH_ASKPASS_REQUIRE];
  assert.deepEqual(ssh(onWindows), ['false', 'force'], 'ssh does not wait for a passphrase');
  assert.deepEqual(ssh(gitEnv({ SSH_ASKPASS: 'C:\\ask.exe' }, 'win32')), ['C:\\ask.exe', 'force']);
  assert.deepEqual(ssh(linux), [undefined, undefined]);
});

test("changes of the user's own are left alone", async () => {
  await call('/github/save', solution());
  fs.writeFileSync(path.join(repo, FILE), 'my notes');
  const res = await call('/github/save', solution({ code: 'other' }));
  assert.equal(res.ok, false);
  assert.match(res.error, /not committed/);
  assert.equal(fs.readFileSync(path.join(repo, FILE), 'utf8'), 'my notes');
});

test('a commit that fails leaves everything as it was', async () => {
  const hook = path.join(repo, '.git/hooks/pre-commit');
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.writeFileSync(hook, '#!/bin/sh\necho "not today" >&2\nexit 1\n', { mode: 0o755 });
  const res = await call('/github/save', solution());
  assert.match(res.error, /not today/);
  assert.equal(git(repo, 'status', '--porcelain'), '');
  assert.equal(fs.existsSync(path.join(repo, FILE)), false);
});

test('ignored files, links and odd names', async () => {
  fs.writeFileSync(path.join(repo, '.gitignore'), 'codeforces/\n');
  assert.match((await call('/github/save', solution())).error, /ignored/);
  const outside = path.join(dataDir, `outside-${count}`);
  fs.mkdirSync(outside);
  fs.symlinkSync(outside, path.join(repo, 'atcoder'), 'junction');
  assert.match((await call('/github/save', solution({ judge: 'atcoder' }))).error, /link/);
  assert.deepEqual(fs.readdirSync(outside), []);
  const res = await call('/github/save', solution({ judge: '../..', contest: '../x', index: '-A', name: 'a/b "c" $(d) Ü' }));
  assert.equal(res.file, 'judge/x/A_a_b_c_d_U.cpp', res.error);
  assert.equal((await call('/github/save', solution({ ext: '/../x' }))).ok, false);
});

test('pushing sends this branch, never by force', async () => {
  await call('/github/save', solution());
  assert.deepEqual(await call('/github/push', { folder: repo }), { ok: true, pushed: true, remote: 'origin' });
  assert.equal(git(remote, 'log', '-1', '--format=%s', 'main'), 'Solve 1999C Showering (Codeforces)');

  const other = path.join(dataDir, `clone-${count}`);
  git(dataDir, 'clone', '-q', '-b', 'main', remote, other);
  git(other, 'commit', '-q', '--allow-empty', '-m', 'elsewhere');
  git(other, 'push', '-q', 'origin', 'main');
  await call('/github/save', solution({ code: 'new' }));
  const res = await call('/github/push', { folder: repo });
  assert.equal(res.pushed, false);
  assert.match(res.error, /git pull/);
  assert.equal(git(remote, 'log', '-1', '--format=%s', 'main'), 'elsewhere');
});

test('pushes without an upstream and goes where the branch goes', async () => {
  git(repo, 'switch', '-q', '-c', 'cp');
  await call('/github/save', solution());
  assert.equal((await call('/github/push', { folder: repo })).pushed, true);
  assert.equal(git(remote, 'rev-parse', 'cp'), git(repo, 'rev-parse', 'HEAD'));
  git(repo, 'remote', 'remove', 'origin');
  assert.deepEqual(await call('/github/push', { folder: repo }), { ok: true, pushed: false, noRemote: true });
});

test('the folder is described with what is missing', async () => {
  const state = async (folder) => (await call('/github/check', { folder })).state;
  const ok = await call('/github/check', { folder: repo });
  assert.deepEqual([ok.state, ok.branch, ok.name, ok.remote], ['ok', 'main', 'Ada', 'origin']);
  assert.equal(await state(path.join(dataDir, 'nowhere')), 'folder');
  fs.mkdirSync(path.join(dataDir, `plain-${count}`));
  assert.equal(await state(path.join(dataDir, `plain-${count}`)), 'repository');
  assert.equal(await state(path.join(repo, '.git')), 'repository');
  assert.equal((await call('/github/check', { folder: 'relative' })).ok, false);
  fs.writeFileSync(globalConfig, '');
  assert.equal(await state(repo), 'identity');
  assert.match((await call('/github/save', solution())).error, /name and email/);
  fs.writeFileSync(globalConfig, IDENTITY);
  git(repo, 'checkout', '-q', '--detach');
  assert.equal(await state(repo), 'branch');
});

test('git messages in plain words, and no login in an address', () => {
  assert.match(explain({ stderr: "fatal: could not read Username for 'https://github.com': terminal prompts disabled" }), /sign in/);
  assert.match(explain({ stderr: "fatal: unable to access 'https://x/': Could not resolve host: x" }), /connection/);
  assert.match(explain({ stderr: 'fatal: cannot do a partial commit during a merge.\n' }), /merge is not finished/);
  assert.match(explain({ timedOut: true }), /too long/);
  assert.equal(shownAddress('https://user:token@github.com/ada/cp.git'), 'github.com/ada/cp');
  assert.equal(shownAddress('git@github.com:ada/cp.git'), 'github.com/ada/cp');
});

// ---- Fair play ----

const NOW = Date.UTC(2026, 0, 1);
const HOUR = 3600000;

test('only what is surely over may be public', () => {
  assert.equal(mayPublish({ phase: 'over', endsAt: null }, NOW), true);
  assert.equal(mayPublish({ phase: 'running', endsAt: NOW - HOUR }, NOW), true, 'the page was opened during the contest');
  for (const phase of ['running', 'before', 'unknown']) assert.equal(mayPublish({ phase, endsAt: null }, NOW), false, phase);
  assert.equal(mayPublish({ phase: 'running', endsAt: NOW + 1 }, NOW), false);
  assert.equal(mayPublish({ phase: 'running', endsAt: NOW - 60000 }, NOW), false, 'rounds can be made longer');
});

test('what waits is judged again with what this page knows', () => {
  const holds = [{ key: 'a', contest: 'codeforces:1', phase: 'running', endsAt: NOW - HOUR }, { key: 'b', contest: 'codeforces:2', phase: 'unknown', endsAt: null }, { key: 'c', contest: 'codeforces:3', phase: 'running', endsAt: NOW + HOUR }];
  const keys = (here, contest) => stillHeld(holds, here, contest, NOW).map((h) => h.key).join('');
  assert.equal(keys('codeforces:9', { phase: 'over', endsAt: null }), 'bc');
  assert.equal(keys('codeforces:2', { phase: 'over', endsAt: null }), 'c');
  assert.equal(keys('codeforces:1', { phase: 'running', endsAt: NOW + HOUR }), 'abc', 'the round was made longer');
  assert.equal(keys('codeforces:3', { phase: 'unknown', endsAt: null }), 'bc');
});

let store;
globalThis.chrome = { runtime: { id: 'x' }, storage: { local: { get: (keys, done) => done(Object.fromEntries(keys.map((k) => [k, structuredClone(store[k])]))), set: (values, done) => { Object.assign(store, structuredClone(values)); done(); } } } };

function page(index, contest, settings = {}) {
  const toasts = [];
  const panel = {
    site: { id: 'codeforces', name: 'Codeforces' }, toasts,
    problem: { key: `contest:1999:${index}`, contestId: '1999', index, title: `${index}. Task ${index}`, kind: 'contest', problemUrl: `https://codeforces.com/contest/1999/problem/${index}` },
    settings: { githubSync: true, githubPush: true, githubFolder: repo, ...settings },
    root: { querySelector: () => null }, toast: (t) => toasts.push(t), daemon: call,
  };
  const repository = new Repository(panel);
  repository.contest = async () => contest;
  repository.wakeUp = () => {};
  return { repository, toasts };
}
const accepted = { solved: true, byHand: false };

test('a solution of a running contest stays on this Mac until it is over, and holds back all others', async () => {
  store = {};
  const running = { phase: 'running', endsAt: Date.now() + HOUR };
  const a = page('A', running);
  await a.repository.save('a', 'cpp', accepted);
  assert.deepEqual(log(), ['Solve 1999A Task A (Codeforces)', 'start']);
  assert.deepEqual(log(remote), ['start']);
  assert.match(a.toasts[0].description, /once the contest is over/);

  const b = page('B', { phase: 'over', endsAt: null });
  b.repository.contestKey = 'codeforces:1';
  await b.repository.save('b', 'cpp', accepted);
  assert.deepEqual(log(remote), ['start'], 'the branch would have taken the other one along');

  await page('C', running).repository.catchUp();
  assert.deepEqual(log(remote), ['start']);
  const later = page('C', { phase: 'over', endsAt: null });
  await later.repository.catchUp();
  assert.equal(log(remote).length, 3);
  assert.match(later.toasts[0].description, /1999A Task A went to origin/);
  await later.repository.catchUp();
  assert.equal(later.toasts.length, 1, 'said once');
});

test('unknown waits until the user or a later page knows; one that is known to be on cannot be released', async () => {
  store = {};
  await page('A', { phase: 'unknown', endsAt: null }).repository.save('a', 'cpp', accepted);
  const other = page('B', { phase: 'unknown', endsAt: null });
  await other.repository.catchUp();
  assert.deepEqual(log(remote), ['start']);
  await page('B', { phase: 'running', endsAt: null }).repository.save('b', 'cpp', accepted);
  Object.assign(store['cfse:github:holds'].find((h) => h.key.endsWith('A')), { contest: 'codeforces:7', phase: 'unknown' });
  other.repository.contest = async () => ({ phase: 'running', endsAt: null });
  await other.repository.release();
  assert.deepEqual(log(remote), ['start']);
  other.repository.contest = async () => ({ phase: 'over', endsAt: null });
  await other.repository.release();
  assert.equal(log(remote).length, 3);
});

test('a push that fails keeps the commit and goes out with the next one', async () => {
  store = {};
  const over = { phase: 'over', endsAt: null };
  fs.renameSync(remote, `${remote}.away`);
  const first = page('A', over);
  await first.repository.save('a', 'cpp', accepted);
  assert.match(first.toasts[0].title, /not pushed/);
  assert.equal(log().length, 2);
  fs.renameSync(`${remote}.away`, remote);
  const second = page('B', over);
  await second.repository.save('b', 'cpp', accepted);
  assert.equal(second.toasts[0].description, 'codeforces/1999/B_Task_B.cpp, pushed to origin');
  assert.equal(log(remote).length, 3);
  await second.repository.save('b', 'cpp', accepted);
  assert.equal(second.toasts.length, 1, 'the same solution again is no news');
});

test('without pushing nothing leaves this Mac, and a failed save holds nothing', async () => {
  store = {};
  await page('A', { phase: 'over', endsAt: null }, { githubPush: false }).repository.save('a', 'cpp', accepted);
  assert.deepEqual(log(remote), ['start']);
  const bad = page('B', { phase: 'running', endsAt: null }, { githubFolder: path.join(dataDir, 'nowhere') });
  await bad.repository.save('b', 'cpp', accepted);
  assert.match(bad.toasts[0].title, /Not saved/);
  assert.deepEqual(store['cfse:github:holds'], []);
});

test('names of problems', () => {
  assert.deepEqual(describeProblem({ id: 'atcoder' }, { contestId: 'abc300', index: 'C', name: 'Cross', title: 'C. Cross', label: 'ABC300 C', kind: 'atcoder' }), { judge: 'atcoder', contest: 'abc300', index: 'C', name: 'Cross', label: 'ABC300 C Cross' });
  assert.equal(describeProblem({ id: 'codeforces' }, { contestId: '100001', index: 'A', title: 'A. X', kind: 'gym' }).contest, 'gym100001');
});
