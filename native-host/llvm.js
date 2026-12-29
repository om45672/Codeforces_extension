import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { IS_MAC, onPath } from './platform.js';
import { brokenHeaderFlags } from './toolchains.js';

/** Finds programs of LLVM, and asks compilers where their headers are. */

const namesIn = (dir) => {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
};

/** Folders with programs of LLVM, best first. PATH may lack them, above all for a runner that starts with the system. */
export function llvmFolders({ platform = process.platform, env = process.env, home = os.homedir(), list = namesIn } = {}) {
  const { join } = platform === 'win32' ? path.win32 : path.posix;
  /** The folders in `dir` whose names match, newest version first. */
  const versions = (dir, pattern, ...rest) => list(dir).filter((name) => pattern.test(name)).sort((a, b) => b.localeCompare(a, undefined, { numeric: true })).map((name) => join(dir, name, ...rest));
  /** The clangd that the extension of VS Code has downloaded, as in install/19.1.2/clangd_19.1.2/bin. */
  const fromEditor = (config) => versions(join(config, 'Code', 'User', 'globalStorage', 'llvm-vs-code-extensions.vscode-clangd', 'install'), /^\d/)
    .flatMap((dir) => versions(dir, /^clangd_/, 'bin'));

  if (platform === 'darwin') return ['/opt/homebrew/opt/llvm/bin', '/usr/local/opt/llvm/bin', '/usr/bin'];
  if (platform === 'win32') {
    return [
      ...[env.ProgramFiles, env.ProgramW6432, 'C:\\Program Files'].filter(Boolean).map((dir) => join(dir, 'LLVM', 'bin')),
      ...['ucrt64', 'clang64', 'clangarm64', 'mingw64'].map((name) => join('C:\\msys64', name, 'bin')),
      join(home, 'scoop', 'apps', 'llvm', 'current', 'bin'),
      ...fromEditor(env.APPDATA || join(home, 'AppData', 'Roaming')),
    ];
  }
  return [
    '/usr/bin', '/usr/local/bin',
    // Debian and Ubuntu, then Fedora
    ...versions('/usr/lib', /^llvm-\d+$/, 'bin'), ...versions('/usr/lib64', /^llvm\d+$/, 'bin'),
    // Homebrew for Linux is in the home of a user it makes up.
    join('/home', 'linuxbrew', '.linuxbrew', 'opt', 'llvm', 'bin'), join(home, '.local', 'bin'),
    ...fromEditor(env.XDG_CONFIG_HOME || join(home, '.config')),
  ];
}

/** A program of LLVM as an absolute path, or null. `beside` are folders to look in too, such as those of the compilers. */
export function findLlvm(name, beside = []) {
  const file = process.platform === 'win32' ? `${name}.exe` : name;
  const places = [...llvmFolders(), ...beside].map((dir) => path.join(dir, file)).filter((at) => fs.existsSync(at));
  return (IS_MAC ? places : [...onPath(name), ...places])[0] || null;
}

/** The environment for a compiler: messages in English, and on Windows its folder on PATH, where the parts of GCC look for their DLLs. */
export function compilerEnv(compiler, env = process.env) {
  // On Windows it is called Path. A second one in capitals would hide it.
  const name = Object.keys(env).find((key) => key.toUpperCase() === 'PATH') || 'PATH';
  return { ...env, LC_ALL: 'C', [name]: [path.dirname(compiler), env[name]].filter(Boolean).join(path.delimiter) };
}

/** What `g++ -E -x c++ - -v` tells about itself. */
export const askCompiler = (compiler) => spawnSync(compiler, ['-E', '-x', 'c++', '-', '-v'], { input: '', encoding: 'utf8', timeout: 10_000, windowsHide: true, env: compilerEnv(compiler) }).stderr || '';

/**
 * Flags that make clangd use the headers of the compiler which gave this answer. On Windows clangd would look for those of
 * Visual Studio, and on Linux it picks the newest folder of GCC, which may be one without the headers of C++.
 */
export function headerFlags(answer, platform = process.platform) {
  const listed = /search starts here:\s*\n((?: .*\n)+)End of search list/.exec(answer.replaceAll('\r', ''))?.[1];
  if (!listed) return [];
  const { normalize } = platform === 'win32' ? path.win32 : path.posix;
  const folders = [...new Set(listed.trim().split('\n').map((line) => normalize(line.trim())))];
  const ofCpp = folders.filter((dir) => /[\\/]include[\\/](?:[^\\/]+[\\/])?(?:c\+\+|g\+\+-v\d+)(?:[\\/]|$)/.test(dir));
  if (!ofCpp.length) return [];
  const cpp = ['-nostdinc++', ...ofCpp.flatMap((dir) => ['-isystem', dir])];
  if (platform !== 'win32') return cpp;
  const target = /^Target: (\w+)-\S*(?:mingw|windows-gnu)/m.exec(answer)?.[1];
  if (!target) return [];
  // The headers that belong to one compiler alone (stddef.h, immintrin.h) are left out: clangd has its own.
  const ofC = folders.filter((dir) => !ofCpp.includes(dir) && !/[\\/]lib(?:64|exec)?[\\/](?:gcc|clang)[\\/].*[\\/]include(?:-fixed)?$/.test(dir));
  const broken = brokenHeaderFlags({ isGcc: true, major: Number(/[\\/]c\+\+[\\/]v?(\d+)/.exec(ofCpp[0])?.[1]) }, platform);
  return [`--target=${target}-w64-windows-gnu`, ...broken, ...cpp, ...ofC.flatMap((dir) => ['-idirafter', dir])];
}
