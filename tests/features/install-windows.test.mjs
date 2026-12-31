import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { dataDir } from './helpers.mjs';
import { installCommand } from '../../extension/src/state/platform.js';
import { EXTENSION_ID, ROOT, checkNote, checkRunning, executable, freePort, ping, stopped, tokenIn } from './install-helpers.mjs';

/**
 * Runs install.ps1, uninstall.ps1 and site/install.ps1 for a made-up user, in Windows PowerShell 5.1 and PowerShell 7.
 * Your own startup entry stays out of it: the scripts under test write to another registry key. Where there is no
 * Windows but PowerShell 7, its few parts that are missing there have stand-ins: the registry, the list of processes
 * and conhost.exe.
 */
const WINDOWS = process.platform === 'win32';
const SHELLS = (WINDOWS ? ['powershell', 'pwsh'] : ['pwsh']).filter((shell) => spawnSync(shell, ['-NoProfile', '-Command', 'exit 0']).status === 0);
const skip = !SHELLS.length && 'needs PowerShell';
const SCRIPTS = ['install.ps1', 'uninstall.ps1', 'site/install.ps1', 'tests/install-on-windows.ps1'];
const RUN_KEY = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const TEST_KEY = `HKCU:\\Software\\cfse-test-${process.pid}`;
const pids = new Set();
process.on('exit', () => { for (const pid of pids) try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } });

const STAND_INS = `
function Get-EntryFile { Join-Path $env:USERPROFILE 'registry.txt' }
if (-not (Test-Path HKCU:)) { $null = New-PSDrive -Name HKCU -PSProvider FileSystem -Root $env:USERPROFILE }
function Test-Path([Parameter(Position = 0)][string]$Path, [string]$LiteralPath, [string]$PathType = 'Any') {
    if ($Path -like 'HKCU:\\*') { return $true }
    if ($LiteralPath) { Microsoft.PowerShell.Management\\Test-Path -LiteralPath $LiteralPath -PathType $PathType -ErrorAction SilentlyContinue } else { Microsoft.PowerShell.Management\\Test-Path -Path $Path }
}
function Set-ItemProperty([string]$Path, [string]$Name, [string]$Value) { [IO.File]::WriteAllText((Get-EntryFile), $Value) }
function Remove-ItemProperty([string]$Path, [string]$Name) { [IO.File]::Delete((Get-EntryFile)) }
function Get-CimInstance([string]$Class, [string]$Filter) {
    $id = $Filter -replace '\\D', ''
    $line = if ($IsMacOS) { /bin/ps -ww -o command= -p $id } else { [IO.File]::ReadAllText("/proc/$id/cmdline") -replace "\`0", ' ' }
    $line = $line -replace '/', '\\'
    [pscustomobject]@{ CommandLine = $line }
}
`;

/** The scripts of the zip as they are, but for the place in the registry and, elsewhere than on Windows, the stand-ins. */
function adapt(folder) {
  for (const name of ['install.ps1', 'uninstall.ps1']) {
    const file = path.join(folder, name);
    const text = fs.readFileSync(file, 'utf8');
    const stop = "$ErrorActionPreference = 'Stop'\n";
    assert.ok(text.includes(RUN_KEY) && text.includes(stop));
    fs.writeFileSync(file, text.replace(RUN_KEY, TEST_KEY).replace(stop, stop + (WINDOWS ? '' : STAND_INS)));
  }
}

/** zip and unzip come from Unix. */
const slashes = (file) => file.replaceAll('\\', '/');
const unzip = (zip, to) => {
  fs.mkdirSync(to, { recursive: true });
  execFileSync('unzip', ['-q', slashes(zip), '-d', slashes(to)]);
  return path.join(to, 'cf-side-editor');
};
const packed = path.join(dataDir, 'packed');
const files = new Map([['/install.ps1', fs.readFileSync(path.join(ROOT, 'site/install.ps1'))]]);
const website = http.createServer((req, res) => {
  const body = files.get(req.url);
  // What a website sends for a kind of file it does not know
  res.writeHead(body ? 200 : 404, { 'Content-Type': 'application/octet-stream' }).end(body);
});
let site;

