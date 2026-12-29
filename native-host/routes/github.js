import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { COMPUTER, IS_MAC, IS_WINDOWS, TERMINAL, onPath } from '../platform.js';
import { expandFolder, fileInside, runCommand, safeName, sessionEnv, writeFileSafely } from './vscode.js';

const LOCAL_TIMEOUT_MS = 20000;
/** Hooks and signing belong to the user's setup and may take a while. */
const COMMIT_TIMEOUT_MS = 60000;
const PUSH_TIMEOUT_MS = 45000;
/** Where git is when PATH does not name it, as for a runner that starts with the system. */
export function gitCandidates(platform = process.platform, env = process.env, home = os.homedir()) {
  // /usr/bin/git is only a stand-in that asks to install the developer tools when they are missing, so the real one is named.
  if (platform === 'darwin') return ['/opt/homebrew/bin/git', '/usr/local/bin/git', '/Library/Developer/CommandLineTools/usr/bin/git', '/Applications/Xcode.app/Contents/Developer/usr/bin/git', '/usr/bin/git'];
  if (platform !== 'win32') return ['/usr/bin/git', '/usr/local/bin/git', '/bin/git'];
  const { join } = path.win32;
  return [
    ...[env.ProgramFiles, env.ProgramW6432, 'C:\\Program Files', env['ProgramFiles(x86)'], env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Programs')].filter(Boolean).map((dir) => join(dir, 'Git', 'cmd', 'git.exe')),
    join(home, 'scoop', 'apps', 'git', 'current', 'cmd', 'git.exe'),
  ];
}

const findGit = () => [...(IS_MAC ? [] : onPath('git')), ...gitCandidates()].find((file) => fs.existsSync(file));

/** The user's own setup, except that git must speak English and never wait for a password nobody can type. */
export function gitEnv(from = process.env, platform = process.platform) {
  const env = { ...from, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: platform === 'darwin' ? 'en_US.UTF-8' : 'C.UTF-8' };
  // Nobody can type the passphrase of a key either. On Windows ssh would wait for it, so it gets a program that says no.
  if (platform === 'win32') Object.assign(env, { SSH_ASKPASS: from.SSH_ASKPASS || 'false', SSH_ASKPASS_REQUIRE: from.SSH_ASKPASS_REQUIRE || 'force' });
  // LANGUAGE would win over LC_ALL.
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_PREFIX', 'LANGUAGE']) delete env[name];
  // For hooks and ssh. Git for Windows adds its own folders.
  const more = { darwin: ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'], win32: [] }[platform] || ['/usr/local/bin', '/usr/bin', '/bin'];
  if (more.length) env.PATH = [env.PATH, ...more].filter(Boolean).join(':');
  return env;
}

async function git(folder, args, timeoutMs = LOCAL_TIMEOUT_MS) {
  // Commits and pushes may need the keys of the user's session.
  const env = gitEnv(timeoutMs > LOCAL_TIMEOUT_MS ? await sessionEnv() : process.env);
  // With core.safecrlf git may refuse a file for its line breaks, or warn about them where its error is looked for.
  const res = await runCommand(findGit(), ['--literal-pathspecs', '-c', 'core.safecrlf=false', '-C', folder, ...args], { env, timeoutMs });
  return { ...res, ok: res.code === 0 && !res.timedOut, text: res.stdout.trim() };
}

/** What git said, in plain words and with a way out. */
export function explain({ stderr = '', stdout = '', timedOut = false } = {}) {
  const text = `${stderr}\n${stdout}`;
  if (timedOut) return 'Git took too long and was stopped.';
  if (/could not read (?:Username|Password)|Authentication failed|terminal prompts disabled|Permission denied \(|Invalid username or/i.test(text)) return `The remote did not accept your login. Run git push once in ${TERMINAL} to sign in.`;
  if (/Host key verification failed/i.test(text)) return `This ${COMPUTER} does not know the remote yet. Run git push once in ${TERMINAL} and confirm it.`;
  if (/\[rejected\]|non-fast-forward|fetch first/i.test(text)) return `The remote has commits that are not on this ${COMPUTER}. Run git pull in ${TERMINAL}.`;
  if (/Repository not found|does not appear to be a git repository|repository '.*' not found/i.test(text)) return 'The remote repository was not found. Check its address with git remote -v.';
  if (/Could not resolve host|unable to access|Connection (?:refused|timed out|reset)|Network is|Operation timed out/i.test(text)) return 'The remote could not be reached. Check your connection.';
  if (/index\.lock/.test(text)) return `Another git command is running in this folder. Try again in a moment${IS_WINDOWS ? ', or delete .git\\index.lock if none is' : ''}.`;
  if (/partial commit during a (\S+)/.test(text)) return `A ${text.match(/partial commit during a (\S+?)\.?\s/)?.[1] || 'merge'} is not finished in this folder. Finish it first.`;
  if (/dubious ownership/.test(text)) return `The folder belongs to another user of this ${COMPUTER}, so git does not use it.`;
  const line = text.split('\n').map((l) => l.replace(/^(?:fatal|error|remote):\s*/i, '').trim()).find(Boolean);
  return line ? `Git says: ${line.slice(0, 200)}` : 'Git failed without saying why.';
}

const config = async (folder, key) => (await git(folder, ['config', '--get', key])).text;

/** Where a push of this branch goes by the user's own settings: { remote, ref }, or null when there is no remote. */
async function pushTarget(folder, branch) {
  const remotes = (await git(folder, ['remote'])).text.split('\n').filter(Boolean);
  const upstream = await config(folder, `branch.${branch}.remote`);
  const wanted = (await config(folder, `branch.${branch}.pushRemote`)) || (await config(folder, 'remote.pushDefault')) || upstream;
  const remote = remotes.includes(wanted) ? wanted : remotes.length === 1 ? remotes[0] : remotes.includes('origin') ? 'origin' : '';
  if (!remote) return null;
  const merge = remote === upstream ? await config(folder, `branch.${branch}.merge`) : '';
  return { remote, ref: merge || `refs/heads/${branch}` };
}

/** An address without a login in it. */
export const shownAddress = (url) => url.replace(/^([a-z+]+:\/\/)[^/@]*@/i, '$1').replace(/^https?:\/\//, '').replace(/^git@([^:]+):/, '$1/').replace(/\.git$/, '');

/** `state` is 'ok' or what is missing: 'git', 'folder', 'repository', 'branch', 'identity' or 'other'. */
export async function inspect(folder) {
  let base = expandFolder(folder);
  if (!fs.existsSync(base) || !fs.statSync(base).isDirectory()) return { state: 'folder', folder: base };
  if (!findGit()) return { state: 'git', folder: base };
  base = fs.realpathSync(base);
  const inside = await git(base, ['rev-parse', '--is-inside-work-tree']);
  if (!inside.ok && !/not a git repository/i.test(inside.stderr)) return { state: 'other', folder: base, error: explain(inside) };
  if (inside.text !== 'true') return { state: 'repository', folder: base };
  const branch = (await git(base, ['symbolic-ref', '--short', '-q', 'HEAD'])).text;
  if (!branch) return { state: 'branch', folder: base };
  const [name, email, target] = await Promise.all([config(base, 'user.name'), config(base, 'user.email'), pushTarget(base, branch)]);
  const address = target ? shownAddress((await git(base, ['remote', 'get-url', target.remote])).text) : '';
  return { state: name && email ? 'ok' : 'identity', folder: base, branch, name, email, remote: target?.remote || '', address };
}

const PROBLEMS = {
  git: `Git is not installed on this ${COMPUTER}.`,
  folder: 'The folder of your repository does not exist.',
  repository: 'The folder is not a git repository.',
  branch: 'The repository is not on a branch. Switch to one with git switch.',
  identity: 'Git does not know your name and email yet.',
};

async function readyRepository(folder) {
  const found = await inspect(folder);
  if (found.state !== 'ok') throw new Error(found.error || PROBLEMS[found.state]);
  return found;
}

let queue = Promise.resolve();

/** Two commits at once would get in each other's way. */
function oneByOne(task) {
  const result = queue.then(task);
  queue = result.catch(() => {});
  return result;
}

/** Commits one solution, and nothing else the user may have changed or staged. */
export const saveRoute = ({ folder, judge, contest, index, name, ext, code, message }) => oneByOne(async () => {
  const repo = await readyRepository(folder);
  if (!/^\.[a-z]{1,5}$/.test(ext || '')) throw new Error('Unknown kind of file.');
  if (!String(code ?? '').trim()) throw new Error('There is no code to save.');
  const names = [safeName(judge, 'judge'), safeName(contest, 'contest'), `${[safeName(index), safeName(name)].filter(Boolean).join('_') || 'solution'}${ext}`];
  const file = names.join('/');
  const at = fileInside(repo.folder, names); // refuses links before anything is written
  if ((await git(repo.folder, ['check-ignore', '-q', '--', file])).ok) throw new Error(`${file} is ignored by the .gitignore of your repository.`);

  const text = String(code).endsWith('\n') ? String(code) : `${code}\n`;
  const before = fs.existsSync(at) ? fs.readFileSync(at) : null;
  const status = (await git(repo.folder, ['status', '--porcelain', '--untracked-files=all', '--', file])).stdout.slice(0, 2);
  // Git for Windows changes line breaks when it writes a file, and changes them back in a commit.
  const same = before?.toString('utf8').replaceAll('\r\n', '\n') === text.replaceAll('\r\n', '\n');
  if (same && !status) return { committed: false, file, branch: repo.branch };
  if (before && !same && status) throw new Error(`${file} has changes of yours that are not committed, so it was left alone.`);

  fileInside(repo.folder, names, { create: true });
  if (!same) writeFileSafely(at, text);
  const isNew = !(await git(repo.folder, ['ls-files', '--error-unmatch', '--', file])).ok;
  // Only makes the new file known to git. With its path named, the commit takes this file and leaves everything staged as it is.
  let step = isNew ? await git(repo.folder, ['add', '--intent-to-add', '--', file]) : { ok: true };
  if (step.ok) step = await git(repo.folder, ['commit', '--quiet', '-m', String(message || `Solve ${contest} ${index}`).replace(/\s+/g, ' ').trim(), '--only', '--', file], COMMIT_TIMEOUT_MS);
  if (!step.ok) {
    if (isNew) await git(repo.folder, ['rm', '--cached', '--quiet', '--force', '--', file]);
    if (before) writeFileSafely(at, before);
    else fs.rmSync(at, { force: true });
    throw new Error(explain(step));
  }
  return { committed: true, file, branch: repo.branch, commit: (await git(repo.folder, ['rev-parse', '--short', 'HEAD'])).text };
});

/** Pushes the current branch where it always goes. Never by force. */
export const pushRoute = ({ folder }) => oneByOne(async () => {
  const { folder: base, branch } = await readyRepository(folder);
  const target = await pushTarget(base, branch);
  if (!target) return { pushed: false, noRemote: true };
  const res = await git(base, ['push', target.remote, `HEAD:${target.ref}`], PUSH_TIMEOUT_MS);
  return res.ok ? { pushed: true, remote: target.remote } : { pushed: false, remote: target.remote, error: explain(res) };
});

export const githubRoutes = [
  { method: 'POST', path: '/github/check', handle: ({ body }) => inspect(body.folder) },
  { method: 'POST', path: '/github/save', handle: ({ body }) => saveRoute(body) },
  { method: 'POST', path: '/github/push', handle: ({ body }) => pushRoute(body) },
];
