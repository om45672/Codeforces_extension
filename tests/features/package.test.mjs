import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { dataDir } from './helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TOKEN = 'planted-token-that-must-not-leave';
const run = (command, args, cwd) => execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });

/** A copy of what git knows, with a fake token, so the real one is never read. */
function copyRepo(name) {
  const repo = path.join(dataDir, name);
  const files = run('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], ROOT).split('\0').filter((f) => f && !f.startsWith('site/') && fs.existsSync(path.join(ROOT, f)));
  for (const file of files) fs.cpSync(path.join(ROOT, file), path.join(repo, file));
  run('git', ['init', '-q'], repo);
  run('git', ['add', '-A'], repo);
  run('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'x', '--no-verify'], repo);
  fs.writeFileSync(path.join(repo, 'extension/local-token.json'), JSON.stringify({ token: TOKEN }));
  // In place of the real compiler, which takes minutes to make
  const llvm = path.join(repo, 'extension/engine/llvm');
  fs.mkdirSync(llvm);
  for (const file of ['bundle.js', 'llvm.core.wasm.xz', 'llvm-resources.tar.xz']) fs.writeFileSync(path.join(llvm, file), 'export {};\n');
  const recipe = run(process.execPath, ['--input-type=module', '-e', "import { recipe } from './compiler.mjs'; process.stdout.write(recipe())"], repo);
  fs.writeFileSync(path.join(llvm, 'about.json'), JSON.stringify({ recipe }));
  return repo;
}

const repo = copyRepo('repo');
const pack = (out) => {
  run(process.execPath, [path.join(repo, 'package.mjs'), '--out', out], repo);
  return path.join(out, 'cf-side-editor.zip');
};
const zip = pack(path.join(dataDir, 'one'));
const slashes = (file) => file.replaceAll('\\', '/');
const names = run('unzip', ['-Z1', slashes(zip)]).trim().split('\n');
run('unzip', ['-q', slashes(zip), '-d', slashes(path.join(dataDir, 'open'))]);
const folder = path.join(dataDir, 'open', 'cf-side-editor');

test('the zip has one folder with what people need', () => {
  assert.ok(names.every((n) => n.startsWith('cf-side-editor/')));
  assert.deepEqual(fs.readdirSync(folder).sort(), ['INSTALL.txt', 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'extension', 'install.ps1', 'install.sh', 'native-host', 'uninstall.ps1', 'uninstall.sh']);
  // Windows has no such permission
  if (process.platform !== 'win32') for (const script of ['install.sh', 'uninstall.sh']) assert.ok(fs.statSync(path.join(folder, script)).mode & 0o100, `${script} can be run`);
});

test('nothing private and nothing that is only for development', () => {
  for (const name of names) assert.doesNotMatch(name, /token|\/\.|node_modules|^cf-side-editor\/(tests|vendor|site)\/|\.mjs$/i);
  for (const name of names) {
    const text = fs.readFileSync(path.join(dataDir, 'open', name), 'latin1');
    assert.ok(!text.includes(TOKEN), `${name} holds the token`);
    assert.ok(!text.includes('/Users/apple'), `${name} names the owner's folder`);
  }
});

test('every file the browser is told to load is there', () => {
  const extension = path.join(folder, 'extension');
  const manifest = JSON.parse(fs.readFileSync(path.join(extension, 'manifest.json'), 'utf8'));
  assert.ok(manifest.key, 'the key keeps the id that the runner lets in');
  const wanted = [manifest.background.service_worker, manifest.action.default_popup, ...Object.values(manifest.icons), ...manifest.content_scripts.flatMap((s) => s.js)];
  const worker = fs.readFileSync(path.join(extension, manifest.background.service_worker), 'utf8');
  wanted.push(...[...worker.matchAll(/'([\w/-]+\.js)'/g)].map((m) => m[1]));
  for (const file of wanted) assert.ok(fs.existsSync(path.join(extension, file)), file);

  const follow = (file, seen = new Set()) => {
    if (seen.has(file)) return seen;
    seen.add(file);
    for (const [, target] of fs.readFileSync(file, 'utf8').matchAll(/^import\s[^;]*?from\s+['"](\.[^'"]+)['"]/gm)) follow(path.resolve(path.dirname(file), target), seen);
    return seen;
  };
  assert.ok(follow(path.join(extension, 'popup/popup.js')).size > 1);
  for (const file of fs.globSync('**/*.js', { cwd: path.join(extension, 'src') })) follow(path.join(extension, 'src', file));
  follow(path.join(folder, 'native-host/server.js'));
});

test('source files that are in dist/ already are not in it twice', () => {
  const sources = names.filter((n) => n.includes('/extension/src/'));
  assert.ok(sources.some((n) => n.endsWith('/src/submit-autofill.js')), 'the background worker runs it by its name');
  assert.ok(!sources.some((n) => /\/src\/(content|editor\/codeEditor|vendor\/codemirror)\.js$/.test(n)));
});

test('the built-in compiler is in it, unless it is old or not wanted', () => {
  const inside = (list) => list.filter((n) => n.includes('/engine/llvm/')).length;
  assert.equal(inside(names), 4);
  const out = path.join(dataDir, 'without');
  const packWith = (...args) => spawnSync(process.execPath, [path.join(repo, 'package.mjs'), '--out', out, ...args], { cwd: repo, encoding: 'utf8' });
  assert.equal(packWith('--without-compiler').status, 0);
  const less = run('unzip', ['-Z1', slashes(path.join(out, 'cf-side-editor.zip'))]).trim().split('\n');
  assert.equal(inside(less), 0);
  assert.equal(less.length, names.length - 4);
  const about = path.join(repo, 'extension/engine/llvm/about.json');
  const before = fs.readFileSync(about);
  fs.writeFileSync(about, '{"recipe":"of an older version"}');
  assert.match(packWith().stderr, /run `npm run compiler` first/);
  fs.writeFileSync(about, before);
});

test('the same commit gives the same zip, and the checksum fits', () => {
  const again = pack(path.join(dataDir, 'two'));
  assert.ok(fs.readFileSync(zip).equals(fs.readFileSync(again)));
  const [hash, name] = fs.readFileSync(`${zip}.sha256`, 'utf8').trim().split('  ');
  assert.equal(name, 'cf-side-editor.zip');
  assert.equal(hash, crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex'));
});

test('the zip for the Chrome Web Store is the extension alone, without its key', () => {
  const out = path.join(dataDir, 'store');
  run(process.execPath, [path.join(repo, 'package.mjs'), '--store', '--out', out], repo);
  const storeZip = slashes(path.join(out, 'cf-side-editor-store.zip'));
  const packed = run('unzip', ['-Z1', storeZip]).trim().split('\n').sort();
  const expected = names.map((n) => n.replace('cf-side-editor/', '')).filter((n) => /^(extension\/|LICENSE|THIRD)/.test(n)).map((n) => n.replace('extension/', '')).sort();
  assert.deepEqual(packed, expected);
  const manifest = JSON.parse(run('unzip', ['-p', storeZip, 'manifest.json']));
  const { key, ...same } = JSON.parse(fs.readFileSync(path.join(folder, 'extension/manifest.json'), 'utf8'));
  assert.ok(key);
  assert.deepEqual(manifest, same);
  assert.ok(manifest.description.length <= 132, 'the store takes no more');
});

test('packing stops at a file that does not belong', () => {
  const refuses = (file, text, reason) => {
    const full = path.join(repo, file);
    const before = fs.existsSync(full) && fs.readFileSync(full);
    fs.writeFileSync(full, text);
    const out = path.join(dataDir, 'refused');
    const res = spawnSync(process.execPath, [path.join(repo, 'package.mjs'), '--out', out], { cwd: repo, encoding: 'utf8' });
    if (before) fs.writeFileSync(full, before);
    else fs.rmSync(full);
    assert.notEqual(res.status, 0, file);
    assert.match(res.stderr, reason);
    assert.ok(!fs.existsSync(path.join(out, 'cf-side-editor.zip')));
  };
  refuses('extension/other-token.json', '{}', /does not belong/);
  refuses('extension/.env', 'A=1', /does not belong/);
  refuses('extension/notes.pages', 'x', /does not belong/);
  for (const place of ['/Users/somebody/code', '/home/somebody/code', 'C:\\Users\\somebody', 'c:\\\\users\\\\somebody', 'D:/Users/somebody']) refuses('native-host/run.sh', `cd ${place}\n`, /folder of one computer/);
  // Even when the ignore list is lost.
  refuses('.gitignore', '', /local-token\.json does not belong/);
});

test('the scripts for Windows are plain ASCII, as Windows PowerShell reads anything else wrong', () => {
  for (const file of ['install.ps1', 'uninstall.ps1', 'site/install.ps1', 'tests/install-on-windows.ps1']) assert.doesNotMatch(fs.readFileSync(path.join(ROOT, file), 'latin1'), /[^\t\n\x20-\x7e]/, file);
});

test('versions agree, as a release checks them against its tag', () => {
  const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
  const { version } = JSON.parse(read('extension/manifest.json'));
  assert.equal(JSON.parse(read('package.json')).version, version);
  assert.match(read('native-host/server.js'), new RegExp(`HOST_VERSION = '${version.replaceAll('.', '\\.')}'`));
});
