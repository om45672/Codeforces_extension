import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** What install.test.mjs and install-windows.test.mjs share. */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const EXTENSION_ID = 'edekhijphildnmmepnonkohkobgidjam';
/** The port of your own runner, which no test may touch. */
const LIVE_PORT = 27125;

export const executable = (file, text) => fs.writeFileSync(file, text, { mode: 0o755 });

export const freePort = () => new Promise((resolve, reject) => {
  const server = http.createServer().listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close(() => (port === LIVE_PORT ? reject(new Error('the live port')) : resolve(port)));
  });
});

export const tokenIn = (folder) => JSON.parse(fs.readFileSync(path.join(folder, 'extension/local-token.json'), 'utf8')).token;

/** With a connection of its own, as the runner behind the port is replaced between two of them. */
export const ping = (port, token, id = EXTENSION_ID) => new Promise((resolve, reject) => {
  const headers = { 'X-CFSE-Token': token, Origin: `chrome-extension://${id}` };
  http.get({ host: '127.0.0.1', port, path: '/ping', headers, agent: false }, (res) => resolve(res.resume().statusCode)).on('error', reject);
});

/** The note at the end of an installation: about Python and Java when the runner does not find them, and else nothing. */
export async function checkNote(port, token, out) {
  const { toolchains } = await (await fetch(`http://127.0.0.1:${port}/ping`, { headers: { 'X-CFSE-Token': token, Connection: 'close' } })).json();
  for (const [language, name] of [['python', 'Python'], ['java', 'Java']]) {
    const way = toolchains.install[language];
    assert.equal(Boolean(way), !toolchains[language].available);
    if (way) assert.ok(out.includes(way.command || way.page || way.packages), out);
    else assert.ok(!out.includes(`  ${name}:`), out);
  }
  assert.equal(/Optional: /.test(out), !toolchains.python.available || !toolchains.java.available);
}

export const stopped = async (port) => {
  for (let i = 0; i < 50; i += 1) {
    if (await ping(port, 'x').then(() => false, () => true)) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
};

/** Lets the runner behind the port run code as the extension does, and gives its events one by one. */
async function* runCode(port, token, request) {
  const body = JSON.stringify({ runId: 'install', timeLimitMs: 10000, tests: [{ id: 'a', input: '20 22\n', expected: '42\n' }], ...request });
  const res = await fetch(`http://127.0.0.1:${port}/run`, { method: 'POST', body, headers: { 'X-CFSE-Token': token, 'Content-Type': 'application/json', Connection: 'close' } });
  let rest = '';
  for await (const part of res.body.pipeThrough(new TextDecoderStream())) {
    const lines = (rest + part).split('\n');
    rest = lines.pop();
    yield* lines.filter(Boolean).map((line) => JSON.parse(line));
  }
}

/** What an installation is for: C++ and Python run in it, and what still runs ends when the runner is stopped. */
export async function checkRunning(port, token, folder, stop) {
  const solve = async (request) => {
    let last;
    for await (const event of runCode(port, token, request)) last = event;
    assert.equal(last.overallVerdict, 'AC', JSON.stringify(last));
  };
  await solve({ language: 'cpp', code: '#include <iostream>\nint main() { int a, b; std::cin >> a >> b; std::cout << a + b << "\\n"; }' });
  await solve({ language: 'python', code: 'print(sum(map(int, input().split())))' });

  const file = path.join(folder, `pid of the endless one ${port}`);
  const endless = (async () => { for await (const event of runCode(port, token, { language: 'python', timeLimitMs: 30000, code: `import os\nopen(${JSON.stringify(file)}, "w").write(str(os.getpid()))\nwhile True: pass` })) assert.ok(event); })().catch(() => {});
  const wait = async (check) => { for (let i = 0; i < 100 && !check(); i += 1) await new Promise((resolve) => setTimeout(resolve, 100)); };
  const pid = () => Number(fs.existsSync(file) && fs.readFileSync(file, 'utf8'));
  const alive = () => { try { process.kill(pid(), 0); return true; } catch { return false; } };
  await wait(pid);
  assert.ok(pid() && alive(), 'the endless one runs');
  await stop();
  await endless;
  await wait(() => !alive());
  assert.ok(!alive(), 'and ends with the runner');
}