before(async () => {
  if (skip) return;
  execFileSync(process.execPath, [path.join(ROOT, 'package.mjs'), '--without-compiler', '--out', packed], { stdio: 'pipe' });
  adapt(unzip(path.join(packed, 'cf-side-editor.zip'), path.join(packed, 'open')));
  const zip = path.join(packed, 'adapted.zip');
  execFileSync('zip', ['-q', '-r', slashes(zip), 'cf-side-editor'], { cwd: path.join(packed, 'open') });
  files.set('/good.zip', fs.readFileSync(zip));
  files.set('/cut.zip', files.get('/good.zip').subarray(0, 200000));
  execFileSync('zip', ['-q', slashes(path.join(packed, 'other.zip')), 'package.json'], { cwd: ROOT });
  files.set('/other.zip', fs.readFileSync(path.join(packed, 'other.zip')));
  await new Promise((resolve) => website.listen(0, '127.0.0.1', resolve));
  site = `http://127.0.0.1:${website.address().port}`;
});
after(() => {
  website.close();
  if (WINDOWS && !skip) spawnSync(SHELLS[0], ['-NoProfile', '-Command', `Remove-Item -Path '${TEST_KEY}' -Recurse -ErrorAction SilentlyContinue`]);
});

let users = 0;
async function user(shell, { home: name = 'home', conhost = 'works' } = {}) {
  const base = path.join(fs.realpathSync.native(dataDir), `user-${users += 1}`);
  const home = path.join(base, name);
  const data = path.join(home, '.cf-side-editor');
  const port = await freePort();
  fs.mkdirSync(home, { recursive: true });
  const env = {
    ...process.env, HOME: home, USERPROFILE: home, LOCALAPPDATA: path.join(home, 'AppData/Local'), APPDATA: path.join(home, 'AppData/Roaming'),
    CFSE_PORT: String(port), CFSE_NODE: process.execPath, CFSE_ZIP_URL: `${site}/good.zip`, CFSE_OPEN: '0',
  };
  delete env.CFSE_DATA_DIR; // so that everything goes into the made-up home folder
  // PowerShell 7 leaves its own folders here, and 5.1 cannot use them
  for (const key of Object.keys(env)) if (/^PSModulePath$/i.test(key)) delete env[key];
  if (!WINDOWS) {
    const system = path.join(base, 'Windows/System32');
    fs.mkdirSync(system, { recursive: true });
    const run = conhost === 'works' ? 'shift\n"$@" </dev/null >/dev/null 2>&1 &' : 'exit 1';
    executable(path.join(system, 'conhost.exe'), `#!/bin/bash\necho "$*" >> '${base}/conhost.log'\n${run}\n`);
    // The browser that is looked for first: a Linux with xdg-open hands it every program that is not there.
    for (const name of ['explorer.exe', 'chrome.exe']) executable(path.join(system, name), `#!/bin/bash\necho "${name} $*" >> '${base}/opened.log'\n`);
    Object.assign(env, { OS: 'Windows_NT', SystemRoot: path.join(base, 'Windows'), PATH: `${system}:${process.env.PATH}` });
  }
  const run = (args, more = {}) => new Promise((resolve) => {
    const child = spawn(shell, ['-NoProfile', ...args], { env: { ...env, ...more }, stdio: ['ignore', 'pipe', 'pipe'], timeout: 90000 });
    let out = '';
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (text) => { out += text; });
    // "close" waits for everyone who holds the output: the runner must not
    child.on('close', (status) => {
      const pidFile = path.join(data, 'keepalive.pid');
      if (fs.existsSync(pidFile)) pids.add(Number(fs.readFileSync(pidFile, 'utf8')));
      resolve({ status, out });
    });
  });
  const command = (text, more) => run(['-Command', text], more);
  return {
    home,
    data,
    port,
    command,
    conhostLog: path.join(base, 'conhost.log'),
    opened: path.join(base, 'opened.log'),
    target: path.join(home, 'cf-side-editor'),
    script: (file, args = [], more = {}) => run(['-ExecutionPolicy', 'Bypass', '-File', file, ...args], more),
    /** As people do it, in a window that has to stay open. */
    bootstrap: (more) => command(`irm ${site}/install.ps1 | iex; 'the window is still open'; exit $LASTEXITCODE`, more),
    unpack: (to) => unzip(path.join(packed, 'adapted.zip'), to),
    atLogon: async () => {
      if (!WINDOWS) return fs.existsSync(path.join(home, 'registry.txt')) ? fs.readFileSync(path.join(home, 'registry.txt'), 'utf8') : '';
      return (await command(`(Get-ItemProperty -Path '${TEST_KEY}').'CF Side Editor'`)).out.trim();
    },
  };
}
const contents = (folder) => fs.readdirSync(folder).filter((name) => !['AppData', 'registry.txt', '.cache', '.config', '.local', '.dotnet'].includes(name)).sort();

