import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Makes release/cf-side-editor.zip, which people download, and its SHA-256 next to it.
 * Files that git does not know or ignores never get in, and the same commit always gives the same zip.
 */
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const NAME = 'cf-side-editor';
/** `--out <folder>` puts it somewhere else. */
const outArg = process.argv.indexOf('--out');
const OUT_DIR = outArg > 0 ? path.resolve(process.argv[outArg + 1]) : path.join(ROOT, 'release');

const PARTS = ['extension', 'native-host', 'install.sh', 'uninstall.sh', 'install.ps1', 'uninstall.ps1', 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'INSTALL.txt'];
const KINDS = /(\.(js|json|css|html|png|sh|ps1|c|h|md|txt)|(^|\/)LICENSE)$/;
const NEVER = /(^|\/)(\.|node_modules\/)|token/i;
// Homebrew has the same home folder on every Linux
const PRIVATE = /\/Users\/(?!me\b)\w+|\/home\/(?!linuxbrew\b)\w+|\b[a-z]:(\\+|\/)Users(\\+|\/)(?!(me|Public)\b)\w+/i;

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' });

function filesToPack() {
  const files = git('ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...PARTS).split('\0').filter(Boolean).sort();
  const missing = PARTS.filter((part) => !files.some((f) => f === part || f.startsWith(`${part}/`)));
  if (missing.length) throw new Error(`Missing from the package: ${missing.join(', ')}`);
  for (const file of files) {
    const full = path.join(ROOT, file);
    if (!fs.lstatSync(full).isFile()) throw new Error(`${file} is not a plain file`);
    if (NEVER.test(file) || !KINDS.test(file)) throw new Error(`${file} does not belong in the package`);
    const found = !file.endsWith('.png') && fs.readFileSync(full, 'utf8').match(PRIVATE);
    if (found) throw new Error(`${file} mentions a folder of one computer: ${found[0]}`);
  }
  return files;
}

function pack() {
  const files = filesToPack();
  const time = new Date(Number(git('log', '-1', '--format=%ct')) * 1000);
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'cfse-package-'));
  try {
    for (const file of files) {
      const to = path.join(staging, NAME, file);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(path.join(ROOT, file), to);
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
      input: files.map((f) => `${NAME}/${f}\n`).join(''),
    });
    const bytes = fs.readFileSync(zip);
    fs.writeFileSync(`${zip}.sha256`, `${crypto.createHash('sha256').update(bytes).digest('hex')}  ${NAME}.zip\n`);
    console.log(`Packed ${files.length} files into ${path.relative(process.cwd(), zip)} (${(bytes.length / 1024).toFixed(0)} KB)`);
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

pack();
