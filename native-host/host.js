#!/usr/bin/env node
import fs from 'node:fs';
import {
  detectToolchains,
  executeRun,
  saveTemplatesToDisk,
  loadTemplatesFromDisk,
  saveSolutionToDisk,
} from './runner.js';

const HOST_VERSION = '1.0.0';

let currentController = null;

function sendMessage(msg) {
  const json = Buffer.from(JSON.stringify(msg), 'utf8');
  const header = Buffer.allocUnsafe(4);
  header.writeUInt32LE(json.length, 0);
  process.stdout.write(header);
  process.stdout.write(json);
}

function cancelActiveRun() {
  if (!currentController) return false;
  currentController.cancelled = true;
  if (typeof currentController.onCancel === 'function') {
    currentController.onCancel();
  }
  return true;
}

async function handleMessage(msg) {
  if (!msg || typeof msg !== 'object') return;
  const { id, action } = msg;

  try {
    if (action === 'ping') {
      const toolchains = detectToolchains(Boolean(msg.refresh));
      sendMessage({
        id,
        type: 'pong',
        ok: true,
        version: HOST_VERSION,
        platform: `${process.platform}-${process.arch}`,
        nodeVersion: process.version,
        toolchains,
      });
      return;
    }

    if (action === 'cancel') {
      const cancelled = cancelActiveRun();
      sendMessage({ id, type: 'cancel_ack', ok: true, cancelled });
      return;
    }

    if (action === 'run') {
      // Cancel any previous in-flight run before starting a new one
      cancelActiveRun();
      const controller = {
        cancelled: false,
        activeChild: null,
        onCancel: null,
        tmpDir: null,
      };
      currentController = controller;
      try {
        await executeRun(msg, (event) => sendMessage({ ...event, id }), controller);
      } finally {
        if (currentController === controller) currentController = null;
      }
      return;
    }

    if (action === 'save_templates') {
      const result = saveTemplatesToDisk(msg.templates);
      sendMessage({ id, type: 'save_templates_result', ok: true, ...result });
      return;
    }

    if (action === 'load_templates') {
      const result = loadTemplatesFromDisk();
      sendMessage({ id, type: 'load_templates_result', ok: true, ...result });
      return;
    }

    if (action === 'save_solution') {
      const result = saveSolutionToDisk({
        directory: msg.directory,
        fileName: msg.fileName,
        code: msg.code,
      });
      sendMessage({ id, type: 'save_solution_result', ok: true, ...result });
      return;
    }

    sendMessage({ id, ok: false, error: `Unknown action: ${action}` });
  } catch (err) {
    sendMessage({ id, type: 'error', ok: false, error: err?.message || String(err) });
  }
}

// Chrome Native Messaging framing: 4-byte LE uint32 length + UTF-8 JSON payload
let inputBuffer = Buffer.alloc(0);

process.stdin.on('data', (chunk) => {
  inputBuffer = Buffer.concat([inputBuffer, chunk]);
  while (inputBuffer.length >= 4) {
    const msgLen = inputBuffer.readUInt32LE(0);
    if (msgLen > 64 * 1024 * 1024) {
      sendMessage({ type: 'error', ok: false, error: 'Message exceeds 64MB limit' });
      process.exit(1);
    }
    if (inputBuffer.length < 4 + msgLen) break;
    const raw = inputBuffer.subarray(4, 4 + msgLen).toString('utf8');
    inputBuffer = inputBuffer.subarray(4 + msgLen);
    try {
      const msg = JSON.parse(raw);
      void handleMessage(msg);
    } catch (err) {
      sendMessage({ type: 'error', ok: false, error: `Invalid JSON: ${err.message}` });
    }
  }
});

process.stdin.on('end', () => {
  cancelActiveRun();
  if (currentController?.tmpDir) {
    try { fs.rmSync(currentController.tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
  process.exit(0);
});

process.on('SIGTERM', () => {
  cancelActiveRun();
  process.exit(0);
});

process.on('SIGINT', () => {
  cancelActiveRun();
  process.exit(0);
});
