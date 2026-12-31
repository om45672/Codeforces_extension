import assert from 'node:assert/strict';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { dataDir, run } from './helpers.mjs';

const { crashReason, killTree, moveIntoPlace, onPath, pathWith, removeFolder, startProgram, whyRefused } = await import('../../native-host/platform.js');
const { describeCompiler, findToolchains, howToInstall, installHint, installNote, stackFlags, standardFor } = await import('../../native-host/toolchains.js');
const { endedByTimeLimit, measureHelper, withLimits } = await import('../../native-host/measure.js');
const { compileFlags, compileProgram, createController, detectToolchains, endOf, failureOf, keepAwake, mathLibrary, parseDiagnostics, runProgram, splitFlags } = await import('../../native-host/runner.js');
const { withoutFolder } = await import('../../native-host/routes/stress.js');
const { readVerdict } = await import('../../native-host/shared/judging.js');

const ON_WINDOWS = process.platform === 'win32';
const MEASURE_C = fileURLToPath(new URL('../../native-host/measure.c', import.meta.url));

// ---- Finding compilers on a made-up system ----

/** `programs` maps a path to what the program prints (null: it fails), `links` a path to the one it leads to. */
function system(platform, { programs, links = {}, env = {}, home = platform === 'win32' ? 'C:\\Users\\Ada L' : '/home/ada' }) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const same = (a) => (platform === 'win32' ? a.toLowerCase() : a);
  const all = { ...programs, ...Object.fromEntries(Object.entries(links).map(([from, to]) => [from, programs[to]])) };
  const find = (file) => Object.keys(all).find((each) => same(each) === same(file));
  const ran = [];
  return {
    platform, env, home, ran,
    isFile: (file) => find(file) !== undefined,
    list: (dir) => [...new Set(Object.keys(all).filter((file) => same(file).startsWith(same(p.join(dir, p.sep)))).map((file) => file.slice(p.join(dir, p.sep).length).split(p.sep)[0]))],
    real: (file) => links[find(file)] || find(file) || file,
    run: (file, args) => {
      ran.push([file, ...args]);
      const answer = all[find(file)];
      return typeof answer === 'function' ? answer(args) : answer ?? null;
    },
  };
}
const python = (version, where) => () => `Python ${version}\r\n${where}`;
const gcc = (version, who = 'Rev2, Built by MSYS2 project') => `g++.exe (${who}) ${version}\nCopyright (C) 2024 Free Software Foundation, Inc.`;
const clang = (version, target) => `clang version ${version}\nTarget: ${target}\nThread model: posix`;

test('Linux: the newest GCC first, one entry for many links, versioned names, Clang after them', () => {
  const programs = {
    '/usr/bin/x86_64-linux-gnu-g++-14': 'g++ (Debian 14.2.0-19) 14.2.0\nCopyright',
    '/usr/bin/x86_64-linux-gnu-gcc-14': 'gcc (Debian 14.2.0-19) 14.2.0\nCopyright',
    '/usr/bin/g++-9': 'g++-9 (Debian 9.5.0-1) 9.5.0', '/usr/bin/gcc-ar': 'GNU ar', '/usr/bin/g++-broken': null,
    '/usr/lib/llvm-19/bin/clang': clang('19.1.7 (3+b1)', 'aarch64-unknown-linux-gnu').replace('clang', 'Debian clang'),
    '/usr/bin/ccache': 'g++ (Debian 14.2.0-19) 14.2.0',
    '/usr/bin/python3.13': 'Python 3.13.5',
    '/usr/lib/jvm/java-21-openjdk-arm64/bin/java': 'openjdk version "21.0.8" 2025-07-15', '/usr/lib/jvm/java-21-openjdk-arm64/bin/javac': 'javac 21.0.8',
  };
  const links = {
    '/usr/bin/g++-14': '/usr/bin/x86_64-linux-gnu-g++-14', '/usr/bin/g++': '/usr/bin/x86_64-linux-gnu-g++-14', '/bin/g++': '/usr/bin/x86_64-linux-gnu-g++-14',
    '/usr/bin/gcc': '/usr/bin/x86_64-linux-gnu-gcc-14', '/usr/bin/clang++-19': '/usr/lib/llvm-19/bin/clang', '/usr/bin/clang++': '/usr/lib/llvm-19/bin/clang',
    '/usr/lib/ccache/g++': '/usr/bin/ccache', '/usr/bin/python3': '/usr/bin/python3.13',
  };
  const tools = findToolchains(system('linux', { programs, links, env: { PATH: '/usr/lib/ccache:relative:/bin:/usr/bin' } }));
  assert.deepEqual(tools.cpp.options.map((o) => [o.path, o.label, o.isGcc, o.major]), [
    ['/bin/g++', 'g++ (GCC 14.2.0)', true, 14], ['/usr/bin/g++-9', 'g++-9 (GCC 9.5.0)', true, 9], ['/usr/bin/clang++', 'clang++ (LLVM Clang 19.1.7)', false, 19],
  ]);
  assert.equal(tools.cpp.default, '/bin/g++');
  assert.deepEqual(tools.c.options.map((o) => o.path), ['/usr/bin/gcc']);
  assert.deepEqual(tools.python, { available: true, default: '/usr/bin/python3', options: [{ path: '/usr/bin/python3', version: 'Python 3.13.5', label: 'Python 3.13.5' }] });
  assert.equal(tools.java.javac, '/usr/lib/jvm/java-21-openjdk-arm64/bin/javac', 'found without PATH');
});

