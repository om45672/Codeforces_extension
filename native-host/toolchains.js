import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isFile } from './platform.js';

/** Finds compilers, Python and Java. The system is passed in, so that tests can make one up. */

/** @typedef {{ platform, env, home, isFile(file), list(dir), real(file), run(file, args) }} System */

/** Long, as a compiler that does not answer in time is missing until the next search. Computers can be busy, and virus scanners slow. */
const PROBE_MS = 10_000;

export const thisSystem = {
  platform: process.platform,
  env: process.env,
  home: os.homedir(),
  isFile,
  /** Names in a folder, none when there is no such folder. */
  list: (dir) => {
    try {
      return fs.readdirSync(dir);
    } catch {
      return [];
    }
  },
  /** Where a link leads to. */
  real: (file) => {
    try {
      return fs.realpathSync(file);
    } catch {
      return file;
    }
  },
  /** What a program prints, or null when it fails. */
  run: (file, args) => {
    const { status, stdout, stderr } = spawnSync(file, args, { encoding: 'utf8', timeout: PROBE_MS, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    return status === 0 ? stdout.trim() || stderr.trim() : null;
  },
};

// ---- Where to look ----

/** Homebrew lives in /opt/homebrew on Apple silicon and in /usr/local on Intel. */
const brew = (...files) => files.flatMap((file) => [`/opt/homebrew/${file}`, `/usr/local/${file}`]);

/** On a Mac these are all, best first. */
const MAC = {
  cpp: [...brew('bin/g++-16', 'bin/g++-15', 'bin/g++-14', 'bin/g++-13', 'opt/llvm/bin/clang++'), '/usr/local/bin/g++', '/usr/bin/g++', '/usr/bin/clang++'],
  c: [...brew('bin/gcc-16', 'bin/gcc-15', 'bin/gcc-14', 'bin/gcc-13', 'opt/llvm/bin/clang'), '/usr/local/bin/gcc', '/usr/bin/gcc', '/usr/bin/clang'],
  python: ['/opt/homebrew/bin/python3', '/usr/local/bin/python3', '/usr/bin/python3'],
  java: [...brew('opt/openjdk/bin'), '/usr/bin'],
};

/** Links and small programs that start the real one from here. Its DLLs, time and memory would be missed, so they come last. */
const SHIMS = /[\\/](scoop[\\/]shims|chocolatey[\\/]bin|WinGet[\\/]Links|Oracle[\\/]Java[\\/]javapath)$/i;

const pathOf = ({ platform }) => (platform === 'win32' ? path.win32 : path.posix);
const newestFirst = (names) => [...names].sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));

/** Folders of PATH, in order. */
function pathFolders({ platform, env }) {
  const text = Object.entries(env).find(([key]) => (platform === 'win32' ? key.toUpperCase() : key) === 'PATH')?.[1] || '';
  return text.split(platform === 'win32' ? ';' : ':').map((dir) => dir.replace(/^"|"$/g, '')).filter((dir) => pathOf({ platform }).isAbsolute(dir));
}

