import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { installCommand } from '../../extension/src/state/platform.js';
import { dataDir } from './helpers.mjs';
import { EXTENSION_ID, ROOT, checkNote, checkRunning, executable, freePort, ping, stopped, tokenIn } from './install-helpers.mjs';

/**
 * Runs install.sh, uninstall.sh and site/install.sh for a made-up user: own HOME, own port, and stand-ins for open and
 * for launchctl or systemctl, see install-services.mjs. The scripts for Windows are in install-windows.test.mjs.
 */
const BOOTSTRAP = path.join(ROOT, 'site/install.sh');
/** The ways to start the runner that this system has. */
const WAYS = { darwin: ['launchd'], linux: ['systemd', 'autostart'] }[process.platform] || [];
const MAC = WAYS[0] === 'launchd';
const LINUX = WAYS[0] === 'systemd';
const notHere = !WAYS.length && 'install.sh is for Mac and Linux, Windows has install.ps1';
const pids = new Set();
process.on('exit', () => { for (const pid of pids) try { process.kill(pid); } catch { /* gone */ } });

if (!notHere) execFileSync(process.execPath, [path.join(ROOT, 'package.mjs'), '--without-compiler', '--out', dataDir], { stdio: 'pipe' });
const ZIP = path.join(dataDir, 'cf-side-editor.zip');

/** What is in the home folder afterwards. */
const ITS_OWN = ['.cf-side-editor', MAC ? 'Library' : '.config', 'cf-side-editor'];

let users = 0;
async function user({ home: name = 'home', stubs = {}, way = WAYS[0] } = {}) {
  const base = path.join(dataDir, `user-${users += 1}`);
  const home = path.join(base, name);
  const bin = path.join(base, 'bin');
  const log = path.join(base, 'calls.log');
  const pidFile = path.join(base, 'pid');
  const keepalive = path.join(home, '.cf-side-editor/keepalive.pid');
  const port = await freePort();
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(bin);
  fs.writeFileSync(log, '');
  for (const service of ['launchctl', 'systemctl']) {
    const standIn = [process.execPath, path.join(ROOT, 'tests/features/install-services.mjs'), service, log, pidFile];
    executable(path.join(bin, service), `#!/bin/bash\nexec ${standIn.map((word) => `'${word}'`).join(' ')} "$@"\n`);
  }
  // As systemctl answers in a container or on a system that starts with something else
  if (way === 'autostart') executable(path.join(bin, 'systemctl'), '#!/bin/bash\necho "Failed to connect to bus" >&2\nexit 1\n');
  executable(path.join(bin, 'open'), `#!/bin/bash\necho "open $*" >> '${log}'\n`);
  for (const [command, text] of Object.entries(stubs)) executable(path.join(bin, command), `#!/bin/bash\n${text}\n`);

  const env = {
    HOME: home, PATH: `${bin}:/usr/bin:/bin:/usr/sbin:/sbin`, TMPDIR: process.env.TMPDIR || '/tmp', LANG: 'en_US.UTF-8',
    CFSE_PORT: String(port), CFSE_NODE: process.execPath, CFSE_ZIP_URL: `file://${ZIP}`,
  };
  const sh = (args, { input = '', ...more } = {}) => {
    const res = spawnSync('/bin/bash', args, { env: { ...env, ...more }, input, encoding: 'utf8', timeout: 60000 });
    for (const file of [pidFile, keepalive]) if (fs.existsSync(file)) pids.add(Number(fs.readFileSync(file, 'utf8')));
    return { status: res.status, out: res.stdout + res.stderr };
  };
  return {
    home,
    log,
    port,
    sh,
    target: path.join(home, 'cf-side-editor'),
    /** The file that starts the runner when you sign in. */
    starter: path.join(home, { launchd: 'Library/LaunchAgents/com.cf_side_editor.runner.plist', systemd: '.config/systemd/user/cf-side-editor.service', autostart: '.config/autostart/cf-side-editor.desktop' }[way]),
    calls: () => fs.readFileSync(log, 'utf8'),
    /** As `curl … | bash` does it: the script comes through standard input. */
    bootstrap: (more = {}) => sh([], { input: fs.readFileSync(BOOTSTRAP, 'utf8'), ...more }),
    unpack(folder) {
      fs.mkdirSync(folder, { recursive: true });
      execFileSync('unzip', ['-q', ZIP, '-d', folder]);
      return path.join(folder, 'cf-side-editor');
    },
  };
}