test('nothing installed', () => {
  for (const platform of ['linux', 'win32', 'darwin']) {
    const tools = findToolchains(system(platform, { programs: {} }));
    assert.deepEqual(tools.cpp, { available: false, default: null, options: [] });
    assert.deepEqual(tools.java, { available: false, javac: null, java: null, version: null });
  }
});

test('Windows: compilers in PATH and in the usual folders, and shims only when there is nothing else', () => {
  const winget = 'C:\\Users\\Ada L\\AppData\\Local\\Microsoft\\WinGet\\Packages\\BrechtSanders.WinLibs.POSIX.UCRT_Microsoft.Winget.Source_8wekyb3d8bbwe\\mingw64\\bin\\g++.exe';
  const programs = {
    'C:\\MinGW\\bin\\g++.exe': 'g++.exe (MinGW.org GCC-6.3.0-1) 6.3.0',
    'C:\\msys64\\ucrt64\\bin\\g++.exe': gcc('14.2.0'), 'C:\\msys64\\mingw64\\bin\\g++.exe': gcc('14.2.0'), 'C:\\msys64\\ucrt64\\bin\\gcc.exe': gcc('14.2.0'),
    [winget]: gcc('15.1.0', 'MinGW-W64 x86_64-ucrt-posix-seh, built by Brecht Sanders, r1'),
    'C:\\Program Files\\LLVM\\bin\\clang++.exe': clang('20.1.0', 'x86_64-pc-windows-msvc'),
    'C:\\msys64\\clang64\\bin\\clang++.exe': clang('19.1.0', 'x86_64-w64-windows-gnu'),
    'C:\\msys64\\clang64\\bin\\g++.exe': clang('19.1.0', 'x86_64-w64-windows-gnu'),
    'C:\\Users\\Ada L\\scoop\\shims\\g++.exe': gcc('13.1.0'),
  };
  const env = { Path: 'c:\\mingw\\BIN;"C:\\msys64\\ucrt64\\bin";C:\\Users\\Ada L\\scoop\\shims' };
  const { cpp, c } = findToolchains(system('win32', { programs, env }));
  assert.deepEqual(cpp.options.map((o) => [o.major, o.isGcc, o.label]), [
    [15, true, 'g++ (GCC 15.1.0)'],
    [14, true, 'g++ (GCC 14.2.0) in C:\\msys64\\ucrt64\\bin'], [14, true, 'g++ (GCC 14.2.0) in C:\\msys64\\mingw64\\bin'],
    [6, true, 'g++ (GCC 6.3.0)'],
    [19, false, 'g++ (LLVM Clang 19.1.0)'], [19, false, 'clang++ (LLVM Clang 19.1.0)'], [20, false, 'clang++ (LLVM Clang 20.1.0)'],
  ]);
  assert.equal(cpp.default, winget);
  assert.equal(c.default, 'C:\\msys64\\ucrt64\\bin\\gcc.exe');
  const shim = 'C:\\Users\\Ada L\\scoop\\shims\\g++.exe';
  assert.equal(findToolchains(system('win32', { programs: { [shim]: gcc('13.1.0') }, env })).cpp.default, shim);
});

test('Windows: Python is the real one, never the advert for the Microsoft Store', () => {
  const real = 'C:\\Users\\Ada L\\AppData\\Local\\Programs\\Python\\Python313\\python.exe';
  const old = 'C:\\Python39\\python.exe';
  const store = 'C:\\Users\\Ada L\\AppData\\Local\\Microsoft\\WindowsApps\\python.exe';
  const env = { Path: 'C:\\Users\\Ada L\\AppData\\Local\\Microsoft\\WindowsApps;C:\\Users\\Ada L\\scoop\\shims' };
  const advert = { [store]: null };
  assert.equal(findToolchains(system('win32', { programs: advert, env })).python.available, false);

  const programs = { ...advert, [real]: python('3.13.1', real), [old]: python('3.9.0', old), 'C:\\Users\\Ada L\\scoop\\shims\\python.exe': python('3.13.1', real) };
  assert.deepEqual(findToolchains(system('win32', { programs, env })).python.options.map((o) => [o.path, o.label]), [[real, 'Python 3.13.1'], [old, 'Python 3.9.0']]);

  // Installed in a folder nobody would guess: the launcher knows, and is never asked to start anything.
  const odd = 'D:\\Tools\\Py 3\\python.exe';
  const launcher = system('win32', { env, programs: { ...advert, [odd]: python('3.12.4', odd), 'C:\\Windows\\py.exe': (args) => (args[0] === '-0p' ? ` -V:3.12 *        ${odd}\r\n` : null) } });
  assert.equal(findToolchains(launcher).python.default, odd);
  assert.deepEqual(launcher.ran.filter(([file]) => /py\.exe$/.test(file)), [['C:\\Windows\\py.exe', '-0p']]);
  const two = { 'C:\\Python27\\python.exe': python('2.7.18', 'C:\\Python27\\python.exe') };
  assert.equal(findToolchains(system('win32', { programs: two, env: { Path: 'C:\\Python27' } })).python.available, false);
});

