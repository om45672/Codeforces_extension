#!/usr/bin/env node
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Starts server.js and starts it again whenever it ends, where the system has nothing that does it: on Windows, and on
 * Linux without systemd. install.ps1 and install.sh write its settings and let it start when you sign in.
 *
 *   node keepalive.js                stays and keeps the runner going
 *   node keepalive.js --background   does the same in the background without a window, and returns at once
 *
 * The number of the process is in keepalive.pid. Whoever removes or replaces that file ends this one within a second,
 * runner included. So a newer one takes over, and stopping works the same on Windows, which has no SIGTERM.
 */
const SELF = fileURLToPath(import.meta.url);
const SERVER = path.join(path.dirname(SELF), 'server.js');
const DATA_DIR = path.join(os.homedir(), '.cf-side-editor');
const PID_FILE = path.join(DATA_DIR, 'keepalive.pid');
const FIRST_PAUSE = 1000;
const LONGEST_PAUSE = 60000;
const MAX_LOG_BYTES = 1024 * 1024;

/** False only when the file is gone or names another process: it may be unreadable for a moment. */
function hasPlace() {
  try {
    const text = fs.readFileSync(PID_FILE, 'utf8').trim();
    return !text || text === String(process.pid);
  } catch (err) {
    return err.code !== 'ENOENT';
  }
}

function openLog(name) {
  const file = path.join(DATA_DIR, name);
  const big = (fs.statSync(file, { throwIfNoEntry: false })?.size || 0) > MAX_LOG_BYTES;
  return fs.openSync(file, big ? 'w' : 'a');
}

function keepRunning() {
  const { env } = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'keepalive.json'), 'utf8'));
  fs.writeFileSync(PID_FILE, `${process.pid}\n`);
  let server = null;
  let pause = FIRST_PAUSE;
  let ending = false;

  const start = () => {
    // The folder was deleted without uninstalling
    if (!fs.existsSync(SERVER)) end();
    if (ending) return;
    const logs = [openLog('daemon.log'), openLog('daemon.err.log')];
    const began = Date.now();
    // A hidden console, which the compilers and programs it starts share, so no window ever opens for them.
    server = spawn(process.execPath, [SERVER], { env: { ...process.env, ...env }, stdio: ['ignore', ...logs, 'ipc'], windowsHide: true });
    logs.forEach((fd) => fs.closeSync(fd));
    let over = false;
    const ended = () => {
      if (over) return;
      over = true;
      server = null;
      if (ending) leave();
      if (Date.now() - began > LONGEST_PAUSE) pause = FIRST_PAUSE;
      setTimeout(start, pause);
      pause = Math.min(pause * 2, LONGEST_PAUSE);
    };
    server.on('error', ended);
    server.on('exit', ended);
  };

  const leave = () => {
    try {
      if (fs.readFileSync(PID_FILE, 'utf8').trim() === String(process.pid)) fs.rmSync(PID_FILE);
    } catch {
      // already gone
    }
    process.exit(0);
  };

  const end = () => {
    if (ending) return;
    ending = true;
    if (!server) leave();
    // The runner stops what it started and then itself when this connection closes
    if (server.connected) server.disconnect();
    setTimeout(() => server?.kill('SIGKILL'), 3000);
  };

  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, end);
  setInterval(() => { if (!hasPlace()) end(); }, 1000);
  start();
}

fs.mkdirSync(DATA_DIR, { recursive: true });
// Windows does not let a folder be moved or deleted that a program works in
process.chdir(os.homedir());
if (process.argv.includes('--background')) spawn(process.execPath, [SELF], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
else keepRunning();
