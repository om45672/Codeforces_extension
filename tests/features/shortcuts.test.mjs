import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { quoteFolder } from '../../extension/src/features/github.js';
import { freeAltGr, hasMainKey, installCommand, keyLabel, snippetsPlace, systemOf, terminalOf } from '../../extension/src/state/platform.js';
import { ICONS } from '../../extension/src/ui/icons.js';
import { pcLabel } from '../../site/js/keys.js';

const read = (file) => fs.readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const CHROME = 'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const NAVIGATORS = {
  mac: { platform: 'MacIntel', userAgent: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${CHROME}`, userAgentData: { platform: 'macOS' } },
  windows: { platform: 'Win32', userAgent: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${CHROME}`, userAgentData: { platform: 'Windows' } },
  linux: { platform: 'Linux x86_64', userAgent: `Mozilla/5.0 (X11; Linux x86_64) ${CHROME}`, userAgentData: { platform: 'Linux' } },
  other: { platform: 'Linux x86_64', userAgent: `Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) ${CHROME}`, userAgentData: { platform: 'Chrome OS' } },
};
const MAC_WORDS = /[⌘⌥⌃⇧↵]|\bMac\b|Terminal/;

test('the system is recognised, also without the newer way to ask', () => {
  for (const [system, nav] of Object.entries(NAVIGATORS)) {
    assert.equal(systemOf(nav), system);
    assert.equal(systemOf({ ...nav, userAgentData: undefined }), system);
  }
  assert.equal(systemOf({ platform: 'Linux armv81', userAgent: `Mozilla/5.0 (Linux; Android 10; K) ${CHROME}` }), 'other');
  assert.equal(systemOf({ platform: 'FreeBSD amd64', userAgent: `Mozilla/5.0 (X11; FreeBSD amd64) ${CHROME}` }), 'other');
});

test('what a shortcut is called on each system', () => {
  const expected = {
    '⌘⇧E': 'Alt+Shift+E', "⌘'": "Ctrl+'", '⌘↵': 'Ctrl+Enter', '⌥⇧A': 'Shift+Alt+A', '⌘F  ⌥⌘F': 'Ctrl+F  Ctrl+H', '⌘G  ⌘⇧G': 'F3  Shift+F3', '⌃⌘→  ⌃⌘←': 'Shift+Alt+→  Shift+Alt+←',
    '⌘K': 'Ctrl+K', '⌃G': 'Ctrl+G', '⌃D': 'Ctrl+D', '⌃Space': 'Ctrl+Space', '⌘⇧L': 'Ctrl+Shift+L', '⌥⌘↵  ⇧⌘↵': 'Ctrl+Alt+Enter  Ctrl+Shift+Enter', '⇧⌘\\': 'Ctrl+Shift+\\', '⌘=  ⌘-': 'Ctrl+=  Ctrl+-',
    '⌥↑  ⌥↓': 'Alt+↑  Alt+↓', '⇧↵': 'Shift+Enter', '↵': 'Enter', esc: 'Esc', F8: 'F8',
  };
  for (const [mac, pc] of Object.entries(expected)) {
    assert.equal(keyLabel(mac, 'mac'), mac);
    for (const system of ['windows', 'linux', 'other']) assert.equal(keyLabel(mac, system), pc);
  }
  assert.equal(keyLabel('⌘⇧E', 'windows'), JSON.parse(read('extension/manifest.json')).commands['toggle-editor'].suggested_key.default);
});

test('Ctrl+K opens the palette where it is not a key for editing text', () => {
  assert.equal(hasMainKey({ metaKey: true, ctrlKey: false }, 'mac'), true);
  assert.equal(hasMainKey({ metaKey: false, ctrlKey: true }, 'mac'), false);
  assert.equal(hasMainKey({ metaKey: false, ctrlKey: true }, 'windows'), true);
  assert.equal(hasMainKey({ metaKey: true, ctrlKey: false }, 'linux'), false);
});

test('AltGr types characters and is no shortcut', () => {
  const press = (altGraph, keys) => {
    const e = Object.create({ ctrlKey: true, altKey: true, shiftKey: false, getModifierState: (name) => altGraph && name === 'AltGraph', ...keys });
    freeAltGr(e);
    return [e.ctrlKey, e.altKey];
  };
  assert.deepEqual(press(true), [false, false]);
  assert.deepEqual(press(false), [true, true], 'the real Ctrl+Alt');
  assert.deepEqual(press(true, { altKey: false }), [true, false], 'Ctrl held as well on Linux, as for Ctrl+[ on a German keyboard');
});