test('Windows: Java from JAVA_HOME or Program Files, the newest first, and only with a compiler', () => {
  const jdk = (dir) => ({ [`${dir}\\bin\\java.exe`]: 'openjdk version "21"', [`${dir}\\bin\\javac.exe`]: 'javac 21' });
  const programs = {
    ...jdk('C:\\Program Files\\Eclipse Adoptium\\jdk-8.0.4-hotspot'), ...jdk('C:\\Program Files\\Eclipse Adoptium\\jdk-21.0.2-hotspot'),
    'C:\\Program Files\\Java\\jre-25\\bin\\java.exe': 'java version "25"', ...jdk('D:\\jdk 17'),
  };
  assert.equal(findToolchains(system('win32', { programs })).java.java, 'C:\\Program Files\\Eclipse Adoptium\\jdk-21.0.2-hotspot\\bin\\java.exe');
  assert.equal(findToolchains(system('win32', { programs, env: { JAVA_HOME: 'D:\\jdk 17' } })).java.javac, 'D:\\jdk 17\\bin\\javac.exe');
});

test('a Mac looks where it always did, with the names it always had', () => {
  const programs = {
    '/usr/bin/g++': 'Apple clang version 17.0.0 (clang-1700.0.13.3)\nTarget: arm64-apple-darwin25', '/opt/homebrew/bin/g++-15': 'g++-15 (Homebrew GCC 15.1.0) 15.1.0',
    '/opt/homebrew/opt/llvm/bin/clang++': 'Homebrew clang version 20.1.0', '/somewhere/g++-16': 'g++-16 (GCC) 16.1.0', '/usr/bin/python3': 'Python 3.9.6',
  };
  const tools = findToolchains(system('darwin', { programs, env: { PATH: '/somewhere' } }));
  assert.deepEqual(tools.cpp.options.map((o) => [o.path, o.label, o.isGcc]), [
    ['/opt/homebrew/bin/g++-15', 'g++-15 (GCC)', true], ['/opt/homebrew/opt/llvm/bin/clang++', 'clang++ (LLVM Clang)', false], ['/usr/bin/g++', 'g++ (Apple Clang)', false],
  ]);
  assert.equal(tools.python.default, '/usr/bin/python3');
});

test('versions of compilers', () => {
  const major = (text) => describeCompiler(text).major;
  assert.equal(major('g++ (GCC) 4.8.5 20150623 (Red Hat 4.8.5-44)'), 4);
  assert.equal(major('g++.exe (x86_64-posix-seh-rev0, Built by MinGW-W64 project) 8.1.0'), 8);
  assert.equal(major('g++ (Ubuntu 11.4.0-1ubuntu1~22.04) 11.4.0'), 11);
  assert.equal(major('g++.exe (tdm64-1) 10.3.0'), 10);
  assert.equal(major('Ubuntu clang version 14.0.0-1ubuntu1.1'), 14);
  assert.equal(major('something else'), 0);
});

// ---- Flags ----

test('a compiler that does not know the standard gets the newest one it knows', () => {
  const std = (name, isGcc, major, language = 'cpp', platform = 'win32') => standardFor(name, language, { isGcc, major }, platform);
  assert.equal(std('c++23', true, 14), 'c++23');
  assert.equal(std('c++23', true, 10), 'c++20');
  assert.equal(std('c++23', true, 8), 'c++2a');
  assert.equal(std('gnu++20', true, 8), 'gnu++2a');
  assert.equal(std('c++23', true, 6), 'c++1z');
  assert.equal(std('c++17', true, 6), 'c++1z');
  assert.equal(std('c++23', false, 14), 'c++2b');
  assert.equal(std('c17', true, 6, 'c'), 'c11');
  assert.equal(std('c++98', true, 14), 'c++98');
  assert.equal(std('c++23', true, 0), 'c++23', 'unknown version');
  assert.equal(std('c++23', true, 8, 'cpp', 'darwin'), 'c++23');
});

