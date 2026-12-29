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

export const stopped = async (port) => {
  for (let i = 0; i < 50; i += 1) {
    if (await ping(port, 'x').then(() => false, () => true)) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
};
