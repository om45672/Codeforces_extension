import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Makes a copy of the extension that also works with an OCD site somewhere else. The released one knows http://localhost:3000.
 *
 *   node dev-extension.mjs --site http://localhost:3100 --out ../cfse-dev
 *
 * The manifest is the only place that names the site, so only the copy's manifest differs. The copy keeps the id, which the
 * local runner asks for, and its key when there is one. So load it in a browser profile without the real extension.
 */
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SOURCE = path.join(ROOT, 'extension');
const LIVE_SITE = 'https://ocd-repo.vercel.app';
const DEV_NAME = 'CF Side Editor (dev)';

const argument = (name) => {
  const at = process.argv.indexOf(name);
  return at > 0 ? process.argv[at + 1] : undefined;
};

/** The manifest with a second site beside every mention of the real one. */
export function withSite(manifest, origin) {
  const both = (patterns) => [...new Set(patterns.flatMap((p) => (p.startsWith(`${LIVE_SITE}/`) ? [p, p.replace(LIVE_SITE, origin)] : [p])))];
  return {
    ...manifest,
    name: DEV_NAME,
    host_permissions: both(manifest.host_permissions),
    content_scripts: manifest.content_scripts.map((script) => ({ ...script, matches: both(script.matches) })),
  };
}

function make() {
  const [site, out] = [argument('--site'), argument('--out')];
  if (!/^https?:\/\/[\w.-]+(:\d+)?\/?$/.test(site || '') || !out) throw new Error('Use: node dev-extension.mjs --site http://localhost:3100 --out <folder>');
  const target = path.resolve(out);
  const manifestFile = path.join(target, 'manifest.json');
  if (!path.relative(SOURCE, target).startsWith('..')) throw new Error('The copy cannot be inside the extension itself');
  const tokenFile = path.join(target, 'local-token.json');
  const token = fs.existsSync(tokenFile) ? fs.readFileSync(tokenFile) : null;
  if (fs.existsSync(target) && fs.readdirSync(target).length) {
    // Replaces an older copy, and nothing else
    if (!fs.existsSync(manifestFile) || JSON.parse(fs.readFileSync(manifestFile, 'utf8')).name !== DEV_NAME) throw new Error(`${target} holds something else`);
    fs.rmSync(target, { recursive: true });
  }
  fs.cpSync(SOURCE, target, { recursive: true, filter: (file) => path.basename(file) !== '.DS_Store' });
  if (token) fs.writeFileSync(tokenFile, token, { mode: 0o600 }); // or the local runner would refuse the copy
  execFileSync(process.execPath, [path.join(ROOT, 'build.mjs'), '--out', path.join(target, 'dist')], { stdio: 'inherit' });
  const manifest = withSite(JSON.parse(fs.readFileSync(manifestFile, 'utf8')), new URL(site).origin);
  fs.writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Load ${target} in chrome://extensions, in a profile without the real extension.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) make();