test('the stack comes from the linker on a Mac and on Windows, and from the system on Linux', () => {
  assert.deepEqual(stackFlags(256 * 1024 * 1024, null, 'darwin'), ['-Wl,-stack_size,0x10000000']);
  assert.deepEqual(stackFlags(256 * 1024 * 1024, {}, 'win32'), ['-Wl,--stack,268435456']);
  assert.deepEqual(stackFlags(256 * 1024 * 1024, { target: 'x86_64-pc-windows-msvc' }, 'win32'), ['-Wl,/STACK:268435456']);
  assert.deepEqual(stackFlags(256 * 1024 * 1024, {}, 'linux'), []);
  assert.deepEqual([mathLibrary('c', {}), mathLibrary('c', { target: 'x86_64-pc-windows-msvc' }), mathLibrary('cpp', {})], [['-lm'], [], []]);
  const flags = compileFlags({ language: 'cpp', compiler: { path: 'C:\\MinGW\\bin\\g++.exe', isGcc: true, major: 6 }, platform: 'win32', settings: { compileFlags: '-O3 -I "C:\\my headers" -LC:\\libs' } });
  for (const flag of ['-std=c++1z', '-Wl,--stack,268435456', 'C:\\my headers', '-LC:\\libs']) assert.ok(flags.includes(flag), flag);
  const forEight = (compiler, platform = 'win32', language = 'cpp') => compileFlags({ language, compiler, platform }).includes('-D_GLIBCXX_FILESYSTEM');
  assert.deepEqual([forEight({ isGcc: true, major: 8 }), forEight({ isGcc: true, major: 9 }), forEight({ isGcc: false, major: 8 }), forEight({ isGcc: true, major: 8 }, 'linux'), forEight({ isGcc: true, major: 8 }, 'win32', 'c')], [true, false, false, false, false]);
  assert.deepEqual(splitFlags("-I'C:\\a' -DX=\"1\""), ["-I'C:\\a'", '-DX="1"']);
});

test('PATH of a program starts with the folder of its compiler, under the name that is there', () => {
  assert.deepEqual(pathWith('C:\\m\\bin', { Path: 'C:\\Windows', X: '1' }, 'win32'), { Path: 'C:\\m\\bin;C:\\Windows' });
  assert.deepEqual(pathWith('/m/bin', { Path: 'x', PATH: '/bin' }, 'linux'), { PATH: '/m/bin:/bin' });
  assert.deepEqual(pathWith('C:\\m\\bin', {}, 'win32'), { PATH: 'C:\\m\\bin' });
});

// ---- Words ----

test('crashes on Windows in plain words', () => {
  const words = (code, language = 'cpp') => endOf(code, { language }, 'win32');
  assert.match(words(3221225477), /does not belong to it/);
  assert.match(words(-1073741819), /does not belong to it/, 'the same as a negative number');
  assert.match(words(0xc00000fd), /^The stack is full/);
  assert.equal(words(0xc0000094), 'Integer division by zero');
  assert.match(words(0xc0000135), /DLL is missing/);
  assert.equal(words(0xc0000abc), 'Crashed with code 0xC0000ABC');
  assert.equal(words(1), 'Exited with code 1');
  assert.equal(words(3), 'Exited with code 3, as abort() and a failed assert do');
  assert.equal(words(3, 'python'), 'Exited with code 3');
  assert.equal(endOf(139, { language: 'cpp' }, 'linux'), 'Exited with code 139');
  assert.equal(crashReason(null, 'win32'), '');
  assert.match(readVerdict({ exitCode: 5, signal: null }, { part: 'checker', language: 'cpp', answer: '1' }).reason, /it ended with code 5\.$/);
});

test('a debug run explains a crash that printed nothing, a normal run only names it', () => {
  const reason = (debug, end) => failureOf({ stderr: '', memoryBytes: null, exitCode: null, signal: null, ...end }, { plan: { debug, language: 'cpp', fileName: 'solution.cpp' } }).reason;
  assert.equal(reason(false, { signal: 'SIGILL' }), 'Terminated by signal SIGILL');
  for (const end of [{ signal: 'SIGILL' }, { signal: 'SIGTRAP' }, { exitCode: 0xc000001d }]) assert.doesNotMatch(reason(true, end), /signal|Exited with|^Crashed/, JSON.stringify(end));
  assert.equal(reason(true, { exitCode: 5 }), 'Exited with code 5');
});

test('messages of compilers on Windows point to the right line', () => {
  const text = "C:\\Users\\Ada L\\AppData\\Local\\Temp\\cf-side-editor-1\\solution\\solution.cpp:3:5: error: 'x' was not declared\r\nC:/msys64/ucrt64/include/c++/14/bits/a.h:9:1: error: no\r\nC:/tmp\\solution.cpp:4:2: warning: careful\r\n";
  assert.deepEqual(parseDiagnostics(text, 'cpp', 'solution.cpp'), [
    { line: 3, col: 5, severity: 'error', message: "'x' was not declared" }, { line: 4, col: 2, severity: 'warning', message: 'careful' },
  ]);
  assert.equal(parseDiagnostics('Traceback\r\n  File "C:\\a b\\solution.py", line 4, in <module>\r\nValueError: no\r\n', 'python', 'solution.py')[0].message, 'ValueError: no');
  const dir = 'C:\\Users\\Ada (L)\\Temp\\cf-side-editor-stress-aB1';
  assert.equal(withoutFolder(`${dir}\\brute\\solution.cpp:1:2: error\nC:/Users/Ada (L)/Temp/cf-side-editor-stress-aB1/brute/solution.cpp:2`, dir), 'solution.cpp:1:2: error\nsolution.cpp:2');
});

