import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { COMPUTER, IS_LINUX, IS_MAC, IS_WINDOWS, OWN_GROUP, expandHome, killTree } from '../platform.js';

const MAX_FILE_BYTES = 2 * 1024 * 1024;
/** An editor empties a file before it writes it. A file changed this recently is read again, so that half of one never arrives. */
const SETTLE_MS = 80;
const LAUNCH_TIMEOUT_MS = 15000;
/** On Linux some editors stay in the foreground, as those from Flatpak do. One that still runs after this has started. */
const LAUNCH_GRACE_MS = 4000;

// ---- Folders and files. The routes for the repository use these too. ----

/** Windows opens a device in place of a file with one of these names, in every folder and with any ending. */
const isDevice = (name) => /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(name);

/** The folder of a setting as an absolute path, with `~` for the home folder. */
export function expandFolder(folder, platform = process.platform) {
  const windows = platform === 'win32';
  const text = expandHome(folder);
  if (!text) throw new Error('No folder is set.');
  // On Windows \code means another folder on every drive, and \\.\ is where the devices are. \\server\share is a folder.
  const whole = windows ? /^(?:[A-Za-z]:[\\/]|[\\/]{2}[^\\/.?])/.test(text) : path.posix.isAbsolute(text);
  if (!whole || text.includes('\0')) throw new Error(`Give the whole path of the folder, starting with ${windows ? 'a drive such as C:\\ or with ~' : '/ or ~'}.`);
  return (windows ? path.win32 : path.posix).resolve(text);
}

