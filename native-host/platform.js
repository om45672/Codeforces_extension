import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** What differs between macOS, Windows and Linux, in one place. Nothing here imports other files of the runner. */

export const IS_WINDOWS = process.platform === 'win32';
export const IS_MAC = process.platform === 'darwin';
export const IS_LINUX = !IS_WINDOWS && !IS_MAC;

/** The end of a program's file name. */
export const EXE = IS_WINDOWS ? '.exe' : '';
/** For messages: "on this Mac", "Run git pull in PowerShell". */
export const COMPUTER = IS_MAC ? 'Mac' : 'computer';
export const TERMINAL = IS_MAC ? 'Terminal' : IS_WINDOWS ? 'PowerShell' : 'a terminal';

/** Every program called `name` in the folders of PATH, best first, as absolute paths. */
export function onPath(name, env = process.env) {
  const folders = (env.PATH ?? env.Path ?? '').split(path.delimiter).map((dir) => dir.replace(/^"|"$/g, '')).filter((dir) => path.isAbsolute(dir));
  const files = folders.map((dir) => path.join(dir, name + (path.extname(name).toLowerCase() === EXE ? '' : EXE)));
  return [...new Set(files)].filter(isFile);
}

/** Asking about the placeholders for programs of the Microsoft Store is an error, and they are no programs. */
export function isFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

/**
 * Options of `spawn` for something that `killTree` can stop with all its children. A detached process has a group of its
 * own, but on Windows it would open a console window instead, and taskkill finds the children there without a group.
 */
export const OWN_GROUP = { detached: !IS_WINDOWS, windowsHide: true };

const PATIENCE = { tries: 10, ms: 50 };
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * Why Windows refused to start a program, in plain words, or '' when it is something else. `error` is what `spawn` threw,
 * or what measure.c printed. 5 is "access denied", 32 "in use", 225 and 226 are for viruses, 1260 and 4551 for rules
 * about which programs may run.
 */
export function whyRefused(error, platform = process.platform) {
  if (platform !== 'win32') return '';
  const refused = typeof error === 'string' ? /^Could not start the program \(error (?:5|32|225|226|1260|4551)\)\./.test(error) : ['UNKNOWN', 'EPERM', 'EACCES', 'EBUSY'].includes(error?.code);
  return refused ? 'Windows did not let the program start. Usually that is Smart App Control or an antivirus program, as both can stop programs that were made a moment ago. Windows Security shows which one under "App & browser control" and "Protection history".' : '';
}

/**
 * `spawn` for programs that were just compiled. Virus scanners on Windows hold on to those for a moment, so it tries again
 * for up to half a second. Throws an error with a readable message when Windows does not let the program start.
 */
export function startProgram(cmd, args, options, { platform = process.platform, start = spawn } = {}) {
  for (let left = PATIENCE.tries; ; left -= 1) {
    try {
      return start(cmd, args, options);
    } catch (err) {
      if (platform !== 'win32' || !left || !['EPERM', 'EACCES', 'EBUSY'].includes(err.code)) throw new Error(whyRefused(err, platform) || err.message, { cause: err });
      pause(PATIENCE.ms);
    }
  }
}

/** Stops a process started with OWN_GROUP and everything it started. */
export function killTree(child, signal = 'SIGKILL') {
  if (!child?.pid) return;
  if (IS_WINDOWS) {
    if (child.exitCode !== null || child.signalCode !== null) return;
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }).on('error', () => child.kill()).unref();
    return;
  }
  try {
    process.kill(-child.pid, signal);
  } catch {
    // nothing left to stop
  }
}

/** PATH with `dir` first, to be added to `env`. Windows usually calls it Path, and only one of the two may be there. */
export function pathWith(dir, env = process.env, platform = process.platform) {
  const name = (platform === 'win32' && Object.keys(env).find((key) => key.toUpperCase() === 'PATH')) || 'PATH';
  return { [name]: [dir, env[name]].filter(Boolean).join(platform === 'win32' ? ';' : ':') };
}

/** Windows holds on to the files of a program for a moment after it was stopped, and virus scanners to new ones. */
const RETRY = { maxRetries: 8, retryDelay: 40 };

/** Removes a temporary folder. One that cannot be removed is left for the system to clean up. */
export const removeFolder = (dir) => fs.promises.rm(dir, { recursive: true, force: true, ...RETRY }).catch(() => {});

/** Gives something that was built under another name its real one. Whoever builds the same at the same time may be first. */
export async function moveIntoPlace(from, to) {
  for (let tries = 0; ; tries += 1) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (err) {
      if (fs.existsSync(to)) return;
      if (tries >= RETRY.maxRetries || !['EPERM', 'EACCES', 'EBUSY'].includes(err.code)) throw err;
      await new Promise((resolve) => setTimeout(resolve, RETRY.retryDelay * (tries + 1)));
    }
  }
}

/** Windows has no signals: a program that crashes ends with one of these numbers. */
const CRASHES = {
  // Windows also says this now and then when the stack is full.
  0xc0000005: 'Used memory that does not belong to it, or the recursion is too deep (access violation)',
  0xc00000fd: 'The stack is full: the recursion never ends, or is too deep',
  0xc0000094: 'Integer division by zero',
  0xc0000095: 'Integer overflow in a division',
  0xc0000374: 'Damaged the heap, for example by writing past the end of an array',
  0xc0000409: 'Stopped itself, as abort() and a failed assert do',
  0xc000001d: 'Illegal instruction, for example after a function that returns nothing',
  0xc0000017: 'There was not enough memory',
  0xc0000135: 'Could not start: a DLL is missing',
  0xc0000139: 'Could not start: a DLL belongs to another compiler or version',
  0xc0000142: 'Could not start: a DLL did not load',
  0x80000003: 'Stopped at a breakpoint or a trap',
  0xe06d7363: 'Nothing catches an exception',
  0x20474343: 'Nothing catches an exception',
};

/** What an exit code of Windows says about a crash, or '' when the program ended by itself. */
export function crashReason(exitCode, platform = process.platform) {
  const code = platform === 'win32' && exitCode !== null ? exitCode >>> 0 : 0;
  return CRASHES[code] || (code >= 0xc0000000 ? `Crashed with code 0x${code.toString(16).toUpperCase()}` : '');
}

/** Text goes in and out as UTF-8. Not every Linux has en_US, and C.UTF-8 is missing on macOS. */
export const UTF8_ENV = IS_WINDOWS ? { PYTHONUTF8: '1' } : IS_MAC ? { LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8' } : { LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' };

/** `~/x`, and on Windows also `~\x`, with the home folder in place of `~`. */
export const expandHome = (text) => String(text ?? '').trim().replace(IS_WINDOWS ? /^~(?=[\\/]|$)/ : /^~(?=\/|$)/, () => os.homedir());