const BREW = '/opt/homebrew/bin/brew';
/** A made-up system on which nothing is installed but these programs. */
const bare = (platform, ...files) => system(platform, { programs: Object.fromEntries(files.map((file) => [file, ''])) });

test('what is missing comes with the command that installs it on this system', () => {
  const commands = (on) => ['cpp', 'c', 'python', 'java'].map((language) => howToInstall(language, on).command);
  assert.deepEqual(commands(bare('win32')), ['winget install BrechtSanders.WinLibs.POSIX.UCRT', 'winget install BrechtSanders.WinLibs.POSIX.UCRT', 'winget install Python.Python.3.14', 'winget install EclipseAdoptium.Temurin.25.JDK']);
  assert.deepEqual(commands(bare('darwin', BREW)), ['xcode-select --install', 'xcode-select --install', 'brew install python', 'brew install openjdk']);
  assert.deepEqual(commands(bare('linux', '/usr/bin/apt-get')), ['sudo apt install g++', 'sudo apt install gcc', 'sudo apt install python3', 'sudo apt install default-jdk']);
  assert.deepEqual(commands(bare('linux', '/usr/bin/dnf')).slice(2), ['sudo dnf install python3', 'sudo dnf install java-devel']);
  assert.deepEqual(commands(bare('linux', '/usr/bin/pacman')).slice(2), ['sudo pacman -S python', 'sudo pacman -S jdk-openjdk']);
  assert.deepEqual(commands(bare('linux', '/usr/bin/zypper')).slice(2), ['sudo zypper install python3', 'sudo zypper install java-21-openjdk-devel']);

  for (const without of [bare('darwin'), bare('darwin', '/usr/local/bin/brew')]) {
    assert.equal(howToInstall('python', without).command, 'xcode-select --install');
    assert.match(howToInstall('java', without).page, /^https:\/\/adoptium\.net\//);
  }
  assert.deepEqual(howToInstall('java', bare('linux')), { packages: 'a JDK' });
});

test('the hint ends with the command, and the note names only what is missing', () => {
  assert.equal(installHint('java', bare('darwin', BREW)), ' Paste this in a terminal, then try again: brew install openjdk');
  assert.match(installHint('java', bare('darwin')), /^ Get it from https:\S+ and try again\.$/);
  assert.match(installHint('python', bare('linux')), /^ Install python3 with the package manager/);

  const note = (on, python, java) => installNote({ python: { available: python }, java: { available: java } }, on);
  assert.deepEqual(note(bare('darwin', BREW), true, true), []);
  assert.deepEqual(note(bare('darwin', BREW), true, false), [
    'Optional: Java not found on this Mac. C++ and C run without it.',
    'To run Java code, paste this in a terminal:',
    '  Java:    brew install openjdk',
    'Then click Run. Nothing has to be restarted.',
  ]);
  const both = note(bare('win32'), false, false).join('\n');
  assert.match(both, /Python and Java not found on this computer/);
  assert.match(both, /^ {2}Python: {2}winget install Python\.Python\.3\.14$/m);
  assert.match(both, /^ {2}Java: {4}winget install EclipseAdoptium\.Temurin\.25\.JDK$/m);
  assert.match(note(bare('darwin'), false, false).join('\n'), /install:\n {2}Python: {2}xcode-select --install\n {2}Java: {4}https:/);
});

test('missing.js asks the runner, prints the note, and never fails', async () => {
  const tokenFile = path.join(dataDir, 'token of missing.js');
  fs.writeFileSync(tokenFile, 'secret\n');
  let java = false;
  const runner = http.createServer((req, res) => {
    assert.equal(req.headers['x-cfse-token'], 'secret');
    res.end(JSON.stringify({ toolchains: { python: { available: true }, java: { available: java } } }));
  });
  await new Promise((resolve) => runner.listen(0, '127.0.0.1', resolve));
  const { port } = runner.address();
  const say = () => new Promise((resolve) => {
    execFile(process.execPath, [fileURLToPath(new URL('../../native-host/missing.js', import.meta.url)), String(port), tokenFile], (error, stdout, stderr) => resolve([error, stdout, stderr]));
  });
  const [error, note] = await say();
  assert.equal(error, null);
  assert.match(note, /^\nOptional: Java not found on this [^]*\n {2}Java: {4}\S/);
  java = true;
  assert.deepEqual(await say(), [null, '', '']);
  runner.closeAllConnections();
  await new Promise((resolve) => runner.close(resolve));
  assert.deepEqual(await say(), [null, '', ''], 'no runner, no note');
});

test('what these commands install is found by a runner that still has the PATH from before', () => {
  const home = 'C:\\Users\\Ada L\\AppData\\Local\\Programs\\Python\\Python314\\python.exe';
  const jdk = 'C:\\Program Files\\Eclipse Adoptium\\jdk-25.0.5.8-hotspot\\bin';
  const windows = findToolchains(system('win32', { env: { Path: 'C:\\Windows' }, programs: { [home]: python('3.14.9', home), [`${jdk}\\java.exe`]: 'openjdk version "25.0.5"', [`${jdk}\\javac.exe`]: 'javac 25.0.5' } }));
  assert.equal(windows.python.default, home);
  assert.equal(windows.java.javac, `${jdk}\\javac.exe`);

  const pair = (dir) => ({ [`${dir}/java`]: 'openjdk version "27"', [`${dir}/javac`]: 'javac 27' });
  // Homebrew puts openjdk in no folder of PATH. The two in /usr/bin are always there and fail without a JDK.
  const mac = findToolchains(system('darwin', { env: { PATH: '/usr/bin' }, programs: { '/usr/bin/java': null, '/usr/bin/javac': null, '/opt/homebrew/bin/python3': 'Python 3.15.3', ...pair('/opt/homebrew/opt/openjdk/bin') } }));
  assert.equal(mac.java.javac, '/opt/homebrew/opt/openjdk/bin/javac');
  assert.equal(mac.python.default, '/opt/homebrew/bin/python3');
  // The installer of Temurin for a Mac makes those two work
  assert.equal(findToolchains(system('darwin', { programs: pair('/usr/bin') })).java.javac, '/usr/bin/javac');

  for (const dir of ['/usr/bin', '/usr/lib/jvm/java-27-openjdk/bin', '/usr/lib64/jvm/java-21-openjdk-21/bin']) {
    assert.equal(findToolchains(system('linux', { env: { PATH: '/bin' }, programs: pair(dir) })).java.javac, `${dir}/javac`);
  }
});

test('running out of time is told from other ends', () => {
  assert.equal(endedByTimeLimit({ exitCode: null, signal: 'SIGXCPU', cpuMs: 990 }, 1000), true);
  assert.equal(endedByTimeLimit({ exitCode: null, signal: 'SIGKILL', cpuMs: 2000 }, 1000), true);
  assert.equal(endedByTimeLimit({ exitCode: null, signal: 'SIGKILL', cpuMs: 10 }, 1000), false);
  assert.equal(endedByTimeLimit({ exitCode: null, signal: 'SIGKILL', cpuMs: null }, 1000), false);
  const onWindows = (exitCode, cpuMs) => endedByTimeLimit({ exitCode, signal: null, cpuMs }, 1000, 'win32');
  assert.deepEqual([onWindows(1816, 1001), onWindows(1816, null), onWindows(1816, 10), onWindows(1, null)], [true, true, false, false]);
});

// ---- Programs that Windows does not let start ----

test('a new program that a virus scanner holds is started again, and a refusal is said in plain words', () => {
  const failing = (code, times) => {
    let calls = 0;
    return { start: () => { calls += 1; if (calls <= times) throw Object.assign(new Error(`spawn ${code}`), { code }); return 'started'; }, calls: () => calls };
  };
  const held = failing('EBUSY', 2);
  assert.equal(startProgram('x', [], {}, { platform: 'win32', start: held.start }), 'started');
  assert.equal(held.calls(), 3);
  const always = failing('EPERM', Infinity);
  assert.throws(() => startProgram('x', [], {}, { platform: 'win32', start: always.start }), /Smart App Control or an antivirus/);
  assert.equal(always.calls(), 11);
  const blocked = failing('UNKNOWN', Infinity);
  assert.throws(() => startProgram('x', [], {}, { platform: 'win32', start: blocked.start }), /Smart App Control/);
  assert.equal(blocked.calls(), 1, 'a rule does not change while waiting');
  assert.throws(() => startProgram('x', [], {}, { platform: 'linux', start: failing('EPERM', 1).start }), /^Error: spawn EPERM$/);

  assert.match(whyRefused('Could not start the program (error 4551).\r\n', 'win32'), /Smart App Control/);
  assert.equal(whyRefused('Could not start the program (error 2).\r\n', 'win32'), '');
  assert.equal(whyRefused('Could not start the program (error 5).', 'linux'), '');
  assert.deepEqual(failureOf({ startError: 'why', exitCode: -1 }, { plan: {} }), { verdict: 'RE', reason: 'why', diagnostics: [] });
});

test('a program that is not there is told, and nothing breaks', async () => {
  const res = await runProgram({ cmd: path.join(dataDir, 'nothing here'), args: [], env: {}, dir: dataDir }, '', { timeoutMs: 1000, controller: createController(), measureMemory: false });
  assert.notEqual(res.exitCode, 0);
  assert.equal(res.timedOut, false);
});

// ---- The program that measures ----

const tools = detectToolchains(false);
const compiler = tools.c.options[0] || tools.cpp.options[0];
const folder = fs.mkdtempSync(path.join(dataDir, 'measure test ')); // with spaces, as on many a Windows computer
const report = path.join(folder, 'report.txt');
const NODE = process.execPath;
let own = null;
/** The helper, compiled here so that a Mac tests the code of Linux too. */
const helper = () => {
  if (own) return own;
  own = path.join(folder, ON_WINDOWS ? 'measure.exe' : 'measure');
  execFileSync(compiler.path, ['-O2', '-Wall', '-Wextra', '-Werror', '-x', 'c', MEASURE_C, '-o', own]);
  return own;
};
const measure = (cpu, stack, ...command) => {
  fs.rmSync(report, { force: true });
  const { status, signal, stdout, stderr } = spawnSync(helper(), [report, String(cpu), String(stack), ...command], { encoding: 'utf8', input: 'hello' });
  const [cpuMs, bytes] = fs.existsSync(report) ? fs.readFileSync(report, 'utf8').split(' ').map(Number) : [];
  return { status, signal, stdout, stderr, cpuMs, bytes };
};
const noCompiler = !compiler && 'no C compiler here';

test('it passes on input, output, arguments and exit codes, and says what was used', { skip: noCompiler }, () => {
  const args = ['a b', 'say "hi"', 'C:\\dir\\', '', 'é'];
  const script = 'process.stdin.on("data", (d) => { console.log(JSON.stringify(process.argv.slice(1)) + d); console.error("err"); process.exitCode = 7; })';
  const res = measure(10, 0, NODE, '-e', script, ...args);
  assert.equal(res.stdout.trim(), `${JSON.stringify(args)}hello`);
  assert.equal(res.stderr.trim(), 'err');
  assert.equal(res.status, 7);
  assert.ok(res.cpuMs > 5 && res.cpuMs < 5000, String(res.cpuMs));
  assert.ok(res.bytes > 10e6 && res.bytes < 500e6, String(res.bytes));
  const more = measure(10, 0, NODE, '-e', 'Buffer.alloc(300e6, 1)');
  assert.ok(more.bytes - res.bytes > 200e6, `${res.bytes} ${more.bytes}`);
});

test('it stops endless loops, and ends the way the program ended', { skip: noCompiler }, () => {
  const loop = measure(1, 0, NODE, '-e', 'for (;;);');
  assert.ok(loop.signal === 'SIGXCPU' || (ON_WINDOWS && loop.status === 1816), JSON.stringify(loop));
  assert.ok(loop.cpuMs >= 900 && loop.cpuMs < 2500, String(loop.cpuMs));
  assert.equal(measure(1, 0, path.join(folder, 'nothing')).status, 127);
  assert.equal(spawnSync(helper(), []).status, 0);
  if (!ON_WINDOWS) assert.equal(measure(1, 0, '/bin/sh', '-c', 'kill -SEGV $$').signal, 'SIGSEGV');
});

test('the stack has the size asked for', { skip: noCompiler || (process.platform !== 'linux' && 'only Linux sets it when a program starts') }, () => {
  assert.equal(measure(0, 256 * 1024 * 1024, '/bin/sh', '-c', 'ulimit -S -s').stdout.trim(), '262144');
  const { cmd, args } = withLimits({ helper: null, dir: folder, cmd: '/bin/sh', args: ['-c', 'ulimit -S -s; ulimit -S -t; ulimit -H -t'], cpuSeconds: 3, stackBytes: 256 * 1024 * 1024 });
  assert.equal(spawnSync(cmd, args, { encoding: 'utf8' }).stdout, '262144\n3\n4\n', 'without the helper too');
});

test('the helper is made once, also when several runners need it at the same time', { skip: noCompiler || (process.platform === 'darwin' && 'a Mac has time -l') }, async () => {
  const dir = path.join(folder, 'bin');
  const script = `import { measureHelper } from ${JSON.stringify(new URL('../../native-host/measure.js', import.meta.url).href)};
    console.log(await measureHelper(${JSON.stringify(tools)}, ${JSON.stringify(dir)}));`;
  const made = await Promise.all(Array.from({ length: 6 }, () => new Promise((resolve) => execFile(NODE, ['--input-type=module', '-e', script], (err, out) => resolve(out.trim())))));
  assert.equal(new Set(made).size, 1, made.join());
  assert.ok(fs.existsSync(made[0]), made[0]);
  assert.deepEqual(fs.readdirSync(dir), [path.basename(made[0])], 'nothing is left over');
  // A computer with a compiler for C++ only.
  const cppOnly = await measureHelper({ c: { options: [] }, cpp: tools.cpp }, path.join(folder, 'bin2'));
  assert.ok(cppOnly && fs.existsSync(cppOnly));
});

const windowsCompilers = ['x86_64-w64-mingw32-gcc', 'x86_64-w64-mingw32-g++'].flatMap((name) => onPath(name).slice(0, 1));
test('the helper compiles for Windows without a warning', { skip: !windowsCompilers.length && 'no compiler for Windows here' }, () => {
  for (const cc of windowsCompilers) {
    execFileSync(cc, ['-O2', '-Wall', '-Wextra', '-Wpedantic', '-Wno-long-long', '-Werror', '-static', '-x', /\+\+/.test(cc) ? 'c++' : 'c', MEASURE_C, '-o', path.join(folder, 'for-windows.exe')]);
  }
});

const resultOf = (events) => events.find((e) => e.type === 'test_result') || assert.fail(JSON.stringify(events));
const once = [{ id: 'a', input: '1000000\n', expected: '1000000\n' }];

test('memory over the limit, endless recursion and a division by zero are told apart', { skip: !tools.cpp.available && 'no C++ compiler here' }, async () => {
  const verdict = async (code) => { const r = resultOf(await run({ code, tests: once, memoryLimitMb: 64 })); return [r.verdict, r.reason]; };
  const [verdictOfBig, big] = await verdict('#include <vector>\n#include <cstdio>\nint main(){ std::vector<int> v(30000000, 1); printf("%d", v[5]); }');
  assert.equal(verdictOfBig, 'MLE', big);
  assert.match(big, /^Peak memory 1[12]\d\.\d MB exceeded 64 MB$/);
  const [verdictOfDeep, deep] = await verdict('__attribute__((noinline)) int f(int n){ volatile int a[100]; a[n % 100] = n; return f(n + 1) + a[n % 100]; }\nint main(){ return f(0); }');
  assert.equal(verdictOfDeep, 'RE', deep);
  assert.match(deep, ON_WINDOWS ? /^The stack is full|the recursion is too deep/ : /signal SIG(SEGV|BUS)/);
  // Not 1 / a, which compilers turn into something that never divides. Processors of Apple and other ARM ones divide by zero without a word.
  if (process.arch === 'x64') assert.match((await verdict('int main(){ volatile int a = 0; return 100 / a; }'))[1], /SIGFPE|division by zero/);
});

test('compiling that takes too long is stopped and explained, and the page hears that the run goes on', { skip: !tools.cpp.available && 'no C++ compiler here' }, async () => {
  const startedAt = Date.now();
  const build = await compileProgram({ language: 'cpp', code: '#include <iostream>\nint main(){}', dir: path.join(folder, 'slow'), controller: createController(), limitMs: 1 });
  assert.ok(Date.now() - startedAt < 5000);
  assert.deepEqual([build.ok, build.cancelled, build.diagnostics], [false, false, []]);
  assert.match(build.stderr, /^Compiling was stopped after \d+ seconds\. .*very busy.*very long to compile.*Try again/);
  const events = [];
  const end = keepAwake((e) => events.push(e), 'r', 5);
  await new Promise((r) => setTimeout(r, 60));
  end();
  const { length } = events;
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(length > 1 && events.length === length, String(length));
  assert.deepEqual(events[0], { type: 'run_alive', runId: 'r' });
});

test('Java runs, with deep recursion', { skip: !tools.java.available && 'no Java here' }, async () => {
  const code = 'import java.util.*;\npublic class Deep {\n  static int f(int n) { return n == 0 ? 0 : 1 + f(n - 1); }\n  public static void main(String[] a) { System.out.println(f(new Scanner(System.in).nextInt())); }\n}';
  const result = resultOf(await run({ language: 'java', code, tests: once, timeLimitMs: 10000, memoryLimitMb: 1024 }));
  assert.equal(result.verdict, 'AC', result.reason + result.stderr);
  if (compiler) assert.ok(result.memoryBytes > 10e6, String(result.memoryBytes));
});

test('without any compiler, Python still runs and is still held to its time', { skip: !tools.python.available && 'no Python here' }, async () => {
  const kept = [tools.c.options, tools.cpp.options];
  [tools.c.options, tools.cpp.options] = [[], []];
  await removeFolder(path.join(dataDir, 'bin'));
  try {
    const tests = [{ id: 'a', input: '3\n', expected: '4\n' }];
    const good = await run({ language: 'python', code: 'print(int(input()) + 1)', tests, timeLimitMs: 5000 });
    assert.equal(good.at(-1).overallVerdict, 'AC', JSON.stringify(good));
    const loop = await run({ language: 'python', code: 'while True: pass', tests, timeLimitMs: 500 });
    assert.equal(loop.at(-1).overallVerdict, 'TLE');
  } finally {
    [tools.c.options, tools.cpp.options] = kept;
  }
});

test('folders are removed and put in place, also when they are there already', async () => {
  const [from, to] = [path.join(folder, 'from'), path.join(folder, 'to')];
  for (const dir of [from, to]) { fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, 'x'), dir); }
  await moveIntoPlace(from, to);
  assert.equal(fs.readFileSync(path.join(to, 'x'), 'utf8'), to, 'the first one stays');
  await removeFolder(from);
  await removeFolder(path.join(folder, 'never there'));
  assert.equal(fs.existsSync(from), false);
  await assert.rejects(moveIntoPlace(from, path.join(folder, 'other')), { code: 'ENOENT' });
  killTree(null);
});
