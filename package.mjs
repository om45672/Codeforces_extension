import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COMPILER_DIR, hasCompiler } from './compiler.mjs';

/**
 * Makes release/cf-side-editor.zip, which people download, and its SHA-256 next to it.
 *
 * With --store it makes release/cf-side-editor-store.zip instead, for the Chrome Web Store: only the extension, with the
 * manifest at the top and without its key. The store refuses a key in a new item and gives the extension an id of its own.
 *
 * Files that git does not know or ignores never get in, except for the built-in compiler that compiler.mjs makes. The same commit
 * always gives the same zip. `--without-compiler` leaves the compiler out: then only the local runner can run code.
 */
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const FOR_STORE = process.argv.includes('--store');
const NAME = FOR_STORE ? 'cf-side-editor-store' : 'cf-side-editor';
/** `--out <folder>` puts it somewhere else. */
const outArg = process.argv.indexOf('--out');
const OUT_DIR = outArg > 0 ? path.resolve(process.argv[outArg + 1]) : path.join(ROOT, 'release');

const COMPILER = 'extension/engine/llvm/';
const PARTS = FOR_STORE ? ['extension', 'LICENSE', 'THIRD_PARTY_NOTICES.md'] : ['extension', 'native-host', 'install.sh', 'uninstall.sh', 'install.ps1', 'uninstall.ps1', 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'INSTALL.txt'];
const KINDS = /(\.(js|json|css|html|png|sh|ps1|c|h|md|txt)|(^|\/)LICENSE)$/;
const NEVER = /(^|\/)(\.|node_modules\/)|token/i;
// Homebrew has the same home folder on every Linux
const PRIVATE = /\/Users\/(?!me\b)\w+|\/home\/(?!linuxbrew\b)\w+|\b[a-z]:(\\+|\/)Users(\\+|\/)(?!(me|Public)\b)\w+/i;

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' });

/**
 * Most of extension/src/ is in extension/dist/ already, as readable code, and nothing loads it from there. What stays is what the
 * other scripts import or name.
 */
function neededSources(files) {
  const needed = new Set();
  const follow = (file) => {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const imported = [...text.matchAll(/\b(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)].map((m) => path.posix.join(path.posix.dirname(file), m[1]));
    const named = [...text.matchAll(/['"`]\/?(src\/[\w/.-]+\.js)['"`]/g)].map((m) => `extension/${m[1]}`);
    for (const next of [...imported, ...named]) {
      if (needed.has(next)) continue;
      needed.add(next);
      if (files.includes(next)) follow(next);
    }
  };
  for (const file of files) if (/^extension\/(?!src\/).*\.js(on)?$/.test(file)) follow(file);
  return files.filter((file) => !file.startsWith('extension/src/') || needed.has(file));
}

function filesToPack() {
  const known = git('ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...PARTS).split('\0').filter((f) => f && !f.startsWith(COMPILER)).sort();
  const files = neededSources(known);
  const missing = PARTS.filter((part) => !files.some((f) => f === part || f.startsWith(`${part}/`)));
  if (missing.length) throw new Error(`Missing from the package: ${missing.join(', ')}`);
  for (const file of known) {
    const full = path.join(ROOT, file);
    if (!fs.lstatSync(full).isFile()) throw new Error(`${file} is not a plain file`);
    if (NEVER.test(file) || !KINDS.test(file)) throw new Error(`${file} does not belong in the package`);
    const found = !file.endsWith('.png') && fs.readFileSync(full, 'utf8').match(PRIVATE);
    if (found) throw new Error(`${file} mentions a folder of one computer: ${found[0]}`);
  }
  if (process.argv.includes('--without-compiler')) return files;
  if (!hasCompiler()) throw new Error('The built-in compiler is missing or old: run `npm run compiler` first');
  return [...files, ...fs.readdirSync(COMPILER_DIR).map((name) => `${COMPILER}${name}`)].sort();
}

/** Where a file goes in the zip. */
const placeOf = (file) => (FOR_STORE ? file.replace(/^extension\//, '') : `${NAME}/${file}`);

function pack() {
  const files = filesToPack();
  const time = new Date(Number(git('log', '-1', '--format=%ct')) * 1000);
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'cfse-package-'));
  try {
    for (const file of files) {
      const to = path.join(staging, placeOf(file));
      fs.mkdirSync(path.dirname(to), { recursive: true });
      if (FOR_STORE && file === 'extension/manifest.json') {
        const { key, ...manifest } = JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
        fs.writeFileSync(to, `${JSON.stringify(manifest, null, 2)}\n`);
      } else {
        fs.copyFileSync(path.join(ROOT, file), to);
      }
      fs.chmodSync(to, file.endsWith('.sh') ? 0o755 : 0o644);
      fs.utimesSync(to, time, time);
    }
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const zip = path.join(OUT_DIR, `${NAME}.zip`);
    fs.rmSync(zip, { force: true });
    // zip comes from Unix, also on Windows, where MSYS2 has it
    execFileSync('zip', ['-X', '-D', '-q', '-9', zip.replaceAll('\\', '/'), '-@'], {
      cwd: staging,
      env: { ...process.env, TZ: 'UTC', ZIPOPT: '' },
      input: files.map((f) => `${placeOf(f)}\n`).join(''),
    });
    const bytes = fs.readFileSync(zip);
    fs.writeFileSync(`${zip}.sha256`, `${crypto.createHash('sha256').update(bytes).digest('hex')}  ${NAME}.zip\n`);
    console.log(`Packed ${files.length} files into ${path.relative(process.cwd(), zip)} (${(bytes.length / 1e6).toFixed(1)} MB)`);
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

pack();