/** One file or folder name out of a title: plain letters, digits, `-`, `_` and `.`, never hidden and never a path. */
export function safeName(name, fallback = '', platform = process.platform) {
  const safe = String(name ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/['’]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/_{2,}/g, '_').replace(/^[._-]+|[_.-]+$/g, '').slice(0, 100);
  return (platform === 'win32' && isDevice(safe) ? safe.replace(/^[^.]+/, '$&_') : safe) || fallback;
}

const lstat = (file) => fs.lstatSync(file, { throwIfNoEntry: false });

/**
 * The path of a file inside a folder, given as names. The folder itself may be a link, as the user chose it, but nothing below it may
 * be one: that could lead out of the folder. With `create`, missing folders are made.
 */
export function fileInside(folder, names, { create = false, platform = process.platform } = {}) {
  const base = expandFolder(folder);
  if (create) fs.mkdirSync(base, { recursive: true });
  let at = fs.existsSync(base) ? fs.realpathSync(base) : base;
  names.forEach((name, i) => {
    // Windows leaves out dots at the end, so that the name would mean another file.
    const plain = typeof name === 'string' && /^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(name) && !(platform === 'win32' && (isDevice(name) || name.endsWith('.')));
    if (!plain) throw new Error(`“${name}” cannot be used as a file name.`);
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
  // Windows has no O_NOFOLLOW. There only the look at the file in fileInside keeps links out.
  const { O_WRONLY, O_CREAT, O_TRUNC, O_NOFOLLOW = 0 } = fs.constants;
  const fd = fs.openSync(file, O_WRONLY | O_CREAT | O_TRUNC | O_NOFOLLOW, 0o644);
  try {
    fs.writeFileSync(fd, code, 'utf8');
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Runs a program with a list of arguments, never through a shell, and never leaves it running.
 * Only with `mayStay` it goes on after the timeout. Then nothing it prints is read, as it could not print any more once the runner ends.
 */
export function runCommand(command, args, { env = process.env, timeoutMs = 20000, mayStay = false } = {}) {
  return new Promise((resolve) => {
    // A group of its own: it can be stopped with its children, and has no terminal in which to ask for a password.
    // Windows ends the children of a program with it, unless they are detached.
    const child = spawn(command, args, { ...OWN_GROUP, ...(mayStay ? { detached: true } : {}), env, stdio: mayStay ? 'ignore' : ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      if (mayStay) {
        child.unref();
        done(-1);
        return;
      }
      // Politely first, so that git can take its lock files away. Windows has no such signal.
      if (!IS_WINDOWS) killTree(child, 'SIGTERM');
      setTimeout(() => killTree(child), IS_WINDOWS ? 0 : 1500).unref();
    }, timeoutMs);
    const done = (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    };
    child.stdout?.on('data', (d) => { stdout += d; });
    child.stderr?.on('data', (d) => { stderr += d; });
    child.on('error', (err) => { stderr += err.message; done(-1); });
    child.on('close', (code) => done(code ?? -1));
    // An editor that was just started may keep the pipes open for as long as it runs, so `close` never comes.
    child.on('exit', (code) => setTimeout(() => {
      child.stdout?.destroy();
      child.stderr?.destroy();
      done(code ?? -1);
    }, 500));
  });
}

/** What a systemd that knows the desktop adds: the screen for editors, and the keys for ssh and git. */
const SESSION_NAMES = ['DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'XDG_CURRENT_DESKTOP', 'XDG_SESSION_TYPE', 'DBUS_SESSION_BUS_ADDRESS', 'SSH_AUTH_SOCK'];

/** The lines `NAME=value` of `systemctl --user show-environment` that matter here. Values with odd characters are in quotes, and left out. */
export const parseSession = (text) => Object.fromEntries(text.split('\n').map((line) => /^(\w+)=([^$'"].*)$/.exec(line)).filter((m) => m && SESSION_NAMES.includes(m[1])).map((m) => [m[1], m[2]]));

/** The environment of the runner. On Linux it may have started before the desktop, so what it missed is asked for. */
export async function sessionEnv() {
  if (!IS_LINUX) return process.env;
  const { code, stdout } = await runCommand('systemctl', ['--user', 'show-environment'], { timeoutMs: 2000 });
  return { ...(code === 0 ? parseSession(stdout) : {}), ...process.env };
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
  { name: 'VS Code', app: 'Visual Studio Code', command: 'code', folder: 'Microsoft VS Code', flatpak: 'com.visualstudio.code' },
  { name: 'Cursor', app: 'Cursor', command: 'cursor', folder: 'cursor' },
  { name: 'VSCodium', app: 'VSCodium', command: 'codium', folder: 'VSCodium', flatpak: 'com.vscodium.codium' },
];

const macCommands = ({ name, app, command }, { home, exists }) => [
  ...['/opt/homebrew/bin', '/usr/local/bin', `/Applications/${app}.app/Contents/Resources/app/bin`, `${home}/Applications/${app}.app/Contents/Resources/app/bin`]
    .map((dir) => path.posix.join(dir, command)).filter((file) => exists(file)).map((file) => ({ name, command: file, args: [] })),
  { name, command: '/usr/bin/open', args: ['-a', app] },
];

function linuxCommands({ name, command, flatpak }, { home, exists, env }) {
  const folders = [...(env.PATH || '').split(':').filter((dir) => dir.startsWith('/')), '/usr/bin', '/usr/local/bin', '/snap/bin', `/usr/share/${command}/bin`, `${home}/.local/bin`];
  const files = [
    ...folders.map((dir) => path.posix.join(dir, command)),
    ...(flatpak ? ['/var/lib/flatpak', `${home}/.local/share/flatpak`].map((dir) => `${dir}/exports/bin/${flatpak}`) : []),
  ];
  return [...new Set(files)].filter((file) => exists(file)).map((file) => ({ name, command: file, args: [] }));
}

/**
 * Windows has a code.cmd, and such files only run in a shell, where names of files could be commands. So the one thing
 * it does is done here: it starts Code.exe as Node with a cli.js. Where both are differs from version to version.
 */
export function readShim(file, text) {
  const [, program, script] = /"%~dp0([^"%]+\.exe)"\s+"%~dp0([^"%]+\.js)"/i.exec(text) || [];
  if (!program) return null;
  const at = (relative) => path.win32.join(path.win32.dirname(file), relative);
  return { command: at(program), args: [at(script)], env: { ELECTRON_RUN_AS_NODE: '1' } };
}

function windowsCommands({ name, command, folder }, { home, exists, env, read }) {
  const { join, isAbsolute } = path.win32;
  const places = [env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Programs'), env.ProgramFiles, env.ProgramW6432, env['ProgramFiles(x86)']].filter(Boolean);
  const folders = [
    ...places.flatMap((dir) => [join(dir, folder, 'bin'), join(dir, folder, 'resources', 'app', 'bin')]),
    join(home, 'scoop', 'apps', command === 'code' ? 'vscode' : command, 'current', 'bin'),
    ...(env.Path ?? env.PATH ?? '').split(';').map((dir) => dir.replaceAll('"', '')).filter((dir) => isAbsolute(dir)),
  ];
  const shims = [...new Set(folders.map((dir) => join(dir, `${command}.cmd`)))].filter((file) => exists(file)).map((file) => readShim(file, read(file)));
  return shims.filter((shim) => shim && [shim.command, ...shim.args].every((file) => exists(file))).map((shim) => ({ name, ...shim }));
}

/** Everything that may open a file, best first. CFSE_EDITOR_COMMAND names another program, for tests and other editors. */
export function editorCommands(home = os.homedir(), exists = fs.existsSync, { platform = process.platform, env = process.env, read = (file) => fs.readFileSync(file, 'utf8') } = {}) {
  const own = process.env.CFSE_EDITOR_COMMAND;
  if (own) return [{ name: 'your editor', command: own, args: [] }];
  const commands = { darwin: macCommands, win32: windowsCommands }[platform] || linuxCommands;
  return EDITORS.flatMap((editor) => commands(editor, { home, exists, env, read }));
}

export async function openRoute({ folder, fileName }) {
  const file = fileInside(folder, [fileName]);
  if (!lstat(file)) throw new Error(`${file} is not there any more.`);
  const session = await sessionEnv();
  for (const { name, command, args, env } of editorCommands()) {
    const { code, timedOut } = await runCommand(command, [...args, file], { env: { ...session, ...env }, timeoutMs: IS_LINUX ? LAUNCH_GRACE_MS : LAUNCH_TIMEOUT_MS, mayStay: !IS_MAC });
    if (code === 0 || (!IS_MAC && timedOut)) return { editor: name, path: file };
  }
  return { ok: false, missing: true, error: `VS Code was not found on this ${COMPUTER}. Install it, or Cursor or VSCodium, and try again.` };
}

export const vscodeRoutes = [
  { method: 'POST', path: '/vscode/read', handle: ({ body }) => readRoute(body) },
  { method: 'POST', path: '/vscode/write', handle: ({ body }) => writeRoute(body) },
  { method: 'POST', path: '/vscode/open', handle: ({ body }) => openRoute(body) },
];