for (const way of WAYS) test(`install.sh starts the runner from a folder with an awkward name, and uninstall.sh stops it (${way})`, async () => {
  const me = await user({ way, home: `it's "my" & <home> $HOME ${LINUX ? '100% `x`' : ''}` });
  const folder = me.unpack(path.join(me.home, 'some place'));
  const first = me.sh([path.join(folder, 'install.sh')]);
  assert.equal(first.status, 0, first.out);
  assert.match(first.out, /Runner daemon is running/);
  assert.match(first.out, /Next steps/);

  const token = tokenIn(folder);
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.equal(await ping(me.port, token), 200);
  assert.equal(await ping(me.port, 'wrong'), 401);
  await checkNote(me.port, token, first.out);
  assert.equal(await ping(me.port, token, 'a'.repeat(32)), 403);
  for (const file of [path.join(folder, 'extension/local-token.json'), path.join(me.home, '.cf-side-editor/server-token')]) assert.equal(fs.statSync(file).mode & 0o777, 0o600);

  // You wait for the compiler, so nothing may slow the runner down
  const starter = fs.readFileSync(me.starter, 'utf8');
  if (MAC) assert.match(starter, /<key>ProcessType<\/key>\s*<string>Interactive<\/string>/);
  else assert.doesNotMatch(starter, /Nice|Weight|Quota|Scheduling|Slice/);
  if (way === 'systemd') assert.match(starter, /^KillMode=process$/m, 'an editor that the runner opened stays');
  if (way === 'autostart') assert.equal(os.getPriority(Number(fs.readFileSync(path.join(me.home, '.cf-side-editor/keepalive.pid'), 'utf8'))), os.getPriority());

  const again = me.sh([path.join(folder, 'install.sh'), `${EXTENSION_ID},${'b'.repeat(32)}`]);
  assert.equal(again.status, 0, again.out);
  assert.equal(tokenIn(folder), token, 'the extension stays connected');
  assert.equal(await ping(me.port, token), 200);
  assert.equal(await ping(me.port, token, 'b'.repeat(32)), 200, 'a copy with another id is let in when asked for');

  await checkRunning(me.port, token, dataDir, () => {
    const gone = me.sh([path.join(folder, 'uninstall.sh')]);
    assert.equal(gone.status, 0, gone.out);
  });
  assert.ok(await stopped(me.port));
  assert.ok(!fs.existsSync(me.starter));
  if (LINUX) assert.deepEqual(fs.readdirSync(path.join(me.home, '.cf-side-editor')), ['headers', 'solutions']);
  assert.ok(!fs.existsSync(path.join(folder, 'extension/local-token.json')));
});

test('install.sh says what is wrong and changes nothing', { skip: notHere }, async () => {
  const refuses = async ({ stubs, at = 'code', args = [], env = {} }, reason) => {
    const me = await user({ stubs });
    const folder = me.unpack(path.join(me.home, at));
    const res = me.sh([path.join(folder, 'install.sh'), ...args], env);
    assert.equal(res.status, 1, res.out);
    assert.match(res.out, reason);
    assert.equal(me.calls(), '');
    assert.ok(!fs.existsSync(path.join(me.home, '.cf-side-editor')));
    assert.ok(!fs.existsSync(path.join(folder, 'extension/local-token.json')));
  };
  await refuses({ stubs: { uname: 'echo FreeBSD' } }, /works on Mac, Windows and Linux/);
  await refuses({ stubs: { uname: 'echo MINGW64_NT-10.0-26100' } }, /run install\.ps1 instead/);
  await refuses({ stubs: { id: 'echo 0' } }, /without sudo/);
  await refuses({ env: { CFSE_NODE: '/nowhere/node' } }, /nodejs\.org/);
  await refuses({ env: { CFSE_NODE: '/nowhere/node' }, stubs: { node: `[ "$1" = -p ] && echo "$0" || { [ "$1" = --version ] && echo v12.0.0; }; [ "$1" != -e ]` } }, /v12\.0\.0 is too old/);
  await refuses({ args: ['not an id'] }, /not an extension id/);
  if (MAC) for (const at of ['Desktop', 'Documents/a b', 'Downloads', 'downloads', 'Library/Mobile Documents/x']) await refuses({ at }, /Move it to your home folder/);
});

