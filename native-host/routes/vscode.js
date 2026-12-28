import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MAX_FILE_BYTES = 2 * 1024 * 1024;
/** An editor empties a file before it writes it. A file changed this recently is read again, so that half of one never arrives. */
const SETTLE_MS = 80;
const LAUNCH_TIMEOUT_MS = 15000;

// ---- Folders and files. The routes for the repository use these too. ----

/** The folder of a setting as an absolute path, with `~` for the home folder. */
export function expandFolder(folder) {
  const text = String(folder ?? '').trim().replace(/^~(?=\/|$)/, os.homedir());
  if (!text) throw new Error('No folder is set.');
  if (!path.isAbsolute(text) || text.includes('\0')) throw new Error('Give the whole path of the folder, starting with / or ~.');
  return path.resolve(text);
}

/** One file or folder name out of a title: plain letters, digits, `-`, `_` and `.`, never hidden and never a path. */
export function safeName(name, fallback = '') {
  const safe = String(name ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/['’]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/_{2,}/g, '_').replace(/^[._-]+|[_.-]+$/g, '').slice(0, 100);
  return safe || fallback;
}

const lstat = (file) => fs.lstatSync(file, { throwIfNoEntry: false });

/**
 * The path of a file inside a folder, given as names. The folder itself may be a link, as the user chose it, but nothing below it may
 * be one: that could lead out of the folder. With `create`, missing folders are made.
 */
export function fileInside(folder, names, { create = false } = {}) {
  const base = expandFolder(folder);
  if (create) fs.mkdirSync(base, { recursive: true });
  let at = fs.existsSync(base) ? fs.realpathSync(base) : base;
  names.forEach((name, i) => {
    if (typeof name !== 'string' || !/^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(name)) throw new Error(`“${name}” cannot be used as a file name.`);
    at = path.join(at, name);
    const stat = lstat(at);
    const last = i === names.length - 1;
    if (stat?.isSymbolicLink()) throw new Error(`${at} is a link to another place, so nothing was written.`);
    if (stat && (last ? !stat.isFile() : !stat.isDirectory())) throw new Error(`${at} is not a ${last ? 'file' : 'folder'}.`);
    if (!stat && !last && create) fs.mkdirSync(at);
  });
  return at;
}

export function writeFileSafely(file, code) {
  const { O_WRONLY, O_CREAT, O_TRUNC, O_NOFOLLOW } = fs.constants;
  const fd = fs.openSync(file, O_WRONLY | O_CREAT | O_TRUNC | O_NOFOLLOW, 0o644);
  try {
    fs.writeFileSync(fd, code, 'utf8');
  } finally {
    fs.closeSync(fd);
  }
}

/** Runs a program with a list of arguments, never through a shell, and never leaves it running. */
export function runCommand(command, args, { env = process.env, timeoutMs = 20000 } = {}) {
  return new Promise((resolve) => {
    // A group of its own: it can be stopped with its children, and has no terminal in which to ask for a password.
    const child = spawn(command, args, { env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      const stop = (signal) => { try { process.kill(-child.pid, signal); } catch { /* it has ended */ } };
      stop('SIGTERM'); // politely first, so that git can take its lock files away
      setTimeout(() => stop('SIGKILL'), 1500).unref();
    }, timeoutMs);
    const done = (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    };
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', (err) => { stderr += err.message; done(-1); });
    child.on('close', (code) => done(code ?? -1));
    // An editor that was just started may keep the pipes open for as long as it runs, so `close` never comes.
    child.on('exit', (code) => setTimeout(() => {
      child.stdout.destroy();
      child.stderr.destroy();
      done(code ?? -1);
    }, 500));
  });
}

// ---- The file that the page and the editor share ----

const hashOf = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The file as it is, or null when there is none. */
async function readShared(file) {
  for (let i = 0; ; i++) {
    const stat = lstat(file);
    if (!stat) return null;
    if (stat.size > MAX_FILE_BYTES) throw new Error('The file is too large to sync.');
    if (i < 5 && Math.abs(Date.now() - stat.mtimeMs) < SETTLE_MS) {
      await sleep(SETTLE_MS);
      continue;
    }
    const bytes = fs.readFileSync(file);
    return { code: bytes.toString('utf8').replace(/^\uFEFF/, ''), hash: hashOf(bytes), changedAt: Math.round(stat.mtimeMs) };
  }
}

/** `hash` is what the page has seen last. The text is only sent when the file is another one now. */
export async function readRoute({ folder, fileName, hash = '' }) {
  const file = fileInside(folder, [fileName]);
  const found = await readShared(file);
  if (!found) return { exists: false, path: file };
  return found.hash === hash ? { exists: true, changed: false, path: file, hash } : { exists: true, changed: true, path: file, ...found };
}

/** Writes only over the version the page has seen (`hash`), or where there is no file yet. Otherwise the answer is that other version. */
export async function writeRoute({ folder, fileName, code, hash = '' }) {
  const text = String(code ?? '');
  if (Buffer.byteLength(text) > MAX_FILE_BYTES) throw new Error('The code is too large to sync.');
  const file = fileInside(folder, [fileName], { create: true });
  const found = await readShared(file);
  const next = hashOf(Buffer.from(text));
  if (found && found.hash !== hash && found.hash !== next) return { written: false, path: file, ...found };
  if (found?.hash !== next) writeFileSafely(file, text);
  return { written: true, path: file, hash: next };
}

// ---- Starting the editor ----

const EDITORS = [
  { name: 'VS Code', app: 'Visual Studio Code', command: 'code' },
  { name: 'Cursor', app: 'Cursor', command: 'cursor' },
  { name: 'VSCodium', app: 'VSCodium', command: 'codium' },
];

/** Everything that may open a file, best first. CFSE_EDITOR_COMMAND names another program, for tests and other editors. */
export function editorCommands(home = os.homedir(), exists = fs.existsSync) {
  const own = process.env.CFSE_EDITOR_COMMAND;
  if (own) return [{ name: 'your editor', command: own, args: [] }];
  return EDITORS.flatMap(({ name, app, command }) => [
    ...['/opt/homebrew/bin', '/usr/local/bin', `/Applications/${app}.app/Contents/Resources/app/bin`, `${home}/Applications/${app}.app/Contents/Resources/app/bin`]
      .map((dir) => path.join(dir, command)).filter((file) => exists(file)).map((file) => ({ name, command: file, args: [] })),
    { name, command: '/usr/bin/open', args: ['-a', app] },
  ]);
}

export async function openRoute({ folder, fileName }) {
  const file = fileInside(folder, [fileName]);
  if (!lstat(file)) throw new Error(`${file} is not there any more.`);
  for (const { name, command, args } of editorCommands()) {
    const { code } = await runCommand(command, [...args, file], { timeoutMs: LAUNCH_TIMEOUT_MS });
    if (code === 0) return { editor: name, path: file };
  }
  return { ok: false, missing: true, error: 'VS Code was not found on this Mac. Install it, or Cursor or VSCodium, and try again.' };
}

export const vscodeRoutes = [
  { method: 'POST', path: '/vscode/read', handle: ({ body }) => readRoute(body) },
  { method: 'POST', path: '/vscode/write', handle: ({ body }) => writeRoute(body) },
  { method: 'POST', path: '/vscode/open', handle: ({ body }) => openRoute(body) },
];
