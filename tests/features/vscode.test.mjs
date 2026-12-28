import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, test } from 'node:test';
import { dataDir } from './helpers.mjs';
import { SharedFile, caretAfter } from '../../extension/src/features/vscode.js';

const { editorCommands, expandFolder, fileInside, safeName, vscodeRoutes } = await import('../../native-host/routes/vscode.js');
const folder = path.join(dataDir, 'workspace');
const file = path.join(folder, '1999C_showering.cpp');
const opened = path.join(dataDir, 'opened.txt');
// Stands in for the editor: it only writes down what it was asked to open.
const stub = path.join(dataDir, 'editor.sh');
fs.writeFileSync(stub, `#!/bin/sh\nprintf '%s\\n' "$@" >> "${opened}"\n`, { mode: 0o755 });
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
  fs.symlinkSync(outside, path.join(folder, 'link.cpp'));
  for (const fileName of ['../outside.cpp', '..', '.', '', '/etc/hosts', '.zshrc', 'a/b.cpp', '-rf', 'link.cpp', 'a\0.cpp', undefined]) {
    for (const route of ['read', 'write', 'open']) assert.equal((await call(`/vscode/${route}`, { folder, fileName, code: 'x' })).ok, false, `${route} ${fileName}`);
  }
  assert.equal(fs.readFileSync(outside, 'utf8'), 'safe');
  for (const bad of ['', '  ', 'relative/dir', '../x']) assert.throws(() => expandFolder(bad));
  assert.equal(expandFolder('~/x'), path.join(process.env.HOME, 'x'));
  fs.symlinkSync(dataDir, path.join(folder, 'dir'));
  assert.throws(() => fileInside(folder, ['dir', 'outside.cpp']), /link/);
});

test('names of files', () => {
  assert.equal(safeName('Café & Bar’s “Ünion”'), 'Cafe_Bars_Union');
  assert.equal(safeName('../../etc'), 'etc');
  assert.equal(safeName('Задача', 'x'), 'x');
});

test('editors are looked for in a sensible order, and a missing one is said plainly', async () => {
  delete process.env.CFSE_EDITOR_COMMAND;
  const found = editorCommands('/Users/me', (f) => f === '/Users/me/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code' || f === '/usr/local/bin/cursor');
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
