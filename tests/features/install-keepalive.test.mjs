import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { dataDir } from './helpers.mjs';

/** keepalive.js starts the runner again where the system does not: on Windows, and on Linux without systemd. */
const HOST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../native-host');
const started = [];
after(() => started.forEach((child) => child.kill('SIGKILL')));

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function until(what, check) {
  for (let i = 0; i < 100; i += 1) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.fail(`${what} did not happen`);
}

/** A made-up user, with a server.js that writes down who it is, or with the real runner. */
function user(name, { server, env = {} } = {}) {
  const home = path.join(dataDir, name);
  const data = path.join(home, '.cf-side-editor');
  const folder = server ? path.join(home, 'native-host') : HOST;
  fs.mkdirSync(data, { recursive: true });
  if (server) {
    fs.mkdirSync(folder);
    fs.copyFileSync(path.join(HOST, 'keepalive.js'), path.join(folder, 'keepalive.js'));
    fs.writeFileSync(path.join(folder, 'package.json'), '{"type":"module"}');
    fs.writeFileSync(path.join(folder, 'server.js'), `import fs from 'node:fs';\nfs.appendFileSync(process.env.STARTS, process.pid + '\\n');\n${server}`);
  }
  const starts = path.join(home, 'starts');
  fs.writeFileSync(starts, '');
  fs.writeFileSync(path.join(data, 'keepalive.json'), JSON.stringify({ env: { STARTS: starts, ...env } }));
  const pidFile = path.join(data, 'keepalive.pid');
  const options = { env: { ...process.env, HOME: home, USERPROFILE: home }, stdio: 'ignore' };
  return {
    folder,
    pidFile,
    log: (file) => (fs.existsSync(path.join(data, file)) ? fs.readFileSync(path.join(data, file), 'utf8') : ''),
    keeper: () => Number(fs.existsSync(pidFile) && fs.readFileSync(pidFile, 'utf8')),
    servers: () => fs.readFileSync(starts, 'utf8').split('\n').filter(Boolean).map(Number),
    start() {
      const child = spawn(process.execPath, [path.join(folder, 'keepalive.js')], options);
      started.push(child);
      return child;
    },
    background: () => spawnSync(process.execPath, [path.join(folder, 'keepalive.js'), '--background'], { ...options, timeout: 10000 }),
  };
}

const STAYS = "process.on('disconnect', () => process.exit()); setInterval(() => {}, 1000);";

test('a runner that crashed is started again', async () => {
  const me = user('crash', { server: STAYS });
  const child = me.start();
  await until('the first start', () => me.servers().length === 1);
  assert.equal(me.keeper(), child.pid);
  process.kill(me.servers()[0], 'SIGKILL');
  await until('the second start', () => me.servers().length === 2);
  assert.ok(alive(me.servers()[1]));
  fs.rmSync(me.pidFile);
  await until('the end', () => child.exitCode === 0);
  assert.ok(!alive(me.servers()[1]), 'the runner ends too');
});

test('the pause grows when the runner cannot start at all', async () => {
  const me = user('broken', { server: "console.error('broken'); process.exit(1);" });
  const child = me.start();
  await until('the third start', () => me.servers().length === 3);
  await new Promise((resolve) => setTimeout(resolve, 2500));
  assert.equal(me.servers().length, 3, 'the fourth takes four seconds');
  assert.equal(me.log('daemon.err.log'), 'broken\n'.repeat(3));
  fs.rmSync(me.pidFile);
  await until('the end', () => child.exitCode === 0);
});

test('a newer one takes over, in the background too', async () => {
  const me = user('newer', { server: STAYS });
  const old = me.start();
  await until('the first start', () => me.servers().length === 1);
  const res = me.background();
  assert.equal(res.status, 0, 'returns at once');
  await until('the end of the old one', () => old.exitCode === 0);
  await until('the second start', () => me.servers().length === 2);
  const [first, second] = me.servers();
  assert.ok(!alive(first) && alive(second));
  const keeper = me.keeper();
  assert.ok(alive(keeper) && keeper !== old.pid, 'the old one leaves the file of the new one alone');
  fs.rmSync(me.pidFile);
  await until('the end', () => !alive(keeper) && !alive(second));
});

test('it ends when its folder is deleted', async () => {
  const me = user('deleted', { server: STAYS });
  const child = me.start();
  await until('the first start', () => me.servers().length === 1);
  fs.rmSync(me.folder, { recursive: true });
  process.kill(me.servers()[0], 'SIGKILL');
  await until('the end', () => child.exitCode === 0);
  assert.ok(!fs.existsSync(me.pidFile));
});

test('the real runner answers, ends with it, and says when its port is taken', async () => {
  const other = http.createServer().listen(0, '127.0.0.1').unref();
  await new Promise((resolve) => other.once('listening', resolve));
  const { port } = other.address();
  const me = user('real', { env: { CFSE_PORT: String(port), CFSE_TOKEN: 'secret' } });
  const ping = () => fetch(`http://127.0.0.1:${port}/ping`, { headers: { 'X-CFSE-Token': 'secret', Connection: 'close' } }).then((res) => res.json(), () => null);
  const child = me.start();
  await until('the message', () => me.log('daemon.err.log').includes(`port ${port} is already taken`));
  other.close();
  await until('an answer', async () => (await ping())?.type === 'pong');
  assert.match(me.log('daemon.log'), /listening on/);
  fs.rmSync(me.pidFile);
  await until('the end', () => child.exitCode === 0);
  assert.equal(await ping(), null);
});