/** Folders for a pattern such as `C:\Program Files\Java\*\bin`, the highest version first. `*` stands for a part of one name. */
function foldersLike(system, pattern) {
  const { join, sep } = pathOf(system);
  const [root, ...parts] = pattern.split(sep);
  return parts.reduce((found, part) => {
    if (!part.includes('*')) return found.map((dir) => join(dir, part));
    const like = new RegExp(`^${part.split('*').map((text) => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 'i');
    return found.flatMap((dir) => newestFirst(system.list(dir).filter((name) => like.test(name))).map((name) => join(dir, name)));
  }, [`${root}${sep}`]);
}

/** The usual folders of Windows, where `kind` is 'compilers', 'python' or 'java'. PATH of a service can be old or short. */
function windowsPlaces({ env, home }, kind) {
  const drive = env.SystemDrive || 'C:';
  const programs = [...new Set([env.ProgramFiles || `${drive}\\Program Files`, env['ProgramFiles(x86)'] || `${drive}\\Program Files (x86)`])];
  const data = env.ProgramData || `${drive}\\ProgramData`;
  const local = env.LOCALAPPDATA || `${home}\\AppData\\Local`;
  const scoop = [env.SCOOP || `${home}\\scoop`, `${data}\\scoop`].map((dir) => `${dir}\\apps`);
  const inPrograms = (...ends) => programs.flatMap((dir) => ends.map((end) => `${dir}\\${end}`));
  if (kind === 'python') {
    return [
      `${local}\\Programs\\Python\\Python3*`, `${local}\\Python\\pythoncore-3*`, ...inPrograms('Python3*'), `${drive}\\Python3*`,
      ...scoop.map((dir) => `${dir}\\python*\\current`), ...['miniconda3', 'anaconda3', 'miniforge3'].flatMap((name) => [`${home}\\${name}`, `${data}\\${name}`]),
    ];
  }
  if (kind === 'java') {
    return [
      ...inPrograms('Java\\*\\bin', 'Eclipse Adoptium\\*\\bin', 'Microsoft\\jdk*\\bin', 'Amazon Corretto\\*\\bin', 'Zulu\\*\\bin', 'BellSoft\\*\\bin'),
      ...scoop.flatMap((dir) => [`${dir}\\*jdk*\\current\\bin`, `${dir}\\temurin*\\current\\bin`]), `${home}\\.jdks\\*\\bin`,
    ];
  }
  const msys = [`${drive}\\msys64`, `${drive}\\tools\\msys64`, ...scoop.map((dir) => `${dir}\\msys2\\current`)];
  return [
    ...msys.flatMap((dir) => ['ucrt64', 'mingw64', 'clang64', 'clangarm64', 'mingw32'].map((name) => `${dir}\\${name}\\bin`)),
    ...[local, ...programs].flatMap((dir) => ['64', '32'].map((bits) => `${dir}\\${dir === local ? 'Microsoft\\' : ''}WinGet\\Packages\\*\\mingw${bits}\\bin`)),
    ...['mingw64', 'mingw32', 'MinGW', 'TDM-GCC-64', 'TDM-GCC-32'].map((name) => `${drive}\\${name}\\bin`),
    `${data}\\mingw64\\mingw64\\bin`, `${data}\\chocolatey\\lib\\*mingw*\\tools\\install\\mingw64\\bin`,
    ...scoop.flatMap((dir) => [`${dir}\\*\\current\\bin`, `${dir}\\*\\current\\mingw64\\bin`]),
    ...inPrograms('LLVM\\bin', 'mingw-w64\\*\\mingw64\\bin', 'CodeBlocks\\MinGW\\bin', 'Dev-Cpp\\MinGW64\\bin', 'Embarcadero\\Dev-Cpp\\TDM-GCC-64\\bin', 'JetBrains\\CLion*\\bin\\mingw\\bin'),
  ];
}

/** A service of systemd gets a short PATH. */
const linuxPlaces = ({ home }, kind) => [
  '/usr/local/bin', '/usr/bin', '/bin', '/home/linuxbrew/.linuxbrew/bin', `${home}/.nix-profile/bin`, '/run/current-system/sw/bin',
  ...(kind === 'java' ? [`${home}/.sdkman/candidates/java/current/bin`, '/usr/lib/jvm/*/bin', '/usr/lib64/jvm/*/bin', '/opt/*/bin'] : []),
];

function foldersFor(system, kind) {
  const usual = (system.platform === 'win32' ? windowsPlaces : linuxPlaces)(system, kind).flatMap((pattern) => foldersLike(system, pattern));
  const home = kind === 'java' && system.env.JAVA_HOME ? [pathOf(system).join(system.env.JAVA_HOME, 'bin')] : [];
  const all = [...new Set([...home, ...pathFolders(system), ...usual])];
  return [...all.filter((dir) => !SHIMS.test(dir)), ...all.filter((dir) => SHIMS.test(dir))];
}

// ---- What is there ----

/** What `--version` says. GCC writes `g++ (who built it, with numbers) 14.2.0`, Clang `Debian clang version 19.1.7 (3+b1)`. */
export function describeCompiler(text) {
  const isGcc = !/clang/i.test(text);
  const number = (isGcc ? /\) (\d+(?:\.\d+)+)/ : /clang version (\d+(?:\.\d+)*)/).exec(text)?.[1] || '';
  return { isGcc, number, major: Number.parseInt(number, 10) || 0, target: /^Target: (\S+)/m.exec(text)?.[1] || '' };
}

const firstLine = (text) => text.split('\n').map((line) => line.trim()).find(Boolean) || '';

function macCompilers(system, kind) {
  return MAC[kind].filter(system.isFile).flatMap((file) => {
    const text = system.run(file, ['--version']);
    if (text === null) return [];
    const version = firstLine(text);
    const name = path.posix.basename(file);
    const apple = /Apple clang/i.test(version);
    const isGcc = /^g(\+\+|cc)/.test(name) && !apple;
    const { major } = describeCompiler(text);
    return [{ path: file, version, label: `${name} (${isGcc ? 'GCC' : apple ? 'Apple Clang' : 'LLVM Clang'})`, isGcc, major }];
  });
}

/** GCC before Clang, new before old, and what comes first in PATH before the rest. */
function compilers(system, kind) {
  if (system.platform === 'darwin') return macCompilers(system, kind);
  const { join, dirname, basename } = pathOf(system);
  const windows = system.platform === 'win32';
  const names = windows ? (kind === 'cpp' ? ['g++.exe', 'clang++.exe'] : ['gcc.exe', 'clang.exe']) : null;
  const pattern = kind === 'cpp' ? /^(g|clang)\+\+(-[\d.]+)?$/ : /^(gcc|clang)(-[\d.]+)?$/;
  const seen = new Set();
  const found = [];
  for (const dir of foldersFor(system, 'compilers')) {
    if (SHIMS.test(dir) && found.length) break;
    // The plain name first: of several links to one compiler it is the one that stays after an update.
    for (const name of names || system.list(dir).filter((each) => pattern.test(each)).sort()) {
      const file = join(dir, name);
      if (!system.isFile(file)) continue;
      const real = system.real(file);
      const key = windows ? real.toLowerCase() : real;
      // ccache is one program under many names, and the compilers behind it are found anyway.
      if (seen.has(key) || /^ccache/.test(basename(real))) continue;
      seen.add(key);
      const text = system.run(file, ['--version']);
      if (text === null) continue;
      const { isGcc, major, number, target } = describeCompiler(text);
      const label = `${name.replace(/\.exe$/, '')} (${[isGcc ? 'GCC' : 'LLVM Clang', number].filter(Boolean).join(' ')})`;
      found.push({ path: file, version: firstLine(text), label, isGcc, major, ...(target ? { target } : {}) });
    }
  }
  // Clang for Microsoft's libraries has no <bits/stdc++.h>.
  const rank = (o) => (o.isGcc ? 0 : /msvc/.test(o.target) ? 2 : 1);
  found.sort((a, b) => rank(a) - rank(b) || b.major - a.major);
  const twice = (label) => found.filter((o) => o.label === label).length > 1;
  return found.map((o) => ({ ...o, label: twice(o.label) ? `${o.label} in ${dirname(o.path)}` : o.label }));
}

/** On Windows a python.exe can also be a launcher or an advert for the Microsoft Store, so Python itself says where it is. */
const WHERE_PYTHON = ['-c', 'import sys; print("Python " + sys.version.split()[0]); print(sys.executable)'];

function pythons(system) {
  const windows = system.platform === 'win32';
  const { join } = pathOf(system);
  const probe = (file) => {
    if (!system.isFile(file)) return null;
    const [version = '', where = ''] = (system.run(file, windows ? WHERE_PYTHON : ['--version']) || '').split(/\r?\n/).map((line) => line.trim());
    return /^Python 3/.test(version) ? { path: windows && system.isFile(where) ? where : file, version, label: version } : null;
  };
  if (system.platform === 'darwin') return MAC.python.map(probe).filter(Boolean);

  const folders = foldersFor(system, 'python');
  const files = folders.flatMap((dir) => (windows ? ['python.exe', 'python3.exe'] : ['python3']).map((name) => join(dir, name)));
  if (windows) {
    // Lists every Python that was installed the usual way. Asking it to start one could make it download one.
    const launcher = [...pathFolders(system), system.env.SystemRoot || 'C:\\Windows'].map((dir) => join(dir, 'py.exe')).find(system.isFile);
    files.push(...((launcher && system.run(launcher, ['-0p'])) || '').matchAll(/[A-Z]:\\[^\r\n]*?python[\d.]*\.exe/gi).map(([file]) => file));
  }
  const seen = new Set();
  return files.flatMap((file) => {
    const key = (text) => (windows ? system.real(text).toLowerCase() : system.real(text));
    if (!system.isFile(file) || seen.has(key(file))) return [];
    seen.add(key(file));
    const info = probe(file);
    if (!info || (info.path !== file && seen.has(key(info.path)))) return [];
    seen.add(key(info.path));
    return [info];
  });
}

function java(system) {
  const { join } = pathOf(system);
  const end = system.platform === 'win32' ? '.exe' : '';
  for (const dir of system.platform === 'darwin' ? MAC.java : foldersFor(system, 'java')) {
    const pair = { javac: join(dir, `javac${end}`), java: join(dir, `java${end}`) };
    if (!system.isFile(pair.javac) || !system.isFile(pair.java) || system.run(pair.javac, ['-version']) === null) continue;
    const text = system.run(pair.java, ['-version']);
    if (text !== null) return { available: true, ...pair, version: firstLine(text) };
  }
  return { available: false, javac: null, java: null, version: null };
}

/** `{ cpp, c, python, java }`: the first three as `{ available, default, options: [{ path, version, label, isGcc, major }] }`. */
export function findToolchains(system = thisSystem) {
  const group = (options) => ({ available: options.length > 0, default: options[0]?.path || null, options });
  return { cpp: group(compilers(system, 'cpp')), c: group(compilers(system, 'c')), python: group(pythons(system)), java: java(system) };
}

// ---- What to call it ----

/** Names of the standards, new to old, with the first GCC and the first Clang that know them. */
const STANDARDS = {
  cpp: [['c++26', 14, 17], ['c++23', 11, 17], ['c++2b', 11, 12], ['c++20', 10, 10], ['c++2a', 8, 5], ['c++17', 8, 5], ['c++1z', 5, 4], ['c++14', 5, 4], ['c++11', 5, 4]],
  c: [['c23', 14, 18], ['c2x', 9, 9], ['c17', 8, 6], ['c11', 5, 4]],
};

/** The newest standard up to `std` that this compiler knows. Compilers of a Mac are new enough, and Apple counts differently. */
export function standardFor(std, language, compiler, platform = process.platform) {
  if (platform === 'darwin' || !compiler?.major) return std;
  const names = STANDARDS[language];
  const from = names.findIndex(([name]) => name === std.replace(/^gnu/, 'c'));
  const known = from < 0 ? null : names.slice(from).find(([, gcc, clang]) => compiler.major >= (compiler.isGcc ? gcc : clang));
  return known ? known[0].replace(/^c/, std.startsWith('gnu') ? 'gnu' : 'c') : std;
}

/**
 * GCC 8 for Windows cannot compile its own <filesystem>, and from C++17 on <bits/stdc++.h> includes that.
 * With this, which is what the header sets to be read only once, it is skipped.
 */
export const brokenHeaderFlags = (compiler, platform = process.platform) => (platform === 'win32' && compiler?.isGcc && compiler.major === 8 ? ['-D_GLIBCXX_FILESYSTEM'] : []);

/** The linker option for a stack of this size. Linux decides about it when the program starts. */
export function stackFlags(bytes, compiler, platform = process.platform) {
  if (platform === 'darwin') return [`-Wl,-stack_size,0x${bytes.toString(16)}`];
  if (platform === 'win32') return [/msvc/.test(compiler?.target || '') ? `-Wl,/STACK:${bytes}` : `-Wl,--stack,${bytes}`];
  return [];
}

// ---- How to get what is missing ----

const WINLIBS = 'winget install BrechtSanders.WinLibs.POSIX.UCRT';
const WINDOWS = { cpp: WINLIBS, c: WINLIBS, python: 'winget install Python.Python.3.14', java: 'winget install EclipseAdoptium.Temurin.25.JDK' };
const TEMURIN = 'https://adoptium.net/temurin/releases';

/** The package managers of Linux, in the order of install.sh: the program, what installs with it, and its names for the packages. */
const MANAGERS = [
  ['apt-get', 'sudo apt install', { cpp: 'g++', c: 'gcc', python: 'python3', java: 'default-jdk' }],
  ['dnf', 'sudo dnf install', { cpp: 'gcc-c++', c: 'gcc', python: 'python3', java: 'java-devel' }],
  ['pacman', 'sudo pacman -S', { cpp: 'gcc', c: 'gcc', python: 'python', java: 'jdk-openjdk' }],
  ['zypper', 'sudo zypper install', { cpp: 'gcc-c++', c: 'gcc', python: 'python3', java: 'java-21-openjdk-devel' }],
];
const PACKAGES = { cpp: 'g++', c: 'gcc', python: 'python3', java: 'a JDK' };

/**
 * How to install 'cpp', 'c', 'python' or 'java' here: `{ command }` to paste in a terminal, `{ page }` to download it
 * from, or `{ packages }` for a Linux with another package manager. findToolchains finds what they install without
 * another step: it looks in the folders they use, also when the PATH of the runner is older.
 */
export function howToInstall(language, system = thisSystem) {
  if (system.platform === 'win32') return { command: WINDOWS[language] };
  if (system.platform === 'darwin') {
    // Only the Homebrew of Apple silicon: the one in /usr/local has no JDK for Intel any more.
    const hasBrew = system.isFile('/opt/homebrew/bin/brew');
    if (language === 'java') return hasBrew ? { command: 'brew install openjdk' } : { page: TEMURIN };
    return { command: language === 'python' && hasBrew ? 'brew install python' : 'xcode-select --install' };
  }
  const folders = [...pathFolders(system), '/usr/bin'];
  const [, install, names] = MANAGERS.find(([program]) => folders.some((dir) => system.isFile(path.posix.join(dir, program)))) || [];
  return install ? { command: `${install} ${names[language]}` } : { packages: PACKAGES[language] };
}

/** What to do when a language is missing, as a sentence with a space before it. A command comes last, so that it is easy to copy. */
export function installHint(language, system = thisSystem) {
  const { command, page, packages } = howToInstall(language, system);
  if (command) return ` Paste this in a terminal, then try again: ${command}`;
  return page ? ` Get it from ${page} and try again.` : ` Install ${packages} with the package manager of your system, then try again.`;
}

/** What install.sh and install.ps1 say at the end when Python or Java is missing, as lines. None when both are there. */
export function installNote(toolchains, system = thisSystem) {
  const missing = [['python', 'Python'], ['java', 'Java']].filter(([language]) => !toolchains[language].available);
  if (!missing.length) return [];
  const ways = missing.map(([language, name]) => ({ name, ...howToInstall(language, system) }));
  const what = ways.map(({ command, page, packages }) => command || page || `${packages}, with the package manager of your system`);
  return [
    `Optional: ${missing.map(([, name]) => name).join(' and ')} not found on this ${system.platform === 'darwin' ? 'Mac' : 'computer'}. C++ and C run without ${missing.length > 1 ? 'them' : 'it'}.`,
    `To run ${missing.map(([, name]) => name).join(' or ')} code, ${!ways.every(({ command }) => command) ? 'install' : ways.length > 1 ? 'paste these commands in a terminal, one after the other' : 'paste this in a terminal'}:`,
    ...ways.map(({ name }, i) => `  ${`${name}:`.padEnd(9)}${what[i]}`),
    'Then click Run. Nothing has to be restarted.',
  ];
}