test('the command in the extension is the one this site serves', () => {
  assert.ok(files.get('/install.ps1').toString().includes(installCommand('windows')));
});

test('the scripts are valid in Windows PowerShell 5.1 and PowerShell 7', { skip }, () => {
  const tooNew = path.join(dataDir, 'too-new.ps1');
  fs.writeFileSync(tooNew, 'Get-Uptime\nInvoke-WebRequest x -SkipCertificateCheck\n[Text.Json.JsonDocument]::Parse(1)\n$null = $true ? 1 : 2\n');
  const analyze = (scripts) => `
$ErrorActionPreference = 'Stop'
$bad = @()
$lint = if ($PSVersionTable.PSEdition -eq 'Core') { Get-Module -ListAvailable PSScriptAnalyzer | Select-Object -First 1 }
if ($lint) {
  # What Windows PowerShell 5.1 has, compared with 7. With all the lists that come along it needs gigabytes.
  $old = 'win-48_x64_10.0.17763.0_5.1.17763.316_x64_4.0.30319.42000_framework'
  $lists = Join-Path $lint.ModuleBase 'compatibility_profiles'
  $few = (New-Item -ItemType Directory -Force '${path.join(dataDir, 'lists')}').FullName
  Copy-Item (Join-Path $lists "$old.json") $few
  Copy-Item (Join-Path $lists 'win-4_x64_10.0.18362.0_7.0.0_x64_3.1.2_core.json') (Join-Path $few 'any.json')
  $compatible = @{ Enable = $true; TargetProfiles = @($old); ProfileDirPath = $few; AnyProfilePath = Join-Path $few 'any.json' }
}
foreach ($file in ${scripts.map((file) => `'${file}'`).join(', ')}) {
  $errors = $null
  $null = [Management.Automation.Language.Parser]::ParseFile($file, [ref]$null, [ref]$errors)
  $bad += $errors | ForEach-Object { "$file $_" }
  if (-not $lint) { continue }
  $bad += Invoke-ScriptAnalyzer -Path $file -Settings @{
    IncludeDefaultRules = $true
    # These scripts talk to a person, their functions are not for others, and the command of the website is irm | iex
    ExcludeRules = @('PSAvoidUsingInvokeExpression', 'PSAvoidUsingWriteHost', 'PSUseShouldProcessForStateChangingFunctions')
    Rules = @{ PSUseCompatibleSyntax = @{ Enable = $true; TargetVersions = @('5.1', '7.0') }; PSUseCompatibleCommands = $compatible; PSUseCompatibleTypes = $compatible }
  } | ForEach-Object { "$($_.ScriptName):$($_.Line) $($_.RuleName) $($_.Message)" }
}
if ($lint) { 'linted' }
$bad
exit $bad.Count`;
  for (const shell of SHELLS) {
    const env = { ...process.env };
    for (const key of Object.keys(env)) if (/^PSModulePath$/i.test(key)) delete env[key];
    const run = (scripts) => spawnSync(shell, ['-NoProfile', '-Command', analyze(scripts)], { encoding: 'utf8', env });
    const res = run(SCRIPTS.map((file) => path.join(ROOT, file)));
    assert.equal(res.status, 0, `${shell}: ${res.stdout}${res.stderr}`);
    if (!res.stdout.includes('linted')) continue;
    const seen = run([tooNew]).stdout;
    for (const line of [1, 2, 3, 4]) assert.match(seen, new RegExp(`too-new\\.ps1:${line} PSUseCompatible`), 'the check sees what 5.1 lacks');
  }
});