test('install.sh finds Node on its own and only warns about a missing compiler', { skip: !MAC && 'about the tools of a Mac' }, async () => {
  const me = await user({ stubs: { node: `exec "${process.execPath}" "$@"`, 'xcode-select': 'exit 2', ls: 'exit 1' } });
  const folder = me.unpack(path.join(me.home, 'code'));
  const res = me.sh([path.join(folder, 'install.sh')], { CFSE_NODE: '/nowhere/node' });
  assert.equal(res.status, 0, res.out);
  assert.match(res.out, /That is fine, as C\+\+ and C run inside the extension[^]*xcode-select --install/);
  assert.match(res.out, /Runner daemon is running/);
  assert.ok(fs.readFileSync(me.starter, 'utf8').includes(`<string>${process.execPath}</string>`), 'not the shortcut in PATH');
  me.sh([path.join(folder, 'uninstall.sh')]);
});

for (const way of WAYS) test(`the one-liner installs, updates and keeps what is yours (${way})`, async () => {
  const me = await user({ way });
  const first = me.bootstrap();
  assert.equal(first.status, 0, first.out);
  assert.match(first.out, /Load unpacked/);
  assert.ok(first.out.includes(`${me.target}/extension`));
  assert.doesNotMatch(first.out, /Next steps/, 'one list of steps, not two');
  if (MAC) assert.match(me.calls(), /open -R .*cf-side-editor\/extension/);
  const token = tokenIn(me.target);
  assert.equal(await ping(me.port, token), 200);

  fs.writeFileSync(path.join(me.target, 'my notes.txt'), 'mine');
  fs.writeFileSync(path.join(me.target, 'extension/src/removed-since.js'), '');
  fs.writeFileSync(path.join(me.target, 'extension/dist/content.js'), 'old');
  const second = me.bootstrap({ CFSE_OPEN: '0' });
  assert.equal(second.status, 0, second.out);
  assert.match(second.out, /up to date/);
  if (MAC) assert.equal(me.calls().match(/open -R/g).length, 1, 'opens nothing when told so');
  assert.equal(tokenIn(me.target), token);
  assert.equal(await ping(me.port, token), 200);
  assert.equal(fs.readFileSync(path.join(me.target, 'my notes.txt'), 'utf8'), 'mine');
  assert.ok(!fs.existsSync(path.join(me.target, 'extension/src/removed-since.js')));
  assert.ok(fs.statSync(path.join(me.target, 'extension/dist/content.js')).size > 100000);
  assert.deepEqual(fs.readdirSync(me.home).sort(), ITS_OWN, 'no temporary folders are left');
  me.sh([path.join(me.target, 'uninstall.sh')]);
});

test('the command of an install from the Chrome Web Store connects it, beside the others', { skip: notHere }, async () => {
  const me = await user();
  const [first, second] = [['a', '1'], ['b', '2']].map(([id, key]) => ({ id: id.repeat(32), key: key.repeat(32) }));
  const connect = ({ id, key }) => me.bootstrap({ CFSE_PAIR: `${id}:${key}` });

  const res = connect(first);
  assert.equal(res.status, 0, res.out);
  assert.match(res.out, /Your browser is connected/);
  assert.doesNotMatch(res.out, /Load unpacked|chrome:\/\/extensions/);
  assert.doesNotMatch(me.calls(), /^open/m, 'and opens nothing');
  assert.equal(await ping(me.port, first.key, first.id), 200);
  assert.equal(await ping(me.port, first.key, second.id), 403);
  assert.equal(await ping(me.port, second.key, first.id), 401);

  assert.equal(connect(second).status, 0);
  assert.equal(connect(second).status, 0);
  const file = path.join(me.home, '.cf-side-editor/paired');
  assert.equal(fs.readFileSync(file, 'utf8'), `${first.id} ${first.key}\n${second.id} ${second.key}\n`);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(me.bootstrap({ CFSE_OPEN: '0' }).status, 0, 'also after an update without it');
  for (const { id, key } of [first, second, { id: EXTENSION_ID, key: tokenIn(me.target) }]) assert.equal(await ping(me.port, key, id), 200);

  for (const wrong of ['x', `${first.id}:`, `${first.id}:${first.key} x`, `${first.id}:$(id)`]) assert.match(connect({ id: wrong, key: '' }).out, /not complete/);
  me.sh([path.join(me.target, 'uninstall.sh')]);
  assert.ok(!fs.existsSync(file));
});