test('the commands and places of each system', () => {
  assert.match(installCommand('windows'), /^irm https:\S+\/install\.ps1 \| iex$/);
  const pair = `${'a'.repeat(32)}:${'0'.repeat(32)}`;
  assert.equal(installCommand('windows', pair), `$env:CFSE_PAIR='${pair}'; ${installCommand('windows')}`);
  for (const system of ['mac', 'linux']) assert.equal(installCommand(system, pair), installCommand(system).replace('| bash', `| CFSE_PAIR=${pair} bash`));
  for (const system of ['mac', 'linux']) assert.match(installCommand(system), /^curl -fsSL https:\S+\/install\.sh \| bash$/);
  assert.deepEqual(['mac', 'windows', 'linux'].map(terminalOf), ['Terminal', 'PowerShell', 'a terminal']);
  assert.equal(snippetsPlace('windows').folder, '%APPDATA%\\Code\\User\\snippets');
  assert.equal(snippetsPlace('linux').folder, '~/.config/Code/User/snippets');
  for (const system of ['windows', 'linux']) assert.doesNotMatch(snippetsPlace(system).hint, MAC_WORDS);
});

test('a folder in a command to paste', () => {
  assert.equal(quoteFolder('~/code/solutions', 'mac'), '~/code/solutions');
  assert.equal(quoteFolder('~/my "code"/$x', 'linux'), '"$HOME/my \\"code\\"/\\$x"');
  assert.equal(quoteFolder('C:\\code\\solutions', 'windows'), 'C:\\code\\solutions');
  assert.equal(quoteFolder('~/code', 'windows'), '"$HOME/code"', 'PowerShell gives ~ to git as it is');
  assert.equal(quoteFolder('~\\code', 'windows'), '"$HOME\\code"');
  assert.equal(quoteFolder('C:\\it’s $5 `x`', 'windows'), '"C:\\it’s `$5 ``x``"');
  assert.equal(quoteFolder('D:\\a;b', 'windows'), '"D:\\a;b"');
});

/** Loads the extension as in a browser on that system and returns what `body` gives. */
async function onSystem(system, body) {
  const code = `
    Object.defineProperty(globalThis, 'navigator', { value: ${JSON.stringify(NAVIGATORS[system])}, configurable: true });
    const load = (file) => import(new URL(file, ${JSON.stringify(new URL('../../extension/src/', import.meta.url).href)}));
    const result = await (async () => { ${body} })();
    process.stdout.write(JSON.stringify(result));`;
  const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', code], { cwd: fileURLToPath(new URL('../..', import.meta.url)) });
  return JSON.parse(stdout);
}

test('the keys of the editor', async () => {
  const body = `
    const { CodeEditor } = await load('editor/codeEditor.js');
    const { CM } = await load('vendor/codemirror.js');
    const all = Object.create(CodeEditor.prototype, { options: { value: { readOnly: false, placeholder: '' } }, slots: { value: {} } });
    all.problemTip = () => [];
    return { own: all.shortcuts().map((b) => b.key), leavesPage: all.createState('').facet(CM.keymap).flat().filter((b) => /^Alt-Arrow(Left|Right)$/.test(b.key) && b.shift).length };`;
  const [mac, windows, linux] = await Promise.all(['mac', 'windows', 'linux'].map((system) => onSystem(system, body)));
  assert.deepEqual(windows, linux);
  const keys = windows.own.slice(0, windows.own.indexOf('Tab')).map((key) => key.replace('Mod-', 'Ctrl-'));
  assert.deepEqual(keys, [...new Set(keys)], 'none is there twice');
  assert.ok(keys.includes('Ctrl-h') && !mac.own.includes('Ctrl-h'), 'on a Mac ⌃H deletes a character');
  assert.ok(mac.own.includes('Mod-s') && mac.own.includes('Ctrl-s'));
  assert.equal(windows.leavesPage, 0, 'Shift+Alt+→ is left to the next problem');
  assert.equal(mac.leavesPage, 2);
  // What a page can never have: the browser closes or opens windows and tabs first.
  for (const key of keys) assert.doesNotMatch(key, /^(?:Shift-)?Ctrl-(?:n|t|w|Tab)$/i);
});

