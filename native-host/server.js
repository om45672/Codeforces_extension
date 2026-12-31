#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DATA_DIR,
  createController,
  detectToolchains,
  executeRun,
  fullOutput,
  saveTemplatesToDisk,
  loadTemplatesFromDisk,
  saveSolutionToDisk,
  listHeadersOnDisk,
  readHeaderFromDisk,
  saveHeaderToDisk,
  deleteHeaderFromDisk,
  saveSnippetsToDisk,
  loadSnippetsFromDisk,
} from './runner.js';
import { sendInput } from './console.js';
import { clangdService } from './lsp.js';
import { ROUTES } from './routes/index.js';

const HOST_VERSION = '1.4.1';
const DEFAULT_PORT = 27125;
const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_TOKEN_FILE = path.join(DATA_DIR, 'server-token');
const DEFAULT_EXT_ID = 'edekhijphildnmmepnonkohkobgidjam';
const MAX_BODY_BYTES = 8 * 1024 * 1024;

let currentController = null;

function cancelActiveRun() {
  if (!currentController) return false;
  currentController.cancelled = true;
  if (typeof currentController.onCancel === 'function') {
    currentController.onCancel();
  }
  return true;
}

function loadToken(tokenFile) {
  if (process.env.CFSE_TOKEN) return process.env.CFSE_TOKEN.trim();
  if (!fs.existsSync(tokenFile)) return '';
  return fs.readFileSync(tokenFile, 'utf8').trim();
}

/** Installs from the Chrome Web Store bring a key of their own. Each line is the id of one and its key, see install.sh. */
function loadPaired(file) {
  if (!fs.existsSync(file)) return [];
  const lines = [...fs.readFileSync(file, 'utf8').matchAll(/^([a-p]{32}) ([0-9a-f]{32,64})\s*$/gm)];
  return lines.map(([, id, token]) => ({ id, token }));
}

function tokensEqual(provided, expected) {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (err) {
        reject(new Error(`Invalid JSON: ${err.message}`));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload, originHeader) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  };
  if (originHeader) {
    headers['Access-Control-Allow-Origin'] = originHeader;
    headers['Access-Control-Allow-Headers'] = 'Content-Type, X-CFSE-Token';
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
  }
  res.writeHead(statusCode, headers);
  res.end(JSON.stringify(payload));
}

/** Answers with one JSON event per line. Only one such run is active: a new one cancels the one before. */
async function streamRun(req, res, origin, handle) {
  const body = await readJsonBody(req);
  cancelActiveRun();
  const controller = createController();
  currentController = controller;
  res.writeHead(200, {
    'Content-Type': 'application/x-ndjson; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...(origin ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'Content-Type, X-CFSE-Token' } : {}),
  });

  let closed = false;
  res.on('close', () => {
    if (res.writableEnded) return;
    closed = true;
    controller.cancelled = true;
    controller.onCancel?.();
  });
  const emit = (event) => {
    if (!closed && !res.writableEnded) res.write(JSON.stringify(event) + '\n');
  };
  try {
    await handle(body, emit, controller);
  } catch (err) {
    emit({ type: 'run_error', runId: body.runId, error: err?.message || String(err) });
  } finally {
    if (currentController === controller) currentController = null;
    if (!res.writableEnded) res.end();
  }
}

