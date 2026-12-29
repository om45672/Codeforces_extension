import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, test } from 'node:test';
import { dataDir } from './helpers.mjs';
import { SharedFile, caretAfter } from '../../extension/src/features/vscode.js';

const { editorCommands, expandFolder, fileInside, parseSession, readShim, runCommand, safeName, vscodeRoutes } = await import('../../native-host/routes/vscode.js');
const folder = path.join(dataDir, 'workspace');
const file = path.join(folder, '1999C_showering.cpp');
const opened = path.join(dataDir, 'opened.txt');
// Stands in for the editor: it only writes down what it was asked to open.
const stub = path.join(dataDir, process.platform === 'win32' ? 'editor.exe' : 'editor.sh');
if (process.platform === 'win32') {
  // Windows starts no scripts without a shell, so there it is a program.
  const { detectToolchains } = await import('../../native-host/runner.js');
  const source = path.join(dataDir, 'editor.c');
  fs.writeFileSync(source, `#include <stdio.h>\nint main(int n, char **args) { FILE *f = fopen(${JSON.stringify(opened)}, "a"); for (int i = 1; i < n; i++) fprintf(f, "%s\\n", args[i]); return fclose(f); }\n`);
  execFileSync(detectToolchains().c.default, [source, '-o', stub]);
} else {
  fs.writeFileSync(stub, `#!/bin/sh\nprintf '%s\\n' "$@" >> "${opened}"\n`, { mode: 0o755 });
}
process.env.CFSE_EDITOR_COMMAND = stub;

