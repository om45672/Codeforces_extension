import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { askCompiler, findLlvm, headerFlags } from './llvm.js';
import { IS_MAC, IS_WINDOWS, removeFolder } from './platform.js';
import { HEADERS_DIR, detectToolchains } from './runner.js';

/** Some packages of GCC for Windows bring clangd along. */
const findClangd = () => findLlvm('clangd', IS_WINDOWS ? detectToolchains().cpp.options.map((o) => path.dirname(o.path)) : []);

/** The first answer has to wait until all headers are read, which slow computers need many seconds for. */
const FIRST_ANSWER_MS = 15_000;
/** Normally a fraction of a second. After a change of the headers, or on a busy computer, it takes far longer. */
const LINT_MS = 20_000;

/** clangd before version 17 does not know the final names of the newest standards, and refuses to work with them. */
export function flagsForVersion(std, versionText) {
  const major = Number(/clangd version (\d+)/.exec(versionText)?.[1]) || Infinity;
  return major >= 17 ? [`-std=${std}`] : [`-std=${std.replace('++23', '++2b').replace('++26', '++2b')}`, '-Wno-unknown-warning-option'];
}

function versionOf(clangd) {
  try {
    return execFileSync(clangd, ['--version'], { encoding: 'utf8', timeout: 5000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return '';
  }
}

/**
 * Which file a URI means. clangd may write one in another way than it was told: file:///c%3A/ for file:///C:/, or the whole
 * name of a folder that Windows also knows by a short one. The folder is made for one start of clangd, so its name is enough.
 */
export function uriTail(uri) {
  let text = String(uri);
  try {
    text = decodeURIComponent(text);
  } catch {
    // compared as it is
  }
  return text.split(/[\\/]/).slice(-2).join('/').toLowerCase();
}

/** `flags` for a file in plain C. */
const withoutCpp = (flags) => flags.filter((flag, i) => !/^-(?:nostdinc\+\+|isystem)$/.test(flag) && flags[i - 1] !== '-isystem');

/** So that <bits/stdc++.h> and the rest of GCC's headers are found. */
function findHeaderFlags() {
  if (IS_MAC) {
    const dirs = findGccCppIncludeDirs();
    return dirs.length ? ['-nostdinc++', ...dirs.flatMap((dir) => ['-isystem', dir])] : [];
  }
  const compiler = detectToolchains().cpp.default;
  return compiler ? headerFlags(askCompiler(compiler)) : [];
}

function findGccCppIncludeDirs() {
  const cellarGcc = ['/opt/homebrew/Cellar/gcc', '/usr/local/Cellar/gcc'].find((dir) => fs.existsSync(dir));
  if (!cellarGcc) return [];
  try {
    const versions = fs.readdirSync(cellarGcc).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    for (const ver of versions) {
      const cppRoot = path.join(cellarGcc, ver, 'include', 'c++');
      if (!fs.existsSync(cppRoot)) continue;
      const majors = fs.readdirSync(cppRoot).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
      for (const major of majors) {
        const base = path.join(cppRoot, major);
        if (!fs.statSync(base).isDirectory()) continue;
        const dirs = [base];
        const children = fs.readdirSync(base);
        const archDir = children.find((name) => /darwin|linux/i.test(name) && fs.statSync(path.join(base, name)).isDirectory());
        if (archDir) dirs.push(path.join(base, archDir));
        const backward = path.join(base, 'backward');
        if (fs.existsSync(backward)) dirs.push(backward);
        return dirs;
      }
    }
  } catch {
    return [];
  }
  return [];
}

function mapLspKind(kind) {
  switch (kind) {
    case 2:
    case 3:
    case 4:
      return 'fn';
    case 5:
    case 6:
      return 'var';
    case 7:
    case 8:
    case 22:
    case 23:
      return 'ty';
    case 14:
      return 'kw';
    case 15:
      return 'snip';
    case 21:
      return 'num';
    default:
      return 'sym';
  }
}

function normalizeClangdItem(item) {
  const rawLabel = String(item.label || '').trim();
  const detail = String(item.detail || '').trim();
  const filterText = String(item.filterText || '').trim();
  const baseName = (filterText || rawLabel.split(/[(<]/)[0]).trim();

  // Filter out noisy internal/operator/obscure symbols
  if (!baseName) return null;
  if (baseName.startsWith('_')) return null;
  if (/^operator\b/.test(baseName)) return null;
  if (baseName.includes('::')) return null;
  if (/(?:_range$|^crbegin$|^crend$|^get_allocator$|^max_size$)/.test(baseName)) return null;

  const kind = mapLspKind(item.kind);
  let insertText = baseName;
  let cursorBack = 0;

  if (kind === 'fn' && !insertText.includes('(')) {
    const paramMatch = rawLabel.match(/\(([^)]*)\)/);
    if (paramMatch && paramMatch[1].trim().length > 0) {
      insertText += '()';
      cursorBack = 1;
    } else if (paramMatch) {
      insertText += '()';
      cursorBack = 0;
    }
  }

  // Keep label clean and concise (no verbose template/iterator overload walls)
  const cleanLabel = kind === 'fn' ? `${baseName}()` : baseName;

  return {
    label: cleanLabel,
    matchText: baseName,
    insertText,
    cursorBack,
    detail: detail.replace(/std::__[a-z0-9_]+::/g, '').slice(0, 24),
    kind,
    source: 'clangd',
  };
}

class ClangdService {
  constructor() {
    this.proc = null;
    this.dir = null;
    this.fileUri = null;
    this.docOpened = false;
    this.answered = false;
    this.docVersion = 0;
    this.activeStd = 'c++23';
    this.activeLang = 'cpp';
    this.nextId = 1;
    this.pending = new Map();
    this.docText = null;
    this.sentTexts = new Map();
    /** What clangd said last, and about which version of the text. */
    this.published = { version: 0, text: null, diagnostics: [] };
    this.lintWaiters = new Set();
    this.completionId = null;
    this.buffer = Buffer.alloc(0);
    this.readyPromise = null;
    this.queue = Promise.resolve();
    this.foundPath = null;
    this.headerFlags = null;
    this.version = null;
  }

  /** Looked for when it is needed, and again until it is there, so that it can be installed while the runner runs. */
  get clangdPath() {
    this.foundPath ||= findClangd();
    return this.foundPath;
  }

  isAvailable() {
    return Boolean(this.clangdPath);
  }

  writeCompileFlags(cppStd = 'c++23', language = 'cpp') {
    if (!this.dir) return;
    const headersDir = HEADERS_DIR;
    fs.mkdirSync(headersDir, { recursive: true });
    this.version ??= versionOf(this.clangdPath);
    const lines = language === 'c'
      ? ['-std=c17', '-x', 'c', '-Wall', '-Wextra', '-Wno-unknown-pragmas', '-Wno-sign-compare', '-DLOCAL', '-I', headersDir]
      : [...flagsForVersion(cppStd || 'c++23', this.version), '-x', 'c++', '-Wall', '-Wextra', '-Wno-unknown-pragmas', '-Wno-sign-compare', '-Wno-vla-cxx-extension', '-DLOCAL', '-I', headersDir];
    this.headerFlags ??= findHeaderFlags();
    // Without C++ only the kind of system and its C headers matter, which on Windows are GCC's too.
    lines.push(...(language === 'c' ? withoutCpp(this.headerFlags) : this.headerFlags));
    fs.writeFileSync(path.join(this.dir, 'compile_flags.txt'), lines.join('\n') + '\n', 'utf8');
  }

  ensureStarted(cppStd = 'c++23', language = 'cpp') {
    if (!this.clangdPath) return Promise.resolve(false);
    if (this.proc && (this.activeStd !== cppStd || this.activeLang !== language)) {
      this.shutdown();
    }
    // macOS empties temporary folders after about three days. Without its flags clangd finds no header at all.
    if (this.proc && !fs.existsSync(path.join(this.dir, 'compile_flags.txt'))) {
      this.shutdown();
    }
    if (this.proc && this.readyPromise) return this.readyPromise;

    this.activeStd = cppStd || 'c++23';
    this.activeLang = language === 'c' ? 'c' : 'cpp';
    this.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfse-clangd-'));
    const filePath = path.join(this.dir, this.activeLang === 'c' ? 'main.c' : 'main.cpp');
    fs.writeFileSync(filePath, '', 'utf8');
    this.fileUri = pathToFileURL(filePath).href;
    this.docOpened = false;
    this.answered = false;
    this.docVersion = 0;
    this.docText = null;
    this.sentTexts = new Map();
    this.published = { version: 0, text: null, diagnostics: [] };
    this.buffer = Buffer.alloc(0);
    this.writeCompileFlags(this.activeStd, this.activeLang);

    let proc;
    try {
      proc = spawn(this.clangdPath, [
        '--header-insertion=never',
        '--limit-results=30',
        // The first suggestions wait until the headers are read. Otherwise there would be none.
        '--completion-parse=always',
        '--log=error',
      ], {
        // Not its own folder: Windows does not remove a folder that a program runs in.
        cwd: os.tmpdir(),
        stdio: ['pipe', 'pipe', 'ignore'],
        windowsHide: true,
      });
    } catch {
      // Windows does not let it start, see whyRefused in platform.js. The editor does without it then.
      void removeFolder(this.dir);
      return Promise.resolve(false);
    }
    this.proc = proc;
    proc.stdin.on('error', () => { /* it has ended, which `close` tells */ });

    proc.stdout.on('data', (chunk) => this.handleStdout(chunk));
    proc.on('close', () => {
      if (this.proc === proc) {
        this.releaseLints();
        for (const [, entry] of this.pending) {
          clearTimeout(entry.timer);
          entry.reject(new Error('clangd exited'));
        }
        this.pending.clear();
        this.proc = null;
        this.readyPromise = null;
        this.cleanupDir();
      }
    });
    proc.on('error', () => {
      if (this.proc === proc) this.shutdown();
    });

    this.readyPromise = this.request('initialize', {
      processId: process.pid,
      rootUri: pathToFileURL(this.dir).href,
      capabilities: {
        textDocument: {
          completion: {
            completionItem: {
              snippetSupport: false,
            },
          },
          publishDiagnostics: {
            tagSupport: {
              valueSet: [1, 2],
            },
          },
        },
      },
    }, FIRST_ANSWER_MS).then(() => {
      this.notify('initialized', {});
      return true;
    }).catch(() => {
      this.shutdown();
      return false;
    });

    return this.readyPromise;
  }

  handleStdout(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (true) {
      const hdrEnd = this.buffer.indexOf('\r\n\r\n');
      if (hdrEnd === -1) break;
      const header = this.buffer.subarray(0, hdrEnd).toString('utf8');
      const m = header.match(/Content-Length:\s*(\d+)/i);
      if (!m) break;
      const len = Number(m[1]);
      if (this.buffer.length < hdrEnd + 4 + len) break;
      const body = this.buffer.subarray(hdrEnd + 4, hdrEnd + 4 + len).toString('utf8');
      this.buffer = this.buffer.subarray(hdrEnd + 4 + len);
      try {
        const msg = JSON.parse(body);
        if (msg.method === 'textDocument/publishDiagnostics' && msg.params) {
          if (uriTail(msg.params.uri) === uriTail(this.fileUri)) {
            const compactMessage = (raw) => {
              let text = String(raw || '').replace(/\r/g, '');
              // Keep only the primary diagnostic line — drop huge "note: candidate..." dumps
              const lines = text.split('\n');
              const primary = lines.find((l) => l.trim() && !/^\s*(?:\/|note:|in file included|\d+\s*\|)/i.test(l)) || lines[0] || '';
              text = primary.trim();
              text = text.replace(/std::__cxx11::basic_string<char[^>]*>/g, 'string');
              text = text.replace(/std::basic_string<char[^>]*>/g, 'string');
              text = text.replace(/std::__[a-z0-9_]+::/g, 'std::');
              text = text.replace(/basic_ostream<[^>]+>/g, 'ostream');
              text = text.replace(/basic_istream<[^>]+>/g, 'istream');
              if (text.length > 160) text = text.slice(0, 157) + '…';
              return text;
            };
            const mapped = (msg.params.diagnostics || []).slice(0, 40).map((d) => {
              const codeStr = d.code !== undefined && d.code !== null ? String(d.code) : '';
              const message = compactMessage(d.message);
              const isUnused = (Array.isArray(d.tags) && d.tags.includes(1)) ||
                /unused/i.test(codeStr) ||
                /\bunused\b/i.test(message);
              const severity = d.severity === 1
                ? 'error'
                : isUnused
                  ? 'unused'
                  : d.severity === 2
                    ? 'warning'
                    : 'info';
              return {
                line: (d.range?.start?.line ?? 0) + 1,
                col: (d.range?.start?.character ?? 0) + 1,
                endLine: (d.range?.end?.line ?? d.range?.start?.line ?? 0) + 1,
                endCol: (d.range?.end?.character ?? (d.range?.start?.character ?? 0) + 1) + 1,
                severity,
                code: codeStr,
                message,
              };
            });
            this.answered = true;
            const version = msg.params.version ?? this.docVersion;
            this.published = { version, text: this.sentTexts.get(version), diagnostics: mapped };
            for (const old of this.sentTexts.keys()) if (old <= version) this.sentTexts.delete(old);
            this.answerLints();
          }
          continue;
        }
        if (msg.id !== undefined && this.pending.has(msg.id)) {
          const entry = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          clearTimeout(entry.timer);
          if (msg.error) entry.reject(new Error(msg.error.message || 'LSP error'));
          else entry.resolve(msg.result);
        }
      } catch {
        // ignore malformed LSP frame
      }
    }
  }

  sendRaw(obj) {
    if (!this.proc || this.proc.killed || !this.proc.stdin.writable) return;
    const payload = Buffer.from(JSON.stringify(obj), 'utf8');
    this.proc.stdin.write(`Content-Length: ${payload.length}\r\n\r\n`);
    this.proc.stdin.write(payload);
  }

  notify(method, params) {
    this.sendRaw({ jsonrpc: '2.0', method, params });
  }

  request(method, params, timeoutMs = 2500) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`clangd timeout on ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.sendRaw({ jsonrpc: '2.0', id, method, params });
    });
  }

  complete({ code, line, character, language = 'cpp', cppStd = 'c++23' }) {
    if (language !== 'cpp' && language !== 'c') {
      return Promise.resolve({ ok: true, available: false, items: [] });
    }
    if (!this.clangdPath) {
      return Promise.resolve({ ok: true, available: false, items: [] });
    }

    const job = (async () => {
      if (!(await this.show(code, cppStd, language))) return { ok: false, available: false, items: [] };
      // Only the answer for the last letter typed is of use.
      if (this.completionId !== null) this.notify('$/cancelRequest', { id: this.completionId });
      const answer = this.request('textDocument/completion', {
        textDocument: { uri: this.fileUri },
        position: {
          line: Math.max(0, Number(line) || 0),
          character: Math.max(0, Number(character) || 0),
        },
      }, this.answered ? 2800 : FIRST_ANSWER_MS);
      const id = this.nextId - 1;
      this.completionId = id;
      const result = await answer.finally(() => { if (this.completionId === id) this.completionId = null; });
      this.answered = true;

      const rawItems = Array.isArray(result) ? result : (result?.items || []);
      const seen = new Set();
      const items = [];
      for (const raw of rawItems) {
        const norm = normalizeClangdItem(raw);
        if (!norm) continue;
        // Deduplicate overloads strictly by clean symbol name
        if (seen.has(norm.matchText)) continue;
        seen.add(norm.matchText);
        items.push(norm);
        if (items.length >= 10) break;
      }

      return { ok: true, available: true, items };
    })();
    return job.catch((err) => ({ ok: false, available: true, items: [], error: err?.message || String(err) }));
  }

  lint({ code, language = 'cpp', cppStd = 'c++23' }) {
    if (language !== 'cpp' && language !== 'c') {
      return Promise.resolve({ ok: true, available: false, diagnostics: [] });
    }
    if (!this.clangdPath) {
      return Promise.resolve({ ok: true, available: false, diagnostics: [] });
    }

    const job = (async () => {
      const version = await this.show(code, cppStd, language);
      if (!version) return { ok: false, available: false, diagnostics: [] };
      return new Promise((resolve) => {
        const waiter = { version, text: String(code ?? ''), resolve, timer: setTimeout(() => this.releaseLints([waiter]), LINT_MS) };
        this.lintWaiters.add(waiter);
        this.answerLints(); // it may have been said already, when a completion brought the same text
      });
    })();
    return job.catch((err) => ({ ok: false, available: true, diagnostics: [], error: err?.message || String(err) }));
  }

  /** Starts clangd if needed and gives it the text. Resolves to the version the text has there, or 0 when clangd does not start. */
  show(code, cppStd, language) {
    const run = async () => {
      if (!(await this.ensureStarted(cppStd, language)) || !this.fileUri) return 0;
      const text = String(code ?? '');
      // clangd says nothing about a text it has already, so the same one is not sent again.
      if (text === this.docText) return this.docVersion;
      this.docText = text;
      this.docVersion += 1;
      this.sentTexts.set(this.docVersion, text);
      const document = { uri: this.fileUri, version: this.docVersion };
      if (this.docOpened) this.notify('textDocument/didChange', { textDocument: document, contentChanges: [{ text }] });
      else this.notify('textDocument/didOpen', { textDocument: { ...document, languageId: this.activeLang, text } });
      this.docOpened = true;
      return this.docVersion;
    };
    // One after the other, so that the versions stay in order
    const job = this.queue.then(run, run);
    this.queue = job.catch(() => {});
    return job;
  }

  /**
   * Hands out what clangd said last to everyone who asked about that text. The text counts and not its version: clangd says
   * nothing new when the user goes back to what it checked last, such as with undo.
   */
  answerLints() {
    const { version, text, diagnostics } = this.published;
    for (const waiter of this.lintWaiters) {
      if (waiter.text === text) {
        clearTimeout(waiter.timer);
        this.lintWaiters.delete(waiter);
        waiter.resolve({ ok: true, available: true, diagnostics });
      } else if (waiter.version <= version) this.releaseLints([waiter]);
    }
  }

  /** No answer for these. Never the one for another text: the page would go on showing mistakes that are corrected. */
  releaseLints(waiters = [...this.lintWaiters]) {
    for (const waiter of waiters) {
      clearTimeout(waiter.timer);
      this.lintWaiters.delete(waiter);
      waiter.resolve({ ok: false, available: true, outdated: true, diagnostics: [] });
    }
  }

  cleanupDir() {
    if (!this.dir) return;
    const d = this.dir;
    this.dir = null;
    try { fs.rmSync(d, { recursive: true, force: true, maxRetries: IS_WINDOWS ? 3 : 0 }); } catch { /* ignore */ }
  }

  shutdown() {
    const proc = this.proc;
    this.proc = null;
    this.readyPromise = null;
    this.docOpened = false;
    this.releaseLints();
    for (const [, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(new Error('clangd stopped'));
    }
    this.pending.clear();
    if (proc) {
      // At the end of its input clangd leaves by itself, on every system, and takes its large temporary files away. A signal
      // does not do: Windows has none, and elsewhere it may reach a thread that takes no notice, and clangd stays for good.
      proc.stdin.end();
      const timer = setTimeout(() => proc.kill('SIGKILL'), 2000);
      timer.unref();
      proc.once('close', () => clearTimeout(timer));
    }
    this.cleanupDir();
  }
}

export const clangdService = new ClangdService();