for (const shell of SHELLS) {
  test(`${shell}: install.ps1 starts the runner from a folder with an awkward name, and uninstall.ps1 stops it`, async () => {
    const me = await user(shell, { home: "it's & me $HOME 100% J\u00f6rg" });
    const folder = me.unpack(path.join(me.home, 'some place'));
    const first = await me.script(path.join(folder, 'install.ps1'));
    assert.equal(first.status, 0, first.out);
    assert.match(first.out, /Runner daemon is running/);
    assert.match(first.out, /Next steps/);

    const token = tokenIn(folder);
    assert.match(token, /^[0-9a-f]{64}$/);
    assert.equal(fs.readFileSync(path.join(folder, 'extension/local-token.json'), 'utf8'), `{\n  "token": "${token}"\n}\n`, 'no byte order mark');
    assert.equal(await ping(me.port, token), 200);
    assert.equal(await ping(me.port, 'wrong'), 401);
    await checkNote(me.port, token, first.out);
    assert.equal(await ping(me.port, token, 'a'.repeat(32)), 403);
    const command = await me.atLogon();
    assert.match(command, /^"[^"]*conhost\.exe" --headless "[^"]+" "[^"]+keepalive\.js"$/);
    assert.ok(command.includes(process.execPath) && command.includes('some place'));

    const keeper = Number(fs.readFileSync(path.join(me.data, 'keepalive.pid'), 'utf8'));
    assert.equal(os.getPriority(keeper), os.getPriority(), 'you wait for the compiler, so nothing may slow the runner down');

    const again = await me.script(path.join(folder, 'install.ps1'), [`${EXTENSION_ID},${'b'.repeat(32)}`]);
    assert.equal(again.status, 0, again.out);
    assert.equal(tokenIn(folder), token, 'the extension stays connected');
    assert.equal(await ping(me.port, token, 'b'.repeat(32)), 200, 'a copy with another id is let in when asked for');

    await checkRunning(me.port, token, dataDir, async () => {
      const gone = await me.script(path.join(folder, 'uninstall.ps1'));
      assert.equal(gone.status, 0, gone.out);
    });
    assert.ok(await stopped(me.port));
    assert.equal(await me.atLogon(), '');
    assert.deepEqual(fs.readdirSync(me.data), ['headers', 'solutions']);
    assert.ok(!fs.existsSync(path.join(folder, 'extension/local-token.json')));
  });

  test(`${shell}: the one-liner installs, updates and keeps what is yours`, async () => {
    const me = await user(shell);
    const first = await me.bootstrap();
    assert.equal(first.status, 0, first.out);
    assert.match(first.out, /Load unpacked/);
    assert.match(first.out, /still open/);
    assert.doesNotMatch(first.out, /Next steps/, 'one list of steps, not two');
    const token = tokenIn(me.target);
    assert.equal(await ping(me.port, token), 200);

    fs.writeFileSync(path.join(me.target, 'my notes [1].txt'), 'mine');
    fs.writeFileSync(path.join(me.target, 'extension/src/removed-since.js'), '');
    const second = await me.bootstrap();
    assert.equal(second.status, 0, second.out);
    assert.match(second.out, /up to date/);
    assert.equal(tokenIn(me.target), token);
    assert.equal(await ping(me.port, token), 200);
    assert.equal(fs.readFileSync(path.join(me.target, 'my notes [1].txt'), 'utf8'), 'mine');
    assert.ok(!fs.existsSync(path.join(me.target, 'extension/src/removed-since.js')));
    assert.deepEqual(contents(me.home), ['.cf-side-editor', 'cf-side-editor'], 'no temporary folders are left');

    for (const [zip, reason] of [['cut', /damaged/], ['other', /not CF Side Editor/], ['missing', /did not work/]]) {
      const res = await me.bootstrap({ CFSE_ZIP_URL: `${site}/${zip}.zip` });
      assert.equal(res.status, 1, res.out);
      assert.match(res.out, reason);
      assert.match(res.out, /still open/);
      assert.equal(await ping(me.port, token), 200, 'the runner goes on');
      assert.deepEqual(contents(me.home), ['.cf-side-editor', 'cf-side-editor']);
    }
    await me.script(path.join(me.target, 'uninstall.ps1'));
    assert.ok(await stopped(me.port));
  });

  test(`${shell}: the command of an install from the Chrome Web Store connects it`, async () => {
    const me = await user(shell);
    const [first, second] = [['a', '1'], ['b', '2']].map(([id, key]) => ({ id: id.repeat(32), key: key.repeat(32) }));
    for (const { id, key } of [first, second, second]) {
      const res = await me.bootstrap({ CFSE_PAIR: `${id}:${key}` });
      assert.equal(res.status, 0, res.out);
      assert.match(res.out, /Your browser is connected/);
      assert.doesNotMatch(res.out, /Load unpacked/);
    }
    assert.equal(fs.readFileSync(path.join(me.data, 'paired'), 'utf8'), `${first.id} ${first.key}\n${second.id} ${second.key}\n`);
    for (const { id, key } of [first, second, { key: tokenIn(me.target) }]) assert.equal(await ping(me.port, key, id), 200);
    assert.equal(await ping(me.port, first.key, 'c'.repeat(32)), 403);
    assert.match((await me.bootstrap({ CFSE_PAIR: 'x' })).out, /not complete/);
    await me.script(path.join(me.target, 'uninstall.ps1'));
    assert.ok(!fs.existsSync(path.join(me.data, 'paired')));
  });

  test(`${shell}: without Node the extension is still there, and the reason is given`, async () => {
    const me = await user(shell);
    const res = await me.bootstrap({ CFSE_NODE: path.join(me.home, 'nowhere.exe') });
    assert.equal(res.status, 1, res.out);
    assert.match(res.out, /winget install OpenJS\.NodeJS\.LTS/);
    assert.match(res.out, /Writing and submitting code works without it/);
    assert.ok(fs.existsSync(path.join(me.target, 'extension/manifest.json')));
    assert.ok(!fs.existsSync(me.data));
    const wrong = await me.script(path.join(me.target, 'install.ps1'), ['not an id']);
    assert.equal(wrong.status, 1);
    assert.match(wrong.out, /not an extension id/);
  });

  test(`${shell}: the one-liner leaves a folder alone that is not its own`, async () => {
    const me = await user(shell);
    const refuses = async (prepare, reason) => {
      prepare();
      const all = () => [...contents(me.home), ...(fs.statSync(me.target).isDirectory() ? fs.readdirSync(me.target, { recursive: true }) : [])];
      const before = all();
      const res = await me.bootstrap();
      assert.equal(res.status, 1, res.out);
      assert.match(res.out, reason);
      assert.deepEqual(all(), before);
      fs.rmSync(me.target, { recursive: true, force: true });
    };
    await refuses(() => { fs.mkdirSync(me.target); fs.writeFileSync(path.join(me.target, 'thesis.txt'), 'x'); }, /holds something else/);
    await refuses(() => fs.writeFileSync(me.target, 'x'), /not a folder/);
    await refuses(() => { me.unpack(me.home); fs.mkdirSync(path.join(me.target, '.git')); }, /git checkout/);
    await refuses(() => fs.symlinkSync(me.unpack(path.join(me.home, 'code')), me.target, 'junction'), /not a folder/);
    const res = await me.bootstrap({ CFSE_DIR: 'relative' });
    assert.match(res.out, /must be a full path/);
  });

  test(`${shell}: a script that is cut off while downloading runs nothing`, async () => {
    const me = await user(shell);
    const script = files.get('/install.ps1').toString();
    const end = script.lastIndexOf('Install-CfSideEditor');
    const cuts = [];
    for (let at = 1; at < end + 'Install-CfSideEdito'.length; at += at > end - 40 ? 1 : 211) cuts.push(at);
    fs.writeFileSync(path.join(me.home, 'script.txt'), script);
    await me.command(`$text = [IO.File]::ReadAllText('${path.join(me.home, 'script.txt')}')\nforeach ($at in ${cuts.join(',')}) { try { Invoke-Expression $text.Substring(0, $at) } catch { } }`);
    assert.deepEqual(contents(me.home), ['script.txt']);
  });
}

