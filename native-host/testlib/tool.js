import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXE, IS_WINDOWS, moveIntoPlace, removeFolder } from '../platform.js';
import { HEADERS_DIR, compileProgram, compilerEnv, detectToolchains, endOf } from '../runner.js';

/** Checkers: how they are compiled, called and understood. testlib.h beside this file is by Mike Mirzayanov (MIT, see LICENSE). */

const TESTLIB_DIR = path.dirname(fileURLToPath(import.meta.url));
/** testlib takes seconds to compile, so compiled tools are kept, also for the next run. */
const CACHE_DIR = path.join(os.tmpdir(), 'cf-side-editor-tools');
const MAX_CACHED = 24;
const IN_USE_MS = 60 * 60 * 1000;
const MAX_REASON_CHARS = 400;

let testlibHash = null;

function compilerFor(language, settings) {
  const { options } = detectToolchains(false)[language];
  return options.find((o) => o.path === settings[`${language}Compiler`]) || options[0];
}

function cacheKey(code, language, settings) {
  const compiler = compilerFor(language, settings);
  testlibHash ??= createHash('sha256').update(fs.readFileSync(path.join(TESTLIB_DIR, 'testlib.h'))).digest('hex');
  // The user's own headers can be included too, so a change in one of them needs a new program.
  const headers = !fs.existsSync(HEADERS_DIR) ? [] : fs.readdirSync(HEADERS_DIR).sort().map((name) => {
    const stat = fs.statSync(path.join(HEADERS_DIR, name), { throwIfNoEntry: false });
    return [name, stat?.size, stat?.mtimeMs];
  });
  return createHash('sha256').update(JSON.stringify([code, language, compiler?.path, compiler?.version, settings, testlibHash, HEADERS_DIR, headers])).digest('hex').slice(0, 40);
}

/** The folder of compiled tools, or null when it is not safely ours: programs are started from it. */
function openCache() {
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true, mode: 0o700 });
    const stat = fs.lstatSync(CACHE_DIR);
    // The temporary folder of Windows belongs to one user anyway.
    return stat.isDirectory() && (IS_WINDOWS || (stat.uid === process.getuid() && !(stat.mode & 0o022))) ? CACHE_DIR : null;
  } catch {
    return null;
  }
}

async function trimCache() {
  const entries = fs.readdirSync(CACHE_DIR).map((name) => ({ full: path.join(CACHE_DIR, name), time: fs.statSync(path.join(CACHE_DIR, name), { throwIfNoEntry: false })?.mtimeMs || 0 }));
  for (const { full, time } of entries.sort((a, b) => b.time - a.time).slice(MAX_CACHED)) {
    if (Date.now() - time > IN_USE_MS) await removeFolder(full);
  }
}

/**
 * Compiles a checker; `part` names it. Resolves to `{ ok: true, plan }` for `runProgram`,
 * or `{ ok: false, error, diagnostics }`. It never gets the debug mode or the flags of the solution.
 */
export async function prepareTool(part, { language = 'cpp', code = '' }, { dir, settings = {}, controller }) {
  const failed = (error, diagnostics = []) => ({ ok: false, error, diagnostics });
  if (!['cpp', 'c', 'python'].includes(language)) return failed(`The ${part} can be written in C++ or Python.`);
  if (!String(code).trim()) return failed(`The ${part} is empty.`);
  const own = {
    ...Object.fromEntries(['cppCompiler', 'cppStd', 'cCompiler', 'cStd', 'pythonBin'].map((key) => [key, settings[key]])),
    defineLocal: false,
    compileFlags: `-O1 -w ${IS_WINDOWS ? '-DWIN32_LEAN_AND_MEAN ' : ''}-I "${TESTLIB_DIR}"`,
  };
  try {
    const cache = language === 'python' ? null : openCache();
    if (!cache) {
      const build = await compileProgram({ language, code, dir: path.join(dir, part), settings: own, controller });
      return build.ok ? { ok: true, plan: build.plan } : failed(readable(build, part), build.diagnostics);
    }
    const kept = path.join(cache, cacheKey(code, language, own));
    const plan = { language, fileName: `${part}.cpp`, dir: kept, cmd: path.join(kept, `solution${EXE}`), args: [], env: compilerEnv(compilerFor(language, own)), compilerLabel: '', debug: false };
    if (fs.existsSync(plan.cmd)) {
      fs.utimesSync(kept, new Date(), new Date());
      return { ok: true, plan };
    }
    // Systems clear old files out of the temporary folder and leave the folders. A new one is moved there whole.
    if (fs.existsSync(kept) && !fs.existsSync(plan.cmd)) await removeFolder(kept);
    // Built under another name first: a build that was interrupted, or runs twice at once, must not be found.
    const building = path.join(cache, `building-${randomBytes(8).toString('hex')}`);
    try {
      const build = await compileProgram({ language, code, dir: building, settings: own, controller });
      if (!build.ok) return failed(readable(build, part), build.diagnostics);
      await moveIntoPlace(building, kept);
    } finally {
      await removeFolder(building);
    }
    await trimCache();
    return { ok: true, plan };
  } catch (err) {
    return failed(err.message);
  }
}

/** Compiler messages with the name of the tool in place of the path of a temporary file. */
const readable = ({ stderr, plan }, part) => stderr.replaceAll(path.join(plan.dir, plan.fileName), plan.fileName).replaceAll(plan.fileName, `${part}${path.extname(plan.fileName)}`);

/** The three files every checker is called with. */
export function writeTestFiles(dir, { input, output, answer }) {
  fs.mkdirSync(dir, { recursive: true });
  return Object.entries({ input, output, answer }).map(([name, text]) => {
    const file = path.join(dir, `${name}.txt`);
    fs.writeFileSync(file, String(text ?? ''), 'utf8');
    return file;
  });
}

const sentence = (text) => (text ? text[0].toUpperCase() + text.slice(1) : '');

/**
 * What the end of a checker means, by the exit codes of testlib:
 * `{ ok, reason }`, with `failed: true` when the tool itself broke and says nothing about the solution.
 */
export function readVerdict({ exitCode, signal, stderr = '' }, { part, language, answer }) {
  const crashed = language === 'python' && /^Traceback \(most recent call last\)|^\s*File ".*", line \d+[\s\S]*Error: /m.test(stderr);
  const text = stderr.trim();
  // The message is the last line of a Python report, and everything testlib prints.
  const full = (crashed ? text.split('\n').pop() : text).replace(/^(ok|wrong answer|FAIL|points)\b:?\s*/, '');
  const message = sentence(full.length > MAX_REASON_CHARS ? `${full.slice(0, MAX_REASON_CHARS)}…` : full);
  if (!signal && !crashed) {
    if (exitCode === 0) return { ok: true, reason: message };
    if (exitCode === 1) return { ok: false, reason: message || `The ${part} says the answer is wrong` };
    if (exitCode === 2) return { ok: false, reason: message || `The ${part} says the output has the wrong format` };
  }
  const why = signal ? `it was stopped by ${signal}` : exitCode === 7 ? 'it gives points, and only right or wrong is supported here' : message || endOf(exitCode, { language }).replace(/^Exited/, 'it ended').replace(/^[A-Z][a-z]/, (start) => start.toLowerCase());
  const hint = String(answer ?? '').trim() ? '' : ' This test has no expected output, which it may need.';
  return { ok: false, failed: true, reason: `The ${part} itself failed, so this says nothing about your program: ${why.replace(/\.$/, '')}.${hint}` };
}