test('nothing speaks of another computer', async () => {
  const body = `
    const settings = { githubFolder: '~/code', githubPush: true };
    const panel = { settings, site: { id: 'codeforces', name: 'Codeforces' }, problem: { contestId: '4' }, features: {}, root: { querySelector: () => null } };
    const { submitGuard } = await load('features/submitGuard.js');
    const { Repository } = await load('features/github.js');
    const { contestBar } = await load('features/contestBar.js');
    const { tourSteps } = await load('features/tour.js');
    const { keyLabel, SYSTEM, NO_RUNNER, COMPUTER, TERMINAL, HAS_RUNNER } = await load('state/platform.js');
    const { installCmd } = await load('state/defaults.js');
    const repository = new Repository(panel);
    const git = ['git', 'folder', 'repository', 'branch', 'identity', 'ok'].map((state) => { repository.found = { ok: true, state, branch: 'main', name: 'me' }; return String(repository.stateMarkup()); });
    settings.githubFolder = '';
    git.push(String(repository.stateMarkup()));
    const steps = [true, false].flatMap((hostReady) => tourSteps(() => ({ system: SYSTEM, hostReady, siteName: 'Codeforces', interactive: false, tests: 2 }))).map((s) => String(s.about().text));
    return { git, texts: [JSON.stringify(submitGuard(panel).settings()), contestBar(panel).keys.map(([, k]) => keyLabel(k)), ...steps, COMPUTER, TERMINAL].map(String), INSTALL_CMD: installCmd(), HAS_RUNNER, NO_RUNNER };`;
  const [mac, windows, linux, other] = await Promise.all(['mac', 'windows', 'linux', 'other'].map((system) => onSystem(system, body)));
  for (const { git, texts } of [windows, linux, other]) for (const text of [...git, ...texts]) assert.doesNotMatch(text, MAC_WORDS);
  assert.match(mac.git[0], /in Terminal:.*xcode-select --install/);
  assert.match(windows.git[0], /in PowerShell:.*winget install/);
  assert.match(linux.git[0], /in a terminal, on Debian or Ubuntu with:.*apt install git/);
  assert.match(windows.git[1], /git init &quot;\$HOME\/code&quot;/);
  assert.match(mac.texts.join(), /⌘↵ again submits.*⌃⌘→.*⌘⇧E.*Mac,Terminal$/s);
  assert.deepEqual([mac, windows, linux, other].map((s) => s.HAS_RUNNER), [true, true, true, false]);
  assert.match(other.texts.join(), /macOS, Windows or Linux/);
  assert.match(windows.INSTALL_CMD, /install\.ps1/);
});

test('the website and the README say the same as the extension', () => {
  const page = read('site/index.html');
  const shown = [...page.matchAll(/<kbd[^>]*>([^<]+)<\/kbd>/g)].map((m) => m[1].replace('&#39;', "'"));
  const combos = [...read('site/js/tiles.js').match(/const MAC_COMBOS = (.*);/)[1].matchAll(/\[(["'])(.+?)\1, '/g)].map((m) => m[2]);
  assert.ok(shown.length > 25 && combos.length === 8);
  for (const combo of [...shown, ...combos]) assert.equal(pcLabel(combo), keyLabel(combo, 'windows'), combo);
  const commandOf = (id) => page.match(new RegExp(`id="cmd-${id}">(.*?)</code>`))[1].replace(/<[^>]+>/g, '');
  const readme = read('README.md');
  for (const system of ['mac', 'windows', 'linux']) {
    assert.equal(commandOf(system), installCommand(system));
    assert.ok(readme.includes(installCommand(system)));
  }
  const table = readme.slice(readme.indexOf('## Shortcuts'), readme.indexOf('## Design'));
  const words = { '←': 'Left', '→': 'Right', '↑': 'Up', '↓': 'Down' };
  for (const combo of shown) assert.ok(table.includes(`\`${keyLabel(combo, 'linux').replace(/[←→↑↓]/, (arrow) => words[arrow])}\``), `${combo} is in the README`);
});

test('the store text fits and is the same in both places', () => {
  const { description } = JSON.parse(read('extension/manifest.json'));
  assert.ok(description.length <= 132);
  assert.doesNotMatch(description, /Mac/);
  assert.ok(read('generate-assets.mjs').includes(`description: '${description}'`));
});

test('every icon the panel asks for is there', () => {
  // A missing one shows up as the word "undefined" on a button.
  const missing = [];
  const look = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) { if (entry.name !== 'vendor') look(file); continue; }
      if (!entry.name.endsWith('.js')) continue;
      for (const [, name] of fs.readFileSync(file, 'utf8').matchAll(/\bICONS\.(\w+)/g)) if (!(name in ICONS)) missing.push(`${entry.name}: ${name}`);
    }
  };
  look(fileURLToPath(new URL('../../extension/src', import.meta.url)));
  assert.deepEqual(missing, []);
});