test('when something keeps the old folder, it stays and its runner is started again', { skip }, async () => {
  const me = await user(SHELLS[0]);
  assert.equal((await me.bootstrap()).status, 0);
  const token = tokenIn(me.target);
  // Windows moves no folder that a program works in, and Linux none that you cannot write to
  const holder = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { cwd: me.target, stdio: 'ignore' });
  if (!WINDOWS) fs.chmodSync(me.target, 0o555);
  const res = await me.bootstrap();
  fs.chmodSync(me.target, 0o755);
  holder.kill();
  assert.equal(res.status, 1, res.out);
  assert.match(res.out, /still uses/);
  assert.deepEqual(contents(me.home), ['.cf-side-editor', 'cf-side-editor']);
  assert.equal(tokenIn(me.target), token);
  assert.equal(await ping(me.port, token), 200);
  await me.script(path.join(me.target, 'uninstall.ps1'));
});

test('only you can read the key', { skip: skip || (!WINDOWS && 'permissions of Windows') }, async () => {
  const me = await user(SHELLS[0]);
  assert.equal((await me.bootstrap()).status, 0);
  for (const file of [path.join(me.data, 'server-token'), path.join(me.target, 'extension/local-token.json')]) {
    const { out } = await me.command(`(Get-Acl -LiteralPath '${file}').Access | ForEach-Object { $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value }; [Security.Principal.WindowsIdentity]::GetCurrent().User.Value`);
    const allowed = out.trim().split(/\s+/);
    const you = allowed.pop();
    assert.deepEqual(allowed.sort(), [you, 'S-1-5-18'].sort(), `you and the system: ${file}`);
  }
  await me.script(path.join(me.target, 'uninstall.ps1'));
});

