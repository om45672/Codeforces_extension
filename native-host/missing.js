import fs from 'node:fs';
import { installNote } from './toolchains.js';

/**
 * Says how to get Python and Java when the runner did not find them. For install.sh and install.ps1, once it runs:
 *
 *   node missing.js <port> <file with the token>
 *
 * The runner is asked, as its PATH can differ from the one of the terminal. This is only a note, so it never fails.
 */
const [port, tokenFile] = process.argv.slice(2);
try {
  const headers = { 'X-CFSE-Token': fs.readFileSync(tokenFile, 'utf8').trim() };
  const { toolchains } = await (await fetch(`http://127.0.0.1:${port}/ping`, { headers, signal: AbortSignal.timeout(20_000) })).json();
  const lines = installNote(toolchains);
  if (lines.length) console.log(['', ...lines].join('\n'));
} catch { /* no note */ }