export function createRunnerServer({
  expectedToken = '',
  paired = [],
  allowedOrigins = new Set([`chrome-extension://${DEFAULT_EXT_ID}`]),
  allowedPort = null,
} = {}) {
  const origins = new Set([...allowedOrigins, ...paired.map(({ id }) => `chrome-extension://${id}`)]);
  const tokens = [expectedToken, ...paired.map(({ token }) => token)];
  return http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${DEFAULT_HOST}`);
    const origin = req.headers.origin || '';
    const hostHeader = (req.headers.host || '').toLowerCase();

    // Reject DNS-rebinding Host headers
    if (allowedPort !== null) {
      const okHosts = new Set([
        `127.0.0.1:${allowedPort}`,
        `localhost:${allowedPort}`,
      ]);
      if (hostHeader && !okHosts.has(hostHeader)) {
        sendJson(res, 403, { ok: false, error: 'Forbidden host' });
        return;
      }
    }

    // Reject untrusted browser origins (allow empty Origin for CLI/health checks with valid token)
    if (origin && !origins.has(origin)) {
      sendJson(res, 403, { ok: false, error: 'Forbidden origin' });
      return;
    }

    if (req.method === 'OPTIONS') {
      sendJson(res, 204, {}, origin || undefined);
      return;
    }

    // Require shared secret token on every endpoint
    const providedToken = String(req.headers['x-cfse-token'] || '');
    if (!tokens.some((token) => tokensEqual(providedToken, token))) {
      sendJson(res, 401, { ok: false, error: 'Unauthorized: invalid or missing runner token' }, origin || undefined);
      return;
    }

    try {
      if (req.method === 'GET' && url.pathname === '/ping') {
        const refresh = url.searchParams.get('refresh') === '1';
        const toolchains = detectToolchains(refresh);
        sendJson(
          res,
          200,
          {
            type: 'pong',
            ok: true,
            version: HOST_VERSION,
            mode: 'daemon',
            platform: `${process.platform}-${process.arch}`,
            nodeVersion: process.version,
            toolchains,
          },
          origin || undefined
        );
        return;
      }

      if (req.method === 'POST' && url.pathname === '/cancel') {
        const cancelled = cancelActiveRun();
        sendJson(res, 200, { type: 'cancel_ack', ok: true, cancelled }, origin || undefined);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/templates/save') {
        const body = await readJsonBody(req);
        const result = saveTemplatesToDisk(body.templates);
        sendJson(res, 200, { type: 'save_templates_result', ok: true, ...result }, origin || undefined);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/templates/load') {
        const result = loadTemplatesFromDisk();
        sendJson(res, 200, { type: 'load_templates_result', ok: true, ...result }, origin || undefined);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/solution/save') {
        const body = await readJsonBody(req);
        const result = saveSolutionToDisk({
          directory: body.directory,
          fileName: body.fileName,
          code: body.code,
        });
        sendJson(res, 200, { type: 'save_solution_result', ok: true, ...result }, origin || undefined);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/headers/list') {
        sendJson(res, 200, { ok: true, ...listHeadersOnDisk() }, origin || undefined);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/headers/read') {
        const name = url.searchParams.get('name') || '';
        sendJson(res, 200, { ok: true, ...readHeaderFromDisk(name) }, origin || undefined);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/headers/save') {
        const body = await readJsonBody(req);
        sendJson(res, 200, { ok: true, ...saveHeaderToDisk({ name: body.name, content: body.content }) }, origin || undefined);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/headers/delete') {
        const body = await readJsonBody(req);
        sendJson(res, 200, { ok: true, ...deleteHeaderFromDisk(body.name) }, origin || undefined);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/snippets/save') {
        const body = await readJsonBody(req);
        sendJson(res, 200, { ok: true, ...saveSnippetsToDisk(body.packs) }, origin || undefined);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/snippets/load') {
        sendJson(res, 200, { ok: true, ...loadSnippetsFromDisk() }, origin || undefined);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/complete') {
        const body = await readJsonBody(req);
        const result = await clangdService.complete({
          code: body.code,
          line: body.line,
          character: body.character,
          language: body.language || 'cpp',
          cppStd: body.cppStd || 'c++23',
        });
        sendJson(res, 200, result, origin || undefined);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/lint') {
        const body = await readJsonBody(req);
        const result = await clangdService.lint({
          code: body.code,
          language: body.language || 'cpp',
          cppStd: body.cppStd || 'c++23',
        });
        sendJson(res, 200, result, origin || undefined);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/run/output') {
        sendJson(res, 200, fullOutput(url.searchParams.get('testId') || ''), origin || undefined);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/run/input') {
        sendJson(res, 200, sendInput(await readJsonBody(req)), origin || undefined);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/run') {
        await streamRun(req, res, origin, executeRun);
        return;
      }

      // Everything the features add, see routes/index.js
      const route = ROUTES.find((r) => r.method === req.method && r.path === url.pathname);
      if (route?.stream) {
        await streamRun(req, res, origin, route.handle);
        return;
      }
      if (route) {
        const body = req.method === 'POST' ? await readJsonBody(req) : {};
        sendJson(res, 200, { ok: true, ...(await route.handle({ body, query: url.searchParams })) }, origin || undefined);
        return;
      }

      sendJson(res, 404, { ok: false, error: `Not found: ${url.pathname}` }, origin || undefined);
    } catch (err) {
      if (!res.headersSent) {
        sendJson(res, 500, { ok: false, error: err?.message || String(err) }, origin || undefined);
      } else if (!res.writableEnded) {
        res.write(JSON.stringify({ type: 'run_error', error: err?.message || String(err) }) + '\n');
        res.end();
      }
    }
  });
}

// Run as standalone daemon when invoked directly: by launchd, systemd or keepalive.js
const isMain = process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
if (isMain) {
  const port = Number(process.env.CFSE_PORT) || DEFAULT_PORT;
  const tokenFile = process.env.CFSE_TOKEN_FILE || DEFAULT_TOKEN_FILE;
  // Several ids, separated by commas, when install.sh was given more than one
  const extIds = (process.env.CFSE_EXT_ID || DEFAULT_EXT_ID).split(',');
  const expectedToken = loadToken(tokenFile);

  if (!expectedToken) {
    console.error(`CF Side Editor daemon: missing token file at ${tokenFile}. Run ${process.platform === 'win32' ? 'install.ps1' : 'install.sh'} first.`);
    process.exit(1);
  }

  const server = createRunnerServer({
    expectedToken,
    paired: loadPaired(path.join(path.dirname(tokenFile), 'paired')),
    allowedOrigins: new Set(extIds.map((id) => `chrome-extension://${id}`)),
    allowedPort: port,
  });

  server.on('error', (err) => {
    console.error(
      err.code === 'EADDRINUSE'
        ? `CF Side Editor daemon: port ${port} is already taken, by another copy of the runner or another program. Close that one, or restart the computer.`
        : `CF Side Editor daemon: cannot listen on port ${port}: ${err.message}`
    );
    process.exit(1);
  });
  server.listen(port, DEFAULT_HOST, () => {
    console.log(`CF Side Editor daemon v${HOST_VERSION} listening on http://${DEFAULT_HOST}:${port}`);
  });

  const shutdown = () => {
    cancelActiveRun();
    clangdService.shutdown();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 500);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  // keepalive.js closes its connection to end the runner, as Windows has no SIGTERM
  process.on('disconnect', shutdown);
}