test('Node is found behind the shortcuts of version managers, and an old one is passed over', { skip: skip || (WINDOWS && 'needs a pretended node.exe, which Windows does not run') }, async () => {
  const me = await user('pwsh');
  const folder = me.unpack(path.join(me.home, 'code'));
  const put = (dir, text) => { fs.mkdirSync(dir, { recursive: true }); executable(path.join(dir, 'node.exe'), text); return dir; };
  const old = put(path.join(me.home, 'old'), '#!/bin/bash\necho "v12.0.0 is odd" >&2\necho "12.0.0 /old/node.exe"\n');
  const starter = put(path.join(me.home, 'volta bin'), `#!/bin/bash\nexec '${process.execPath}' "$@"\n`);
  const run = (PATH) => me.script(path.join(folder, 'install.ps1'), [], { CFSE_NODE: '', PATH: `${PATH}:${process.env.PATH}` });
  const tooOld = await run(old);
  assert.equal(tooOld.status, 1);
  assert.match(tooOld.out, /v12\.0\.0 is too old/);
  assert.ok(!fs.existsSync(me.data), 'nothing was changed');
  const res = await run(`${old}:/nowhere:${starter}`);
  assert.equal(res.status, 0, res.out);
  assert.ok((await me.atLogon()).includes(`"${process.execPath}"`), 'not the shortcut');
  await me.script(path.join(folder, 'uninstall.ps1'));
});

test('the first time it shows the folder to pick and a browser', { skip: skip || (WINDOWS && 'opens windows') }, async () => {
  const me = await user('pwsh');
  assert.equal((await me.bootstrap({ CFSE_OPEN: '' })).status, 0);
  assert.equal((await me.bootstrap({ CFSE_OPEN: '' })).status, 0);
  const opened = fs.readFileSync(me.opened, 'utf8').trim().split('\n').sort();
  assert.equal(opened.length, 2, 'nothing after an update');
  assert.match(opened[0], /^chrome\.exe/);
  assert.match(opened[1], /^explorer\.exe \/select,.*extension/);
  await me.script(path.join(me.target, 'uninstall.ps1'));
});

test('without a conhost.exe that can hide, the runner starts another way', { skip: skip || (WINDOWS && 'needs a pretended conhost.exe') }, async () => {
  const me = await user('pwsh', { conhost: 'fails' });
  const folder = me.unpack(path.join(me.home, 'code'));
  const res = await me.script(path.join(folder, 'install.ps1'));
  assert.equal(res.status, 0, res.out);
  assert.match(fs.readFileSync(me.conhostLog, 'utf8'), /--headless/);
  assert.match(res.out, /Runner daemon is running/);
  assert.match(await me.atLogon(), /keepalive\.js" --background$/);
  assert.equal(await ping(me.port, tokenIn(folder)), 200);
  await me.script(path.join(folder, 'uninstall.ps1'));
  assert.ok(await stopped(me.port));
});

test('a number of another program in the file is not stopped', { skip }, async (t) => {
  const me = await user(SHELLS[0]);
  const folder = me.unpack(path.join(me.home, 'code'));
  const other = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  t.after(() => other.kill()); // or the tests would never end when one of these lines fails
  fs.mkdirSync(me.data);
  fs.writeFileSync(path.join(me.data, 'keepalive.pid'), String(other.pid));
  const res = await me.script(path.join(folder, 'uninstall.ps1'), ['-Stop']);
  assert.equal(res.status, 0, res.out);
  assert.equal(other.exitCode ?? other.signalCode, null, 'still running');

  // One of ours that hangs is
  const keeper = path.join(folder, 'native-host/keepalive.js');
  fs.writeFileSync(keeper, 'setInterval(() => {}, 1000);');
  const hanging = spawn(process.execPath, [keeper], { stdio: 'ignore' });
  t.after(() => hanging.kill());
  fs.writeFileSync(path.join(me.data, 'keepalive.pid'), String(hanging.pid));
  const ended = new Promise((resolve) => hanging.on('exit', resolve));
  assert.equal((await me.script(path.join(folder, 'uninstall.ps1'), ['-Stop'])).status, 0);
  await ended;
});