test('without Node the extension is still there, and the reason is given', { skip: notHere }, async () => {
  const me = await user();
  const res = me.bootstrap({ CFSE_NODE: '/nowhere/node' });
  assert.equal(res.status, 1);
  assert.match(res.out, /nodejs\.org/);
  assert.match(res.out, /Writing and submitting code works without it/);
  assert.ok(fs.existsSync(path.join(me.target, 'extension/manifest.json')));
  assert.equal(me.calls(), '');
});

test('the one-liner leaves a folder alone that is not its own', { skip: notHere }, async () => {
  const tree = (dir) => fs.readdirSync(dir, { recursive: true }).sort();
  const refuses = async (prepare, reason, more) => {
    const me = await user(more);
    prepare(me);
    const before = tree(me.home);
    const res = me.bootstrap();
    assert.equal(res.status, 1, res.out);
    assert.match(res.out, reason);
    assert.deepEqual(tree(me.home), before);
    assert.equal(me.calls(), '');
  };
  const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
  await refuses((me) => put(path.join(me.target, 'thesis.txt'), 'x'), /holds something else/);
  await refuses((me) => put(me.target, 'x'), /not a folder/);
  await refuses((me) => { me.unpack(me.home); fs.mkdirSync(path.join(me.target, '.git')); }, /git checkout/);
  await refuses((me) => fs.symlinkSync(me.unpack(path.join(me.home, 'code')), me.target), /not a folder/);
  await refuses(() => {}, /for Mac and Linux/, { stubs: { uname: 'echo FreeBSD' } });
  await refuses(() => {}, /install\.ps1 \| iex/, { stubs: { uname: 'echo MINGW64_NT-10.0-26100' } });
});

test('a bad download changes nothing', { skip: notHere }, async () => {
  const me = await user();
  assert.equal(me.bootstrap({ CFSE_OPEN: '0' }).status, 0);
  const token = tokenIn(me.target);
  const cut = path.join(dataDir, 'cut.zip');
  fs.writeFileSync(cut, fs.readFileSync(ZIP).subarray(0, 200000));
  const other = path.join(dataDir, 'other.zip');
  execFileSync('zip', ['-q', other, 'package.json'], { cwd: ROOT });
  for (const [url, reason] of [[`file://${cut}`, /damaged/], [`file://${other}`, /not CF Side Editor/], [`file://${dataDir}/missing.zip`, /did not work/]]) {
    const res = me.bootstrap({ CFSE_ZIP_URL: url });
    assert.equal(res.status, 1, res.out);
    assert.match(res.out, reason);
    assert.equal(tokenIn(me.target), token);
    assert.equal(await ping(me.port, token), 200, 'the runner goes on');
    assert.deepEqual(fs.readdirSync(me.home).sort(), ITS_OWN);
  }
  me.sh([path.join(me.target, 'uninstall.sh')]);
});

test('a script that is cut off while downloading runs nothing', { skip: notHere }, async () => {
  const me = await user();
  const script = fs.readFileSync(BOOTSTRAP, 'utf8');
  const end = script.lastIndexOf('cfse_main "$@"');
  for (let at = 0; at < end + 'cfse_mai'.length; at += at > end - 60 ? 1 : 97) me.sh([], { input: script.slice(0, at) });
  assert.deepEqual(fs.readdirSync(me.home), []);
  assert.equal(me.calls(), '');
});

test('the command in the extension is the one this site serves', () => {
  for (const system of ['mac', 'linux']) assert.ok(fs.readFileSync(BOOTSTRAP, 'utf8').includes(installCommand(system)));
  const built = fs.readFileSync(path.join(ROOT, 'extension/dist/content.js'), 'utf8');
  for (const system of ['mac', 'windows']) assert.ok(built.includes(installCommand(system).replace(/^curl.*\| bash$/, 'curl -fsSL https://om45672.github.io/Codeforces_extension/install.sh | ')), 'dist/content.js is built');
});

test('Linux: the service finds the programs that your terminal finds', { skip: !LINUX && 'Linux only' }, async () => {
  const me = await user();
  const own = path.join(me.home, 'own tools');
  fs.mkdirSync(own);
  executable(path.join(own, 'clangd'), '');
  const folder = me.unpack(path.join(me.home, 'code'));
  const PATH = `relative:${path.dirname(me.log)}/bin:/nowhere:${own}:/usr/bin:/bin:${own}`;
  assert.equal(me.sh([path.join(folder, 'install.sh')], { PATH }).status, 0);
  const found = fs.readFileSync(me.starter, 'utf8').match(/"PATH=(.*)"/)[1].split(':');
  assert.deepEqual(found.slice(0, 2), [own, '/usr/bin'], 'in the same order, without folders that have nothing to offer');
  assert.equal(new Set(found).size, found.length);
  me.sh([path.join(folder, 'uninstall.sh')]);
});

