import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Tests never touch the user's own files. Import this before anything from native-host. */
export const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfse-test-'));
process.env.CFSE_DATA_DIR = dataDir;
process.on('exit', () => {
  // Windows does not delete what a virus scanner or a program that is just ending still holds. That says nothing about the tests.
  try { fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 }); } catch { /* the system clears its temporary folder */ }
});

/** Clang for Visual Studio works with Microsoft's headers, which refuse a Clang that is not new enough. The runner cannot help that. */
export const usesGccHeaders = (option) => !/msvc/.test(option.target || '');

/** Runs `handle(request, emit, controller)` such as executeRun or a stream route, and returns its events. */
export async function eventsOf(handle, request) {
  const { createController } = await import('../../native-host/runner.js');
  const events = [];
  await handle({ runId: 'test', ...request }, (e) => events.push(e), createController());
  return events;
}

export const run = async (request) => {
  const { executeRun } = await import('../../native-host/runner.js');
  return eventsOf(executeRun, request);
};
