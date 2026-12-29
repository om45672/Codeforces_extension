import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXE, IS_MAC, IS_WINDOWS, isFile, moveIntoPlace, pathWith, removeFolder } from './platform.js';

/**
 * Limits and measures programs on Windows and Linux with measure.c, compiled once by the compiler that is there.
 * A Mac has `/usr/bin/time -l`, see runner.js.
 */

const SOURCE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'measure.c');
/** ERROR_NOT_ENOUGH_QUOTA: Windows has no SIGXCPU, so measure.c ends a program that is out of time with this. */
const OUT_OF_TIME = 1816;
const RETRY_MS = 60_000;

const run = (cmd, args, env) => new Promise((resolve) => {
  execFile(cmd, args, { timeout: 60_000, windowsHide: true, env }, (err) => resolve(!err));
});

async function build(compiler, dir) {
  const source = fs.readFileSync(SOURCE);
  const name = createHash('sha256').update(source).update(`${process.platform}-${process.arch}`).digest('hex').slice(0, 16);
  const helper = path.join(dir, `measure-${name}${EXE}`);
  if (isFile(helper) && await run(helper, [])) return helper;
  if (!compiler) return null;

  // Built in a folder of its own first: several runners can get here at the same time.
  const building = path.join(dir, `building-${randomBytes(8).toString('hex')}`);
  fs.mkdirSync(building, { recursive: true });
  try {
    const made = path.join(building, `measure${EXE}`);
    const env = { ...process.env, ...(IS_WINDOWS ? pathWith(path.dirname(compiler.path)) : {}) };
    const compile = (...flags) => run(compiler.path, ['-O2', ...flags, '-x', compiler.language, SOURCE, '-o', made], env);
    // Without DLLs of the compiler it also starts for Python and Java, which know nothing of its folder.
    if (!(IS_WINDOWS && await compile('-static')) && !await compile()) return null;
    if (!await run(made, [])) return null;
    await moveIntoPlace(made, helper);
    return helper;
  } finally {
    await removeFolder(building);
  }
}

const builds = new Map();

/** The path of the compiled helper, or null where there is none. `toolchains` is what detectToolchains() gave. */
export function measureHelper(toolchains, dir) {
  if (IS_MAC) return Promise.resolve(null);
  const [option, language] = toolchains.c.options[0] ? [toolchains.c.options[0], 'c'] : [toolchains.cpp.options[0], 'c++'];
  const compiler = option && { path: option.path, language };
  const key = compiler?.path || '';
  if (!builds.has(key)) {
    const made = build(compiler, dir).catch(() => null);
    builds.set(key, made);
    // It may only have failed because the computer was busy.
    void made.then((helper) => { if (!helper) setTimeout(() => builds.delete(key), RETRY_MS).unref(); });
  }
  return builds.get(key);
}

/** Limits by the shell of a system without any compiler. `ulimit -t` alone sets both limits, and Linux then sends SIGKILL instead of SIGXCPU. */
function inShell({ cmd, args, cpuSeconds, stackBytes }) {
  const limits = [
    ...(stackBytes ? [`ulimit -S -s ${stackBytes / 1024}`] : []),
    ...(cpuSeconds ? [`ulimit -S -t ${cpuSeconds}`, `ulimit -H -t ${cpuSeconds + 1}`] : []),
  ];
  return { cmd: 'sh', args: ['-c', `{ ${[...limits, ':'].join('; ')}; } 2>/dev/null; exec "$@"`, 'sh', cmd, ...args], report: () => null };
}

/**
 * How to start `cmd` with its limits: `{ cmd, args, report }`. After the end `report()` gives `{ cpuMs, memoryBytes }`,
 * or null when nobody measured. `dir` is a folder of the run, for the file with the report.
 */
export function withLimits({ helper, dir, cmd, args, cpuSeconds = 0, stackBytes = 0 }) {
  if (!helper) return IS_WINDOWS ? { cmd, args, report: () => null } : inShell({ cmd, args, cpuSeconds, stackBytes });
  const file = path.join(dir, `.use_${process.hrtime.bigint()}.txt`);
  return {
    cmd: helper,
    args: [file, String(cpuSeconds), String(stackBytes), cmd, ...args],
    report: () => {
      try {
        const [cpuMs, memoryBytes] = fs.readFileSync(file, 'utf8').trim().split(' ').map(Number);
        return { cpuMs, memoryBytes };
      } catch {
        return null; // it was stopped before it could write
      } finally {
        // A virus scanner can hold on to it for a moment. It goes with the folder of the run then.
        try { fs.rmSync(file, { force: true }); } catch { /* see above */ }
      }
    },
  };
}

/** Whether the system ended a program for using up its processor time. */
export function endedByTimeLimit({ exitCode, signal, cpuMs }, limitMs, platform = process.platform) {
  if (signal === 'SIGXCPU') return true;
  // The number says it all, so on Windows it also counts when the report could not be read.
  if (platform === 'win32' && exitCode === OUT_OF_TIME) return cpuMs === null || cpuMs >= limitMs;
  return cpuMs !== null && cpuMs >= limitMs && signal === 'SIGKILL';
}