const call = async (route, body) => {
  try {
    return { ok: true, ...(await vscodeRoutes.find((r) => r.path === route).handle({ body })) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
};
const disk = () => fs.readFileSync(file, 'utf8');
/** Written a while ago, so that the runner need not wait for it to settle. */
const edit = (text) => { fs.mkdirSync(folder, { recursive: true }); fs.writeFileSync(file, text); const then = new Date(Date.now() - 5000); fs.utimesSync(file, then, then); };

let store;
globalThis.chrome = { runtime: { id: 'x' }, storage: { local: { get: (keys, done) => done(Object.fromEntries(keys.map((k) => [k, structuredClone(store[k])]))), set: (values, done) => { Object.assign(store, structuredClone(values)); done(); } } } };
globalThis.document = { visibilityState: 'visible' };

function fakePanel(code = 'page') {
  let text = code;
  const panel = {
    problem: { key: 'contest:1999:C', contestId: '1999', index: 'C', title: 'C. Showering' },
    settings: { language: 'cpp', vscodeFolder: folder },
    toasts: [], notes: [], undo: [], online: true,
    toast: (t) => panel.toasts.push(t), saved: (t) => panel.notes.push(t), lintSoon() {},
    daemon: async (route, body) => (panel.online ? call(route, body) : { ok: false, hostMissing: true, error: 'off' }),
    saveDraftNow: async () => { store[`cfse:draft:contest:1999:C:${panel.settings.language}`] = text; },
    editor: {
      getValue: () => text, type: (t) => { text = t; }, setValue: (t) => { panel.undo.push(text); text = t; }, run: () => { text = panel.undo.pop(); },
      view: { state: { selection: { main: { head: 0 } } } },
    },
  };
  return panel;
}
const links = [];
function shared(panel) {
  const link = new SharedFile(panel);
  link.schedule = () => {}; // the tests say when to look
  links.push(link);
  return link;
}

beforeEach(() => { store = {}; fs.rmSync(folder, { recursive: true, force: true }); fs.rmSync(opened, { force: true }); });

test('opening writes the file and starts the editor with it', async () => {
  const panel = fakePanel('int main(){}\n');
  const link = shared(panel);
  await link.open();
  assert.equal(disk(), 'int main(){}\n');
  assert.equal(fs.readFileSync(opened, 'utf8').trim(), fs.realpathSync(file));
  assert.equal(link.link.fileName, '1999C_showering.cpp');
});

test('changes go both ways', async () => {
  const panel = fakePanel('one');
  const link = shared(panel);
  await link.open();
  panel.editor.type('two');
  await link.sync();
  assert.equal(disk(), 'two');
  edit('three\r\n');
  await link.sync();
  assert.equal(panel.editor.getValue(), 'three\n');
  assert.equal(disk(), 'three\r\n', 'other line breaks alone are no reason to write');
  await link.sync();
  assert.equal(disk(), 'three\r\n');
  panel.editor.run('undo');
  await link.sync();
  assert.equal(disk(), 'two', 'undo in the page reaches the file');
});

test('nothing is written while the user types', async () => {
  const panel = fakePanel('one');
  const link = shared(panel);
  await link.open();
  panel.editor.type('tw');
  link.onCodeChange();
  await link.sync();
  assert.equal(disk(), 'one');
  await link.sync({ now: true });
  assert.equal(disk(), 'tw');
});

test('when both sides changed, neither is lost', async () => {
  const panel = fakePanel('one');
  const link = shared(panel);
  await link.open();
  edit('from the file');
  panel.editor.type('from the page');
  await link.sync();
  assert.equal(panel.editor.getValue(), 'from the file');
  assert.equal(disk(), 'from the file');
  assert.deepEqual(panel.undo, ['from the page']);
  const toast = panel.toasts.at(-1);
  assert.match(toast.title, /both sides/);
  toast.action.run();
  await link.syncing;
  assert.equal(panel.editor.getValue(), 'from the page');
  assert.equal(disk(), 'from the page');
});

test('a file with other code is only replaced when the user says so', async () => {
  edit('older work');
  for (const [choice, expected] of [[null, 'older work'], ['page', 'page'], ['disk', 'older work']]) {
    edit('older work');
    store = {};
    const panel = fakePanel('page');
    const link = shared(panel);
    link.choose = async () => choice;
    await link.open();
    assert.equal(disk(), expected);
    assert.equal(panel.editor.getValue(), choice === 'disk' ? 'older work' : 'page');
    assert.equal(Boolean(link.link), choice !== null);
    if (choice === 'page') assert.ok(panel.undo.includes('older work'), 'one undo away');
    if (choice === 'disk') assert.ok(panel.undo.includes('page'), 'one undo away');
  }
});

test('versions that were seen before need no question', async () => {
  const panel = fakePanel('one');
  const link = shared(panel);
  link.choose = () => assert.fail('no question');
  await link.open();
  link.stop();
  panel.editor.type('two');
  await link.open();
  assert.equal(disk(), 'two');
  link.stop();
  edit('three');
  await link.open();
  assert.equal(panel.editor.getValue(), 'three');
});

test('after a reload the link goes on, with what happened in between', async () => {
  const first = shared(fakePanel('one'));
  await first.open();
  edit('two');
  const panel = fakePanel('one');
  await panel.saveDraftNow();
  const link = shared(panel);
  await link.resume();
  assert.equal(panel.editor.getValue(), 'two');
  link.stop();
  const later = shared(fakePanel('two'));
  await later.resume();
  assert.equal(later.link, null, 'an ended link stays ended');
});

test('another language never gets into the file', async () => {
  const panel = fakePanel('int c;');
  const link = shared(panel);
  await link.open();
  panel.settings.language = 'python';
  link.onSettings({ language: 'python' });
  panel.editor.type('print()');
  await link.sync();
  assert.equal(disk(), 'int c;');
  panel.settings.language = 'cpp';
  const resumed = link.resume(); // the editor still shows Python for a moment
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(link.link, null);
  panel.editor.type('int c;');
  await resumed;
  assert.equal(disk(), 'int c;');
  assert.ok(link.link);
});

test('a runner that is away is waited for, a file that is gone ends the link', async () => {
  const panel = fakePanel('one');
  const link = shared(panel);
  await link.open();
  panel.online = false;
  panel.editor.type('two');
  await link.sync();
  await link.sync();
  assert.equal(panel.toasts.filter((t) => /Not syncing/.test(t.title)).length, 1);
  panel.online = true;
  await link.sync();
  assert.equal(disk(), 'two');
  fs.rmSync(file);
  await link.sync();
  assert.ok(link.link, 'some editors replace the file, so once is not enough');
  await link.sync();
  assert.equal(link.link, null);
  assert.match(panel.toasts.at(-1).description, /gone/);
});

test('writing over a version the page has not seen is refused', async () => {
  edit('theirs');
  const res = await call('/vscode/write', { folder, fileName: '1999C_showering.cpp', code: 'mine', hash: 'old' });
  assert.equal(res.written, false);
  assert.equal(res.code, 'theirs');
  assert.equal(disk(), 'theirs');
});

test('nothing outside the folder', async () => {
  fs.mkdirSync(folder, { recursive: true });
  const outside = path.join(dataDir, 'outside.cpp');
  fs.writeFileSync(outside, 'safe');
  // Windows lets only some users make links to files, but everybody those to folders.
  try { fs.symlinkSync(outside, path.join(folder, 'link.cpp')); } catch (err) { if (process.platform !== 'win32') throw err; fs.mkdirSync(path.join(folder, 'link.cpp')); }
  for (const fileName of ['../outside.cpp', '..', '.', '', '/etc/hosts', '.zshrc', 'a/b.cpp', '-rf', 'link.cpp', 'a\0.cpp', undefined]) {
    for (const route of ['read', 'write', 'open']) assert.equal((await call(`/vscode/${route}`, { folder, fileName, code: 'x' })).ok, false, `${route} ${fileName}`);
  }
  assert.equal(fs.readFileSync(outside, 'utf8'), 'safe');
  for (const bad of ['', '  ', 'relative/dir', '../x']) assert.throws(() => expandFolder(bad));
  assert.equal(expandFolder('~/x'), path.join(os.homedir(), 'x'));
  fs.symlinkSync(dataDir, path.join(folder, 'dir'), 'junction');
  assert.throws(() => fileInside(folder, ['dir', 'outside.cpp']), /link/);
});

test('names of files', () => {
  assert.equal(safeName('Café & Bar’s “Ünion”'), 'Cafe_Bars_Union');
  assert.equal(safeName('../../etc'), 'etc');
  assert.equal(safeName('Задача', 'x'), 'x');
});

test('folders and names on Windows', () => {
  const windows = (folder) => expandFolder(folder, 'win32');
  assert.equal(windows('C:\\Users\\me\\code\\'), 'C:\\Users\\me\\code');
  assert.equal(windows(' d:/cp/round '), 'd:\\cp\\round');
  assert.equal(windows('\\\\server\\share\\cp'), '\\\\server\\share\\cp');
  for (const bad of ['\\code', '/code', 'C:code', 'code', '\\\\.\\C:', '\\\\?\\C:\\x', 'C:\\a\0b']) assert.throws(() => windows(bad), /a drive such as C:\\ or with ~/, bad);
  assert.throws(() => expandFolder('C:\\code', 'linux'), /starting with \/ or ~\./);

  assert.deepEqual(['CON', 'nul', 'aux.h', 'Com1', 'LPT9.tar.gz', 'console', 'com10'].map((name) => safeName(name, '', 'win32')), ['CON_', 'nul_', 'aux_.h', 'Com1_', 'LPT9_.tar.gz', 'console', 'com10']);
  assert.equal(safeName('CON', '', 'linux'), 'CON');
  fs.mkdirSync(folder, { recursive: true });
  for (const name of ['nul', 'CON.cpp', 'com1.cpp', 'a.cpp.', 'x.']) assert.throws(() => fileInside(folder, [name], { platform: 'win32' }), /cannot be used/, name);
  assert.ok(fileInside(folder, ['1999C_console.cpp'], { platform: 'win32' }));
});

test('editors on Windows are started without a shell', () => {
  const env = { LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local', ProgramFiles: 'C:\\Program Files', Path: 'C:\\Windows;"D:\\Apps\\Code\\bin";relative' };
  const shim = (program, script) => `@echo off\r\nsetlocal\r\nset VSCODE_DEV=\r\nset ELECTRON_RUN_AS_NODE=1\r\n"%~dp0${program}" "%~dp0${script}" %*\r\nendlocal\r\n`;
  const files = {
    'C:\\Users\\me\\AppData\\Local\\Programs\\Microsoft VS Code\\bin\\code.cmd': shim('..\\Code.exe', '..\\994fd12f8d\\resources\\app\\out\\cli.js'),
    'C:\\Users\\me\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe': '',
    'C:\\Users\\me\\AppData\\Local\\Programs\\Microsoft VS Code\\994fd12f8d\\resources\\app\\out\\cli.js': '',
    'D:\\Apps\\Code\\bin\\code.cmd': shim('..\\Code.exe', '..\\resources\\app\\out\\cli.js'), // its Code.exe is gone
    'C:\\Program Files\\cursor\\resources\\app\\bin\\cursor.cmd': shim('..\\..\\..\\Cursor.exe', '..\\out\\cli.js'),
    'C:\\Program Files\\cursor\\Cursor.exe': '',
    'C:\\Program Files\\cursor\\resources\\app\\out\\cli.js': '',
  };
  delete process.env.CFSE_EDITOR_COMMAND;
  const found = editorCommands('C:\\Users\\me', (file) => file in files, { platform: 'win32', env, read: (file) => files[file] });
  process.env.CFSE_EDITOR_COMMAND = stub;
  assert.deepEqual(found.map((e) => [e.name, e.command, e.args[0]]), [
    ['VS Code', 'C:\\Users\\me\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe', 'C:\\Users\\me\\AppData\\Local\\Programs\\Microsoft VS Code\\994fd12f8d\\resources\\app\\out\\cli.js'],
    ['Cursor', 'C:\\Program Files\\cursor\\Cursor.exe', 'C:\\Program Files\\cursor\\resources\\app\\out\\cli.js'],
  ]);
  assert.deepEqual(found[0].env, { ELECTRON_RUN_AS_NODE: '1' });
  assert.equal(readShim('C:\\x\\code.cmd', '@"D:\\scoop\\code.cmd" %*'), null);
});

test('editors on Linux: PATH, the usual folders and Flatpak', () => {
  const files = ['/opt/mine/code', '/snap/bin/code', '/home/me/.local/share/flatpak/exports/bin/com.vscodium.codium'];
  delete process.env.CFSE_EDITOR_COMMAND;
  const found = editorCommands('/home/me', (file) => files.includes(file), { platform: 'linux', env: { PATH: '/opt/mine:.:/usr/bin' } });
  process.env.CFSE_EDITOR_COMMAND = stub;
  assert.deepEqual(found.map((e) => [e.name, e.command]), [['VS Code', files[0]], ['VS Code', files[1]], ['VSCodium', files[2]]]);
  assert.deepEqual(parseSession("DISPLAY=:0\nHOME=/home/me\nSSH_AUTH_SOCK=/run/user/1000/keyring/ssh\nXAUTHORITY=$'/run/a b'\n"), { DISPLAY: ':0', SSH_AUTH_SOCK: '/run/user/1000/keyring/ssh' });
});

test('a command that hangs is stopped with its children, and an editor may stay', async () => {
  const mark = path.join(dataDir, 'mark');
  // The child writes long after both have to be gone.
  const child = `setTimeout(() => require('fs').writeFileSync(${JSON.stringify(mark)}, 'alive'), 1500)`;
  const parent = `require('child_process').spawn(process.execPath, ['-e', ${JSON.stringify(child)}], { stdio: 'inherit' }); console.log('started'); setInterval(() => {}, 1000)`;
  const res = await runCommand(process.execPath, ['-e', parent], { timeoutMs: 500 });
  assert.deepEqual([res.timedOut, res.stdout.trim()], [true, 'started']);
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal(fs.existsSync(mark), false);
  const editor = await runCommand(process.execPath, ['-e', child], { timeoutMs: 100, mayStay: true });
  assert.equal(editor.timedOut, true);
  await new Promise((r) => setTimeout(r, 2500));
  assert.equal(fs.existsSync(mark), true);
});

test('editors are looked for in a sensible order, and a missing one is said plainly', async () => {
  delete process.env.CFSE_EDITOR_COMMAND;
  const found = editorCommands('/Users/me', (f) => f === '/Users/me/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code' || f === '/usr/local/bin/cursor', { platform: 'darwin' });
  assert.deepEqual(found.map((e) => [e.name, path.basename(e.command)]), [['VS Code', 'code'], ['VS Code', 'open'], ['Cursor', 'cursor'], ['Cursor', 'open'], ['VSCodium', 'open']]);
  process.env.CFSE_EDITOR_COMMAND = path.join(dataDir, 'nothing-here');
  const panel = fakePanel('mine');
  const link = shared(panel);
  await link.open();
  process.env.CFSE_EDITOR_COMMAND = stub;
  assert.equal(link.link, null);
  assert.match(panel.toasts.at(-1).description, /not found.*saved in/s);
  assert.equal(disk(), 'mine');
});

test('the caret stays with its text', () => {
  assert.equal(caretAfter('abc|def', 'XXabc|def', 3), 5);
  assert.equal(caretAfter('abcdef', 'abcdefXX', 3), 3);
  assert.equal(caretAfter('abcdef', 'abef', 3), 2);
  assert.equal(caretAfter('aaaa', '', 4), 0);
});
