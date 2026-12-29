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
  return [...new Set(files)].filter((file) => fs.statSync(file, { throwIfNoEntry: false })?.isFile());
}

/**
 * Options of `spawn` for something that `killTree` can stop with all its children. A detached process has a group of its
 * own, but on Windows it would open a console window instead, and taskkill finds the children there without a group.
 */
export const OWN_GROUP = { detached: !IS_WINDOWS, windowsHide: true };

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

/** Text goes in and out as UTF-8. Not every Linux has en_US, and C.UTF-8 is missing on macOS. */
export const UTF8_ENV = IS_WINDOWS ? { PYTHONUTF8: '1' } : IS_MAC ? { LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8' } : { LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' };

/** `~/x`, and on Windows also `~\x`, with the home folder in place of `~`. */
export const expandHome = (text) => String(text ?? '').trim().replace(IS_WINDOWS ? /^~(?=[\\/]|$)/ : /^~(?=\/|$)/, () => os.homedir());
