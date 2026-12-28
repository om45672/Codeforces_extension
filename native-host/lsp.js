import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HEADERS_DIR } from './runner.js';

const CLANGD_CANDIDATES = [
  '/opt/homebrew/opt/llvm/bin/clangd',
  '/usr/local/opt/llvm/bin/clangd',
  '/usr/bin/clangd',
];

function findClangd() {
  for (const p of CLANGD_CANDIDATES) {
    if (fs.existsSync(p)) return p;
  }
  return null;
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
    this.docVersion = 0;
    this.activeStd = 'c++23';
    this.activeLang = 'cpp';
    this.nextId = 1;
    this.pending = new Map();
    this.diagWaiter = null;
    this.lastDiagnostics = [];
    this.buffer = Buffer.alloc(0);
    this.readyPromise = null;
    this.queue = Promise.resolve();
    this.clangdPath = findClangd();
    this.gccIncludes = findGccCppIncludeDirs();
  }

  isAvailable() {
    return Boolean(this.clangdPath);
  }

  writeCompileFlags(cppStd = 'c++23', language = 'cpp') {
    if (!this.dir) return;
    const headersDir = HEADERS_DIR;
    fs.mkdirSync(headersDir, { recursive: true });
    const lines = language === 'c'
      ? ['-std=c17', '-x', 'c', '-Wall', '-Wextra', '-Wno-unknown-pragmas', '-Wno-sign-compare', '-DLOCAL', '-I', headersDir]
      : ['-std=' + (cppStd || 'c++23'), '-x', 'c++', '-Wall', '-Wextra', '-Wno-unknown-pragmas', '-Wno-sign-compare', '-Wno-vla-cxx-extension', '-DLOCAL', '-I', headersDir];
    if (language !== 'c' && this.gccIncludes.length > 0) {
      lines.push('-nostdinc++');
      for (const inc of this.gccIncludes) {
        lines.push('-isystem', inc);
      }
    }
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
    this.fileUri = `file://${filePath}`;
    this.docOpened = false;
    this.docVersion = 0;
    this.buffer = Buffer.alloc(0);
    this.writeCompileFlags(this.activeStd, this.activeLang);

    const proc = spawn(this.clangdPath, [
      '--header-insertion=never',
      '--limit-results=30',
      '--log=error',
      '--sync',
    ], {
      cwd: this.dir,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.proc = proc;

    proc.stdout.on('data', (chunk) => this.handleStdout(chunk));
    proc.on('close', () => {
      if (this.proc === proc) {
        if (this.diagWaiter) {
      clearTimeout(this.diagWaiter.timer);
      this.diagWaiter.resolve([]);
      this.diagWaiter = null;
    }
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
      rootUri: `file://${this.dir}`,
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
    }, 4000).then(() => {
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
          if (msg.params.uri === this.fileUri) {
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
            this.lastDiagnostics = mapped;
            if (this.diagWaiter) {
              const w = this.diagWaiter;
              this.diagWaiter = null;
              clearTimeout(w.timer);
              w.resolve(mapped);
            }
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

    const run = async () => {
      const ready = await this.ensureStarted(cppStd, language);
      if (!ready || !this.fileUri) {
        return { ok: false, available: false, items: [] };
      }

      const text = String(code ?? '');
      this.docVersion++;
      if (!this.docOpened) {
        this.docOpened = true;
        this.notify('textDocument/didOpen', {
          textDocument: {
            uri: this.fileUri,
            languageId: language === 'c' ? 'c' : 'cpp',
            version: this.docVersion,
            text,
          },
        });
      } else {
        this.notify('textDocument/didChange', {
          textDocument: {
            uri: this.fileUri,
            version: this.docVersion,
          },
          contentChanges: [{ text }],
        });
      }

      const result = await this.request('textDocument/completion', {
        textDocument: { uri: this.fileUri },
        position: {
          line: Math.max(0, Number(line) || 0),
          character: Math.max(0, Number(character) || 0),
        },
      }, 2800);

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
    };

    // Serialize LSP calls so document versions stay ordered
    const job = this.queue.then(run, run);
    this.queue = job.catch(() => {});
    return job.catch((err) => ({ ok: false, available: true, items: [], error: err?.message || String(err) }));
  }

  lint({ code, language = 'cpp', cppStd = 'c++23' }) {
    if (language !== 'cpp' && language !== 'c') {
      return Promise.resolve({ ok: true, available: false, diagnostics: [] });
    }
    if (!this.clangdPath) {
      return Promise.resolve({ ok: true, available: false, diagnostics: [] });
    }

    const run = async () => {
      const ready = await this.ensureStarted(cppStd, language);
      if (!ready || !this.fileUri) {
        return { ok: false, available: false, diagnostics: [] };
      }

      const text = String(code ?? '');
      if (this.diagWaiter) {
        clearTimeout(this.diagWaiter.timer);
        this.diagWaiter.resolve(this.lastDiagnostics);
        this.diagWaiter = null;
      }

      const diagPromise = new Promise((resolve) => {
        const timer = setTimeout(() => {
          if (this.diagWaiter?.resolve === resolve) this.diagWaiter = null;
          resolve(this.lastDiagnostics);
        }, 3200);
        this.diagWaiter = { resolve, timer };
      });

      this.docVersion++;
      if (!this.docOpened) {
        this.docOpened = true;
        this.notify('textDocument/didOpen', {
          textDocument: {
            uri: this.fileUri,
            languageId: language === 'c' ? 'c' : 'cpp',
            version: this.docVersion,
            text,
          },
        });
      } else {
        this.notify('textDocument/didChange', {
          textDocument: {
            uri: this.fileUri,
            version: this.docVersion,
          },
          contentChanges: [{ text }],
        });
      }

      const diagnostics = await diagPromise;
      return { ok: true, available: true, diagnostics };
    };

    const job = this.queue.then(run, run);
    this.queue = job.catch(() => {});
    return job.catch((err) => ({ ok: false, available: true, diagnostics: [], error: err?.message || String(err) }));
  }

  cleanupDir() {
    if (!this.dir) return;
    const d = this.dir;
    this.dir = null;
    try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* ignore */ }
  }

  shutdown() {
    const proc = this.proc;
    this.proc = null;
    this.readyPromise = null;
    this.docOpened = false;
    if (this.diagWaiter) {
      clearTimeout(this.diagWaiter.timer);
      this.diagWaiter.resolve([]);
      this.diagWaiter = null;
    }
    for (const [, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(new Error('clangd stopped'));
    }
    this.pending.clear();
    if (proc) {
      try { proc.kill('SIGTERM'); } catch { /* ignore */ }
    }
    this.cleanupDir();
  }
}

export const clangdService = new ClangdService();