test('Linux: without systemd the desktop entry starts the runner', { skip: !LINUX && 'Linux only' }, async () => {
  const me = await user({ way: 'autostart', home: 'a "b" `c` $d 5%d' });
  const folder = me.unpack(me.home);
  assert.equal(me.sh([path.join(folder, 'install.sh')]).status, 0);
  // As the desktop reads it: the escapes of any value, then those between quotes, then %%
  const value = fs.readFileSync(me.starter, 'utf8').match(/^Exec=(.*)$/m)[1].replace(/\\(.)/g, '$1');
  const words = [...value.matchAll(/"((?:\\.|[^"\\`$])*)"/g)].map((m) => m[1].replace(/\\(.)/g, '$1').replaceAll('%%', '%'));
  assert.deepEqual(words, [process.execPath, path.join(folder, 'native-host/keepalive.js')]);
  const token = tokenIn(folder);
  assert.equal(await ping(me.port, token), 200);

  // Changing to systemd later leaves nothing of the old way behind
  fs.copyFileSync(path.join(path.dirname(me.log), 'bin/launchctl'), path.join(path.dirname(me.log), 'bin/systemctl'));
  fs.writeFileSync(path.join(path.dirname(me.log), 'bin/systemctl'), fs.readFileSync(path.join(path.dirname(me.log), 'bin/launchctl'), 'utf8').replace("'launchctl'", "'systemctl'"));
  assert.equal(me.sh([path.join(folder, 'install.sh')]).status, 0);
  assert.ok(!fs.existsSync(me.starter));
  assert.equal(await ping(me.port, token), 200);
  me.sh([path.join(folder, 'uninstall.sh')]);
  assert.ok(await stopped(me.port));
});

test('Linux: names the command that installs what is missing', { skip: !LINUX && 'Linux only' }, async () => {
  for (const [manager, node, compiler] of [['apt-get', /apt install nodejs/, /apt install g\+\+ clangd/], ['dnf', /dnf install nodejs/, /dnf install gcc-c\+\+/], ['pacman', /pacman -S nodejs/, /pacman -S gcc/], ['zypper', /zypper install nodejs/, /zypper install gcc-c\+\+/]]) {
    const me = await user({ stubs: { [manager]: '' } });
    const folder = me.unpack(path.join(me.home, 'code'));
    // Only what the script itself needs, so neither Node nor a compiler
    const bin = path.dirname(me.log) + '/bin';
    for (const tool of ['bash', 'uname', 'id', 'dirname', 'basename', 'cat', 'tr', 'sed', 'grep', 'mkdir', 'chmod', 'rm', 'seq', 'sleep', 'ps', 'curl']) fs.symlinkSync(execFileSync('which', [tool], { encoding: 'utf8' }).trim(), path.join(bin, tool));
    const missing = me.sh([path.join(folder, 'install.sh')], { PATH: bin, CFSE_NODE: '' });
    assert.equal(missing.status, 1);
    assert.match(missing.out, node);
    const res = me.sh([path.join(folder, 'install.sh')], { PATH: bin });
    assert.equal(res.status, 0, res.out);
    assert.match(res.out, compiler);
    me.sh([path.join(folder, 'uninstall.sh')], { PATH: bin });
  }
});

test('Linux: a browser from Flatpak or Snap gets the hint it needs', { skip: !LINUX && 'Linux only' }, async () => {
  const me = await user();
  fs.mkdirSync(path.join(me.home, '.var/app/com.google.Chrome'), { recursive: true });
  fs.mkdirSync(path.join(me.home, 'snap/chromium'), { recursive: true });
  const open = me.unpack(path.join(me.home, 'code'));
  const first = me.sh([path.join(open, 'install.sh')]);
  assert.match(first.out, /flatpak override --user --filesystem="[^"]*code\/cf-side-editor:ro" com\.google\.Chrome/);
  assert.doesNotMatch(first.out, /Snap/);
  const hidden = me.unpack(path.join(me.home, '.apps'));
  assert.match(me.sh([path.join(hidden, 'install.sh')]).out, /from Snap/);
  me.sh([path.join(hidden, 'uninstall.sh')]);
});
