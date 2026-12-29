import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';

/**
 * Stands in for launchctl and systemctl in install.test.mjs: starts the runner from the plist or the unit as the real
 * ones would, with only the environment it gives.
 *
 *   node install-services.mjs <launchctl|systemctl> <file for the calls> <file for the pid> <arguments>
 */
const [name, log, pidFile, ...args] = process.argv.slice(2);

/** What launchd reads. */
function readPlist(file) {
  const job = JSON.parse(execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', file], { encoding: 'utf8' }));
  return { command: job.ProgramArguments, env: job.EnvironmentVariables, logs: [job.StandardOutPath, job.StandardErrorPath] };
}

/** What systemd reads, by the rules of systemd.syntax(7) and systemd.service(5) that install.sh relies on. */
function readUnit(file) {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  const double = (text, sign) => text.replace(/([%$])(.)/g, (both, one, two) => {
    if (one !== sign) return both;
    if (two !== sign) throw new Error(`${both} stands for something else`);
    return sign;
  });
  const words = (key) => lines.filter((line) => line.startsWith(`${key}=`)).map((line) =>
    [...line.slice(key.length + 1).matchAll(/"((?:\\.|[^"\\])*)"/g)].map((m) => double(m[1].replace(/\\(.)/g, '$1'), '%')));
  const [program, ...rest] = words('ExecStart')[0];
  const env = Object.fromEntries(words('Environment').map(([word]) => [word.slice(0, word.indexOf('=')), word.slice(word.indexOf('=') + 1)]));
  return { command: [program, ...rest.map((word) => double(word, '$'))], env, logs: [] };
}

const running = () => (fs.existsSync(pidFile) ? Number(fs.readFileSync(pidFile, 'utf8')) : 0);
function stop() {
  try { process.kill(running()); } catch { /* gone */ }
  fs.rmSync(pidFile);
}
function start({ command: [file, ...rest], env, logs }) {
  const out = logs.length ? logs.map((f) => fs.openSync(f, 'a')) : ['ignore', 'ignore'];
  const child = spawn(file, rest, { detached: true, stdio: ['ignore', ...out], env: { HOME: process.env.HOME, ...env } });
  fs.writeFileSync(pidFile, String(child.pid));
  child.unref();
}

const calls = {
  launchctl([command, , plist]) {
    if (command === 'print') return running() ? 0 : 113;
    if (command === 'bootout') {
      if (!running()) return 3;
      stop();
    }
    if (command === 'bootstrap') {
      if (running()) return 5;
      start(readPlist(plist));
    }
    return 0;
  },
  systemctl(all) {
    const [, command, option, unit] = all.filter((arg) => arg !== '--quiet');
    // As the real one, --now does nothing to a service that already runs
    if (command === 'enable' && option === '--now' && !running()) start(readUnit(`${process.env.HOME}/.config/systemd/user/${unit}`));
    if (command === 'disable' && option === '--now' && running()) stop();
    return 0;
  },
};

fs.appendFileSync(log, `${name} ${args.join(' ')}\n`);
process.exitCode = calls[name](args);
