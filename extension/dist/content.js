(() => {
"use strict";

// --- extension/src/cf/parser.js ---
const __mod_0 = (() => {
const PROBLEM_PATTERNS = [
  {
    kind: 'problemset',
    regex: /^\/problemset\/problem\/(\d+)\/([A-Za-z0-9]+)\/?$/,
    parse: (m, origin) => ({
      kind: 'problemset',
      contestId: m[1],
      index: m[2].toUpperCase(),
      key: `contest:${m[1]}:${m[2].toUpperCase()}`,
      submitUrl: `${origin}/problemset/submit`,
      mySubmissionsUrl: `${origin}/problemset/status?my=on`,
      statusUrl: `${origin}/contest/${m[1]}/my`,
      submissionBaseUrl: `${origin}/contest/${m[1]}/submission`,
    }),
  },
  {
    kind: 'contest',
    regex: /^\/contest\/(\d+)\/problem\/([A-Za-z0-9]+)\/?$/,
    parse: (m, origin) => ({
      kind: 'contest',
      contestId: m[1],
      index: m[2].toUpperCase(),
      key: `contest:${m[1]}:${m[2].toUpperCase()}`,
      submitUrl: `${origin}/contest/${m[1]}/submit`,
      mySubmissionsUrl: `${origin}/contest/${m[1]}/my`,
      statusUrl: `${origin}/contest/${m[1]}/my`,
      submissionBaseUrl: `${origin}/contest/${m[1]}/submission`,
    }),
  },
  {
    kind: 'gym',
    regex: /^\/gym\/(\d+)\/problem\/([A-Za-z0-9]+)\/?$/,
    parse: (m, origin) => ({
      kind: 'gym',
      contestId: m[1],
      index: m[2].toUpperCase(),
      key: `gym:${m[1]}:${m[2].toUpperCase()}`,
      submitUrl: `${origin}/gym/${m[1]}/submit`,
      mySubmissionsUrl: `${origin}/gym/${m[1]}/my`,
      statusUrl: `${origin}/gym/${m[1]}/my`,
      submissionBaseUrl: `${origin}/gym/${m[1]}/submission`,
    }),
  },
  {
    kind: 'group',
    regex: /^\/group\/([^/]+)\/contest\/(\d+)\/problem\/([A-Za-z0-9]+)\/?$/,
    parse: (m, origin) => ({
      kind: 'group',
      groupId: m[1],
      contestId: m[2],
      index: m[3].toUpperCase(),
      key: `group:${m[1]}:${m[2]}:${m[3].toUpperCase()}`,
      submitUrl: `${origin}/group/${m[1]}/contest/${m[2]}/submit`,
      mySubmissionsUrl: `${origin}/group/${m[1]}/contest/${m[2]}/my`,
      statusUrl: `${origin}/group/${m[1]}/contest/${m[2]}/my`,
      submissionBaseUrl: `${origin}/group/${m[1]}/contest/${m[2]}/submission`,
    }),
  },
  {
    kind: 'edu',
    regex: /^\/edu\/course\/(\d+)\/lesson\/(\d+)\/(\d+)\/practice\/contest\/(\d+)\/problem\/([A-Za-z0-9]+)\/?$/,
    parse: (m, origin) => ({
      kind: 'edu',
      courseId: m[1],
      lessonId: m[2],
      sectionId: m[3],
      contestId: m[4],
      index: m[5].toUpperCase(),
      key: `edu:${m[4]}:${m[5].toUpperCase()}`,
      submitUrl: `${origin}/edu/course/${m[1]}/lesson/${m[2]}/${m[3]}/practice/contest/${m[4]}/submit`,
      mySubmissionsUrl: `${origin}/edu/course/${m[1]}/lesson/${m[2]}/${m[3]}/practice/contest/${m[4]}/my`,
      statusUrl: `${origin}/edu/course/${m[1]}/lesson/${m[2]}/${m[3]}/practice/contest/${m[4]}/my`,
      submissionBaseUrl: `${origin}/edu/course/${m[1]}/lesson/${m[2]}/${m[3]}/practice/contest/${m[4]}/submission`,
    }),
  },
];

function matchProblemUrl(urlString) {
  let u;
  try {
    u = new URL(urlString);
  } catch {
    return null;
  }
  if (!/^([a-z0-9-]+\.)?codeforces\.com$/i.test(u.hostname)) return null;
  for (const p of PROBLEM_PATTERNS) {
    const m = u.pathname.match(p.regex);
    if (m) {
      return {
        ...p.parse(m, u.origin),
        origin: u.origin,
        problemUrl: `${u.origin}${u.pathname}`,
      };
    }
  }
  return null;
}

function extractPreText(preEl) {
  if (!preEl) return '';

  // Newer Codeforces multi-line sample format: <div class="test-example-line ...">
  const lineDivs = preEl.querySelectorAll('.test-example-line');
  if (lineDivs && lineDivs.length > 0) {
    const lines = [];
    for (const div of lineDivs) {
      lines.push((div.textContent || '').replace(/\u00a0/g, ' ').replace(/\r/g, ''));
    }
    const text = lines.join('\n');
    return text.endsWith('\n') ? text : text + '\n';
  }

  // Fallback: clone and convert <br> tags into literal newlines
  const clone = preEl.cloneNode(true);
  clone.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  clone.querySelectorAll('div, p').forEach((block) => {
    block.appendChild(clone.ownerDocument.createTextNode('\n'));
  });
  let text = (clone.textContent || '').replace(/\u00a0/g, ' ').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  // Strip single leading newline sometimes introduced by formatting inside <pre>
  text = text.replace(/^\n/, '');
  text = text.replace(/\n{2,}$/, '\n');
  if (text && !text.endsWith('\n')) text += '\n';
  return text;
}

function parseTimeLimitMs(text) {
  if (!text) return 2000;
  const s = String(text).toLowerCase();
  const msMatch = s.match(/(\d+(?:\.\d+)?)\s*(?:milliseconds?|ms)\b/);
  if (msMatch) return Math.round(Number(msMatch[1]));
  const secMatch = s.match(/(\d+(?:\.\d+)?)\s*(?:seconds?|secs?|s)\b/);
  if (secMatch) return Math.round(Number(secMatch[1]) * 1000);
  return 2000;
}

function parseMemoryLimitMb(text) {
  if (!text) return 256;
  const s = String(text).toLowerCase();
  const gbMatch = s.match(/(\d+(?:\.\d+)?)\s*(?:gigabytes?|gb)\b/);
  if (gbMatch) return Math.round(Number(gbMatch[1]) * 1024);
  const mbMatch = s.match(/(\d+(?:\.\d+)?)\s*(?:megabytes?|mb)\b/);
  if (mbMatch) return Math.round(Number(mbMatch[1]));
  const kbMatch = s.match(/(\d+(?:\.\d+)?)\s*(?:kilobytes?|kb)\b/);
  if (kbMatch) return Math.max(1, Math.round(Number(kbMatch[1]) / 1024));
  return 256;
}

function getHeaderLimitText(headerEl, selector) {
  const el = headerEl?.querySelector(selector);
  if (!el) return '';
  const clone = el.cloneNode(true);
  clone.querySelectorAll('.property-title').forEach((t) => t.remove());
  return (clone.textContent || '').trim();
}

function extractSamples(doc = document) {
  const samples = [];
  const sampleBlocks = doc.querySelectorAll('.sample-tests .sample-test');
  let sampleIdx = 1;

  for (const block of sampleBlocks) {
    const inputs = block.querySelectorAll('.input pre');
    const outputs = block.querySelectorAll('.output pre');
    const count = Math.max(inputs.length, outputs.length);
    for (let i = 0; i < count; i++) {
      samples.push({
        id: `sample-${sampleIdx}`,
        name: `Sample ${sampleIdx}`,
        input: extractPreText(inputs[i]),
        expected: extractPreText(outputs[i]),
        isSample: true,
      });
      sampleIdx++;
    }
  }
  return samples;
}

function extractHandle(doc = document) {
  // Check top header user link (not random profile links inside blog/statement)
  const headerLinks = doc.querySelectorAll('#header .lang-chooser a[href^="/profile/"]');
  for (const a of headerLinks) {
    const href = a.getAttribute('href') || '';
    const m = href.match(/^\/profile\/([^/?#]+)/);
    if (m) return decodeURIComponent(m[1]);
  }
  return null;
}

function extractSidebarCompilers(doc = document) {
  const select = doc.querySelector('#sidebar select[name="programTypeId"]');
  if (!select) return [];
  return Array.from(select.options)
    .map((opt) => ({
      value: String(opt.value),
      label: (opt.textContent || '').trim(),
    }))
    .filter((o) => o.value && o.label);
}

function parseProblemPage(doc = document, urlString = location.href) {
  const urlInfo = matchProblemUrl(urlString);
  if (!urlInfo) return null;

  const statementEl = doc.querySelector('.problem-statement');
  if (!statementEl) return null;

  const headerEl = statementEl.querySelector('.header');
  const title = (headerEl?.querySelector('.title')?.textContent || '').trim() || `${urlInfo.contestId}${urlInfo.index}`;
  const timeText = getHeaderLimitText(headerEl, '.time-limit');
  const memText = getHeaderLimitText(headerEl, '.memory-limit');
  const timeLimitMs = parseTimeLimitMs(timeText);
  const memoryLimitMb = parseMemoryLimitMb(memText);
  const samples = extractSamples(doc);
  const handle = extractHandle(doc);
  const sidebarCompilers = extractSidebarCompilers(doc);

  return {
    ...urlInfo,
    title,
    timeLimitText: timeText || `${timeLimitMs / 1000} seconds`,
    memoryLimitText: memText || `${memoryLimitMb} megabytes`,
    timeLimitMs,
    memoryLimitMb,
    samples,
    handle,
    sidebarCompilers,
  };
}
return { matchProblemUrl, extractPreText, parseTimeLimitMs, parseMemoryLimitMb, extractSamples, extractHandle, extractSidebarCompilers, parseProblemPage };
})();

// --- extension/src/state/defaults.js ---
const __mod_1 = (() => {
const LANGUAGES = {
  cpp: {
    id: 'cpp',
    label: 'C++',
    ext: '.cpp',
    commentPrefix: '//',
    cfMatchPatterns: [
      /gnu\s+g\+\+23/i,
      /gnu\s+g\+\+20/i,
      /gnu\s+g\+\+17/i,
      /gnu\s+g\+\+/i,
      /clang\+\+/i,
      /g\+\+/i,
    ],
  },
  c: {
    id: 'c',
    label: 'C',
    ext: '.c',
    commentPrefix: '//',
    cfMatchPatterns: [
      /gnu\s+gcc\s+c11/i,
      /gnu\s+gcc/i,
      /\bgcc\b.*\bc\b/i,
    ],
  },
  python: {
    id: 'python',
    label: 'Python 3',
    ext: '.py',
    commentPrefix: '#',
    cfMatchPatterns: [
      /pypy\s*3/i,
      /python\s*3/i,
    ],
  },
  java: {
    id: 'java',
    label: 'Java',
    ext: '.java',
    commentPrefix: '//',
    cfMatchPatterns: [
      /java\s*21/i,
      /java\s*17/i,
      /java\s*11/i,
      /\bjava\b/i,
    ],
  },
};

const LANGUAGE_ORDER = ['cpp', 'c', 'python', 'java'];

const DEFAULT_TEMPLATES = [
  {
    id: 'tpl-cpp-default',
    name: 'C++23 Fast IO',
    language: 'cpp',
    isDefault: true,
    code: `#include <bits/stdc++.h>
using namespace std;

using ll = long long;

void solve() {
    {{CURSOR}}
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    int t = 1;
    cin >> t;
    while (t--) {
        solve();
    }
    return 0;
}
`,
    updatedAt: 1700000000000,
  },
  {
    id: 'tpl-cpp-single',
    name: 'C++23 Single Case',
    language: 'cpp',
    isDefault: false,
    code: `#include <bits/stdc++.h>
using namespace std;

using ll = long long;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    {{CURSOR}}
    return 0;
}
`,
    updatedAt: 1700000000000,
  },
  {
    id: 'tpl-cpp-header',
    name: 'C++23 Problem Header',
    language: 'cpp',
    isDefault: false,
    code: `// Problem: {{PROBLEM_NAME}} ({{CONTEST_ID}}{{INDEX}})
// URL: {{URL}}
// Limits: {{TIME_LIMIT}} / {{MEMORY_LIMIT}}
// Date: {{DATE}}

#include <bits/stdc++.h>
using namespace std;

using ll = long long;
using ld = long double;
using pii = pair<int, int>;
using pll = pair<ll, ll>;

#ifdef LOCAL
#define dbg(x) cerr << "[dbg] " << #x << " = " << (x) << '\\n'
#else
#define dbg(x) ((void)0)
#endif

void solve() {
    {{CURSOR}}
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    int t = 1;
    cin >> t;
    while (t--) solve();
    return 0;
}
`,
    updatedAt: 1700000000000,
  },
  {
    id: 'tpl-c-default',
    name: 'C17 Fast Starter',
    language: 'c',
    isDefault: true,
    code: `#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(void) {
    {{CURSOR}}
    return 0;
}
`,
    updatedAt: 1700000000000,
  },
  {
    id: 'tpl-python-default',
    name: 'Python 3 Fast IO',
    language: 'python',
    isDefault: true,
    code: `import sys

def solve() -> None:
    data = sys.stdin.buffer.read().split()
    if not data:
        return
    it = iter(data)
    {{CURSOR}}

if __name__ == "__main__":
    solve()
`,
    updatedAt: 1700000000000,
  },
  {
    id: 'tpl-java-default',
    name: 'Java Fast IO',
    language: 'java',
    isDefault: true,
    code: `import java.io.*;
import java.util.*;

public class Main {
    public static void main(String[] args) throws Exception {
        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
        StringBuilder sb = new StringBuilder();
        {{CURSOR}}
        System.out.print(sb.toString());
    }
}
`,
    updatedAt: 1700000000000,
  },
];

const DEFAULT_SETTINGS = {
  autoOpen: true,
  hideSidebar: true,
  restylePage: true,
  panelWidthPct: 60,
  bottomHeightPx: 270,
  testsPosition: 'side',
  sidePaneWidthPx: 268,
  theme: 'dark',
  fontSize: 14,
  fontFamily: 'auto',
  fontLigatures: true,
  tabSize: 4,
  wordWrap: false,
  autoSuggest: true,
  clangdEnabled: false,
  liveDiagnostics: true,
  language: 'cpp',
  cppCompiler: '',
  cppStd: 'c++23',
  cCompiler: '',
  cStd: 'c17',
  pythonBin: '',
  compileFlags: '',
  defineLocal: true,
  compareMode: 'tokens',
  floatEps: 1e-6,
  programTypeByLang: {},
  submitMode: 'background',
  openSubmissionOnFail: false,
  autoSaveToDisk: false,
  solutionsDir: '~/.cf-side-editor/solutions',
  syncTemplatesToDisk: true,
};

function expandTemplatePlaceholders(code, problem) {
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10);
  const replacements = {
    '{{PROBLEM_NAME}}': problem?.title || 'Problem',
    '{{CONTEST_ID}}': problem?.contestId || '',
    '{{INDEX}}': problem?.index || '',
    '{{URL}}': problem?.problemUrl || (typeof location !== 'undefined' ? location.href : ''),
    '{{DATE}}': dateStr,
    '{{TIME_LIMIT}}': problem?.timeLimitMs ? `${problem.timeLimitMs} ms` : '',
    '{{MEMORY_LIMIT}}': problem?.memoryLimitMb ? `${problem.memoryLimitMb} MB` : '',
  };

  let out = String(code ?? '');
  for (const [token, val] of Object.entries(replacements)) {
    out = out.split(token).join(val);
  }

  const cursorToken = '{{CURSOR}}';
  const cursorIdx = out.indexOf(cursorToken);
  if (cursorIdx !== -1) {
    out = out.slice(0, cursorIdx) + out.slice(cursorIdx + cursorToken.length);
    return { code: out, cursorOffset: cursorIdx };
  }
  return { code: out, cursorOffset: null };
}

function pickBestCfProgramType(options, language, savedId) {
  if (!Array.isArray(options) || options.length === 0) return '';
  if (savedId && options.some((o) => String(o.value) === String(savedId))) {
    return String(savedId);
  }
  const lang = LANGUAGES[language];
  if (!lang) return String(options[0].value);
  for (const pattern of lang.cfMatchPatterns) {
    const match = options.find((o) => pattern.test(o.label));
    if (match) return String(match.value);
  }
  return '';
}
return { expandTemplatePlaceholders, pickBestCfProgramType, LANGUAGES, LANGUAGE_ORDER, DEFAULT_TEMPLATES, DEFAULT_SETTINGS };
})();

// --- extension/src/state/storage.js ---
const __mod_2 = (() => {
const { DEFAULT_SETTINGS, DEFAULT_TEMPLATES } = __mod_1;
const KEY_SETTINGS = 'cfse:settings';
const KEY_TEMPLATES = 'cfse:templates';
const KEY_SNIPPETS = 'cfse:snippetPacks';
const KEY_CF_COMPILERS = 'cfse:cfCompilers';
const draftKey = (problemKey, language) => `cfse:draft:${problemKey}:${language}`;
const testsKey = (problemKey) => `cfse:tests:${problemKey}`;
const metaKey = (problemKey) => `cfse:meta:${problemKey}`;

function getLocal(keys) {
  return new Promise((resolve) => {
    chrome.storage.local.get(keys, (res) => resolve(res || {}));
  });
}

function setLocal(obj) {
  return new Promise((resolve) => {
    chrome.storage.local.set(obj, () => resolve());
  });
}

async function loadSettings() {
  const res = await getLocal([KEY_SETTINGS]);
  return { ...DEFAULT_SETTINGS, ...(res[KEY_SETTINGS] || {}) };
}

async function saveSettings(partial) {
  const current = await loadSettings();
  const next = { ...current, ...partial };
  await setLocal({ [KEY_SETTINGS]: next });
  return next;
}

async function loadTemplates() {
  const res = await getLocal([KEY_TEMPLATES]);
  const stored = res[KEY_TEMPLATES];
  if (Array.isArray(stored) && stored.length > 0) return stored;
  // Seed defaults on first run
  await setLocal({ [KEY_TEMPLATES]: DEFAULT_TEMPLATES });
  return DEFAULT_TEMPLATES.map((t) => ({ ...t }));
}

async function saveTemplates(templates) {
  await setLocal({ [KEY_TEMPLATES]: templates });
  return templates;
}

async function loadSnippetPacks() {
  const res = await getLocal([KEY_SNIPPETS]);
  return Array.isArray(res[KEY_SNIPPETS]) ? res[KEY_SNIPPETS] : [];
}

async function saveSnippetPacks(packs) {
  await setLocal({ [KEY_SNIPPETS]: packs });
  return packs;
}

async function loadDraft(problemKey, language) {
  const key = draftKey(problemKey, language);
  const res = await getLocal([key]);
  const val = res[key];
  return typeof val === 'string' ? val : null;
}

async function saveDraft(problemKey, language, code) {
  await setLocal({ [draftKey(problemKey, language)]: code });
}

async function loadCustomTests(problemKey) {
  const key = testsKey(problemKey);
  const res = await getLocal([key]);
  return Array.isArray(res[key]) ? res[key] : null;
}

async function saveCustomTests(problemKey, tests) {
  await setLocal({ [testsKey(problemKey)]: tests });
}

async function loadProblemMeta(problemKey) {
  const key = metaKey(problemKey);
  const res = await getLocal([key]);
  return res[key] || {};
}

async function saveProblemMeta(problemKey, meta) {
  const current = await loadProblemMeta(problemKey);
  await setLocal({ [metaKey(problemKey)]: { ...current, ...meta } });
}

async function loadCachedCfCompilers() {
  const res = await getLocal([KEY_CF_COMPILERS]);
  return Array.isArray(res[KEY_CF_COMPILERS]) ? res[KEY_CF_COMPILERS] : [];
}

async function saveCachedCfCompilers(options) {
  if (!Array.isArray(options) || options.length === 0) return;
  await setLocal({ [KEY_CF_COMPILERS]: options });
}

function getDefaultTemplateForLang(templates, language) {
  return (
    templates.find((t) => t.language === language && t.isDefault) ||
    templates.find((t) => t.language === language) ||
    null
  );
}

function slugifyFilename(problem, ext) {
  const rawId = `${problem?.contestId || ''}${problem?.index || ''}`.trim() || 'problem';
  const rawTitle = (problem?.title || '')
    .replace(/^[A-Z0-9]+\.\s*/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return `${rawId}${rawTitle ? '_' + rawTitle : ''}${ext}`;
}
return { loadSettings, saveSettings, loadTemplates, saveTemplates, loadSnippetPacks, saveSnippetPacks, loadDraft, saveDraft, loadCustomTests, saveCustomTests, loadProblemMeta, saveProblemMeta, loadCachedCfCompilers, saveCachedCfCompilers, getDefaultTemplateForLang, slugifyFilename };
})();

// --- extension/src/editor/highlighter.js ---
const __mod_3 = (() => {
const CPP_KEYWORDS = new Set([
  'alignas', 'alignof', 'and', 'and_eq', 'asm', 'auto', 'bitand', 'bitor', 'break',
  'case', 'catch', 'class', 'compl', 'concept', 'const', 'consteval', 'constexpr',
  'constinit', 'const_cast', 'continue', 'co_await', 'co_return', 'co_yield',
  'decltype', 'default', 'delete', 'do', 'dynamic_cast', 'else', 'enum', 'explicit',
  'export', 'extern', 'for', 'friend', 'goto', 'if', 'inline', 'mutable', 'namespace',
  'new', 'noexcept', 'not', 'not_eq', 'operator', 'or', 'or_eq', 'private', 'protected',
  'public', 'register', 'reinterpret_cast', 'requires', 'return', 'sizeof', 'static',
  'static_assert', 'static_cast', 'struct', 'switch', 'template', 'this', 'thread_local',
  'throw', 'try', 'typedef', 'typeid', 'typename', 'union', 'using', 'virtual',
  'volatile', 'while', 'xor', 'xor_eq',
]);

const CPP_TYPES = new Set([
  'bool', 'char', 'char8_t', 'char16_t', 'char32_t', 'double', 'float', 'int', 'long',
  'short', 'signed', 'unsigned', 'void', 'wchar_t', 'size_t', 'ptrdiff_t',
  'int8_t', 'int16_t', 'int32_t', 'int64_t', 'uint8_t', 'uint16_t', 'uint32_t', 'uint64_t',
  '__int128', '__int128_t', 'll', 'ull', 'ld', 'pii', 'pll', 'vi', 'vll',
  'string', 'vector', 'array', 'deque', 'list', 'forward_list', 'set', 'multiset',
  'map', 'multimap', 'unordered_set', 'unordered_map', 'stack', 'queue',
  'priority_queue', 'pair', 'tuple', 'bitset', 'optional', 'variant', 'span',
  'complex', 'function', 'ostream', 'istream', 'stringstream', 'cin', 'cout', 'cerr',
  'endl', 'std',
]);

const CPP_ATOMS = new Set(['true', 'false', 'nullptr', 'NULL', 'INT_MAX', 'INT_MIN', 'LLONG_MAX', 'LLONG_MIN', 'MOD', 'INF']);

const PY_KEYWORDS = new Set([
  'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def', 'del',
  'elif', 'else', 'except', 'finally', 'for', 'from', 'global', 'if', 'import', 'in',
  'is', 'lambda', 'match', 'case', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return',
  'try', 'while', 'with', 'yield',
]);

const PY_TYPES = new Set([
  'int', 'float', 'str', 'bool', 'bytes', 'list', 'dict', 'set', 'tuple', 'frozenset',
  'object', 'range', 'enumerate', 'zip', 'map', 'filter', 'sorted', 'reversed',
  'sum', 'min', 'max', 'abs', 'len', 'print', 'input', 'iter', 'next', 'any', 'all',
  'pow', 'divmod', 'ord', 'chr', 'bin', 'hex', 'round', 'type', 'isinstance',
  'sys', 'math', 'collections', 'itertools', 'functools', 'heapq', 'bisect',
]);

const PY_ATOMS = new Set(['True', 'False', 'None']);

const JAVA_KEYWORDS = new Set([
  'abstract', 'assert', 'break', 'case', 'catch', 'class', 'continue', 'default', 'do',
  'else', 'enum', 'extends', 'final', 'finally', 'for', 'if', 'implements', 'import',
  'instanceof', 'interface', 'native', 'new', 'package', 'private', 'protected', 'public',
  'return', 'static', 'strictfp', 'super', 'switch', 'synchronized', 'this', 'throw',
  'throws', 'transient', 'try', 'var', 'volatile', 'while', 'record', 'sealed', 'permits',
]);

const JAVA_TYPES = new Set([
  'boolean', 'byte', 'char', 'double', 'float', 'int', 'long', 'short', 'void',
  'String', 'StringBuilder', 'Object', 'Integer', 'Long', 'Double', 'Boolean', 'Character',
  'Arrays', 'Collections', 'List', 'ArrayList', 'LinkedList', 'Map', 'HashMap', 'TreeMap',
  'Set', 'HashSet', 'TreeSet', 'Deque', 'ArrayDeque', 'Queue', 'PriorityQueue',
  'BufferedReader', 'InputStreamReader', 'PrintWriter', 'StringTokenizer', 'Scanner',
  'System', 'Math', 'Exception', 'IOException',
]);

const JAVA_ATOMS = new Set(['true', 'false', 'null']);

function esc(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function isIdentStart(ch) {
  const c = ch.charCodeAt(0);
  return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36;
}

function isIdentPart(ch) {
  const c = ch.charCodeAt(0);
  return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 95 || c === 36;
}

function isDigit(ch) {
  const c = ch.charCodeAt(0);
  return c >= 48 && c <= 57;
}

function span(cls, text) {
  return `<span class="tok-${cls}">${esc(text)}</span>`;
}

function getLangSets(language) {
  if (language === 'python') return { kw: PY_KEYWORDS, ty: PY_TYPES, at: PY_ATOMS, isPy: true, isCpp: false };
  if (language === 'java') return { kw: JAVA_KEYWORDS, ty: JAVA_TYPES, at: JAVA_ATOMS, isPy: false, isCpp: false };
  return { kw: CPP_KEYWORDS, ty: CPP_TYPES, at: CPP_ATOMS, isPy: false, isCpp: true };
}

/**
 * Single-pass tokenizer that returns HTML with bracket-match spans injected at
 * optional character offsets (matchPosA, matchPosB).
 */
function highlightCode(code, language, matchPositions = null) {
  const { kw, ty, at, isPy, isCpp } = getLangSets(language);
  const src = String(code ?? '');
  const n = src.length;
  const out = [];
  const mA = matchPositions ? matchPositions[0] : -1;
  const mB = matchPositions ? matchPositions[1] : -1;

  const emitRaw = (start, end, cls) => {
    if (start >= end) return;
    if ((mA >= start && mA < end) || (mB >= start && mB < end)) {
      let buf = '';
      for (let k = start; k < end; k++) {
        const chHtml = esc(src[k]);
        if (k === mA || k === mB) {
          if (buf) {
            out.push(cls ? `<span class="tok-${cls}">${buf}</span>` : buf);
            buf = '';
          }
          out.push(`<span class="tok-bracket-match">${chHtml}</span>`);
        } else {
          buf += chHtml;
        }
      }
      if (buf) out.push(cls ? `<span class="tok-${cls}">${buf}</span>` : buf);
    } else {
      const text = esc(src.slice(start, end));
      out.push(cls ? `<span class="tok-${cls}">${text}</span>` : text);
    }
  };

  let i = 0;
  let lineStart = true;
  let bracketDepth = 0;

  while (i < n) {
    const ch = src[i];
    const next = i + 1 < n ? src[i + 1] : '';

    if (ch === '\n') {
      out.push('\n');
      i++;
      lineStart = true;
      continue;
    }

    if (ch === ' ' || ch === '\t' || ch === '\r') {
      let j = i + 1;
      while (j < n && (src[j] === ' ' || src[j] === '\t' || src[j] === '\r')) j++;
      out.push(src.slice(i, j));
      i = j;
      continue;
    }

    // Comments
    if (isPy && ch === '#') {
      let j = i + 1;
      while (j < n && src[j] !== '\n') j++;
      out.push(span('com', src.slice(i, j)));
      i = j;
      lineStart = false;
      continue;
    }
    if (!isPy && ch === '/' && next === '/') {
      let j = i + 2;
      while (j < n && src[j] !== '\n') j++;
      out.push(span('com', src.slice(i, j)));
      i = j;
      lineStart = false;
      continue;
    }
    if (!isPy && ch === '/' && next === '*') {
      let j = i + 2;
      while (j < n && !(src[j] === '*' && src[j + 1] === '/')) j++;
      j = Math.min(n, j + 2);
      out.push(span('com', src.slice(i, j)));
      i = j;
      lineStart = false;
      continue;
    }

    // C/C++ preprocessor directive
    if (isCpp && lineStart && ch === '#') {
      let j = i + 1;
      while (j < n) {
        if (src[j] === '\\' && src[j + 1] === '\n') {
          j += 2;
          continue;
        }
        if (src[j] === '\n') break;
        if (src[j] === '/' && (src[j + 1] === '/' || src[j + 1] === '*')) break;
        j++;
      }
      const chunk = src.slice(i, j);
      const incMatch = chunk.match(/^(#\s*include\s*)([<"][^>"]*[>"])(.*)$/s);
      if (incMatch) {
        out.push(span('prep', incMatch[1]));
        out.push(span('str', incMatch[2]));
        if (incMatch[3]) out.push(span('prep', incMatch[3]));
      } else {
        out.push(span('prep', chunk));
      }
      i = j;
      lineStart = false;
      continue;
    }

    // Python decorator
    if (isPy && lineStart && ch === '@') {
      let j = i + 1;
      while (j < n && (isIdentPart(src[j]) || src[j] === '.')) j++;
      out.push(span('prep', src.slice(i, j)));
      i = j;
      lineStart = false;
      continue;
    }

    // Java annotation
    if (!isPy && !isCpp && ch === '@' && isIdentStart(next)) {
      let j = i + 1;
      while (j < n && isIdentPart(src[j])) j++;
      out.push(span('prep', src.slice(i, j)));
      i = j;
      lineStart = false;
      continue;
    }

    // Python triple-quoted strings
    if (isPy && ((ch === '"' && src.slice(i, i + 3) === '"""') || (ch === "'" && src.slice(i, i + 3) === "'''"))) {
      const q = src.slice(i, i + 3);
      let j = i + 3;
      while (j < n) {
        if (src[j] === '\\') { j += 2; continue; }
        if (src.slice(j, j + 3) === q) { j += 3; break; }
        j++;
      }
      out.push(span('str', src.slice(i, Math.min(n, j))));
      i = Math.min(n, j);
      lineStart = false;
      continue;
    }

    // C++ raw string R"(...)"
    if (isCpp && ch === 'R' && next === '"') {
      const openParen = src.indexOf('(', i + 2);
      if (openParen !== -1 && openParen - (i + 2) <= 16) {
        const delim = src.slice(i + 2, openParen);
        const closeSeq = ')' + delim + '"';
        const closeIdx = src.indexOf(closeSeq, openParen + 1);
        const end = closeIdx !== -1 ? closeIdx + closeSeq.length : n;
        out.push(span('str', src.slice(i, end)));
        i = end;
        lineStart = false;
        continue;
      }
    }

    // Strings & char literals
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      while (j < n) {
        if (src[j] === '\\' && j + 1 < n) {
          j += 2;
          continue;
        }
        if (src[j] === quote) {
          j++;
          break;
        }
        if (src[j] === '\n') break;
        j++;
      }
      out.push(span('str', src.slice(i, j)));
      i = j;
      lineStart = false;
      continue;
    }

    // Numbers
    if (isDigit(ch) || (ch === '.' && isDigit(next))) {
      let j = i + 1;
      while (j < n && /[0-9a-fA-FxXoObB._'eE]/.test(src[j])) {
        if ((src[j] === 'e' || src[j] === 'E') && (src[j + 1] === '+' || src[j + 1] === '-')) {
          j += 2;
          continue;
        }
        j++;
      }
      // Suffix like LL, ULL, f, L
      while (j < n && /[uUlLfF]/.test(src[j])) j++;
      out.push(span('num', src.slice(i, j)));
      i = j;
      lineStart = false;
      continue;
    }

    // Identifiers, keywords, types, functions
    if (isIdentStart(ch)) {
      let j = i + 1;
      while (j < n && isIdentPart(src[j])) j++;
      const word = src.slice(i, j);
      if (kw.has(word)) {
        out.push(span('kw', word));
      } else if (at.has(word)) {
        out.push(span('num', word));
      } else if (ty.has(word)) {
        out.push(span('ty', word));
      } else {
        // Peek past spaces to highlight function calls
        let p = j;
        while (p < n && src[p] === ' ') p++;
        if (src[p] === '(') {
          out.push(span('fn', word));
        } else {
          out.push(esc(word));
        }
      }
      i = j;
      lineStart = false;
      continue;
    }

    // Operators / punctuation / colorized bracket pairs
    if ('([{'.includes(ch)) {
      const cls = `br-${bracketDepth % 3}`;
      bracketDepth++;
      emitRaw(i, i + 1, cls);
    } else if (')]}'.includes(ch)) {
      bracketDepth = Math.max(0, bracketDepth - 1);
      const cls = `br-${bracketDepth % 3}`;
      emitRaw(i, i + 1, cls);
    } else if ('+-*/%=<>!&|^~?:;,.'.includes(ch)) {
      out.push(span('op', ch));
    } else {
      out.push(esc(ch));
    }
    i++;
    lineStart = false;
  }

  return out.join('');
}

const OPEN_TO_CLOSE = { '(': ')', '[': ']', '{': '}' };
const CLOSE_TO_OPEN = { ')': '(', ']': '[', '}': '{' };

/**
 * Finds the matching bracket pair adjacent to the caret, ignoring brackets inside
 * comments and string/char literals.
 */
function findMatchingBracket(code, caretPos, language) {
  const src = String(code ?? '');
  if (!src) return null;
  const isPy = language === 'python';

  // Build quick map of bracket positions that are outside strings/comments
  const valid = new Set();
  const n = src.length;
  for (let i = 0; i < n; i++) {
    const ch = src[i];
    const next = src[i + 1];
    if (isPy && ch === '#') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (!isPy && ch === '/' && next === '/') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (!isPy && ch === '/' && next === '*') {
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const q = ch;
      i++;
      while (i < n) {
        if (src[i] === '\\') { i += 2; continue; }
        if (src[i] === q || src[i] === '\n') break;
        i++;
      }
      continue;
    }
    if (OPEN_TO_CLOSE[ch] || CLOSE_TO_OPEN[ch]) valid.add(i);
  }

  const checkPositions = [caretPos - 1, caretPos];
  for (const pos of checkPositions) {
    if (!valid.has(pos)) continue;
    const ch = src[pos];
    if (OPEN_TO_CLOSE[ch]) {
      const target = OPEN_TO_CLOSE[ch];
      let depth = 0;
      for (let i = pos; i < n; i++) {
        if (!valid.has(i)) continue;
        if (src[i] === ch) depth++;
        else if (src[i] === target) {
          depth--;
          if (depth === 0) return [pos, i];
        }
      }
    } else if (CLOSE_TO_OPEN[ch]) {
      const target = CLOSE_TO_OPEN[ch];
      let depth = 0;
      for (let i = pos; i >= 0; i--) {
        if (!valid.has(i)) continue;
        if (src[i] === ch) depth++;
        else if (src[i] === target) {
          depth--;
          if (depth === 0) return [i, pos];
        }
      }
    }
  }
  return null;
}

const DIAG_RANK = { info: 1, unused: 2, warning: 3, error: 4 };

/**
 * Generates a geometry-matched transparent-text HTML layer containing only
 * wavy red (error), dotted white/muted (unused), and wavy amber (warning)
 * underlines at exact diagnostic character ranges.
 */
function buildSquiggleHtml(code, diagnostics) {
  const list = Array.isArray(diagnostics) ? diagnostics : [];
  if (list.length === 0) return '';

  const src = String(code ?? '');
  const lines = src.split('\n');
  const lineOffsets = new Array(lines.length);
  let acc = 0;
  for (let i = 0; i < lines.length; i++) {
    lineOffsets[i] = acc;
    acc += lines[i].length + 1;
  }

  // Track highest severity per character index across the document
  const marks = new Map(); // lineIdx -> array of { start, end, sev }
  for (const d of list) {
    const startLine = Math.max(0, Math.min(lines.length - 1, (Number(d.line) || 1) - 1));
    const endLine = Math.max(startLine, Math.min(lines.length - 1, (Number(d.endLine) || Number(d.line) || 1) - 1));
    const sev = d.severity === 'error' || d.severity === 'unused' || d.severity === 'warning' ? d.severity : 'info';

    for (let li = startLine; li <= endLine; li++) {
      const lineText = lines[li];
      if (!lineText) continue;
      let sc = li === startLine ? Math.max(0, (Number(d.col) || 1) - 1) : 0;
      let ec = li === endLine
        ? (d.endCol ? Math.max(sc + 1, Number(d.endCol) - 1) : lineText.length)
        : lineText.length;
      if (ec <= sc) ec = Math.min(lineText.length, sc + 1);
      // If compiler gave only line start without span, underline non-whitespace token on that line
      if (!d.endCol && sev === 'error' && sc < lineText.length) {
        const rest = lineText.slice(sc);
        const tok = rest.match(/^[A-Za-z_][A-Za-z0-9_]*|^\S+/);
        ec = tok ? sc + tok[0].length : lineText.length;
      }
      sc = Math.max(0, Math.min(lineText.length, sc));
      ec = Math.max(sc, Math.min(lineText.length, ec));
      if (sc === ec) continue;
      if (!marks.has(li)) marks.set(li, []);
      marks.get(li).push({ start: sc, end: ec, sev });
    }
  }

  const outLines = [];
  for (let li = 0; li < lines.length; li++) {
    const lineText = lines[li];
    const spans = marks.get(li);
    if (!spans || spans.length === 0) {
      outLines.push(esc(lineText));
      continue;
    }

    // Resolve overlaps per character using highest severity
    const sevArr = new Array(lineText.length).fill(null);
    for (const sp of spans) {
      for (let c = sp.start; c < sp.end; c++) {
        const prev = sevArr[c];
        if (!prev || DIAG_RANK[sp.sev] > DIAG_RANK[prev]) {
          sevArr[c] = sp.sev;
        }
      }
    }

    let html = '';
    let i = 0;
    while (i < lineText.length) {
      const s = sevArr[i];
      let j = i + 1;
      while (j < lineText.length && sevArr[j] === s) j++;
      const chunk = esc(lineText.slice(i, j));
      html += s ? `<span class="sq-${s}">${chunk}</span>` : chunk;
      i = j;
    }
    outLines.push(html);
  }

  return outLines.join('\n') + '\n';
}

/**
 * Generates a geometry-matched highlight layer for Cmd+Shift+L multi-occurrence
 * selection/editing.
 */
function buildOccurrenceHtml(code, ranges, activeIdx = -1) {
  if (!Array.isArray(ranges) || ranges.length === 0) return '';
  const src = String(code ?? '');
  let out = '';
  let cursor = 0;

  for (let i = 0; i < ranges.length; i++) {
    const { start, end } = ranges[i];
    if (start < cursor || end <= start || end > src.length) continue;
    out += esc(src.slice(cursor, start));
    const cls = i === activeIdx ? 'occ-match occ-active' : 'occ-match';
    out += `<span class="${cls}">${esc(src.slice(start, end))}</span>`;
    cursor = end;
  }
  out += esc(src.slice(cursor));
  return out + '\n';
}
return { highlightCode, findMatchingBracket, buildSquiggleHtml, buildOccurrenceHtml };
})();

// --- extension/src/editor/autocomplete.js ---
const __mod_4 = (() => {
const MAX_SUGGESTIONS = 8;

const CPP_STATIC_ITEMS = [
  { label: 'vector', insertText: 'vector<>', cursorBack: 1, detail: 'STL', kind: 'ty' },
  { label: 'pair', insertText: 'pair<, >', cursorBack: 3, detail: 'STL', kind: 'ty' },
  { label: 'string', insertText: 'string', detail: 'STL', kind: 'ty' },
  { label: 'map', insertText: 'map<, >', cursorBack: 3, detail: 'STL', kind: 'ty' },
  { label: 'unordered_map', insertText: 'unordered_map<, >', cursorBack: 3, detail: 'STL', kind: 'ty' },
  { label: 'set', insertText: 'set<>', cursorBack: 1, detail: 'STL', kind: 'ty' },
  { label: 'multiset', insertText: 'multiset<>', cursorBack: 1, detail: 'STL', kind: 'ty' },
  { label: 'unordered_set', insertText: 'unordered_set<>', cursorBack: 1, detail: 'STL', kind: 'ty' },
  { label: 'priority_queue', insertText: 'priority_queue<>', cursorBack: 1, detail: 'STL', kind: 'ty' },
  { label: 'queue', insertText: 'queue<>', cursorBack: 1, detail: 'STL', kind: 'ty' },
  { label: 'stack', insertText: 'stack<>', cursorBack: 1, detail: 'STL', kind: 'ty' },
  { label: 'deque', insertText: 'deque<>', cursorBack: 1, detail: 'STL', kind: 'ty' },
  { label: 'array', insertText: 'array<, >', cursorBack: 3, detail: 'STL', kind: 'ty' },
  { label: 'bitset', insertText: 'bitset<>', cursorBack: 1, detail: 'STL', kind: 'ty' },
  { label: 'tuple', insertText: 'tuple<>', cursorBack: 1, detail: 'STL', kind: 'ty' },
  { label: 'sort()', insertText: 'sort()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'sort' },
  { label: 'reverse()', insertText: 'reverse()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'reverse' },
  { label: 'lower_bound()', insertText: 'lower_bound()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'lower_bound' },
  { label: 'upper_bound()', insertText: 'upper_bound()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'upper_bound' },
  { label: 'binary_search()', insertText: 'binary_search()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'binary_search' },
  { label: 'min_element()', insertText: 'min_element()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'min_element' },
  { label: 'max_element()', insertText: 'max_element()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'max_element' },
  { label: 'accumulate()', insertText: 'accumulate()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'accumulate' },
  { label: 'next_permutation()', insertText: 'next_permutation()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'next_permutation' },
  { label: 'unique()', insertText: 'unique()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'unique' },
  { label: 'iota()', insertText: 'iota()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'iota' },
  { label: 'fill()', insertText: 'fill()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'fill' },
  { label: 'gcd()', insertText: 'gcd()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'gcd' },
  { label: 'lcm()', insertText: 'lcm()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'lcm' },
  { label: 'popcount()', insertText: 'popcount()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'popcount' },
  { label: 'swap()', insertText: 'swap()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'swap' },
  { label: 'to_string()', insertText: 'to_string()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'to_string' },
  { label: 'stoll()', insertText: 'stoll()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'stoll' },
  { label: 'stoi()', insertText: 'stoi()', cursorBack: 1, detail: 'STL', kind: 'fn', matchText: 'stoi' },
  { label: 'memset()', insertText: 'memset()', cursorBack: 1, detail: 'C', kind: 'fn', matchText: 'memset' },
  { label: 'cout', insertText: 'cout << ', detail: 'stdout', kind: 'var' },
  { label: 'cin', insertText: 'cin >> ', detail: 'stdin', kind: 'var' },
  { label: 'cerr', insertText: 'cerr << ', detail: 'stderr', kind: 'var' },
  { label: 'nullptr', insertText: 'nullptr', detail: 'kw', kind: 'kw' },
  { label: 'continue', insertText: 'continue;', detail: 'kw', kind: 'kw' },
  { label: 'return', insertText: 'return ', detail: 'kw', kind: 'kw' },
];

const CPP_MEMBER_ITEMS = [
  { label: 'push_back()', insertText: 'push_back()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'push_back' },
  { label: 'emplace_back()', insertText: 'emplace_back()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'emplace_back' },
  { label: 'pop_back()', insertText: 'pop_back()', detail: 'method', kind: 'fn', matchText: 'pop_back' },
  { label: 'push_front()', insertText: 'push_front()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'push_front' },
  { label: 'pop_front()', insertText: 'pop_front()', detail: 'method', kind: 'fn', matchText: 'pop_front' },
  { label: 'push()', insertText: 'push()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'push' },
  { label: 'pop()', insertText: 'pop()', detail: 'method', kind: 'fn', matchText: 'pop' },
  { label: 'top()', insertText: 'top()', detail: 'method', kind: 'fn', matchText: 'top' },
  { label: 'front()', insertText: 'front()', detail: 'method', kind: 'fn', matchText: 'front' },
  { label: 'back()', insertText: 'back()', detail: 'method', kind: 'fn', matchText: 'back' },
  { label: 'size()', insertText: 'size()', detail: 'method', kind: 'fn', matchText: 'size' },
  { label: 'empty()', insertText: 'empty()', detail: 'method', kind: 'fn', matchText: 'empty' },
  { label: 'clear()', insertText: 'clear()', detail: 'method', kind: 'fn', matchText: 'clear' },
  { label: 'resize()', insertText: 'resize()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'resize' },
  { label: 'reserve()', insertText: 'reserve()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'reserve' },
  { label: 'assign()', insertText: 'assign()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'assign' },
  { label: 'begin()', insertText: 'begin()', detail: 'method', kind: 'fn', matchText: 'begin' },
  { label: 'end()', insertText: 'end()', detail: 'method', kind: 'fn', matchText: 'end' },
  { label: 'rbegin()', insertText: 'rbegin()', detail: 'method', kind: 'fn', matchText: 'rbegin' },
  { label: 'rend()', insertText: 'rend()', detail: 'method', kind: 'fn', matchText: 'rend' },
  { label: 'insert()', insertText: 'insert()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'insert' },
  { label: 'erase()', insertText: 'erase()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'erase' },
  { label: 'find()', insertText: 'find()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'find' },
  { label: 'count()', insertText: 'count()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'count' },
  { label: 'contains()', insertText: 'contains()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'contains' },
  { label: 'lower_bound()', insertText: 'lower_bound()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'lower_bound' },
  { label: 'upper_bound()', insertText: 'upper_bound()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'upper_bound' },
  { label: 'first', insertText: 'first', detail: 'pair', kind: 'var' },
  { label: 'second', insertText: 'second', detail: 'pair', kind: 'var' },
  { label: 'substr()', insertText: 'substr()', cursorBack: 1, detail: 'string', kind: 'fn', matchText: 'substr' },
  { label: 'length()', insertText: 'length()', detail: 'string', kind: 'fn', matchText: 'length' },
  { label: 'append()', insertText: 'append()', cursorBack: 1, detail: 'string', kind: 'fn', matchText: 'append' },
  { label: 'c_str()', insertText: 'c_str()', detail: 'string', kind: 'fn', matchText: 'c_str' },
  { label: 'swap()', insertText: 'swap()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'swap' },
];

const PY_STATIC_ITEMS = [
  { label: 'range()', insertText: 'range()', cursorBack: 1, detail: 'builtin', kind: 'fn', matchText: 'range' },
  { label: 'enumerate()', insertText: 'enumerate()', cursorBack: 1, detail: 'builtin', kind: 'fn', matchText: 'enumerate' },
  { label: 'sorted()', insertText: 'sorted()', cursorBack: 1, detail: 'builtin', kind: 'fn', matchText: 'sorted' },
  { label: 'reversed()', insertText: 'reversed()', cursorBack: 1, detail: 'builtin', kind: 'fn', matchText: 'reversed' },
  { label: 'print()', insertText: 'print()', cursorBack: 1, detail: 'builtin', kind: 'fn', matchText: 'print' },
  { label: 'input()', insertText: 'input()', detail: 'builtin', kind: 'fn', matchText: 'input' },
  { label: 'len()', insertText: 'len()', cursorBack: 1, detail: 'builtin', kind: 'fn', matchText: 'len' },
  { label: 'map()', insertText: 'map()', cursorBack: 1, detail: 'builtin', kind: 'fn', matchText: 'map' },
  { label: 'zip()', insertText: 'zip()', cursorBack: 1, detail: 'builtin', kind: 'fn', matchText: 'zip' },
  { label: 'deque()', insertText: 'deque()', cursorBack: 1, detail: 'collections', kind: 'ty', matchText: 'deque' },
  { label: 'defaultdict()', insertText: 'defaultdict()', cursorBack: 1, detail: 'collections', kind: 'ty', matchText: 'defaultdict' },
  { label: 'Counter()', insertText: 'Counter()', cursorBack: 1, detail: 'collections', kind: 'ty', matchText: 'Counter' },
  { label: 'bisect_left()', insertText: 'bisect_left()', cursorBack: 1, detail: 'bisect', kind: 'fn', matchText: 'bisect_left' },
  { label: 'bisect_right()', insertText: 'bisect_right()', cursorBack: 1, detail: 'bisect', kind: 'fn', matchText: 'bisect_right' },
  { label: 'heappush()', insertText: 'heappush()', cursorBack: 1, detail: 'heapq', kind: 'fn', matchText: 'heappush' },
  { label: 'heappop()', insertText: 'heappop()', cursorBack: 1, detail: 'heapq', kind: 'fn', matchText: 'heappop' },
];

const PY_MEMBER_ITEMS = [
  { label: 'append()', insertText: 'append()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'append' },
  { label: 'extend()', insertText: 'extend()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'extend' },
  { label: 'pop()', insertText: 'pop()', detail: 'method', kind: 'fn', matchText: 'pop' },
  { label: 'sort()', insertText: 'sort()', detail: 'method', kind: 'fn', matchText: 'sort' },
  { label: 'reverse()', insertText: 'reverse()', detail: 'method', kind: 'fn', matchText: 'reverse' },
  { label: 'keys()', insertText: 'keys()', detail: 'method', kind: 'fn', matchText: 'keys' },
  { label: 'values()', insertText: 'values()', detail: 'method', kind: 'fn', matchText: 'values' },
  { label: 'items()', insertText: 'items()', detail: 'method', kind: 'fn', matchText: 'items' },
  { label: 'get()', insertText: 'get()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'get' },
  { label: 'split()', insertText: 'split()', detail: 'method', kind: 'fn', matchText: 'split' },
  { label: 'join()', insertText: 'join()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'join' },
  { label: 'strip()', insertText: 'strip()', detail: 'method', kind: 'fn', matchText: 'strip' },
  { label: 'add()', insertText: 'add()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'add' },
];

const JAVA_STATIC_ITEMS = [
  { label: 'ArrayList', insertText: 'ArrayList<>()', cursorBack: 3, detail: 'util', kind: 'ty' },
  { label: 'HashMap', insertText: 'HashMap<>()', cursorBack: 3, detail: 'util', kind: 'ty' },
  { label: 'HashSet', insertText: 'HashSet<>()', cursorBack: 3, detail: 'util', kind: 'ty' },
  { label: 'TreeMap', insertText: 'TreeMap<>()', cursorBack: 3, detail: 'util', kind: 'ty' },
  { label: 'TreeSet', insertText: 'TreeSet<>()', cursorBack: 3, detail: 'util', kind: 'ty' },
  { label: 'PriorityQueue', insertText: 'PriorityQueue<>()', cursorBack: 3, detail: 'util', kind: 'ty' },
  { label: 'ArrayDeque', insertText: 'ArrayDeque<>()', cursorBack: 3, detail: 'util', kind: 'ty' },
  { label: 'StringBuilder', insertText: 'StringBuilder()', detail: 'java', kind: 'ty' },
  { label: 'StringTokenizer', insertText: 'StringTokenizer()', cursorBack: 1, detail: 'util', kind: 'ty' },
  { label: 'Arrays.sort()', insertText: 'Arrays.sort()', cursorBack: 1, detail: 'util', kind: 'fn', matchText: 'Arrays.sort' },
  { label: 'Collections.sort()', insertText: 'Collections.sort()', cursorBack: 1, detail: 'util', kind: 'fn', matchText: 'Collections.sort' },
];

const JAVA_MEMBER_ITEMS = [
  { label: 'add()', insertText: 'add()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'add' },
  { label: 'get()', insertText: 'get()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'get' },
  { label: 'put()', insertText: 'put()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'put' },
  { label: 'contains()', insertText: 'contains()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'contains' },
  { label: 'containsKey()', insertText: 'containsKey()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'containsKey' },
  { label: 'getOrDefault()', insertText: 'getOrDefault()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'getOrDefault' },
  { label: 'size()', insertText: 'size()', detail: 'method', kind: 'fn', matchText: 'size' },
  { label: 'isEmpty()', insertText: 'isEmpty()', detail: 'method', kind: 'fn', matchText: 'isEmpty' },
  { label: 'length()', insertText: 'length()', detail: 'method', kind: 'fn', matchText: 'length' },
  { label: 'append()', insertText: 'append()', cursorBack: 1, detail: 'method', kind: 'fn', matchText: 'append' },
  { label: 'poll()', insertText: 'poll()', detail: 'method', kind: 'fn', matchText: 'poll' },
  { label: 'peek()', insertText: 'peek()', detail: 'method', kind: 'fn', matchText: 'peek' },
];

function getCompletionContext(code, caretPos) {
  const before = code.slice(0, caretPos);
  const wordMatch = before.match(/([A-Za-z_][A-Za-z0-9_]*)$/);
  const prefix = wordMatch ? wordMatch[1] : '';
  const start = caretPos - prefix.length;
  const beforeWord = code.slice(0, start);
  const isMember = /(\.|->|::)$/.test(beforeWord);
  return { prefix, start, end: caretPos, isMember };
}

/**
 * Clean, high-signal scoring: strict prefix match (plus case-insensitive
 * acronym matching for camelCase/snake_case like `pb` -> `push_back` or `dsu`).
 * Keeps exact matches visible ONLY for snippets so `disjointSet` + Tab expands!
 */
function scoreMatch(candidate, prefixLower, allowExact = false) {
  if (!prefixLower) return 1;
  const candLower = candidate.toLowerCase();

  if (candLower === prefixLower) {
    return allowExact ? 140 : -1;
  }

  // Exact prefix match (case-sensitive gets a slight bump)
  if (candLower.startsWith(prefixLower)) {
    return 110 - Math.min(35, candidate.length - prefixLower.length);
  }

  // Only allow word-boundary/acronym match (e.g. `pb` -> `push_back`, `dS` -> `disjointSet`)
  // — never noisy random subsequence matches!
  if (prefixLower.length >= 2) {
    const boundaryChars = [];
    for (let i = 0; i < candidate.length; i++) {
      const ch = candidate[i];
      const prev = i > 0 ? candidate[i - 1] : '';
      if (i === 0 || prev === '_' || (ch >= 'A' && ch <= 'Z' && prev >= 'a' && prev <= 'z')) {
        boundaryChars.push(ch.toLowerCase());
      }
    }
    const acronym = boundaryChars.join('');
    if (acronym.startsWith(prefixLower)) {
      return 65 - Math.min(20, candidate.length - prefixLower.length);
    }
  }

  return -1;
}

function extractDocumentSymbols(code, activePrefix, activeStart, language) {
  const macroSet = new Set();
  const wordSet = new Set();

  if (language === 'cpp' || language === 'c') {
    const macroRe = /^\s*#\s*define\s+([A-Za-z_][A-Za-z0-9_]*)/gm;
    let mm;
    while ((mm = macroRe.exec(code)) !== null) {
      macroSet.add(mm[1]);
    }
  }

  const re = /[A-Za-z_][A-Za-z0-9_]{2,}/g;
  let m;
  while ((m = re.exec(code)) !== null) {
    if (m.index === activeStart && m[0] === activePrefix) continue;
    if (!macroSet.has(m[0])) wordSet.add(m[0]);
    if (wordSet.size >= 250) break;
  }

  const items = [];
  for (const name of macroSet) {
    items.push({
      label: name,
      matchText: name,
      insertText: name,
      cursorBack: 0,
      detail: 'macro',
      kind: 'macro',
      source: 'doc',
    });
  }
  for (const name of wordSet) {
    items.push({
      label: name,
      matchText: name,
      insertText: name,
      cursorBack: 0,
      detail: 'local',
      kind: 'word',
      source: 'doc',
    });
  }
  return items;
}

function getLocalSuggestions(code, caretPos, language, customSnippets = []) {
  const ctx = getCompletionContext(code, caretPos);
  const prefixLower = ctx.prefix.toLowerCase();

  let pool;
  if (ctx.isMember) {
    pool = language === 'python'
      ? PY_MEMBER_ITEMS
      : language === 'java'
        ? JAVA_MEMBER_ITEMS
        : CPP_MEMBER_ITEMS;
  } else {
    const base = language === 'python'
      ? PY_STATIC_ITEMS
      : language === 'java'
        ? JAVA_STATIC_ITEMS
        : CPP_STATIC_ITEMS;
    const docSymbols = extractDocumentSymbols(code, ctx.prefix, ctx.start, language);
    // Snippets first so user triggers (like `disjointSet`) always take priority
    pool = [...(customSnippets || []), ...docSymbols, ...base];
  }

  const seen = new Set();
  const ranked = [];

  for (const item of pool) {
    const matchTarget = item.matchText || item.label.split('(')[0];
    if (seen.has(matchTarget)) continue;
    const isSnippet = item.source === 'vscode';
    const score = scoreMatch(matchTarget, prefixLower, isSnippet);
    if (score <= 0) continue;
    seen.add(matchTarget);

    let priorityBoost = 0;
    if (item.source === 'vscode') priorityBoost = 40;
    else if (item.kind === 'macro') priorityBoost = 18;
    else if (item.source === 'doc') priorityBoost = 8;
    else if (item.kind === 'fn' || item.kind === 'ty') priorityBoost = 4;

    ranked.push({
      ...item,
      matchText: matchTarget,
      cursorBack: item.cursorBack || 0,
      source: item.source || 'builtin',
      _score: score + priorityBoost,
    });
  }

  ranked.sort((a, b) => b._score - a._score || a.label.length - b.label.length);
  return {
    ctx,
    items: ranked.slice(0, MAX_SUGGESTIONS).map(({ _score, ...rest }) => rest),
  };
}

function mergeSuggestions(clangdItems, localItems, prefix) {
  const prefixLower = String(prefix || '').toLowerCase();
  const seen = new Set();
  const out = [];

  // Keep user VS Code snippets at the very top always
  for (const item of localItems || []) {
    if (item.source !== 'vscode') continue;
    const k = item.matchText || item.label;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(item);
  }

  for (const item of clangdItems || []) {
    const target = item.matchText || item.label;
    if (prefixLower && scoreMatch(target, prefixLower, false) < 0) continue;
    if (seen.has(target)) continue;
    seen.add(target);
    out.push(item);
    if (out.length >= MAX_SUGGESTIONS) return out;
  }

  for (const item of localItems || []) {
    const k = item.matchText || item.label.split('(')[0];
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(item);
    if (out.length >= MAX_SUGGESTIONS) break;
  }

  return out;
}
return { getCompletionContext, getLocalSuggestions, mergeSuggestions };
})();

// --- extension/src/editor/snippets.js ---
const __mod_5 = (() => {
/**
 * Parses VS Code JSONC (.json / .code-snippets) safely:
 * strips line/block comments outside string literals and trailing commas.
 */
function parseJsonc(raw) {
  const s = String(raw ?? '');
  let out = '';
  let inStr = false;
  let i = 0;

  while (i < s.length) {
    const ch = s[i];
    const next = s[i + 1];

    if (inStr) {
      out += ch;
      if (ch === '\\' && i + 1 < s.length) {
        out += s[i + 1];
        i += 2;
        continue;
      }
      if (ch === '"') inStr = false;
      i++;
      continue;
    }

    if (ch === '"') {
      inStr = true;
      out += ch;
      i++;
      continue;
    }

    if (ch === '/' && next === '/') {
      while (i < s.length && s[i] !== '\n') i++;
      continue;
    }

    if (ch === '/' && next === '*') {
      i += 2;
      while (i < s.length && !(s[i] === '*' && s[i + 1] === '/')) i++;
      i += 2;
      continue;
    }

    out += ch;
    i++;
  }

  // Remove trailing commas before closing } or ]
  out = out.replace(/,(\s*[}\]])/g, '$1');
  return JSON.parse(out);
}

function normalizeScope(scopeRaw) {
  if (!scopeRaw || typeof scopeRaw !== 'string') return [];
  return scopeRaw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

function scopeMatchesLanguage(scopes, language, packLang) {
  const lang = String(language || '').toLowerCase();
  const aliases = {
    cpp: ['cpp', 'c++', 'cc', 'cxx'],
    c: ['c'],
    python: ['python', 'py', 'python3'],
    java: ['java'],
  };
  const wanted = aliases[lang] || [lang];

  if (scopes && scopes.length > 0) {
    return scopes.some((sc) => wanted.includes(sc));
  }
  if (packLang && packLang !== 'all') {
    return wanted.includes(String(packLang).toLowerCase());
  }
  return true;
}

/**
 * Parses a VS Code snippet JSON/JSONC file into normalized snippet records.
 */
function parseVscodeSnippets(rawText, fileName = 'snippets.json', defaultLanguage = 'all') {
  const parsed = parseJsonc(rawText);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Expected a JSON object mapping snippet names to { prefix, body }.');
  }

  // Guess pack language from standard VS Code filenames (cpp.json, python.json, c.json, java.json)
  let inferredLang = defaultLanguage;
  if (defaultLanguage === 'all') {
    const base = String(fileName || '').toLowerCase().replace(/\.code-snippets$|\.json$/i, '');
    if (base === 'cpp' || base === 'c++') inferredLang = 'cpp';
    else if (base === 'c') inferredLang = 'c';
    else if (base === 'python' || base === 'py') inferredLang = 'python';
    else if (base === 'java') inferredLang = 'java';
  }

  const snippets = [];
  for (const [name, entry] of Object.entries(parsed)) {
    if (!entry || typeof entry !== 'object') continue;
    const rawPrefix = entry.prefix;
    const prefixes = Array.isArray(rawPrefix)
      ? rawPrefix.map((p) => String(p).trim()).filter(Boolean)
      : (typeof rawPrefix === 'string' && rawPrefix.trim() ? [rawPrefix.trim()] : []);
    if (prefixes.length === 0) continue;

    const rawBody = entry.body;
    const body = Array.isArray(rawBody)
      ? rawBody.map((line) => String(line)).join('\n')
      : (typeof rawBody === 'string' ? rawBody : '');
    if (!body) continue;

    snippets.push({
      name,
      prefixes,
      body,
      description: typeof entry.description === 'string' ? entry.description.trim() : '',
      scopes: normalizeScope(entry.scope),
    });
  }

  if (snippets.length === 0) {
    throw new Error('No valid snippets found (each entry needs "prefix" and "body").');
  }

  return {
    id: `pack-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: fileName,
    language: inferredLang,
    snippets,
    updatedAt: Date.now(),
  };
}

/**
 * Expands VS Code snippet body placeholders ($0, $1, ${1:default}, escaped chars)
 * and indents multi-line snippets to match the current line's leading whitespace.
 */
function expandSnippetBody(rawBody, lineIndent = '') {
  const src = String(rawBody ?? '').replace(/\r\n/g, '\n');
  let out = '';
  let cursorZeroOffset = null;
  let firstTabstopOffset = null;

  let i = 0;
  while (i < src.length) {
    const ch = src[i];

    // Escaped characters in VS Code snippets
    if (ch === '\\' && i + 1 < src.length && '$}\\'.includes(src[i + 1])) {
      out += src[i + 1];
      i += 2;
      continue;
    }

    if (ch === '$') {
      // ${n:default} or ${n}
      if (src[i + 1] === '{') {
        let depth = 1;
        let j = i + 2;
        while (j < src.length && depth > 0) {
          if (src[j] === '\\') { j += 2; continue; }
          if (src[j] === '{') depth++;
          else if (src[j] === '}') depth--;
          j++;
        }
        if (depth === 0) {
          const inner = src.slice(i + 2, j - 1);
          const tabMatch = inner.match(/^(\d+)(?::([\s\S]*))?$/);
          if (tabMatch) {
            const num = Number(tabMatch[1]);
            const defText = tabMatch[2] || '';
            if (num === 0) {
              cursorZeroOffset = out.length;
            } else if (firstTabstopOffset === null) {
              firstTabstopOffset = out.length;
            }
            out += defText;
            i = j;
            continue;
          }
          // Skip unknown ${VAR} gracefully
          i = j;
          continue;
        }
      }

      // $0, $1, $2...
      const numMatch = src.slice(i + 1).match(/^(\d+)/);
      if (numMatch) {
        const num = Number(numMatch[1]);
        if (num === 0) {
          cursorZeroOffset = out.length;
        } else if (firstTabstopOffset === null) {
          firstTabstopOffset = out.length;
        }
        i += 1 + numMatch[1].length;
        continue;
      }
    }

    if (ch === '\n') {
      out += '\n' + lineIndent;
      i++;
      continue;
    }

    out += ch;
    i++;
  }

  const cursorOffset = cursorZeroOffset !== null
    ? cursorZeroOffset
    : firstTabstopOffset !== null
      ? firstTabstopOffset
      : out.length;

  return { text: out, cursorOffset };
}

/**
 * Flattens all enabled snippet packs for the active language into autocomplete items.
 */
function getActiveSnippetItems(packs, language) {
  const items = [];
  for (const pack of packs || []) {
    if (!pack || !Array.isArray(pack.snippets)) continue;
    for (const snip of pack.snippets) {
      if (!scopeMatchesLanguage(snip.scopes, language, pack.language)) continue;
      for (const prefix of snip.prefixes || []) {
        items.push({
          label: prefix,
          matchText: prefix,
          snippetBody: snip.body,
          insertText: prefix,
          cursorBack: 0,
          detail: snip.description || snip.name || pack.name,
          kind: 'snip',
          source: 'vscode',
        });
      }
    }
  }
  return items;
}
return { parseJsonc, parseVscodeSnippets, expandSnippetBody, getActiveSnippetItems };
})();

// --- extension/src/editor/codeEditor.js ---
const __mod_6 = (() => {
const { highlightCode, findMatchingBracket, buildSquiggleHtml, buildOccurrenceHtml } = __mod_3;
const { getCompletionContext, getLocalSuggestions, mergeSuggestions } = __mod_4;
const { expandSnippetBody } = __mod_5;
const CLOSE_PAIRS = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'" };
const CLOSING_CHARS = new Set([')', ']', '}', '"', "'"]);
const EDITOR_PAD_TOP = 12;
const EDITOR_PAD_LEFT = 14;
const SURROUNDING_LINES = 4;

class CodeEditor {
  constructor({
    parent,
    initialCode = '',
    language = 'cpp',
    theme = 'dark',
    tabSize = 4,
    wordWrap = false,
    autoSuggest = true,
    onChange,
    onRun,
    onSubmit,
    onSave,
    onZoom,
    onCompleteRequest,
  }) {
    this.parent = parent;
    this.language = language;
    this.theme = theme;
    this.tabSize = Number(tabSize) === 2 ? 2 : 4;
    this.wordWrap = Boolean(wordWrap);
    this.autoSuggest = autoSuggest !== false;
    this.onChange = onChange;
    this.onRun = onRun;
    this.onSubmit = onSubmit;
    this.onSave = onSave;
    this.onZoom = onZoom;
    this.onCompleteRequest = onCompleteRequest;

    this.acOpen = false;
    this.acItems = [];
    this.acIndex = 0;
    this.acCtx = null;
    this.acTimer = null;
    this.acSeq = 0;
    this.customSnippets = [];
    this.multiEdit = null;

    this.diagnostics = []; // [{ line, col, severity, message }]
    this.diagByLine = new Map();
    this.history = [];
    this.historyIdx = -1;
    this.lastSnapshotAt = 0;
    this.suppressHistory = false;
    this.findOpen = false;
    this.findMatches = [];
    this.findIndex = 0;
    this.lastMatchPair = null;
    this.renderQueued = false;
    this.isFocused = false;
    this._blinkIdleTimer = null;
    this._mqlReduced = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
    this.reducedMotion = Boolean(this._mqlReduced?.matches);
    this._onReducedMotionChange = (ev) => {
      this.reducedMotion = Boolean(ev.matches);
      this.applyMotionPreference();
    };
    this._mqlReduced?.addEventListener?.('change', this._onReducedMotionChange);

    this.buildDom();
    this.applyMotionPreference();
    this.applyOptions();
    this.setValue(initialCode, { cursorOffset: 0, recordHistory: false });
    this.pushHistorySnapshot(true);
    this.bindEvents();
  }

  buildDom() {
    this.parent.innerHTML = `
      <div class="cfed-shell">
        <div class="cfed-findbar" hidden>
          <input class="cfed-find-input" id="cfed-find-q" type="text" placeholder="Find…" spellcheck="false" />
          <span class="cfed-find-count" id="cfed-find-count">0/0</span>
          <button class="cfed-find-btn" id="cfed-find-prev" title="Previous (Shift+Enter)">↑</button>
          <button class="cfed-find-btn" id="cfed-find-next" title="Next (Enter)">↓</button>
          <input class="cfed-find-input cfed-replace-input" id="cfed-find-r" type="text" placeholder="Replace…" spellcheck="false" />
          <button class="cfed-find-btn" id="cfed-replace-one" title="Replace current">Rep</button>
          <button class="cfed-find-btn" id="cfed-replace-all" title="Replace all">All</button>
          <button class="cfed-find-btn" id="cfed-find-close" title="Close (Esc)">×</button>
        </div>
        <div class="cfed-main">
          <div class="cfed-gutter" id="cfed-gutter" aria-hidden="true"></div>
          <div class="cfed-viewport" id="cfed-viewport">
            <div class="cfed-active-line" id="cfed-active-line"></div>
            <div class="cfed-diag-layer" id="cfed-diag-layer"></div>
            <pre class="cfed-highlight" id="cfed-highlight" aria-hidden="true"><code id="cfed-code"></code></pre>
            <pre class="cfed-occurrences" id="cfed-occurrences" aria-hidden="true"><code id="cfed-occ-code"></code></pre>
            <pre class="cfed-squiggles" id="cfed-squiggles" aria-hidden="true"><code id="cfed-sq-code"></code></pre>
            <textarea
              class="cfed-textarea"
              id="cfed-textarea"
              spellcheck="false"
              autocomplete="off"
              autocorrect="off"
              autocapitalize="off"
              aria-label="Code editor"
            ></textarea>
            <div class="cfed-caret" id="cfed-caret" aria-hidden="true"></div>
            <div class="cfed-multi-pill" id="cfed-multi-pill" hidden></div>
            <div class="cfed-ac-popup" id="cfed-ac-popup" hidden role="listbox"></div>
            <div class="cfed-gotobar" id="cfed-gotobar" hidden>
              <span class="cfed-goto-label">Go to line:</span>
              <input class="cfed-find-input" id="cfed-goto-input" type="number" min="1" placeholder="line #" style="width:76px;" />
              <button class="cfed-find-btn" id="cfed-goto-close" title="Close (Esc)">×</button>
            </div>
            <div class="cfed-diag-tooltip" id="cfed-diag-tooltip" hidden></div>
            <div class="cfed-mirror" id="cfed-mirror" aria-hidden="true"></div>
          </div>
        </div>
      </div>
    `;

    const q = (id) => this.parent.querySelector(id);
    this.el = {
      shell: q('.cfed-shell'),
      findBar: q('.cfed-findbar'),
      findInput: q('#cfed-find-q'),
      findCount: q('#cfed-find-count'),
      findPrev: q('#cfed-find-prev'),
      findNext: q('#cfed-find-next'),
      replaceInput: q('#cfed-find-r'),
      replaceOne: q('#cfed-replace-one'),
      replaceAll: q('#cfed-replace-all'),
      findClose: q('#cfed-find-close'),
      gutter: q('#cfed-gutter'),
      viewport: q('#cfed-viewport'),
      activeLine: q('#cfed-active-line'),
      diagLayer: q('#cfed-diag-layer'),
      highlight: q('#cfed-highlight'),
      code: q('#cfed-code'),
      occurrences: q('#cfed-occurrences'),
      occCode: q('#cfed-occ-code'),
      multiPill: q('#cfed-multi-pill'),
      squiggles: q('#cfed-squiggles'),
      sqCode: q('#cfed-sq-code'),
      diagTooltip: q('#cfed-diag-tooltip'),
      gotoBar: q('#cfed-gotobar'),
      gotoInput: q('#cfed-goto-input'),
      gotoClose: q('#cfed-goto-close'),
      textarea: q('#cfed-textarea'),
      caret: q('#cfed-caret'),
      acPopup: q('#cfed-ac-popup'),
      mirror: q('#cfed-mirror'),
    };
  }

  applyMotionPreference() {
    if (!this.el?.shell) return;
    this.el.shell.classList.toggle('cfed-reduced-motion', this.reducedMotion);
    if (!this.reducedMotion) this.updateCaret(true);
  }

  applyOptions() {
    this.el.shell.classList.toggle('cfed-wrap', this.wordWrap);
    this.el.shell.style.setProperty('--cfed-tab-size', String(this.tabSize));
    this.el.textarea.style.tabSize = String(this.tabSize);
    this.el.highlight.style.tabSize = String(this.tabSize);
    this.el.occurrences.style.tabSize = String(this.tabSize);
    this.el.squiggles.style.tabSize = String(this.tabSize);
    this.scheduleRender();
  }

  bindEvents() {
    const ta = this.el.textarea;

    ta.addEventListener('input', (e) => {
      if (this.multiEdit) {
        this.handleMultiEditInput();
        return;
      }
      this.pushHistorySnapshot(false);
      this.scheduleRender();
      this.onChange?.(ta.value);
      if (this.findOpen) this.updateFindMatches(false);
      this.maybeTriggerAutocomplete(false, e?.data || '');
    });

    ta.addEventListener('scroll', () => {
      this.syncScroll();
      if (this.acOpen) this.closeAutocomplete();
      this.hideDiagTooltip();
    });
    ta.addEventListener('focus', () => {
      this.isFocused = true;
      this.updateCaret(true);
      this.bumpCaretBlink();
    });
    ta.addEventListener('mousemove', (e) => this.handleHoverDiagnostic(e));
    ta.addEventListener('mouseleave', () => this.hideDiagTooltip());
    ta.addEventListener('blur', () => {
      this.isFocused = false;
      this.updateCaret(true);
      setTimeout(() => this.closeAutocomplete(), 120);
      this.exitMultiEdit();
      this.hideDiagTooltip();
    });
    ta.addEventListener('click', () => {
      if (this.multiEdit && !this.isCaretInActiveOccurrence()) {
        this.exitMultiEdit();
      }
      this.scheduleRender();
      this.updateCaret(false);
      this.bumpCaretBlink();
      if (this.acOpen) this.closeAutocomplete();
    });
    ta.addEventListener('keyup', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) {
        this.ensureCaretSurroundingLines(e.key === 'PageUp' || e.key === 'PageDown');
        this.scheduleRender();
        this.updateCaret(false);
        this.bumpCaretBlink();
      }
    });
    ta.addEventListener('select', () => {
      this.scheduleRender();
      this.updateCaret(false);
    });
    ta.addEventListener('keydown', (e) => this.handleKeyDown(e));

    // Find bar events
    this.el.findInput.addEventListener('input', () => this.updateFindMatches(true));
    this.el.findInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.jumpFindMatch(e.shiftKey ? -1 : 1);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.closeFind();
      }
    });
    this.el.replaceInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.replaceCurrent();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.closeFind();
      }
    });
    this.el.findPrev.addEventListener('click', () => this.jumpFindMatch(-1));
    this.el.findNext.addEventListener('click', () => this.jumpFindMatch(1));
    this.el.replaceOne.addEventListener('click', () => this.replaceCurrent());
    this.el.replaceAll.addEventListener('click', () => this.replaceAll());
    this.el.findClose.addEventListener('click', () => this.closeFind());

    // Go to line events
    this.el.gotoInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const ln = Number(this.el.gotoInput.value);
        this.closeGotoLine();
        if (Number.isFinite(ln) && ln >= 1) this.goToLine(ln);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.closeGotoLine();
      }
    });
    this.el.gotoClose.addEventListener('click', () => this.closeGotoLine());

    this.resizeObs = new ResizeObserver(() => this.syncScroll());
    this.resizeObs.observe(ta);
  }

  handleKeyDown(e) {
    const mod = e.metaKey || e.ctrlKey;
    const ta = this.el.textarea;

    // Autocomplete popup navigation takes priority when open
    if (this.acOpen) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        this.acIndex = (this.acIndex + 1) % this.acItems.length;
        this.renderAutocompletePopup();
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        this.acIndex = (this.acIndex - 1 + this.acItems.length) % this.acItems.length;
        this.renderAutocompletePopup();
        return;
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && !mod && !e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        this.acceptAutocomplete(this.acIndex);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.closeAutocomplete();
        return;
      }
    }

    // Multi-occurrence edit exit keys
    if (this.multiEdit && !mod && !e.altKey) {
      if (e.key === 'Escape' || e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        this.exitMultiEdit();
        return;
      }
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'Tab') {
        this.exitMultiEdit();
      }
    }

    // Live smooth caret & surrounding-lines tracking while holding navigation keys
    if (!mod && !e.altKey && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) {
      const isPage = e.key === 'PageUp' || e.key === 'PageDown';
      requestAnimationFrame(() => {
        if (!this.el?.textarea) return;
        this.ensureCaretSurroundingLines(isPage);
        this.updateCaret(false);
        this.bumpCaretBlink();
      });
    }

    // Manual trigger for autocomplete: Ctrl+Space or Alt+Escape
    if ((e.ctrlKey && e.key === ' ') || (e.altKey && e.key === 'Escape')) {
      e.preventDefault();
      e.stopPropagation();
      this.maybeTriggerAutocomplete(true, '');
      return;
    }

    if (mod && (e.key === "'" || e.code === 'Quote') && !e.altKey) {
      e.preventDefault();
      e.stopPropagation();
      this.onRun?.();
      return;
    }
    if (mod && e.key === 'Enter' && e.shiftKey && !e.altKey) {
      e.preventDefault();
      e.stopPropagation();
      this.insertBlankLine(true);
      return;
    }
    if (mod && e.key === 'Enter' && e.altKey && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      this.insertBlankLine(false);
      return;
    }
    if (mod && e.key === 'Enter' && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      this.onSubmit?.();
      return;
    }
    if (e.altKey && e.shiftKey && !mod && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      this.duplicateLines(e.key === 'ArrowDown' ? 'down' : 'up');
      return;
    }
    if (e.altKey && !e.shiftKey && !mod && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      this.moveLines(e.key === 'ArrowDown' ? 'down' : 'up');
      return;
    }
    if (mod && e.shiftKey && !e.altKey && (e.code === 'KeyK' || e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      this.deleteLines();
      return;
    }
    if (mod && e.shiftKey && !e.altKey && (e.code === 'KeyL' || e.key === 'l' || e.key === 'L')) {
      e.preventDefault();
      e.stopPropagation();
      this.startMultiEditAllOccurrences();
      return;
    }
    if (mod && !e.shiftKey && !e.altKey && (e.code === 'KeyL' || e.key === 'l' || e.key === 'L')) {
      e.preventDefault();
      this.selectCurrentLine();
      return;
    }
    if (mod && !e.shiftKey && !e.altKey && (e.code === 'KeyD' || e.key === 'd' || e.key === 'D')) {
      e.preventDefault();
      this.selectWordOrNext();
      return;
    }
    if (mod && !e.shiftKey && !e.altKey && (e.code === 'BracketRight' || e.key === ']')) {
      e.preventDefault();
      this.handleTab(false, true);
      return;
    }
    if (mod && !e.shiftKey && !e.altKey && (e.code === 'BracketLeft' || e.key === '[')) {
      e.preventDefault();
      this.handleTab(true, true);
      return;
    }
    if (mod && e.shiftKey && !e.altKey && (e.code === 'Backslash' || e.key === '\\' || e.key === '|')) {
      e.preventDefault();
      this.jumpToMatchingBracket();
      return;
    }
    if (e.altKey && e.shiftKey && !mod && (e.code === 'KeyA' || e.key === 'a' || e.key === 'A')) {
      e.preventDefault();
      this.toggleBlockComment();
      return;
    }
    if (mod && !e.altKey && (e.code === 'KeyG' || e.key === 'g' || e.key === 'G')) {
      if (this.findOpen) {
        e.preventDefault();
        this.jumpFindMatch(e.shiftKey ? -1 : 1);
        return;
      }
    }
    if (e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && (e.code === 'KeyG' || e.key === 'g' || e.key === 'G')) {
      e.preventDefault();
      e.stopPropagation();
      this.openGotoLine();
      return;
    }
    if (mod && !e.shiftKey && !e.altKey && (e.code === 'KeyX' || e.key === 'x' || e.key === 'X')) {
      if (ta.selectionStart === ta.selectionEnd) {
        e.preventDefault();
        void this.cutCurrentLine();
        return;
      }
    }
    if (mod && !e.shiftKey && !e.altKey && (e.code === 'KeyC' || e.key === 'c' || e.key === 'C')) {
      if (ta.selectionStart === ta.selectionEnd) {
        e.preventDefault();
        void this.copyCurrentLine();
        return;
      }
    }
    if (mod && (e.key === 's' || e.key === 'S')) {
      e.preventDefault();
      this.onSave?.();
      return;
    }
    if (mod && e.key === '/') {
      e.preventDefault();
      this.toggleComment();
      return;
    }
    if (mod && (e.key === 'f' || e.key === 'F')) {
      e.preventDefault();
      this.openFind();
      return;
    }
    if (mod && (e.key === '=' || e.key === '+')) {
      e.preventDefault();
      this.onZoom?.(1);
      return;
    }
    if (mod && e.key === '-') {
      e.preventDefault();
      this.onZoom?.(-1);
      return;
    }
    if (mod && (e.key === 'z' || e.key === 'Z') && !e.altKey) {
      e.preventDefault();
      if (e.shiftKey) this.redo();
      else this.undo();
      return;
    }
    if (mod && (e.key === 'y' || e.key === 'Y') && !e.altKey) {
      e.preventDefault();
      this.redo();
      return;
    }

    if (e.key === 'Tab' && !mod && !e.altKey) {
      e.preventDefault();
      this.handleTab(e.shiftKey, false);
      return;
    }

    if (e.key === 'Enter' && !mod && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      this.handleEnter();
      return;
    }

    if (e.key === 'Backspace' && !mod && !e.altKey) {
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      if (start === end && start > 0) {
        const val = ta.value;
        const prev = val[start - 1];
        const next = val[start];
        if (CLOSE_PAIRS[prev] && CLOSE_PAIRS[prev] === next) {
          e.preventDefault();
          this.applyEdit(start - 1, start + 1, '', start - 1, start - 1);
          return;
        }
        // Smart outdent backspace: remove up to one full tab stop of spaces in one keystroke
        const lineStart = val.lastIndexOf('\n', start - 1) + 1;
        const before = val.slice(lineStart, start);
        if (before.length > 0 && /^[ ]+$/.test(before)) {
          const rem = before.length % this.tabSize || this.tabSize;
          const delLen = Math.min(rem, before.length);
          e.preventDefault();
          this.applyEdit(start - delLen, start, '', start - delLen, start - delLen);
          return;
        }
      }
    }

    // Auto-close brackets and quotes (and skip-over existing closing char)
    if (!mod && !e.altKey && (CLOSE_PAIRS[e.key] || CLOSING_CHARS.has(e.key))) {
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const val = ta.value;

      if (start === end && CLOSING_CHARS.has(e.key) && val[start] === e.key) {
        e.preventDefault();
        ta.setSelectionRange(start + 1, start + 1);
        this.scheduleRender();
        return;
      }

      if (CLOSE_PAIRS[e.key]) {
        const closeCh = CLOSE_PAIRS[e.key];
        // Wrap selection cleanly
        if (start !== end) {
          e.preventDefault();
          const selected = val.slice(start, end);
          this.applyEdit(start, end, e.key + selected + closeCh, start + 1, end + 1);
          return;
        }
        // For quotes, avoid pairing immediately after an identifier character (e.g. don't)
        if ((e.key === "'" || e.key === '"') && start > 0 && /[A-Za-z0-9_]/.test(val[start - 1])) {
          return;
        }
        e.preventDefault();
        this.applyEdit(start, end, e.key + closeCh, start + 1, start + 1);
        return;
      }
    }

    // Smart outdent when typing `}` on a whitespace-only line in C/C++/Java
    if (e.key === '}' && !mod && !e.altKey && this.language !== 'python') {
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      if (start === end) {
        const val = ta.value;
        const lineStart = val.lastIndexOf('\n', start - 1) + 1;
        const before = val.slice(lineStart, start);
        const unit = ' '.repeat(this.tabSize);
        if (/^[ ]+$/.test(before) && before.length >= this.tabSize && val[start] !== '}') {
          e.preventDefault();
          this.applyEdit(start - unit.length, start, '}', start - unit.length + 1, start - unit.length + 1);
        }
      }
    }
  }

  indentUnitStr() {
    return ' '.repeat(this.tabSize);
  }

  getLineRange(val, start, end) {
    const lineStart = val.lastIndexOf('\n', start - 1) + 1;
    let effectiveEnd = end;
    if (end > start && end > lineStart && val[end - 1] === '\n') {
      effectiveEnd = end - 1;
    }
    let lineEnd = val.indexOf('\n', effectiveEnd);
    if (lineEnd === -1) lineEnd = val.length;
    return { lineStart, lineEnd };
  }

  duplicateLines(direction) {
    const ta = this.el.textarea;
    const val = ta.value;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const { lineStart, lineEnd } = this.getLineRange(val, start, end);
    const block = val.slice(lineStart, lineEnd);

    if (direction === 'down') {
      const shift = block.length + 1;
      this.applyEdit(lineEnd, lineEnd, '\n' + block, start + shift, end + shift);
    } else {
      this.applyEdit(lineStart, lineStart, block + '\n', start, end);
    }
  }

  moveLines(direction) {
    const ta = this.el.textarea;
    const val = ta.value;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const { lineStart, lineEnd } = this.getLineRange(val, start, end);
    const block = val.slice(lineStart, lineEnd);

    if (direction === 'up') {
      if (lineStart === 0) return;
      const prevStart = val.lastIndexOf('\n', lineStart - 2) + 1;
      const prevLine = val.slice(prevStart, lineStart - 1);
      const replacement = `${block}\n${prevLine}`;
      const shift = -(prevLine.length + 1);
      this.applyEdit(prevStart, lineEnd, replacement, start + shift, end + shift);
    } else {
      if (lineEnd >= val.length) return;
      const nextLineStart = lineEnd + 1;
      let nextLineEnd = val.indexOf('\n', nextLineStart);
      if (nextLineEnd === -1) nextLineEnd = val.length;
      const nextLine = val.slice(nextLineStart, nextLineEnd);
      const replacement = `${nextLine}\n${block}`;
      const shift = nextLine.length + 1;
      this.applyEdit(lineStart, nextLineEnd, replacement, start + shift, end + shift);
    }
  }

  deleteLines() {
    const ta = this.el.textarea;
    const val = ta.value;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const { lineStart, lineEnd } = this.getLineRange(val, start, end);
    const col = start - lineStart;

    let delStart = lineStart;
    let delEnd = lineEnd;
    if (lineEnd < val.length) {
      delEnd = lineEnd + 1;
    } else if (lineStart > 0) {
      delStart = lineStart - 1;
    }

    const nextVal = val.slice(0, delStart) + val.slice(delEnd);
    const newLineStart = delStart === lineStart ? lineStart : Math.max(0, nextVal.lastIndexOf('\n', Math.max(0, delStart - 1)) + 1);
    let newLineEnd = nextVal.indexOf('\n', newLineStart);
    if (newLineEnd === -1) newLineEnd = nextVal.length;
    const caret = Math.min(newLineEnd, newLineStart + col);
    this.applyEdit(delStart, delEnd, '', caret, caret);
  }

  insertBlankLine(above) {
    const ta = this.el.textarea;
    const val = ta.value;
    const pos = above ? ta.selectionStart : ta.selectionEnd;
    const { lineStart, lineEnd } = this.getLineRange(val, pos, pos);
    const lineText = val.slice(lineStart, lineEnd);
    const indent = (lineText.match(/^[ \t]*/) || [''])[0];

    if (above) {
      const insert = `${indent}\n`;
      const caret = lineStart + indent.length;
      this.applyEdit(lineStart, lineStart, insert, caret, caret);
    } else {
      const insert = `\n${indent}`;
      const caret = lineEnd + insert.length;
      this.applyEdit(lineEnd, lineEnd, insert, caret, caret);
    }
  }

  selectCurrentLine() {
    const ta = this.el.textarea;
    const val = ta.value;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const { lineStart, lineEnd } = this.getLineRange(val, start, end);
    const fullEnd = lineEnd < val.length ? lineEnd + 1 : lineEnd;

    // If the line(s) are already fully selected, extend by one more line
    if (start === lineStart && (end === fullEnd || end === lineEnd) && fullEnd < val.length) {
      let nextEnd = val.indexOf('\n', fullEnd);
      if (nextEnd === -1) nextEnd = val.length;
      else nextEnd = nextEnd + 1;
      ta.setSelectionRange(lineStart, nextEnd);
    } else {
      ta.setSelectionRange(lineStart, fullEnd);
    }
    this.scheduleRender();
  }

  selectWordOrNext() {
    const ta = this.el.textarea;
    const val = ta.value;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;

    if (start === end) {
      let ws = start;
      let we = end;
      while (ws > 0 && /[A-Za-z0-9_]/.test(val[ws - 1])) ws--;
      while (we < val.length && /[A-Za-z0-9_]/.test(val[we])) we++;
      if (ws < we) {
        ta.setSelectionRange(ws, we);
        this.scheduleRender();
      }
      return;
    }

    const query = val.slice(start, end);
    if (!query) return;
    let nextIdx = val.indexOf(query, end);
    if (nextIdx === -1) nextIdx = val.indexOf(query, 0);
    if (nextIdx !== -1) {
      ta.setSelectionRange(nextIdx, nextIdx + query.length);
      this.scrollPositionIntoView(nextIdx);
      this.scheduleRender();
    }
  }

  startMultiEditAllOccurrences() {
    const ta = this.el.textarea;
    const val = ta.value;
    let start = ta.selectionStart;
    let end = ta.selectionEnd;

    if (start === end) {
      let ws = start;
      let we = end;
      while (ws > 0 && /[A-Za-z0-9_]/.test(val[ws - 1])) ws--;
      while (we < val.length && /[A-Za-z0-9_]/.test(val[we])) we++;
      if (ws === we) return;
      start = ws;
      end = we;
    }

    const query = val.slice(start, end);
    if (!query || query.includes('\n')) return;

    const wholeWord = /^[A-Za-z0-9_]+$/.test(query);
    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = wholeWord ? new RegExp(`\\b${escaped}\\b`, 'g') : new RegExp(escaped, 'g');

    const ranges = [];
    let m;
    while ((m = re.exec(val)) !== null) {
      ranges.push({ start: m.index, end: m.index + m[0].length });
      if (ranges.length >= 500) break;
    }
    if (ranges.length === 0) return;

    let activeIdx = ranges.findIndex((r) => r.start === start && r.end === end);
    if (activeIdx === -1) {
      activeIdx = Math.max(0, ranges.findIndex((r) => start >= r.start && start <= r.end));
    }

    this.closeAutocomplete();
    this.pushHistorySnapshot(true);

    const active = ranges[activeIdx];
    this.multiEdit = {
      ranges,
      activeIdx,
      prevVal: val,
    };

    ta.setSelectionRange(active.start, active.end);
    this.updateMultiPill();
    this.scheduleRender();
  }

  isCaretInActiveOccurrence() {
    if (!this.multiEdit) return false;
    const ta = this.el.textarea;
    const active = this.multiEdit.ranges[this.multiEdit.activeIdx];
    if (!active) return false;
    return ta.selectionStart >= active.start && ta.selectionEnd <= active.end;
  }

  handleMultiEditInput() {
    const me = this.multiEdit;
    const ta = this.el.textarea;
    if (!me) return;

    const active = me.ranges[me.activeIdx];
    const prevVal = me.prevVal;
    const newVal = ta.value;

    const beforeActive = prevVal.slice(0, active.start);
    const afterActive = prevVal.slice(active.end);

    if (
      !newVal.startsWith(beforeActive) ||
      !newVal.endsWith(afterActive) ||
      newVal.length < beforeActive.length + afterActive.length
    ) {
      this.exitMultiEdit();
      this.pushHistorySnapshot(false);
      this.scheduleRender();
      this.onChange?.(newVal);
      return;
    }

    const newToken = newVal.slice(beforeActive.length, newVal.length - afterActive.length);
    if (newToken.includes('\n')) {
      this.exitMultiEdit();
      this.pushHistorySnapshot(false);
      this.scheduleRender();
      this.onChange?.(newVal);
      return;
    }

    const caretOffsetInToken = ta.selectionStart - active.start;
    const selEndOffsetInToken = ta.selectionEnd - active.start;

    // Rebuild the entire document with every occurrence replaced by newToken
    const rebuiltParts = [];
    const nextRanges = [];
    let readCursor = 0;
    let writeCursor = 0;

    for (let i = 0; i < me.ranges.length; i++) {
      const r = me.ranges[i];
      const gap = prevVal.slice(readCursor, r.start);
      rebuiltParts.push(gap, newToken);
      writeCursor += gap.length;
      nextRanges.push({ start: writeCursor, end: writeCursor + newToken.length });
      writeCursor += newToken.length;
      readCursor = r.end;
    }
    rebuiltParts.push(prevVal.slice(readCursor));
    const finalVal = rebuiltParts.join('');

    me.ranges = nextRanges;
    me.prevVal = finalVal;

    const nextActive = nextRanges[me.activeIdx];
    const nextCaretStart = Math.max(nextActive.start, Math.min(nextActive.end, nextActive.start + caretOffsetInToken));
    const nextCaretEnd = Math.max(nextCaretStart, Math.min(nextActive.end, nextActive.start + selEndOffsetInToken));

    ta.value = finalVal;
    ta.setSelectionRange(nextCaretStart, nextCaretEnd);
    this.pushHistorySnapshot(false);
    this.updateMultiPill();
    this.scheduleRender();
    this.onChange?.(finalVal);
  }

  updateMultiPill() {
    const pill = this.el?.multiPill;
    if (!pill) return;
    if (!this.multiEdit) {
      pill.hidden = true;
      return;
    }
    const count = this.multiEdit.ranges.length;
    pill.textContent = `${count} match${count === 1 ? '' : 'es'} · type to replace all · Esc`;
    pill.hidden = false;
  }

  exitMultiEdit() {
    if (!this.multiEdit) return;
    this.multiEdit = null;
    this.updateMultiPill();
    this.pushHistorySnapshot(true);
    this.scheduleRender();
  }

  async copyCurrentLine() {
    const ta = this.el.textarea;
    const val = ta.value;
    const { lineStart, lineEnd } = this.getLineRange(val, ta.selectionStart, ta.selectionEnd);
    const text = val.slice(lineStart, lineEnd < val.length ? lineEnd + 1 : lineEnd);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // ignore clipboard errors
    }
  }

  async cutCurrentLine() {
    await this.copyCurrentLine();
    this.deleteLines();
  }

  jumpToMatchingBracket() {
    const ta = this.el.textarea;
    const pair = findMatchingBracket(ta.value, ta.selectionStart, this.language);
    if (!pair) return;
    const pos = ta.selectionStart;
    const target = (pos === pair[0] || pos - 1 === pair[0]) ? pair[1] : pair[0];
    ta.setSelectionRange(target, target);
    this.scrollPositionIntoView(target);
    this.scheduleRender();
  }

  toggleBlockComment() {
    if (this.language === 'python') {
      this.toggleComment();
      return;
    }
    const ta = this.el.textarea;
    const val = ta.value;
    let start = ta.selectionStart;
    let end = ta.selectionEnd;
    if (start === end) {
      const r = this.getLineRange(val, start, end);
      start = r.lineStart;
      end = r.lineEnd;
    }
    const selected = val.slice(start, end);
    if (selected.startsWith('/*') && selected.endsWith('*/') && selected.length >= 4) {
      const inner = selected.slice(2, -2);
      const trimmed = inner.startsWith(' ') && inner.endsWith(' ') && inner.length >= 2
        ? inner.slice(1, -1)
        : inner;
      this.applyEdit(start, end, trimmed, start, start + trimmed.length);
    } else {
      const wrapped = `/* ${selected} */`;
      this.applyEdit(start, end, wrapped, start, start + wrapped.length);
    }
  }

  openGotoLine() {
    const lines = this.el.textarea.value.split('\n').length;
    this.el.gotoBar.hidden = false;
    this.el.gotoInput.max = String(lines);
    this.el.gotoInput.value = '';
    this.el.gotoInput.placeholder = `1–${lines}`;
    this.el.gotoInput.focus();
  }

  closeGotoLine() {
    this.el.gotoBar.hidden = true;
    this.el.textarea.focus();
  }

  handleTab(dedent, forceWholeLine = false) {
    const ta = this.el.textarea;
    const val = ta.value;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const unit = this.indentUnitStr();

    if (!dedent && !forceWholeLine && start === end) {
      this.applyEdit(start, end, unit, start + unit.length, start + unit.length);
      return;
    }

    const lineStart = val.lastIndexOf('\n', start - 1) + 1;
    let lineEnd = val.indexOf('\n', end);
    if (lineEnd === -1) lineEnd = val.length;
    if (end > lineStart && val[end - 1] === '\n') {
      lineEnd = end - 1;
    }

    const block = val.slice(lineStart, lineEnd);
    const lines = block.split('\n');
    let firstDelta = 0;
    let totalDelta = 0;

    const updated = lines.map((line, idx) => {
      if (!dedent) {
        if (idx === 0) firstDelta = unit.length;
        totalDelta += unit.length;
        return unit + line;
      }
      const match = line.match(/^( +|\t)/);
      if (!match) return line;
      const removeLen = match[1] === '\t' ? 1 : Math.min(this.tabSize, match[1].length);
      if (idx === 0) firstDelta = -removeLen;
      totalDelta -= removeLen;
      return line.slice(removeLen);
    }).join('\n');

    const nextStart = Math.max(lineStart, start + firstDelta);
    const nextEnd = Math.max(nextStart, end + totalDelta);
    this.applyEdit(lineStart, lineEnd, updated, nextStart, nextEnd);
  }

  handleEnter() {
    const ta = this.el.textarea;
    const val = ta.value;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const lineStart = val.lastIndexOf('\n', start - 1) + 1;
    const before = val.slice(lineStart, start);
    const indent = (before.match(/^[ \t]*/) || [''])[0];
    const prevNonSpace = before.trimEnd().slice(-1);
    const nextChar = val[end] || '';
    const unit = this.indentUnitStr();

    const opensBlock = this.language === 'python'
      ? prevNonSpace === ':'
      : prevNonSpace === '{';

    if (this.language !== 'python' && prevNonSpace === '{' && nextChar === '}') {
      const insert = `\n${indent}${unit}\n${indent}`;
      const caret = start + 1 + indent.length + unit.length;
      this.applyEdit(start, end, insert, caret, caret);
      return;
    }

    const extra = opensBlock ? unit : '';
    const insert = `\n${indent}${extra}`;
    const caret = start + insert.length;
    this.applyEdit(start, end, insert, caret, caret);
  }

  toggleComment() {
    const ta = this.el.textarea;
    const val = ta.value;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const prefix = this.language === 'python' ? '#' : '//';
    const reRemove = new RegExp(`^([ \\t]*)${prefix.replace('/', '\\/')} ?`);

    const lineStart = val.lastIndexOf('\n', start - 1) + 1;
    let lineEnd = val.indexOf('\n', end);
    if (lineEnd === -1) lineEnd = val.length;
    if (end > lineStart && val[end - 1] === '\n') lineEnd = end - 1;

    const lines = val.slice(lineStart, lineEnd).split('\n');
    const nonEmpty = lines.filter((l) => l.trim().length > 0);
    const allCommented = nonEmpty.length > 0 && nonEmpty.every((l) => reRemove.test(l));

    let firstDelta = 0;
    let totalDelta = 0;
    const updated = lines.map((line, idx) => {
      if (allCommented) {
        const m = line.match(reRemove);
        if (!m) return line;
        const delta = -(line.length - (m[1].length + line.slice(m[0].length).length));
        if (idx === 0) firstDelta = delta;
        totalDelta += delta;
        return m[1] + line.slice(m[0].length);
      }
      if (!line.trim()) return line;
      const m = line.match(/^([ \t]*)/);
      const lead = m ? m[1] : '';
      const delta = prefix.length + 1;
      if (idx === 0) firstDelta = delta;
      totalDelta += delta;
      return `${lead}${prefix} ${line.slice(lead.length)}`;
    }).join('\n');

    const nextStart = Math.max(lineStart, start + firstDelta);
    const nextEnd = Math.max(nextStart, end + totalDelta);
    this.applyEdit(lineStart, lineEnd, updated, nextStart, nextEnd);
  }

  applyEdit(from, to, insert, selStart, selEnd) {
    this.pushHistorySnapshot(true);
    const ta = this.el.textarea;
    ta.value = ta.value.slice(0, from) + insert + ta.value.slice(to);
    ta.setSelectionRange(selStart, selEnd);
    this.pushHistorySnapshot(true);
    this.scheduleRender();
    this.onChange?.(ta.value);
    if (this.findOpen) this.updateFindMatches(false);
  }

  pushHistorySnapshot(force) {
    if (this.suppressHistory) return;
    const now = Date.now();
    const ta = this.el.textarea;
    const snap = { value: ta.value, start: ta.selectionStart, end: ta.selectionEnd };
    const current = this.history[this.historyIdx];
    if (current && current.value === snap.value) {
      current.start = snap.start;
      current.end = snap.end;
      return;
    }
    if (!force && current && now - this.lastSnapshotAt < 380) {
      this.history[this.historyIdx] = snap;
      return;
    }
    this.history = this.history.slice(0, this.historyIdx + 1);
    this.history.push(snap);
    if (this.history.length > 150) {
      this.history.shift();
    }
    this.historyIdx = this.history.length - 1;
    this.lastSnapshotAt = now;
  }

  undo() {
    this.exitMultiEdit();
    if (this.historyIdx <= 0) return;
    this.historyIdx--;
    const snap = this.history[this.historyIdx];
    this.suppressHistory = true;
    this.el.textarea.value = snap.value;
    this.el.textarea.setSelectionRange(snap.start, snap.end);
    this.suppressHistory = false;
    this.scheduleRender();
    this.onChange?.(snap.value);
  }

  redo() {
    this.exitMultiEdit();
    if (this.historyIdx >= this.history.length - 1) return;
    this.historyIdx++;
    const snap = this.history[this.historyIdx];
    this.suppressHistory = true;
    this.el.textarea.value = snap.value;
    this.el.textarea.setSelectionRange(snap.start, snap.end);
    this.suppressHistory = false;
    this.scheduleRender();
    this.onChange?.(snap.value);
  }

  // -------------------- Find & Replace --------------------

  openFind() {
    this.findOpen = true;
    this.el.findBar.hidden = false;
    const ta = this.el.textarea;
    if (ta.selectionStart !== ta.selectionEnd) {
      const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
      if (!sel.includes('\n')) this.el.findInput.value = sel;
    }
    this.el.findInput.focus();
    this.el.findInput.select();
    this.updateFindMatches(true);
  }

  closeFind() {
    this.findOpen = false;
    this.el.findBar.hidden = true;
    this.el.textarea.focus();
  }

  updateFindMatches(jumpToFirst) {
    const q = this.el.findInput.value;
    const val = this.el.textarea.value;
    this.findMatches = [];
    if (!q) {
      this.el.findCount.textContent = '0/0';
      return;
    }
    const lowerVal = val.toLowerCase();
    const lowerQ = q.toLowerCase();
    let idx = 0;
    while (idx <= lowerVal.length - lowerQ.length) {
      const found = lowerVal.indexOf(lowerQ, idx);
      if (found === -1) break;
      this.findMatches.push(found);
      idx = found + Math.max(1, lowerQ.length);
      if (this.findMatches.length >= 2000) break;
    }
    if (this.findMatches.length === 0) {
      this.el.findCount.textContent = '0/0';
      return;
    }
    if (jumpToFirst) {
      this.findIndex = 0;
      this.selectFindMatch();
    } else {
      this.findIndex = Math.min(this.findIndex, this.findMatches.length - 1);
      this.el.findCount.textContent = `${this.findIndex + 1}/${this.findMatches.length}`;
    }
  }

  jumpFindMatch(delta) {
    if (this.findMatches.length === 0) return;
    this.findIndex = (this.findIndex + delta + this.findMatches.length) % this.findMatches.length;
    this.selectFindMatch();
  }

  selectFindMatch() {
    const qLen = this.el.findInput.value.length;
    const pos = this.findMatches[this.findIndex];
    if (pos === undefined) return;
    this.el.findCount.textContent = `${this.findIndex + 1}/${this.findMatches.length}`;
    const ta = this.el.textarea;
    ta.setSelectionRange(pos, pos + qLen);
    this.scrollPositionIntoView(pos);
    this.scheduleRender();
  }

  replaceCurrent() {
    const q = this.el.findInput.value;
    if (!q || this.findMatches.length === 0) return;
    const pos = this.findMatches[this.findIndex];
    const rep = this.el.replaceInput.value;
    this.applyEdit(pos, pos + q.length, rep, pos, pos + rep.length);
    this.updateFindMatches(false);
    if (this.findMatches.length > 0) this.selectFindMatch();
  }

  replaceAll() {
    const q = this.el.findInput.value;
    if (!q || this.findMatches.length === 0) return;
    const rep = this.el.replaceInput.value;
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    const nextVal = this.el.textarea.value.replace(re, rep);
    this.pushHistorySnapshot(true);
    this.el.textarea.value = nextVal;
    this.pushHistorySnapshot(true);
    this.scheduleRender();
    this.onChange?.(nextVal);
    this.updateFindMatches(false);
  }

  scrollPositionIntoView(charPos, smooth = true) {
    const ta = this.el.textarea;
    const lineIdx = ta.value.slice(0, charPos).split('\n').length - 1;
    const lh = this.getLineHeight();
    const targetTop = Math.max(0, lineIdx * lh - ta.clientHeight / 3);
    if (smooth && !this.reducedMotion && typeof ta.scrollTo === 'function') {
      ta.scrollTo({ top: targetTop, behavior: 'smooth' });
    } else {
      ta.scrollTop = targetTop;
    }
    this.syncScroll();
  }

  ensureCaretSurroundingLines(smoothJump = false) {
    const ta = this.el.textarea;
    const lineIdx = ta.value.slice(0, ta.selectionStart).split('\n').length - 1;
    const lh = this.getLineHeight();
    const caretTop = EDITOR_PAD_TOP + lineIdx * lh;
    const caretBottom = caretTop + lh;
    const margin = SURROUNDING_LINES * lh;
    const viewTop = ta.scrollTop;
    const viewBottom = viewTop + ta.clientHeight;

    let targetTop = null;
    if (caretTop - margin < viewTop) {
      targetTop = Math.max(0, caretTop - margin);
    } else if (caretBottom + margin > viewBottom) {
      targetTop = Math.max(0, caretBottom + margin - ta.clientHeight);
    }
    if (targetTop !== null) {
      if (smoothJump && !this.reducedMotion && typeof ta.scrollTo === 'function') {
        ta.scrollTo({ top: targetTop, behavior: 'smooth' });
      } else {
        ta.scrollTop = targetTop;
      }
      this.syncScroll();
    }
  }

  computeFastCaretXY(pos) {
    const ta = this.el.textarea;
    const val = ta.value;
    const clamped = Math.max(0, Math.min(val.length, pos));
    let lineIdx = 0;
    let lineStart = 0;
    for (let i = 0; i < clamped; i++) {
      if (val.charCodeAt(i) === 10) {
        lineIdx++;
        lineStart = i + 1;
      }
    }
    let visualCol = 0;
    for (let i = lineStart; i < clamped; i++) {
      if (val.charCodeAt(i) === 9) {
        visualCol += this.tabSize - (visualCol % this.tabSize);
      } else {
        visualCol++;
      }
    }
    const charW = this.getCharWidth();
    const lh = this.getLineHeight();
    return {
      x: EDITOR_PAD_LEFT + visualCol * charW - ta.scrollLeft,
      y: EDITOR_PAD_TOP + lineIdx * lh - ta.scrollTop,
      lh,
    };
  }

  updateCaret(instant = false) {
    const caretEl = this.el?.caret;
    const ta = this.el?.textarea;
    if (!caretEl || !ta) return;

    if (this.reducedMotion || !this.isFocused || ta.selectionStart !== ta.selectionEnd) {
      caretEl.classList.remove('visible');
      return;
    }

    const pos = ta.selectionStart;
    let coords;
    if (this.wordWrap) {
      const m = this.getCaretCoords();
      coords = { x: m.left, y: m.top, lh: m.lh };
    } else {
      coords = this.computeFastCaretXY(pos);
    }

    const caretH = Math.max(12, Math.round(coords.lh * 0.88));
    const yOffset = coords.y + Math.round((coords.lh - caretH) / 2);

    if (instant) {
      caretEl.classList.add('instant');
    } else {
      caretEl.classList.remove('instant');
    }

    caretEl.style.height = `${caretH}px`;
    caretEl.style.transform = `translate3d(${coords.x}px, ${yOffset}px, 0)`;
    caretEl.classList.add('visible');

    if (instant) {
      // Force transition bypass only for this frame (used during scroll/focus)
      void caretEl.offsetWidth;
      caretEl.classList.remove('instant');
    }
  }

  bumpCaretBlink() {
    const caretEl = this.el?.caret;
    if (!caretEl || this.reducedMotion) return;
    caretEl.classList.add('moving');
    if (this._blinkIdleTimer) clearTimeout(this._blinkIdleTimer);
    this._blinkIdleTimer = setTimeout(() => {
      this._blinkIdleTimer = null;
      this.el?.caret?.classList.remove('moving');
    }, 420);
  }

  // -------------------- Rendering --------------------

  getLineHeight() {
    const computed = getComputedStyle(this.el.textarea);
    const lh = parseFloat(computed.lineHeight);
    return Number.isFinite(lh) && lh > 0 ? lh : 21;
  }

  scheduleRender() {
    if (this.renderQueued) return;
    this.renderQueued = true;
    requestAnimationFrame(() => {
      this.renderQueued = false;
      this.render();
    });
  }

  render() {
    const ta = this.el.textarea;
    const code = ta.value;
    const caret = ta.selectionStart;

    const matchPair = findMatchingBracket(code, caret, this.language);
    this.lastMatchPair = matchPair;

    // Append trailing newline so <pre> height matches <textarea> when ending on an empty line
    this.el.code.innerHTML = highlightCode(code, this.language, matchPair) + '\n';
    this.el.occCode.innerHTML = this.multiEdit
      ? buildOccurrenceHtml(code, this.multiEdit.ranges, this.multiEdit.activeIdx)
      : '';
    this.el.sqCode.innerHTML = buildSquiggleHtml(code, this.diagnostics);

    const lineCount = code.split('\n').length;
    const activeLineNum = code.slice(0, caret).split('\n').length;
    const lh = this.getLineHeight();

    // Update active line band
    this.el.activeLine.style.height = `${lh}px`;
    this.el.activeLine.style.transform = `translate3d(0, ${EDITOR_PAD_TOP + (activeLineNum - 1) * lh - ta.scrollTop}px, 0)`;

    // Render subtle error/warning background bands (not for unused variables so it stays calm like VS Code)
    const diagBands = [];
    for (const [lineNum, items] of this.diagByLine.entries()) {
      const hasErr = items.some((d) => d.severity === 'error');
      const hasWarn = items.some((d) => d.severity === 'warning');
      if (!hasErr && !hasWarn) continue;
      const cls = hasErr ? 'cfed-diag-band error' : 'cfed-diag-band warning';
      const y = EDITOR_PAD_TOP + (lineNum - 1) * lh - ta.scrollTop;
      diagBands.push(`<div class="${cls}" style="height:${lh}px;transform:translate3d(0, ${y}px, 0);"></div>`);
    }
    this.el.diagLayer.innerHTML = diagBands.join('');

    // Render line numbers gutter
    const gutterParts = [];
    for (let ln = 1; ln <= lineCount; ln++) {
      const items = this.diagByLine.get(ln);
      const hasErr = items?.some((d) => d.severity === 'error');
      const hasWarn = !hasErr && items?.some((d) => d.severity === 'warning');
      const hasUnused = !hasErr && !hasWarn && items?.some((d) => d.severity === 'unused');
      const cls = [
        'cfed-ln',
        ln === activeLineNum ? 'active' : '',
        hasErr ? 'err' : hasWarn ? 'warn' : hasUnused ? 'unused' : '',
      ].filter(Boolean).join(' ');
      const title = items ? items.map((d) => d.message).join('\n').replace(/"/g, '&quot;') : '';
      gutterParts.push(`<div class="${cls}" style="height:${lh}px;line-height:${lh}px;"${title ? ` title="${title}"` : ''}>${ln}</div>`);
    }
    this.el.gutter.innerHTML = gutterParts.join('');
    this.syncScroll(false);
    this.updateCaret(false);
    this.bumpCaretBlink();
  }

  syncScroll(isScrolling = true) {
    const ta = this.el.textarea;
    this.el.highlight.scrollTop = ta.scrollTop;
    this.el.highlight.scrollLeft = ta.scrollLeft;
    this.el.occurrences.scrollTop = ta.scrollTop;
    this.el.occurrences.scrollLeft = ta.scrollLeft;
    this.el.squiggles.scrollTop = ta.scrollTop;
    this.el.squiggles.scrollLeft = ta.scrollLeft;
    this.el.gutter.scrollTop = ta.scrollTop;

    const lh = this.getLineHeight();
    const activeLineNum = ta.value.slice(0, ta.selectionStart).split('\n').length;
    if (isScrolling) this.el.activeLine.classList.add('instant');
    this.el.activeLine.style.transform = `translate3d(0, ${EDITOR_PAD_TOP + (activeLineNum - 1) * lh - ta.scrollTop}px, 0)`;
    if (isScrolling) {
      this.updateCaret(true);
      void this.el.activeLine.offsetWidth;
      this.el.activeLine.classList.remove('instant');
    }

    const bands = this.el.diagLayer.children;
    let idx = 0;
    for (const [, items] of this.diagByLine.entries()) {
      const hasErr = items.some((d) => d.severity === 'error');
      const hasWarn = items.some((d) => d.severity === 'warning');
      if (!hasErr && !hasWarn) continue;
      if (bands[idx]) {
        const lineNum = items[0].line;
        bands[idx].style.transform = `translate3d(0, ${EDITOR_PAD_TOP + (lineNum - 1) * lh - ta.scrollTop}px, 0)`;
      }
      idx++;
    }
  }

  getCharWidth() {
    if (!this._measureCtx) {
      this._measureCtx = document.createElement('canvas').getContext('2d');
    }
    const cs = getComputedStyle(this.el.textarea);
    const key = `${cs.fontSize}|${cs.fontFamily}|${cs.fontWeight}|${cs.fontVariantLigatures}`;
    if (this._charWKey !== key) {
      this._measureCtx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      this._charW = (this._measureCtx.measureText('0000000000').width / 10) || 8;
      this._charWKey = key;
    }
    return this._charW;
  }

  handleHoverDiagnostic(e) {
    if (this.diagnostics.length === 0 || this.acOpen) {
      this.hideDiagTooltip();
      return;
    }
    const ta = this.el.textarea;
    const rect = ta.getBoundingClientRect();
    const x = e.clientX - rect.left + ta.scrollLeft - 14;
    const y = e.clientY - rect.top + ta.scrollTop - 12;
    if (y < 0 || x < 0) {
      this.hideDiagTooltip();
      return;
    }
    const lh = this.getLineHeight();
    const lineNum = Math.floor(y / lh) + 1;
    const items = this.diagByLine.get(lineNum);
    if (!items || items.length === 0) {
      this.hideDiagTooltip();
      return;
    }

    const col = Math.floor(x / this.getCharWidth()) + 1;
    const exactHits = items.filter((d) => {
      const sc = Number(d.col) || 1;
      const ec = Number(d.endCol) || sc + 1;
      return col >= sc - 1 && col <= ec + 1;
    });
    const lineLevelFallback = items.filter((d) => d.severity !== 'unused');
    const shown = exactHits.length > 0 ? exactHits : lineLevelFallback;
    if (shown.length === 0) {
      this.hideDiagTooltip();
      return;
    }

    const tipKey = `${lineNum}:${shown.map((d) => `${d.severity}:${d.col}:${d.endCol}:${d.code}`).join('|')}`;
    if (this._dismissedTipKey === tipKey) {
      return;
    }

    const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const compactMsg = (raw) => {
      const lines = String(raw || '').replace(/\r/g, '').split('\n');
      let msg = lines.find((l) => l.trim() && !/^\s*(?:\/|note:|in file included|\d+\s*\|)/i.test(l)) || lines[0] || '';
      msg = msg
        .trim()
        .replace(/std::__cxx11::basic_string<char[^>]*>/g, 'string')
        .replace(/std::basic_string<char[^>]*>/g, 'string')
        .replace(/std::__[a-z0-9_]+::/g, 'std::');
      if (msg.length > 140) msg = msg.slice(0, 137) + '…';
      return msg;
    };
    const tip = this.el.diagTooltip;
    const isSameTip = this._activeTipKey === tipKey && !tip.hidden;
    this._activeTipKey = tipKey;

    if (!isSameTip) {
      tip.innerHTML = shown.slice(0, 3).map((d) => {
        const sev = d.severity === 'error' ? 'error' : d.severity === 'unused' ? 'unused' : d.severity === 'warning' ? 'warning' : 'info';
        const label = sev === 'error' ? 'Error' : sev === 'unused' ? 'Unused' : sev === 'warning' ? 'Warning' : 'Info';
        const codeHtml = d.code ? ` <span class="cfed-tip-code">[${esc(d.code)}]</span>` : '';
        return `<div class="cfed-tip-row ${sev}"><span class="cfed-tip-tag">${label}</span><span>${esc(compactMsg(d.message))}${codeHtml}</span></div>`;
      }).join('');
      tip.hidden = false;

      if (this._diagHideTimer) {
        clearTimeout(this._diagHideTimer);
        this._diagHideTimer = null;
      }

      this._diagHideTimer = setTimeout(() => {
        this._diagHideTimer = null;
        if (this._activeTipKey === tipKey) {
          this._dismissedTipKey = tipKey;
          this._activeTipKey = null;
          if (this.el?.diagTooltip) this.el.diagTooltip.hidden = true;
        }
      }, 1000);
    }

    const vpW = this.el.viewport.clientWidth || 400;
    const vpH = this.el.viewport.clientHeight || 300;
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const tipW = Math.min(340, tip.offsetWidth || 240);
    const tipH = Math.min(120, tip.offsetHeight || 36);
    const left = Math.max(8, Math.min(px + 10, vpW - tipW - 8));
    const top = py - tipH - 10 > 4 ? py - tipH - 10 : Math.min(vpH - tipH - 6, py + 18);
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  }

  hideDiagTooltip() {
    if (this._diagHideTimer) {
      clearTimeout(this._diagHideTimer);
      this._diagHideTimer = null;
    }
    this._activeTipKey = null;
    this._dismissedTipKey = null;
    if (this.el?.diagTooltip) this.el.diagTooltip.hidden = true;
  }

  // -------------------- Public API --------------------

  getValue() {
    return this.el.textarea.value;
  }

  setValue(code, { cursorOffset = null, recordHistory = false } = {}) {
    this.exitMultiEdit();
    const next = String(code ?? '');
    if (recordHistory) this.pushHistorySnapshot(true);
    this.el.textarea.value = next;
    const pos = cursorOffset !== null
      ? Math.max(0, Math.min(next.length, cursorOffset))
      : 0;
    this.el.textarea.setSelectionRange(pos, pos);
    if (recordHistory) {
      this.pushHistorySnapshot(true);
    } else {
      this.history = [{ value: next, start: pos, end: pos }];
      this.historyIdx = 0;
    }
    this.clearDiagnostics();
    this.scheduleRender();
    if (cursorOffset !== null && pos > 0) {
      requestAnimationFrame(() => {
        if (this.el?.textarea) this.scrollPositionIntoView(pos);
      });
    }
  }

  insertAtCursor(snippet) {
    const ta = this.el.textarea;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const text = String(snippet ?? '');
    this.applyEdit(start, end, text, start + text.length, start + text.length);
    ta.focus();
  }

  setLanguage(language) {
    this.language = language;
    this.scheduleRender();
  }

  setTheme(theme) {
    this.theme = theme;
    this.scheduleRender();
  }

  setTabSize(tabSize) {
    this.tabSize = Number(tabSize) === 2 ? 2 : 4;
    this.applyOptions();
  }

  setWordWrap(enabled) {
    this.wordWrap = Boolean(enabled);
    this.applyOptions();
  }

  setAutoSuggest(enabled) {
    this.autoSuggest = enabled !== false;
    if (!this.autoSuggest) this.closeAutocomplete();
  }

  setSnippets(items) {
    this.customSnippets = Array.isArray(items) ? items : [];
  }

  // -------------------- Autocomplete Popup --------------------

  maybeTriggerAutocomplete(force, typedData) {
    if (!force && !this.autoSuggest) {
      this.closeAutocomplete();
      return;
    }
    const ta = this.el.textarea;
    if (ta.selectionStart !== ta.selectionEnd) {
      this.closeAutocomplete();
      return;
    }

    const code = ta.value;
    const caret = ta.selectionStart;
    const ctx = getCompletionContext(code, caret);

    const typedWordChar = /^[A-Za-z0-9_]$/.test(typedData);
    const typedTrigger = typedData === '.' || typedData === '>' || typedData === ':';

    if (!force) {
      if (ctx.isMember && (typedTrigger || ctx.prefix.length >= 1)) {
        // show member suggestions right after `.`, `->`, `::`
      } else if (typedWordChar && ctx.prefix.length >= 2) {
        // show identifier/snippet suggestions after 2+ chars
      } else {
        this.closeAutocomplete();
        return;
      }
    }

    // 1. Instant local suggestions (0ms): user VS Code snippets + macros + local words + clean STL
    const { items: localItems } = getLocalSuggestions(code, caret, this.language, this.customSnippets);
    this.acCtx = ctx;
    this.acItems = localItems;
    this.acIndex = 0;

    if (localItems.length > 0) {
      this.acOpen = true;
      this.renderAutocompletePopup();
    } else if (!force) {
      this.closeAutocomplete();
    }

    // 2. Debounced clangd LSP upgrade (C++ / C)
    if (this.acTimer) clearTimeout(this.acTimer);
    if (this.onCompleteRequest && (this.language === 'cpp' || this.language === 'c')) {
      const seq = ++this.acSeq;
      const beforeLines = code.slice(0, caret).split('\n');
      const line = beforeLines.length - 1;
      const character = beforeLines[beforeLines.length - 1].length;
      const delay = ctx.isMember ? 50 : 120;

      this.acTimer = setTimeout(async () => {
        const res = await this.onCompleteRequest({ code, line, character, language: this.language });
        if (seq !== this.acSeq) return;
        if (!res?.ok || !Array.isArray(res.items) || res.items.length === 0) return;

        // Re-check caret context hasn't jumped wildly
        const nowCtx = getCompletionContext(this.el.textarea.value, this.el.textarea.selectionStart);
        const merged = mergeSuggestions(res.items, localItems, nowCtx.prefix);
        if (merged.length === 0) return;
        this.acCtx = nowCtx;
        this.acItems = merged;
        this.acIndex = 0;
        this.acOpen = true;
        this.renderAutocompletePopup();
      }, delay);
    }
  }

  getCaretCoords() {
    const ta = this.el.textarea;
    const mirror = this.el.mirror;
    const caret = ta.selectionStart;
    const cs = getComputedStyle(ta);

    mirror.style.width = `${ta.clientWidth}px`;
    mirror.style.fontFamily = cs.fontFamily;
    mirror.style.fontSize = cs.fontSize;
    mirror.style.lineHeight = cs.lineHeight;
    mirror.style.padding = cs.padding;
    mirror.style.tabSize = cs.tabSize;
    mirror.style.whiteSpace = this.wordWrap ? 'pre-wrap' : 'pre';
    mirror.style.overflowWrap = this.wordWrap ? 'break-word' : 'normal';

    const before = ta.value.slice(0, caret);
    mirror.textContent = before;
    const marker = document.createElement('span');
    marker.textContent = '|';
    mirror.appendChild(marker);

    const left = marker.offsetLeft - ta.scrollLeft;
    const top = marker.offsetTop - ta.scrollTop;
    const lh = this.getLineHeight();
    return { left, top, lh };
  }

  renderAutocompletePopup() {
    const popup = this.el.acPopup;
    if (!this.acOpen || this.acItems.length === 0) {
      popup.hidden = true;
      return;
    }

    const esc = (s) => String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    const rows = this.acItems.map((item, idx) => {
      const active = idx === this.acIndex ? ' active' : '';
      const badgeCls = item.kind || 'sym';
      const badgeTxt = item.kind === 'fn' ? 'f' : item.kind === 'ty' ? 'T' : item.kind === 'snip' ? 'S' : item.kind === 'macro' ? 'M' : item.kind === 'kw' ? 'K' : item.kind === 'var' ? 'v' : item.kind === 'word' ? 'w' : '•';
      return (
        `<button type="button" class="cfed-ac-item${active}" data-ac-idx="${idx}" role="option" aria-selected="${idx === this.acIndex}">` +
        `<span class="cfed-ac-badge ${badgeCls}">${badgeTxt}</span>` +
        `<span class="cfed-ac-label">${esc(item.label)}</span>` +
        `<span class="cfed-ac-detail">${esc(item.detail || '')}</span>` +
        `</button>`
      );
    }).join('');

    popup.innerHTML = rows;
    popup.hidden = false;

    popup.querySelectorAll('[data-ac-idx]').forEach((btn) => {
      btn.addEventListener('mousedown', (e) => {
        e.preventDefault(); // keep focus in textarea
        const idx = Number(btn.getAttribute('data-ac-idx'));
        this.acceptAutocomplete(idx);
      });
    });

    // Position right under the caret (flip upward if near bottom)
    const { left, top, lh } = this.getCaretCoords();
    const vpW = this.el.viewport.clientWidth || 400;
    const vpH = this.el.viewport.clientHeight || 300;
    const popW = Math.min(320, vpW - 16);
    const popH = Math.min(popup.scrollHeight || 180, 220);

    const clampedLeft = Math.max(8, Math.min(left, vpW - popW - 8));
    const belowTop = top + lh + 2;
    const placedTop = (belowTop + popH > vpH - 8 && top - popH - 2 > 4)
      ? top - popH - 2
      : Math.max(4, Math.min(belowTop, vpH - popH - 6));

    popup.style.left = `${clampedLeft}px`;
    popup.style.top = `${placedTop}px`;
    popup.style.maxWidth = `${popW}px`;

    const activeEl = popup.querySelector('.cfed-ac-item.active');
    if (activeEl) activeEl.scrollIntoView({ block: 'nearest' });
  }

  acceptAutocomplete(index) {
    const item = this.acItems[index];
    if (!item) {
      this.closeAutocomplete();
      return;
    }
    const ta = this.el.textarea;
    const ctx = getCompletionContext(ta.value, ta.selectionStart);
    let insertText = item.insertText ?? item.label;
    let caretPos;

    if (item.source === 'vscode' && typeof item.snippetBody === 'string') {
      const lineStart = ta.value.lastIndexOf('\n', ctx.start - 1) + 1;
      const lineIndent = (ta.value.slice(lineStart, ctx.start).match(/^[ \t]*/) || [''])[0];
      const expanded = expandSnippetBody(item.snippetBody, lineIndent);
      insertText = expanded.text;
      caretPos = ctx.start + expanded.cursorOffset;
    } else {
      caretPos = ctx.start + insertText.length - (item.cursorBack || 0);
    }

    this.closeAutocomplete();
    this.applyEdit(ctx.start, ctx.end, insertText, caretPos, caretPos);
    ta.focus();
  }

  closeAutocomplete() {
    this.acSeq++;
    if (this.acTimer) {
      clearTimeout(this.acTimer);
      this.acTimer = null;
    }
    this.acOpen = false;
    this.acItems = [];
    this.acIndex = 0;
    if (this.el?.acPopup) this.el.acPopup.hidden = true;
  }

  setDiagnostics(items) {
    this.diagnostics = Array.isArray(items) ? items : [];
    this.diagByLine = new Map();
    for (const d of this.diagnostics) {
      const ln = Math.max(1, Number(d.line) || 1);
      if (!this.diagByLine.has(ln)) this.diagByLine.set(ln, []);
      this.diagByLine.get(ln).push(d);
    }
    this.scheduleRender();
  }

  clearDiagnostics() {
    this.diagnostics = [];
    this.diagByLine = new Map();
    this.scheduleRender();
  }

  goToLine(lineNum) {
    const ta = this.el.textarea;
    const lines = ta.value.split('\n');
    const target = Math.max(1, Math.min(lines.length, Number(lineNum) || 1));
    let pos = 0;
    for (let i = 0; i < target - 1; i++) pos += lines[i].length + 1;
    ta.focus();
    ta.setSelectionRange(pos, pos);
    this.scrollPositionIntoView(pos);
    this.scheduleRender();
  }

  focus() {
    this.el.textarea.focus();
  }

  destroy() {
    this.resizeObs?.disconnect();
    this._mqlReduced?.removeEventListener?.('change', this._onReducedMotionChange);
    if (this._blinkIdleTimer) clearTimeout(this._blinkIdleTimer);
    if (this._diagHideTimer) clearTimeout(this._diagHideTimer);
    if (this.acTimer) clearTimeout(this.acTimer);
  }
}
return { CodeEditor };
})();

// --- extension/src/cf/submitter.js ---
const __mod_7 = (() => {
/**
 * Fetches live compiler options from the Codeforces submit page (read-only GET).
 */
async function fetchCfCompilers(submitUrl) {
  try {
    const res = await fetch(submitUrl, { credentials: 'include' });
    if (!res.ok) return [];
    const html = await res.text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const select = doc.querySelector('select[name="programTypeId"]');
    if (!select) return [];
    return Array.from(select.options)
      .map((opt) => ({
        value: String(opt.value),
        label: (opt.textContent || '').trim(),
      }))
      .filter((o) => o.value && o.label);
  } catch {
    return [];
  }
}

function formatVerdictLabel(verdict, passedTestCount) {
  const testNum = Number.isFinite(passedTestCount) ? passedTestCount + 1 : null;
  switch (verdict) {
    case 'OK':
      return { short: 'AC', label: 'Accepted', cls: 'ac', terminal: true };
    case 'WRONG_ANSWER':
      return { short: 'WA', label: testNum ? `Wrong answer on test ${testNum}` : 'Wrong answer', cls: 'wa', terminal: true };
    case 'TIME_LIMIT_EXCEEDED':
      return { short: 'TLE', label: testNum ? `Time limit exceeded on test ${testNum}` : 'Time limit exceeded', cls: 'tle', terminal: true };
    case 'MEMORY_LIMIT_EXCEEDED':
      return { short: 'MLE', label: testNum ? `Memory limit exceeded on test ${testNum}` : 'Memory limit exceeded', cls: 'mle', terminal: true };
    case 'RUNTIME_ERROR':
      return { short: 'RE', label: testNum ? `Runtime error on test ${testNum}` : 'Runtime error', cls: 're', terminal: true };
    case 'COMPILATION_ERROR':
      return { short: 'CE', label: 'Compilation error', cls: 'ce', terminal: true };
    case 'IDLENESS_LIMIT_EXCEEDED':
      return { short: 'ILE', label: testNum ? `Idleness limit exceeded on test ${testNum}` : 'Idleness limit exceeded', cls: 'tle', terminal: true };
    case 'PRESENTATION_ERROR':
      return { short: 'PE', label: testNum ? `Presentation error on test ${testNum}` : 'Presentation error', cls: 'wa', terminal: true };
    case 'CHALLENGED':
      return { short: 'HACK', label: 'Hacked', cls: 'wa', terminal: true };
    case 'PARTIAL':
      return { short: 'PT', label: 'Partial', cls: 'mle', terminal: true };
    case 'TESTING':
      return { short: '...', label: testNum ? `Running on test ${testNum}` : 'Running…', cls: 'running', terminal: false };
    case 'FAILED':
      return { short: 'FAIL', label: 'Judgement failed', cls: 're', terminal: true };
    case 'SKIPPED':
      return { short: 'SKIP', label: 'Skipped', cls: 'idle', terminal: true };
    default:
      return { short: '…', label: verdict || 'In queue…', cls: 'running', terminal: false };
  }
}

async function pollViaApi(problem, submissionId) {
  if (!problem.handle || problem.kind === 'gym' || problem.kind === 'group' || problem.kind === 'edu') {
    return null;
  }
  try {
    const url = `https://codeforces.com/api/user.status?handle=${encodeURIComponent(problem.handle)}&from=1&count=15`;
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.status !== 'OK' || !Array.isArray(data.result)) return null;

    let sub = null;
    if (submissionId) {
      sub = data.result.find((s) => String(s.id) === String(submissionId));
    }
    if (!sub) {
      sub = data.result.find(
        (s) => String(s.contestId) === String(problem.contestId) &&
               String(s.problem?.index || '').toUpperCase() === String(problem.index).toUpperCase()
      );
    }
    if (!sub) return null;

    const info = formatVerdictLabel(sub.verdict, sub.passedTestCount);
    return {
      submissionId: String(sub.id),
      verdict: sub.verdict || 'TESTING',
      label: info.label,
      short: info.short,
      cls: info.cls,
      terminal: info.terminal,
      timeMs: sub.timeConsumedMillis ?? null,
      memoryBytes: sub.memoryConsumedBytes ?? null,
      url: `${problem.submissionBaseUrl}/${sub.id}`,
      language: sub.programmingLanguage || '',
    };
  } catch {
    return null;
  }
}

function classifyHtmlVerdict(text) {
  const lower = (text || '').toLowerCase();
  if (!lower || lower.includes('in queue') || lower.includes('running') || lower.includes('judging') || lower.includes('pending')) {
    return { cls: 'running', short: '…', terminal: false };
  }
  if (lower.includes('accepted') || lower.includes('pretests passed')) {
    return { cls: 'ac', short: 'AC', terminal: true };
  }
  if (lower.includes('wrong answer')) return { cls: 'wa', short: 'WA', terminal: true };
  if (lower.includes('time limit')) return { cls: 'tle', short: 'TLE', terminal: true };
  if (lower.includes('memory limit')) return { cls: 'mle', short: 'MLE', terminal: true };
  if (lower.includes('runtime error')) return { cls: 're', short: 'RE', terminal: true };
  if (lower.includes('compilation error')) return { cls: 'ce', short: 'CE', terminal: true };
  if (lower.includes('idleness limit')) return { cls: 'tle', short: 'ILE', terminal: true };
  if (lower.includes('hacked')) return { cls: 'wa', short: 'HACK', terminal: true };
  if (lower.includes('skipped')) return { cls: 'idle', short: 'SKIP', terminal: true };
  return { cls: 'idle', short: 'CF', terminal: true };
}

async function pollViaHtml(problem, submissionId) {
  try {
    const res = await fetch(problem.mySubmissionsUrl, {
      credentials: 'include',
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const html = await res.text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const row = submissionId
      ? doc.querySelector(`tr[data-submission-id="${CSS.escape(String(submissionId))}"]`)
      : doc.querySelector('table.status-frame-datatable tr[data-submission-id]');
    if (!row) return null;

    const id = row.getAttribute('data-submission-id') || submissionId;
    const verdictEl = row.querySelector('td.status-verdict-cell');
    const timeEl = row.querySelector('td.time-consumed-cell');
    const memEl = row.querySelector('td.memory-consumed-cell');
    const langEl = row.querySelector('td:nth-child(5)');
    const verdictText = (verdictEl?.textContent || '').replace(/\s+/g, ' ').trim();
    const timeMatch = (timeEl?.textContent || '').match(/(\d+)\s*ms/i);
    const memMatch = (memEl?.textContent || '').match(/(\d+)\s*kb/i);
    const info = classifyHtmlVerdict(verdictText);

    return {
      submissionId: id ? String(id) : null,
      verdict: verdictText,
      label: verdictText || 'In queue…',
      short: info.short,
      cls: info.cls,
      terminal: info.terminal,
      timeMs: timeMatch ? Number(timeMatch[1]) : null,
      memoryBytes: memMatch ? Number(memMatch[1]) * 1024 : null,
      url: id ? `${problem.submissionBaseUrl}/${id}` : problem.mySubmissionsUrl,
      language: (langEl?.textContent || '').trim(),
    };
  } catch {
    return null;
  }
}

function startVerdictPolling({ problem, submissionId, onUpdate, signal }) {
  let attempt = 0;
  let stopped = false;

  const stop = () => {
    stopped = true;
  };
  if (signal) {
    signal.addEventListener('abort', stop, { once: true });
  }

  const tick = async () => {
    if (stopped) return;
    attempt++;
    const status = (await pollViaApi(problem, submissionId)) || (await pollViaHtml(problem, submissionId));
    if (stopped) return;

    if (status) {
      onUpdate(status);
      if (status.terminal) return;
    }

    if (attempt >= 70) {
      onUpdate({
        submissionId,
        cls: 'idle',
        short: '…',
        label: 'Still judging — check status page',
        terminal: true,
        url: submissionId ? `${problem.submissionBaseUrl}/${submissionId}` : problem.mySubmissionsUrl,
      });
      return;
    }

    const delay = attempt <= 12 ? 1800 : attempt <= 30 ? 2800 : 4200;
    setTimeout(tick, delay);
  };

  // Start quickly so "Running on test X" appears almost immediately
  setTimeout(tick, 900);
  return stop;
}

function readBlockText(el) {
  if (!el) return '';
  return (el.textContent || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

/**
 * Fetches and parses a Codeforces submission page (same-origin, logged-in cookies).
 * Returns submitted source code, summary verdict, and any exposed judge test cases.
 */
async function fetchSubmissionDetails(submissionUrl) {
  const res = await fetch(submissionUrl, { credentials: 'include', cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} loading submission`);
  }
  const html = await res.text();
  const doc = new DOMParser().parseFromString(html, 'text/html');

  // Extract metadata table row if present
  const tableRow = doc.querySelector('table.status-frame-datatable tr[data-submission-id], table.table-form tr');
  let verdict = '';
  let time = '';
  let memory = '';
  let language = '';
  if (tableRow) {
    const vEl = doc.querySelector('.verdict-accepted, .verdict-rejected, .verdict-waiting, td.status-verdict-cell');
    if (vEl) verdict = vEl.textContent.replace(/\s+/g, ' ').trim();
    const cells = doc.querySelectorAll('table tr td');
    for (const c of cells) {
      const txt = c.textContent.replace(/\s+/g, ' ').trim();
      if (!time && /^\d+\s*ms$/i.test(txt)) time = txt;
      if (!memory && /^\d+\s*KB$/i.test(txt)) memory = txt;
    }
  }
  const sourceEl = doc.querySelector('#program-source-text, pre.program-source');
  const source = sourceEl ? readBlockText(sourceEl) : '';

  // Extract compiler message (if Compilation Error)
  const ceEl = doc.querySelector('.roundbox .file .text pre, div.compile-error pre, .compiler-output');
  const compilerMessage = ceEl ? readBlockText(ceEl).trim() : '';

  // Extract exposed judge test cases (available for practice/past contests)
  const tests = [];
  const boxes = doc.querySelectorAll('.roundbox');
  for (const box of boxes) {
    const captionEl = box.querySelector(':scope > .caption');
    const caption = captionEl ? captionEl.textContent.replace(/\s+/g, ' ').trim() : '';
    const inPre = box.querySelector('.file.input-view .text pre');
    const outPre = box.querySelector('.file.output-view .text pre');
    const ansPre = box.querySelector('.file.answer-view .text pre');
    const chkPre = box.querySelector('.file.checker-comment-view .text pre');
    if (!inPre && !outPre && !ansPre && !chkPre) continue;

    const testNumMatch = caption.match(/Test:\s*#?(\d+)/i);
    const verdictMatch = caption.match(/verdict:\s*([A-Z_]+)/i);
    tests.push({
      index: testNumMatch ? Number(testNumMatch[1]) : tests.length + 1,
      caption,
      verdict: verdictMatch ? verdictMatch[1] : '',
      input: readBlockText(inPre),
      output: readBlockText(outPre),
      answer: readBlockText(ansPre),
      checker: readBlockText(chkPre),
    });
  }

  return {
    url: submissionUrl,
    verdict,
    time,
    memory,
    language,
    source,
    compilerMessage,
    tests,
    hasTestDetails: tests.length > 0,
  };
}
return { fetchCfCompilers, formatVerdictLabel, startVerdictPolling, fetchSubmissionDetails };
})();

// --- extension/src/ui/diffView.js ---
const __mod_8 = (() => {
function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normLines(str) {
  return String(str ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
}

/**
 * Renders a compact side-by-side or stacked line comparison highlighting mismatched lines.
 */
function renderDiffHtml(expectedRaw, actualRaw) {
  const expLines = normLines(expectedRaw);
  const actLines = normLines(actualRaw);

  // Drop single trailing empty element produced by trailing newline for cleaner visual rows
  if (expLines.length > 0 && expLines[expLines.length - 1] === '') expLines.pop();
  if (actLines.length > 0 && actLines[actLines.length - 1] === '') actLines.pop();

  const maxLines = Math.min(Math.max(expLines.length, actLines.length), 200);
  const rows = [];
  let allMatch = expLines.length === actLines.length;

  for (let i = 0; i < maxLines; i++) {
    const e = expLines[i];
    const a = actLines[i];
    const same = (e ?? null) === (a ?? null);
    if (!same) allMatch = false;
    rows.push(
      `<tr class="${same ? 'diff-eq' : 'diff-neq'}">` +
      `<td class="diff-ln">${i + 1}</td>` +
      `<td class="diff-cell diff-exp">${e === undefined ? '<span class="diff-empty">—</span>' : highlightInlineDiff(e, a)}</td>` +
      `<td class="diff-cell diff-act">${a === undefined ? '<span class="diff-empty">—</span>' : highlightInlineDiff(a, e)}</td>` +
      `</tr>`
    );
  }

  const extra = Math.max(expLines.length, actLines.length) - maxLines;
  const extraNote = extra > 0
    ? `<div class="diff-more">… ${extra} more line(s) hidden</div>`
    : '';

  return (
    `<div class="diff-wrap${allMatch ? ' diff-all-match' : ''}">` +
    `<table class="diff-table">` +
    `<thead><tr><th class="diff-ln">#</th><th>Expected</th><th>Actual</th></tr></thead>` +
    `<tbody>${rows.join('')}</tbody>` +
    `</table>${extraNote}</div>`
  );
}

function highlightInlineDiff(line, other) {
  if (other === undefined || line === other) {
    return escapeHtml(line) || '&nbsp;';
  }
  // Find common prefix and suffix to spotlight the changed slice
  let prefix = 0;
  const minLen = Math.min(line.length, other.length);
  while (prefix < minLen && line[prefix] === other[prefix]) prefix++;

  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    line[line.length - 1 - suffix] === other[other.length - 1 - suffix]
  ) {
    suffix++;
  }

  const before = escapeHtml(line.slice(0, prefix));
  const mid = escapeHtml(line.slice(prefix, line.length - suffix));
  const after = escapeHtml(line.slice(line.length - suffix));
  if (!mid) {
    return `${before}<mark class="diff-mark diff-mark-gap">&nbsp;</mark>${after}` || '&nbsp;';
  }
  return `${before}<mark class="diff-mark">${mid}</mark>${after}`;
}
return { escapeHtml, renderDiffHtml };
})();

// --- extension/src/ui/tokens.js ---
const __mod_9 = (() => {
// Generated by vendor.mjs from Radix Colors 3.0.0 (MIT), Open Props 1.7.23 (MIT). Do not edit.
const SCALES_DARK = `
  --slate-1: #111113; --slate-2: #18191b; --slate-3: #212225; --slate-4: #272a2d; --slate-5: #2e3135; --slate-6: #363a3f; --slate-7: #43484e; --slate-8: #5a6169; --slate-9: #696e77; --slate-10: #777b84; --slate-11: #b0b4ba; --slate-12: #edeef0;
  --indigo-1: #11131f; --indigo-2: #141726; --indigo-3: #182449; --indigo-4: #1d2e62; --indigo-5: #253974; --indigo-6: #304384; --indigo-7: #3a4f97; --indigo-8: #435db1; --indigo-9: #3e63dd; --indigo-10: #5472e4; --indigo-11: #9eb1ff; --indigo-12: #d6e1ff;
  --green-1: #0e1512; --green-2: #121b17; --green-3: #132d21; --green-4: #113b29; --green-5: #174933; --green-6: #20573e; --green-7: #28684a; --green-8: #2f7c57; --green-9: #30a46c; --green-10: #33b074; --green-11: #3dd68c; --green-12: #b1f1cb;
  --red-1: #191111; --red-2: #201314; --red-3: #3b1219; --red-4: #500f1c; --red-5: #611623; --red-6: #72232d; --red-7: #8c333a; --red-8: #b54548; --red-9: #e5484d; --red-10: #ec5d5e; --red-11: #ff9592; --red-12: #ffd1d9;
  --amber-1: #16120c; --amber-2: #1d180f; --amber-3: #302008; --amber-4: #3f2700; --amber-5: #4d3000; --amber-6: #5c3d05; --amber-7: #714f19; --amber-8: #8f6424; --amber-9: #ffc53d; --amber-10: #ffd60a; --amber-11: #ffca16; --amber-12: #ffe7b3;
  --orange-1: #17120e; --orange-2: #1e160f; --orange-3: #331e0b; --orange-4: #462100; --orange-5: #562800; --orange-6: #66350c; --orange-7: #7e451d; --orange-8: #a35829; --orange-9: #f76b15; --orange-10: #ff801f; --orange-11: #ffa057; --orange-12: #ffe0c2;
  --purple-1: #18111b; --purple-2: #1e1523; --purple-3: #301c3b; --purple-4: #3d224e; --purple-5: #48295c; --purple-6: #54346b; --purple-7: #664282; --purple-8: #8457aa; --purple-9: #8e4ec6; --purple-10: #9a5cd0; --purple-11: #d19dff; --purple-12: #ecd9fa;
  --cyan-1: #0b161a; --cyan-2: #101b20; --cyan-3: #082c36; --cyan-4: #003848; --cyan-5: #004558; --cyan-6: #045468; --cyan-7: #12677e; --cyan-8: #11809c; --cyan-9: #00a2c7; --cyan-10: #23afd0; --cyan-11: #4ccce6; --cyan-12: #b6ecf7;
  --crimson-1: #191114; --crimson-2: #201318; --crimson-3: #381525; --crimson-4: #4d122f; --crimson-5: #5c1839; --crimson-6: #6d2545; --crimson-7: #873356; --crimson-8: #b0436e; --crimson-9: #e93d82; --crimson-10: #ee518a; --crimson-11: #ff92ad; --crimson-12: #fdd3e8;
  --slate-a1: #00000000; --slate-a2: #d8f4f609; --slate-a3: #ddeaf814; --slate-a4: #d3edf81d; --slate-a5: #d9edfe25; --slate-a6: #d6ebfd30; --slate-a7: #d9edff40; --slate-a8: #d9edff5d; --slate-a9: #dfebfd6d; --slate-a10: #e5edfd7b; --slate-a11: #f1f7feb5; --slate-a12: #fcfdffef;
  --indigo-a1: #1133ff0f; --indigo-a2: #3354fa17; --indigo-a3: #2f62ff3c; --indigo-a4: #3566ff57; --indigo-a5: #4171fd6b; --indigo-a6: #5178fd7c; --indigo-a7: #5a7fff90; --indigo-a8: #5b81feac; --indigo-a9: #4671ffdb; --indigo-a10: #5c7efee3; --indigo-a11: #9eb1ff; --indigo-a12: #d6e1ff;
  --green-a1: #00de4505; --green-a2: #29f99d0b; --green-a3: #22ff991e; --green-a4: #11ff992d; --green-a5: #2bffa23c; --green-a6: #44ffaa4b; --green-a7: #50fdac5e; --green-a8: #54ffad73; --green-a9: #44ffa49e; --green-a10: #43fea4ab; --green-a11: #46fea5d4; --green-a12: #bbffd7f0;
  --red-a1: #f4121209; --red-a2: #f22f3e11; --red-a3: #ff173f2d; --red-a4: #fe0a3b44; --red-a5: #ff204756; --red-a6: #ff3e5668; --red-a7: #ff536184; --red-a8: #ff5d61b0; --red-a9: #fe4e54e4; --red-a10: #ff6465eb; --red-a11: #ff9592; --red-a12: #ffd1d9;
  --amber-a1: #e63c0006; --amber-a2: #fd9b000d; --amber-a3: #fa820022; --amber-a4: #fc820032; --amber-a5: #fd8b0041; --amber-a6: #fd9b0051; --amber-a7: #ffab2567; --amber-a8: #ffae3587; --amber-a9: #ffc53d; --amber-a10: #ffd60a; --amber-a11: #ffca16; --amber-a12: #ffe7b3;
  --orange-a1: #ec360007; --orange-a2: #fe6d000e; --orange-a3: #fb6a0025; --orange-a4: #ff590039; --orange-a5: #ff61004a; --orange-a6: #fd75045c; --orange-a7: #ff832c75; --orange-a8: #fe84389d; --orange-a9: #fe6d15f7; --orange-a10: #ff801f; --orange-a11: #ffa057; --orange-a12: #ffe0c2;
`;
const SCALES_LIGHT = `
  --slate-1: #fcfcfd; --slate-2: #f9f9fb; --slate-3: #f0f0f3; --slate-4: #e8e8ec; --slate-5: #e0e1e6; --slate-6: #d9d9e0; --slate-7: #cdced6; --slate-8: #b9bbc6; --slate-9: #8b8d98; --slate-10: #80838d; --slate-11: #60646c; --slate-12: #1c2024;
  --indigo-1: #fdfdfe; --indigo-2: #f7f9ff; --indigo-3: #edf2fe; --indigo-4: #e1e9ff; --indigo-5: #d2deff; --indigo-6: #c1d0ff; --indigo-7: #abbdf9; --indigo-8: #8da4ef; --indigo-9: #3e63dd; --indigo-10: #3358d4; --indigo-11: #3a5bc7; --indigo-12: #1f2d5c;
  --green-1: #fbfefc; --green-2: #f4fbf6; --green-3: #e6f6eb; --green-4: #d6f1df; --green-5: #c4e8d1; --green-6: #adddc0; --green-7: #8eceaa; --green-8: #5bb98b; --green-9: #30a46c; --green-10: #2b9a66; --green-11: #218358; --green-12: #193b2d;
  --red-1: #fffcfc; --red-2: #fff7f7; --red-3: #feebec; --red-4: #ffdbdc; --red-5: #ffcdce; --red-6: #fdbdbe; --red-7: #f4a9aa; --red-8: #eb8e90; --red-9: #e5484d; --red-10: #dc3e42; --red-11: #ce2c31; --red-12: #641723;
  --amber-1: #fefdfb; --amber-2: #fefbe9; --amber-3: #fff7c2; --amber-4: #ffee9c; --amber-5: #fbe577; --amber-6: #f3d673; --amber-7: #e9c162; --amber-8: #e2a336; --amber-9: #ffc53d; --amber-10: #ffba18; --amber-11: #ab6400; --amber-12: #4f3422;
  --orange-1: #fefcfb; --orange-2: #fff7ed; --orange-3: #ffefd6; --orange-4: #ffdfb5; --orange-5: #ffd19a; --orange-6: #ffc182; --orange-7: #f5ae73; --orange-8: #ec9455; --orange-9: #f76b15; --orange-10: #ef5f00; --orange-11: #cc4e00; --orange-12: #582d1d;
  --purple-1: #fefcfe; --purple-2: #fbf7fe; --purple-3: #f7edfe; --purple-4: #f2e2fc; --purple-5: #ead5f9; --purple-6: #e0c4f4; --purple-7: #d1afec; --purple-8: #be93e4; --purple-9: #8e4ec6; --purple-10: #8347b9; --purple-11: #8145b5; --purple-12: #402060;
  --cyan-1: #fafdfe; --cyan-2: #f2fafb; --cyan-3: #def7f9; --cyan-4: #caf1f6; --cyan-5: #b5e9f0; --cyan-6: #9ddde7; --cyan-7: #7dcedc; --cyan-8: #3db9cf; --cyan-9: #00a2c7; --cyan-10: #0797b9; --cyan-11: #107d98; --cyan-12: #0d3c48;
  --crimson-1: #fffcfd; --crimson-2: #fef7f9; --crimson-3: #ffe9f0; --crimson-4: #fedce7; --crimson-5: #facedd; --crimson-6: #f3bed1; --crimson-7: #eaacc3; --crimson-8: #e093b2; --crimson-9: #e93d82; --crimson-10: #df3478; --crimson-11: #cb1d63; --crimson-12: #621639;
  --slate-a1: #00005503; --slate-a2: #00005506; --slate-a3: #0000330f; --slate-a4: #00002d17; --slate-a5: #0009321f; --slate-a6: #00002f26; --slate-a7: #00062e32; --slate-a8: #00083046; --slate-a9: #00051d74; --slate-a10: #00071b7f; --slate-a11: #0007149f; --slate-a12: #000509e3;
  --indigo-a1: #00008002; --indigo-a2: #0040ff08; --indigo-a3: #0047f112; --indigo-a4: #0044ff1e; --indigo-a5: #0044ff2d; --indigo-a6: #003eff3e; --indigo-a7: #0037ed54; --indigo-a8: #0034dc72; --indigo-a9: #0031d2c1; --indigo-a10: #002ec9cc; --indigo-a11: #002bb7c5; --indigo-a12: #001046e0;
  --green-a1: #00c04004; --green-a2: #00a32f0b; --green-a3: #00a43319; --green-a4: #00a83829; --green-a5: #019c393b; --green-a6: #00963c52; --green-a7: #00914071; --green-a8: #00924ba4; --green-a9: #008f4acf; --green-a10: #008647d4; --green-a11: #00713fde; --green-a12: #002616e6;
  --red-a1: #ff000003; --red-a2: #ff000008; --red-a3: #f3000d14; --red-a4: #ff000824; --red-a5: #ff000632; --red-a6: #f8000442; --red-a7: #df000356; --red-a8: #d2000571; --red-a9: #db0007b7; --red-a10: #d10005c1; --red-a11: #c40006d3; --red-a12: #55000de8;
  --amber-a1: #c0800004; --amber-a2: #f4d10016; --amber-a3: #ffde003d; --amber-a4: #ffd40063; --amber-a5: #f8cf0088; --amber-a6: #eab5008c; --amber-a7: #dc9b009d; --amber-a8: #da8a00c9; --amber-a9: #ffb300c2; --amber-a10: #ffb300e7; --amber-a11: #ab6400; --amber-a12: #341500dd;
  --orange-a1: #c0400004; --orange-a2: #ff8e0012; --orange-a3: #ff9c0029; --orange-a4: #ff91014a; --orange-a5: #ff8b0065; --orange-a6: #ff81007d; --orange-a7: #ed6c008c; --orange-a8: #e35f00aa; --orange-a9: #f65e00ea; --orange-a10: #ef5f00; --orange-a11: #cc4e00; --orange-a12: #431200e2;
`;
const EASINGS = `--ease-out-3: cubic-bezier(0,0,.3,1); --ease-out-4: cubic-bezier(0,0,.1,1); --ease-spring-2: linear(0,0.007,0.029 2.2%,0.118 4.7%,0.625 14.4%,0.826 19%,0.902,0.962,1.008 26.1%,1.041 28.7%,1.064 32.1%,1.07 36%,1.061 40.5%,1.015 53.4%,0.999 61.6%,0.995 71.2%,1);`;
return { SCALES_DARK, SCALES_LIGHT, EASINGS };
})();

// --- extension/src/ui/editorStyles.js ---
const __mod_10 = (() => {
/**
 * Code editor surface. The highlight, squiggle and textarea layers must share
 * identical text geometry, so change fonts/padding for all of them together.
 */
const EDITOR_CSS = `
:host {
  --tok-kw: var(--purple-11);
  --tok-prep: var(--crimson-11);
  --tok-ty: var(--cyan-11);
  --tok-fn: var(--indigo-11);
  --tok-str: var(--green-11);
  --tok-num: var(--amber-11);
  --tok-com: var(--slate-10);
  --tok-op: var(--slate-11);
  --tok-punc: var(--slate-11);
  --tok-br-0: var(--amber-11);
  --tok-br-1: var(--purple-11);
  --tok-br-2: var(--cyan-11);
  --ed-active-line: var(--slate-a2);
  --ed-selection: var(--indigo-a5);
  --ed-caret: var(--accent-text);
  --ed-gutter-bg: var(--bg-surface);
  --ed-gutter-fg: var(--slate-8);
  --ed-gutter-active: var(--slate-12);
  --ed-bracket-bg: var(--indigo-a4);
  --ed-bracket-border: var(--indigo-a7);
}

.cfed-shell {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  position: relative;
  background: var(--bg-surface);
  --cfed-tab-size: 4;
}

.cfed-findbar {
  position: absolute;
  top: 8px;
  right: 12px;
  z-index: 30;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 5px 7px;
  background: var(--bg-surface);
  border: 1px solid var(--border-strong);
  border-radius: 7px;
  box-shadow: var(--shadow-pop);
}
.cfed-findbar[hidden] {
  display: none;
}
.cfed-gotobar {
  position: absolute;
  top: 8px;
  right: 12px;
  z-index: 32;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  background: var(--bg-surface);
  border: 1px solid var(--border-strong);
  border-radius: 7px;
  box-shadow: var(--shadow-pop);
}
.cfed-gotobar[hidden] {
  display: none;
}
.cfed-goto-label {
  font-size: 11px;
  color: var(--text-dim);
  white-space: nowrap;
}
.cfed-find-input {
  width: 120px;
  height: 24px;
  padding: 0 6px;
  background: var(--bg-input);
  border: 1px solid var(--border-strong);
  border-radius: 4px;
  color: var(--text);
  font-family: var(--font-mono);
  font-size: 11.5px;
  outline: none;
}
.cfed-replace-input {
  width: 96px;
}
.cfed-find-input:focus {
  border-color: var(--accent);
}
.cfed-find-count {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-muted);
  min-width: 34px;
  text-align: center;
}
.cfed-find-btn {
  height: 24px;
  padding: 0 6px;
  background: transparent;
  border: 1px solid transparent;
  border-radius: 6px;
  color: var(--text);
  font-size: 11px;
  cursor: pointer;
}
.cfed-find-btn:hover {
  background: var(--bg-hover);
}

.cfed-main {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  overflow: hidden;
  position: relative;
}

.cfed-gutter {
  width: 48px;
  min-width: 48px;
  padding: 12px 0;
  background: var(--ed-gutter-bg);
  overflow: hidden;
  user-select: none;
  font-family: var(--font-mono);
  font-size: calc(var(--cfse-font-size, 13.5px) * 0.88);
  text-align: right;
  color: var(--ed-gutter-fg);
}

.cfed-ln {
  padding-right: 9px;
  position: relative;
}
.cfed-ln.active {
  color: var(--ed-gutter-active);
  font-weight: 600;
}
.cfed-ln.err {
  color: var(--red);
  font-weight: 700;
}
.cfed-ln.err::before {
  content: "";
  position: absolute;
  left: 6px;
  top: 50%;
  transform: translateY(-50%);
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--red);
}
.cfed-ln.warn {
  color: var(--amber);
}
.cfed-ln.warn::before {
  content: "";
  position: absolute;
  left: 6px;
  top: 50%;
  transform: translateY(-50%);
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--amber);
}
.cfed-ln.unused::before {
  content: "";
  position: absolute;
  left: 6px;
  top: 50%;
  transform: translateY(-50%);
  width: 5px;
  height: 5px;
  border-radius: 50%;
  border: 1px dotted var(--text-muted);
  background: transparent;
}

.cfed-viewport {
  flex: 1 1 auto;
  min-width: 0;
  position: relative;
  overflow: hidden;
  background: var(--bg-surface);
}

.cfed-active-line {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  background: var(--ed-active-line);
  pointer-events: none;
  z-index: 1;
  will-change: transform;
  transition: transform 70ms cubic-bezier(0.22, 1, 0.36, 1);
}
.cfed-active-line.instant,
.cfed-reduced-motion .cfed-active-line {
  transition: none;
}

.cfed-caret {
  position: absolute;
  top: 0;
  left: 0;
  width: 2px;
  border-radius: 1px;
  background: var(--ed-caret);
  pointer-events: none;
  z-index: 4;
  opacity: 0;
  will-change: transform, opacity;
  transition: transform 75ms cubic-bezier(0.22, 1, 0.36, 1);
}
.cfed-caret.visible {
  opacity: 1;
  animation: cfed-smooth-blink 1.05s cubic-bezier(0.45, 0, 0.55, 1) 0.4s infinite;
}
.cfed-caret.visible.moving {
  opacity: 1;
  animation: none;
}
.cfed-caret.instant {
  transition: none;
}
.cfed-reduced-motion .cfed-caret {
  display: none !important;
}
@keyframes cfed-smooth-blink {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.14; }
}

.cfed-diag-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 1;
  overflow: hidden;
}
.cfed-diag-band {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
}
.cfed-diag-band.error {
  background: var(--red-a2);
}
.cfed-diag-band.warning {
  background: var(--amber-a2);
}

/* Pixel-identical text geometry between highlight <pre>, occurrences <pre>, squiggles <pre>, and input <textarea> */
.cfed-highlight,
.cfed-occurrences,
.cfed-squiggles,
.cfed-textarea {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  padding: 12px 14px;
  border: 0;
  outline: none;
  box-sizing: border-box;
  font-family: var(--font-mono);
  font-size: var(--cfse-font-size, 13.5px);
  line-height: 1.62;
  letter-spacing: 0px;
  font-weight: 400;
  font-variant-ligatures: var(--cfed-ligatures, contextual);
  font-feature-settings: var(--cfed-features, "liga" 1, "calt" 1);
  tab-size: var(--cfed-tab-size, 4);
  -moz-tab-size: var(--cfed-tab-size, 4);
  white-space: pre;
  overflow-wrap: normal;
  word-break: normal;
  overflow: auto;
}

.cfed-wrap .cfed-highlight,
.cfed-wrap .cfed-occurrences,
.cfed-wrap .cfed-squiggles,
.cfed-wrap .cfed-textarea {
  white-space: pre-wrap;
  overflow-wrap: break-word;
}

.cfed-highlight,
.cfed-occurrences,
.cfed-squiggles {
  pointer-events: none;
  color: var(--text);
  background: transparent;
  z-index: 2;
  scrollbar-width: none;
}
.cfed-highlight::-webkit-scrollbar,
.cfed-occurrences::-webkit-scrollbar,
.cfed-squiggles::-webkit-scrollbar {
  display: none;
}
.cfed-highlight code,
.cfed-occurrences code,
.cfed-squiggles code {
  font: inherit;
  color: inherit;
  display: block;
}

.cfed-occurrences {
  z-index: 1;
  color: transparent;
  -webkit-text-fill-color: transparent;
}
.occ-match {
  background: var(--indigo-a5);
  outline: 1px solid var(--indigo-a7);
  border-radius: 2px;
}
.occ-active {
  background: var(--amber-a5);
  outline: 1px solid var(--amber-a8);
}

.cfed-multi-pill {
  position: absolute;
  top: 8px;
  right: 12px;
  z-index: 35;
  padding: 3px 9px;
  border-radius: 999px;
  background: var(--bg-surface);
  border: 1px solid var(--accent);
  color: var(--text);
  font-family: var(--font-mono);
  font-size: 10.5px;
  font-weight: 600;
  box-shadow: var(--shadow-pop);
  pointer-events: none;
}
.cfed-multi-pill[hidden] {
  display: none;
}

.cfed-squiggles {
  color: transparent;
  -webkit-text-fill-color: transparent;
}
.sq-error {
  text-decoration: underline wavy var(--red-9);
  text-underline-offset: 3px;
  text-decoration-thickness: 1.5px;
}
.sq-warning {
  text-decoration: underline wavy var(--amber-9);
  text-underline-offset: 3px;
  text-decoration-thickness: 1.4px;
}
.sq-unused {
  text-decoration: underline dotted var(--slate-11);
  text-underline-offset: 3px;
  text-decoration-thickness: 1.4px;
}
.sq-info {
  text-decoration: underline dotted var(--accent-text);
  text-underline-offset: 3px;
}

.cfed-diag-tooltip {
  position: absolute;
  z-index: 50;
  max-width: 340px;
  max-height: 120px;
  overflow-y: auto;
  word-break: break-word;
  padding: 5px 8px;
  background: var(--bg-surface);
  border: 1px solid var(--border-strong);
  border-radius: 7px;
  box-shadow: var(--shadow-pop);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 1.42;
  color: var(--text);
  pointer-events: none;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.cfed-diag-tooltip[hidden] {
  display: none;
}
.cfed-tip-row {
  display: flex;
  align-items: baseline;
  gap: 6px;
}
.cfed-tip-tag {
  font-size: 9.5px;
  font-weight: 700;
  text-transform: uppercase;
  padding: 0 4px;
  border-radius: 3px;
  flex-shrink: 0;
}
.cfed-tip-row.error .cfed-tip-tag { background: var(--red-soft); color: var(--red); }
.cfed-tip-row.warning .cfed-tip-tag { background: var(--amber-soft); color: var(--amber); }
.cfed-tip-row.unused .cfed-tip-tag { background: var(--bg-hover); color: var(--text-dim); }
.cfed-tip-row.info .cfed-tip-tag { background: var(--accent-soft); color: var(--accent); }
.cfed-tip-code {
  color: var(--text-muted);
}

.cfed-textarea {
  color: transparent;
  background: transparent;
  caret-color: transparent;
  resize: none;
  z-index: 3;
  -webkit-text-fill-color: transparent;
}
.cfed-reduced-motion .cfed-textarea {
  caret-color: var(--ed-caret);
}
.cfed-textarea::selection {
  background: var(--ed-selection);
  color: transparent;
  -webkit-text-fill-color: transparent;
}

.tok-kw { color: var(--tok-kw); }
.tok-prep { color: var(--tok-prep); }
.tok-ty { color: var(--tok-ty); }
.tok-fn { color: var(--tok-fn); }
.tok-str { color: var(--tok-str); }
.tok-num { color: var(--tok-num); }
.tok-com { color: var(--tok-com); font-style: italic; }
.tok-op { color: var(--tok-op); }
.tok-punc { color: var(--tok-punc); }
.tok-br-0 { color: var(--tok-br-0); }
.tok-br-1 { color: var(--tok-br-1); }
.tok-br-2 { color: var(--tok-br-2); }
.tok-bracket-match {
  background: var(--ed-bracket-bg);
  outline: 1px solid var(--ed-bracket-border);
  border-radius: 2px;
  color: var(--text);
}

/* Autocomplete popup */
.cfed-mirror {
  position: absolute;
  top: 0;
  left: 0;
  visibility: hidden;
  pointer-events: none;
  box-sizing: border-box;
  border: 0;
  z-index: -1;
}

.cfed-ac-popup {
  position: absolute;
  z-index: 45;
  min-width: 210px;
  max-height: 220px;
  overflow-y: auto;
  padding: 4px;
  background: var(--bg-surface);
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  box-shadow: var(--shadow-pop);
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.cfed-ac-popup[hidden] {
  display: none;
}

.cfed-ac-item {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 4px 7px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--text);
  font-family: var(--font-mono);
  font-size: 11.5px;
  text-align: left;
  cursor: pointer;
}
.cfed-ac-item:hover,
.cfed-ac-item.active {
  background: var(--accent-soft);
}

.cfed-ac-badge {
  width: 16px;
  height: 16px;
  border-radius: 4px;
  font-size: 9.5px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  background: var(--bg-hover);
  color: var(--text-dim);
}
.cfed-ac-badge.fn { background: var(--slate-a3); color: var(--tok-fn); }
.cfed-ac-badge.ty { background: var(--slate-a3); color: var(--tok-ty); }
.cfed-ac-badge.snip { background: var(--slate-a3); color: var(--green); }
.cfed-ac-badge.kw { background: var(--slate-a3); color: var(--tok-kw); }
.cfed-ac-badge.var { background: var(--slate-a3); color: var(--tok-num); }
.cfed-ac-badge.macro { background: var(--slate-a3); color: var(--tok-prep); }

.cfed-ac-label {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cfed-ac-detail {
  font-size: 10px;
  color: var(--text-muted);
  white-space: nowrap;
  max-width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
  flex-shrink: 0;
}

.cfed-findbar,
.cfed-gotobar,
.cfed-ac-popup {
  animation: cfse-pop 0.14s var(--ease-out-3);
}
`;
return { EDITOR_CSS };
})();

// --- extension/src/ui/styles.js ---
const __mod_11 = (() => {
const { SCALES_DARK, SCALES_LIGHT, EASINGS } = __mod_9;
const { EDITOR_CSS } = __mod_10;
/** Fully encapsulated Shadow DOM stylesheet for the side editor panel. */
const CHROME_CSS = `
:host {
  ${SCALES_DARK}
  ${EASINGS}
  --bg: var(--slate-1);
  --bg-surface: var(--slate-2);
  --bg-raised: var(--slate-3);
  --bg-input: var(--slate-1);
  --bg-hover: var(--slate-a4);
  --border: var(--slate-5);
  --border-strong: var(--slate-6);
  --text: var(--slate-12);
  --text-dim: var(--slate-11);
  --text-muted: var(--slate-10);
  --accent: var(--indigo-9);
  --accent-hover: var(--indigo-10);
  --accent-text: var(--indigo-11);
  --accent-soft: var(--indigo-a3);
  --green: var(--green-11);
  --green-soft: var(--green-a3);
  --red: var(--red-11);
  --red-soft: var(--red-a3);
  --amber: var(--amber-11);
  --amber-soft: var(--amber-a3);
  --orange: var(--orange-11);
  --orange-soft: var(--orange-a3);
  --shadow-pop: 0 0 0 1px var(--slate-a3), 0 12px 32px rgba(0, 0, 0, 0.5);
  --font-ui: -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif;
  --font-mono: "JetBrains Mono", "Fira Code", "SF Mono", Menlo, Monaco, Consolas, monospace;
  --cfed-ligatures: contextual;
  --cfed-features: "liga" 1, "calt" 1;
  --cfse-font-size: 14px;
}
:host([data-theme="light"]) {
  ${SCALES_LIGHT}
  --bg: var(--slate-2);
  --bg-surface: #fff;
  --bg-raised: var(--slate-2);
  --bg-input: var(--slate-1);
  --shadow-pop: 0 0 0 1px var(--slate-a3), 0 12px 32px rgba(28, 32, 36, 0.16);
}

*, *::before, *::after {
  box-sizing: border-box;
}
button, input, select, textarea {
  font-family: inherit;
  color: inherit;
}
:focus-visible {
  outline: 2px solid var(--indigo-8);
  outline-offset: 1px;
}
* {
  scrollbar-width: thin;
  scrollbar-color: var(--slate-6) transparent;
}

@keyframes cfse-spin {
  to { transform: rotate(360deg); }
}
@keyframes cfse-fade {
  from { opacity: 0; }
}
@keyframes cfse-pop {
  from { opacity: 0; transform: translateY(-4px) scale(0.98); }
}
@keyframes cfse-rise {
  from { opacity: 0; transform: translateY(12px) scale(0.98); }
}
@keyframes cfse-reveal {
  from { opacity: 0; transform: translateY(-4px); }
}

/* The page rule on #cfse-shadow-host ("all: initial") outranks :host, so
   inherited text styles have to be set on elements inside the shadow tree. */
.cfse-root,
.cfse-reopen-tab {
  font-family: var(--font-ui);
  font-size: 13px;
  line-height: 1.4;
  color: var(--text);
  -webkit-font-smoothing: antialiased;
}

.cfse-root {
  pointer-events: auto;
  position: fixed;
  top: 0;
  right: 0;
  height: 100vh;
  width: var(--cfse-width, 48vw);
  padding: 0 8px 8px;
  background: var(--bg);
  border-left: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  container: cfse-panel / inline-size;
  transition: transform 0.28s var(--ease-out-4), visibility 0s;
}
.cfse-root.collapsed {
  transform: translateX(100%);
  visibility: hidden;
  pointer-events: none;
  transition: transform 0.2s var(--ease-out-3), visibility 0s 0.2s;
}

/* Collapsed right-edge reopen tab */
.cfse-reopen-tab {
  pointer-events: auto;
  position: fixed;
  right: 0;
  top: 50%;
  translate: 0 -50%;
  display: none;
  align-items: center;
  gap: 8px;
  padding: 12px 8px;
  background: var(--bg-raised);
  border: 1px solid var(--border-strong);
  border-right: none;
  border-radius: 10px 0 0 10px;
  cursor: pointer;
  font-size: 12px;
  font-weight: 500;
  writing-mode: vertical-rl;
  transition: padding-right 0.16s var(--ease-out-3);
}
.cfse-reopen-tab.visible {
  display: flex;
  animation: cfse-fade 0.2s 0.12s backwards;
}
.cfse-reopen-tab:hover {
  padding-right: 13px;
}

/* Left drag handle */
.cfse-resize-x {
  position: absolute;
  left: 0;
  top: 0;
  width: 7px;
  height: 100%;
  cursor: col-resize;
  z-index: 40;
}
.cfse-resize-x::after {
  content: "";
  position: absolute;
  left: 0;
  top: 0;
  width: 2px;
  height: 100%;
  transition: background 0.12s;
}
.cfse-resize-x:hover::after,
.cfse-resize-x.dragging::after {
  background: var(--accent);
}

/* Header */
.cfse-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  height: 48px;
  min-height: 48px;
  padding: 0 0 0 8px;
}
.cfse-header-left,
.cfse-header-right {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.cfse-header-right {
  flex-shrink: 0;
  gap: 6px;
}
.cfse-icon-group {
  display: flex;
  margin-right: 4px;
}

/* Three bars, after the Codeforces mark */
.cfse-bars {
  display: inline-flex;
  align-items: flex-end;
  gap: 2px;
  height: 15px;
  flex-shrink: 0;
}
.cfse-bars i {
  width: 4px;
  border-radius: 1.5px;
}
.cfse-bars i:nth-child(1) { height: 9px; background: #f7c843; }
.cfse-bars i:nth-child(2) { height: 15px; background: #2f8fce; }
.cfse-bars i:nth-child(3) { height: 11px; background: #c8232c; }
.cfse-reopen-tab .cfse-bars {
  writing-mode: horizontal-tb;
}

.cfse-prob-badge {
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cfse-limits,
.cfse-metric {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--text-dim);
  white-space: nowrap;
}
.cfse-host-dot {
  position: relative;
  width: 20px;
  height: 20px;
  flex-shrink: 0;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: none;
  cursor: pointer;
}
.cfse-host-dot::before {
  content: "";
  position: absolute;
  inset: 6.5px;
  border-radius: 50%;
  background: var(--amber-9);
}
.cfse-host-dot:hover { background: var(--bg-hover); }
.cfse-host-dot.ok::before { background: var(--green-9); }
.cfse-host-dot.err::before { background: var(--red-9); }

/* Controls */
.cfse-select {
  appearance: none;
  height: 28px;
  padding: 0 24px 0 9px;
  background:
    linear-gradient(45deg, transparent 50%, var(--text-dim) 50%) calc(100% - 13px) 12px / 4px 4px no-repeat,
    linear-gradient(-45deg, transparent 50%, var(--text-dim) 50%) calc(100% - 9px) 12px / 4px 4px no-repeat,
    var(--bg-input);
  border: 1px solid var(--border-strong);
  border-radius: 7px;
  font-size: 12.5px;
  cursor: pointer;
  text-overflow: ellipsis;
  max-width: 100%;
}
.cfse-select option {
  background: var(--bg-raised);
}
.cfse-select:hover {
  border-color: var(--slate-7);
}
.cfse-toolbar .cfse-select {
  field-sizing: content;
  border-color: transparent;
  background-color: transparent;
  font-weight: 500;
}
.cfse-toolbar .cfse-select:hover {
  background-color: var(--bg-hover);
}

.cfse-btn {
  height: 28px;
  padding: 0 10px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  flex-shrink: 0;
  background: var(--slate-a3);
  border: 1px solid transparent;
  border-radius: 7px;
  color: var(--text);
  font-size: 12.5px;
  font-weight: 500;
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.12s, color 0.12s, transform 0.12s var(--ease-out-3);
}
.cfse-btn svg {
  width: 15px;
  height: 15px;
  flex-shrink: 0;
}
.cfse-btn:hover:not(:disabled) {
  background: var(--slate-a5);
}
.cfse-btn:active:not(:disabled) {
  transform: scale(0.97);
}
.cfse-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.cfse-btn-icon {
  width: 28px;
  padding: 0;
}
.cfse-btn-ghost {
  background: transparent;
  color: var(--text-dim);
}
.cfse-btn-ghost:hover:not(:disabled) {
  background: var(--bg-hover);
  color: var(--text);
}
.cfse-btn-run svg {
  width: 13px;
  height: 13px;
  color: var(--green);
}
.cfse-btn-stop {
  background: var(--red-soft);
  color: var(--red);
}
.cfse-btn-stop:hover:not(:disabled) {
  background: var(--red-a5);
}
.cfse-btn-stop svg {
  width: 11px;
  height: 11px;
}
.cfse-btn-submit {
  background: var(--accent);
  color: #fff;
}
.cfse-btn-submit:hover:not(:disabled) {
  background: var(--accent-hover);
}
.cfse-header .cfse-btn-run,
.cfse-header .cfse-btn-stop {
  min-width: 82px;
}
.cfse-btn-sm {
  height: 25px;
  padding: 0 8px;
  font-size: 12px;
  border-radius: 6px;
}
.cfse-btn-sm svg {
  width: 13px;
  height: 13px;
}
.cfse-btn-sm.cfse-btn-icon {
  width: 25px;
  padding: 0;
}
.cfse-btn-danger:hover:not(:disabled) {
  background: var(--red-soft);
  color: var(--red);
}
.cfse-kbd {
  font-size: 11px;
  opacity: 0.65;
}

/* Runner offline banner */
.cfse-banner {
  display: none;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 8px;
  padding: 8px 8px 8px 12px;
  background: var(--amber-soft);
  border-radius: 10px;
  font-size: 12px;
}
.cfse-banner.visible {
  display: flex;
  animation: cfse-reveal 0.2s var(--ease-out-3);
}
.cfse-banner code {
  font-family: var(--font-mono);
  font-size: 11px;
  word-break: break-all;
}

/* Workspace: tests pane + editor pane, as two cards */
.cfse-workspace {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.cfse-editor-pane,
.cfse-bottom {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--bg-surface);
  border: 1px solid var(--border);
  border-radius: 10px;
}
.cfse-editor-pane {
  flex: 1 1 0;
  min-width: 0;
  min-height: 120px;
}
.cfse-toolbar,
.cfse-status-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  height: 38px;
  min-height: 38px;
  padding: 0 5px;
  border-bottom: 1px solid var(--border);
}
.cfse-toolbar-left,
.cfse-toolbar-right,
.cfse-status-left,
.cfse-status-right {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}
.cfse-status-bar {
  padding-left: 10px;
}
.cfse-status-left {
  gap: 8px;
}
.cfse-pane-title {
  font-size: 12.5px;
  font-weight: 600;
}
.cfse-save-indicator {
  padding: 0 4px;
  font-size: 12px;
  color: var(--text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cfse-editor-wrap {
  flex: 1 1 auto;
  min-height: 0;
  position: relative;
  overflow: hidden;
}

/* The gap between the cards is the splitter */
.cfse-resize-y {
  position: relative;
  flex: 0 0 8px;
  cursor: row-resize;
  z-index: 15;
}
.cfse-resize-y::after {
  content: "";
  position: absolute;
  inset: 0;
  margin: auto;
  width: 32px;
  height: 3px;
  border-radius: 2px;
  background: var(--slate-6);
  transition: background 0.12s;
}
.cfse-resize-y:hover::after,
.cfse-resize-y.dragging::after {
  background: var(--accent);
}

.cfse-bottom {
  flex-shrink: 0;
  height: var(--cfse-bottom-h, 270px);
  min-height: 110px;
  max-height: 70vh;
}
.cfse-bottom.minimized {
  height: 40px !important;
  min-height: 40px !important;
}

.cfse-root.layout-side .cfse-workspace {
  flex-direction: row;
}
.cfse-root.layout-side .cfse-bottom {
  order: 1;
  width: var(--cfse-side-w, 268px);
  min-width: 190px;
  max-width: 56%;
  height: auto;
  min-height: 0;
  max-height: none;
}
.cfse-root.layout-side .cfse-resize-y {
  order: 2;
  cursor: col-resize;
}
.cfse-root.layout-side .cfse-resize-y::after {
  width: 3px;
  height: 32px;
}
.cfse-root.layout-side .cfse-editor-pane {
  order: 3;
  min-width: 200px;
}
.cfse-root.layout-side .cfse-bottom.minimized {
  width: 38px !important;
  min-width: 38px !important;
  height: auto !important;
}
.cfse-root.layout-side .cfse-bottom.minimized :is(.cfse-test-tabs, .cfse-test-body, .cfse-cph-footer, .cfse-status-left, #cfse-cf-status) {
  display: none !important;
}
.cfse-root.layout-side .cfse-bottom.minimized .cfse-status-bar {
  padding: 0;
  justify-content: center;
  border: 0;
}
/* The pane is narrow here, so the Codeforces verdict wraps to its own line */
.cfse-root.layout-side .cfse-status-bar {
  height: auto;
  flex-wrap: wrap;
  gap: 0 8px;
}
.cfse-root.layout-side .cfse-status-left {
  flex: 1;
  height: 37px;
}
.cfse-root.layout-side .cfse-status-right {
  display: contents;
}
.cfse-root.layout-side #cfse-cf-status:not(:empty) {
  order: 3;
  flex: 0 0 100%;
  padding: 0 0 7px;
}
.cfse-root.layout-side .cfse-test-tabs {
  display: none;
}

/* Verdicts */
.cfse-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  min-width: 0;
  padding: 2px 8px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  background: var(--slate-a3);
  color: var(--text-dim);
}
.cfse-pill > span:last-child {
  overflow: hidden;
  text-overflow: ellipsis;
}
.cfse-pill.idle {
  padding: 0;
  background: none;
  font-weight: 500;
}
.cfse-pill.running { background: var(--accent-soft); color: var(--accent-text); }
.cfse-pill.ac { background: var(--green-soft); color: var(--green); }
.cfse-pill:is(.wa, .ce) { background: var(--red-soft); color: var(--red); }
.cfse-pill:is(.tle, .mle, .ole) { background: var(--amber-soft); color: var(--amber); }
.cfse-pill.re { background: var(--orange-soft); color: var(--orange); }
.cfse-pill.landed {
  animation: cfse-land 0.45s var(--ease-spring-2);
}
@keyframes cfse-land {
  from { transform: scale(0.8); }
}
.cfse-verdict {
  font-size: 12px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  color: var(--text-dim);
}
.cfse-verdict.ac { color: var(--green); }
.cfse-verdict:is(.wa, .ce) { color: var(--red); }
.cfse-verdict:is(.tle, .mle, .ole) { color: var(--amber); }
.cfse-verdict.re { color: var(--orange); }

.cfse-spinner,
.cfse-tab-dot.running {
  width: 10px;
  height: 10px;
  border: 1.5px solid var(--accent-text);
  border-right-color: transparent;
  border-radius: 50%;
  background: transparent;
  animation: cfse-spin 0.7s linear infinite;
  flex-shrink: 0;
}
.cfse-cf-wrap {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  max-width: 100%;
}

/* Bottom layout tabs */
.cfse-test-tabs {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 5px;
  overflow-x: auto;
  flex-shrink: 0;
}
.cfse-tab {
  height: 26px;
  padding: 0 9px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border-radius: 6px;
  border: 0;
  background: transparent;
  color: var(--text-dim);
  font-size: 12.5px;
  cursor: pointer;
  white-space: nowrap;
}
.cfse-tab:hover {
  background: var(--slate-a3);
}
.cfse-tab.active {
  background: var(--slate-a4);
  color: var(--text);
}
.cfse-tab-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--slate-7);
  flex-shrink: 0;
}
.cfse-tab-dot.ac { background: var(--green-9); }
.cfse-tab-dot:is(.wa, .ce) { background: var(--red-9); }
.cfse-tab-dot:is(.tle, .mle, .ole) { background: var(--amber-9); }
.cfse-tab-dot.re { background: var(--orange-9); }
.cfse-tab-dot.ran { background: var(--indigo-9); }
.cfse-tab-spacer {
  flex: 1;
}

/* Test cases */
.cfse-test-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.cfse-root.layout-side .cfse-test-body {
  padding: 0;
  gap: 0;
}
.cfse-test-meta-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.cfse-io-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}
.cfse-io-grid.stacked {
  grid-template-columns: 1fr;
}
.cfse-cph-card {
  flex-shrink: 0;
  border-bottom: 1px solid var(--border);
}
.cfse-cph-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  height: 38px;
  padding: 0 6px 0 8px;
  cursor: pointer;
  user-select: none;
}
.cfse-cph-card-head:hover {
  background: var(--slate-a2);
}
.cfse-cph-card-title {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-weight: 500;
  white-space: nowrap;
}
.cfse-cph-chev {
  display: inline-flex;
  color: var(--text-muted);
  transition: transform 0.16s var(--ease-out-3);
}
.cfse-cph-chev svg {
  width: 14px;
  height: 14px;
}
.cfse-cph-card.open .cfse-cph-chev {
  transform: rotate(90deg);
}
.cfse-cph-card-actions {
  display: flex;
  gap: 2px;
  opacity: 0.6;
  transition: opacity 0.12s;
}
.cfse-cph-card-head:hover .cfse-cph-card-actions,
.cfse-cph-card-actions:focus-within {
  opacity: 1;
}
.cfse-cph-card-body {
  padding: 2px 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.cfse-cph-card.just-opened .cfse-cph-card-body {
  animation: cfse-reveal 0.18s var(--ease-out-3);
}
.cfse-cph-card-body .cfse-textarea,
.cfse-cph-card-body .cfse-pre {
  min-height: 36px;
  max-height: 460px;
  flex: 0 0 auto;
}
.cfse-cph-card-body .diff-wrap {
  max-height: 460px;
}
.cfse-cph-footer {
  display: none;
  align-items: center;
  gap: 4px;
  padding: 5px;
  border-top: 1px solid var(--border);
  flex-shrink: 0;
}
.cfse-root.layout-side .cfse-cph-footer {
  display: flex;
}
.cfse-cph-new-btn {
  flex: 1;
}

.cfse-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.cfse-field-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 25px;
}
.cfse-label {
  font-size: 12px;
  color: var(--text-dim);
}
.cfse-textarea,
.cfse-pre {
  width: 100%;
  min-height: 62px;
  max-height: 280px;
  field-sizing: content;
  margin: 0;
  padding: 7px 10px;
  background: var(--bg-input);
  border: 1px solid var(--border);
  border-radius: 7px;
  color: var(--text);
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.55;
  resize: none;
  white-space: pre;
  overflow: auto;
  tab-size: 4;
}
.cfse-textarea:focus,
.cfse-input:focus {
  outline: none;
  border-color: var(--indigo-8);
}
.cfse-textarea::placeholder,
.cfse-input::placeholder {
  color: var(--text-muted);
}
.cfse-pre {
  white-space: pre-wrap;
  word-break: break-word;
}
.cfse-pre.err {
  background: var(--red-a2);
  border-color: var(--red-a5);
}
.cfse-pre.stderr {
  color: var(--text-dim);
}

/* Diff */
.diff-wrap {
  border: 1px solid var(--border);
  border-radius: 7px;
  overflow: auto;
  background: var(--bg-input);
  max-height: 180px;
}
.diff-table {
  width: 100%;
  border-collapse: collapse;
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.55;
}
.diff-table th {
  position: sticky;
  top: 0;
  padding: 5px 8px;
  background: var(--bg-raised);
  color: var(--text-dim);
  font-family: var(--font-ui);
  font-size: 11.5px;
  font-weight: 500;
  text-align: left;
}
.diff-table td {
  padding: 1px 8px;
  vertical-align: top;
  white-space: pre-wrap;
  word-break: break-word;
}
.diff-table .diff-ln {
  width: 28px;
  padding-right: 4px;
  color: var(--text-muted);
  text-align: right;
  user-select: none;
}
.diff-all-match {
  border-color: var(--green-a6);
}
.diff-all-match .diff-eq td {
  background: var(--green-a2);
}
.diff-neq .diff-exp { background: var(--green-a3); }
.diff-neq .diff-act { background: var(--red-a3); }
.diff-mark {
  padding: 0 1px;
  border-radius: 3px;
  background: var(--red-a6);
  color: inherit;
}
.diff-exp .diff-mark { background: var(--green-a6); }
.diff-mark-gap {
  display: inline-block;
  width: 6px;
}
.diff-empty,
.diff-more {
  color: var(--text-muted);
}
.diff-more {
  padding: 4px 8px;
  font-size: 12px;
}

/* Diagnostics */
.cfse-diag-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.cfse-diag-item {
  display: flex;
  align-items: baseline;
  gap: 8px;
  width: 100%;
  padding: 6px 10px;
  background: var(--red-a2);
  border: 0;
  border-radius: 7px;
  font-size: 12px;
  text-align: left;
  overflow-wrap: anywhere;
  cursor: pointer;
}
.cfse-diag-item.warning { background: var(--amber-a2); }
.cfse-diag-item.info { background: var(--slate-a2); }
.cfse-diag-item:hover { background: var(--slate-a4); }
.cfse-diag-loc {
  font-family: var(--font-mono);
  color: var(--red);
  white-space: nowrap;
}
.warning .cfse-diag-loc { color: var(--amber); }
.info .cfse-diag-loc { color: var(--accent-text); }

.cfse-empty {
  padding: 24px 16px;
  text-align: center;
  color: var(--text-dim);
  font-size: 12.5px;
}

/* Dialogs */
.cfse-modal-backdrop {
  position: absolute;
  inset: 0;
  background: rgba(0, 0, 0, 0.5);
  display: none;
  align-items: center;
  justify-content: center;
  padding: 16px;
  z-index: 60;
}
.cfse-modal-backdrop.open {
  display: flex;
  animation: cfse-fade 0.15s;
}
.cfse-modal {
  width: 100%;
  max-width: 720px;
  max-height: 90vh;
  background: var(--bg-surface);
  border-radius: 14px;
  box-shadow: var(--shadow-pop);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.cfse-modal-backdrop.open .cfse-modal {
  animation: cfse-rise 0.24s var(--ease-out-4);
}
.cfse-modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 12px 12px 20px;
}
.cfse-modal-title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}
.cfse-modal-body {
  padding: 16px 20px 20px;
  overflow: auto;
  flex: 1 1 auto;
  border-top: 1px solid var(--border);
}
.cfse-modal-tabs {
  display: flex;
  gap: 18px;
  padding: 0 20px;
}
.cfse-modal-tab {
  padding: 4px 0 9px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--text-dim);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}
.cfse-modal-tab:hover {
  color: var(--text);
}
.cfse-modal-tab.active {
  color: var(--text);
  border-bottom-color: var(--accent);
}

.cfse-tpl-layout {
  display: grid;
  grid-template-columns: 200px minmax(0, 1fr);
  gap: 20px;
  min-height: 340px;
}
.cfse-tpl-sidebar,
.cfse-tpl-editor {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}
.cfse-tpl-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  overflow: auto;
  max-height: 280px;
}
.cfse-tpl-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  width: 100%;
  padding: 7px 10px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  text-align: left;
  cursor: pointer;
}
.cfse-tpl-item:hover {
  background: var(--slate-a3);
}
.cfse-tpl-item.active {
  background: var(--accent-soft);
}
.cfse-tpl-name {
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cfse-tpl-meta {
  font-size: 12px;
  color: var(--text-dim);
}
.cfse-tpl-star {
  display: inline-flex;
  color: var(--amber);
}
.cfse-tpl-star svg {
  width: 13px;
  height: 13px;
}
.cfse-tpl-code {
  min-height: 220px;
  flex: 1;
}
.cfse-input {
  height: 30px;
  width: 100%;
  min-width: 0;
  padding: 0 10px;
  background: var(--bg-input);
  border: 1px solid var(--border-strong);
  border-radius: 7px;
  font-size: 13px;
}
.cfse-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.cfse-hint {
  font-size: 12px;
  color: var(--text-dim);
  line-height: 1.5;
}
.cfse-root :is(.cfse-hint, .cfse-setting-label, .cfse-empty) code,
.cfse-code-chip {
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--slate-a3);
  font-family: var(--font-mono);
  font-size: 11px;
  word-break: break-all;
}
.cfse-snip-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 2px;
  border-bottom: 1px solid var(--border);
}
.cfse-snip-prefixes {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.cfse-snip-prefix {
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--accent-soft);
  color: var(--accent-text);
  font-family: var(--font-mono);
  font-size: 12px;
}
.cfse-snip-preview {
  margin: 0;
  max-height: 54px;
  overflow: hidden;
  color: var(--text-dim);
  font-family: var(--font-mono);
  font-size: 11px;
  white-space: pre;
}

/* Settings */
.cfse-settings-grid {
  display: flex;
  flex-direction: column;
  gap: 28px;
}
.cfse-settings-section {
  display: flex;
  flex-direction: column;
}
.cfse-settings-title {
  margin: 0 0 4px;
  font-size: 14px;
  font-weight: 600;
}
.cfse-setting-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-height: 44px;
  padding: 7px 0;
  border-bottom: 1px solid var(--slate-a3);
}
.cfse-setting-row:last-child {
  border-bottom: 0;
}
.cfse-setting-label {
  min-width: 0;
}
.cfse-setting-sub {
  display: block;
  font-size: 12px;
  color: var(--text-dim);
}
.cfse-setting-ctrl {
  width: 230px;
  max-width: 52%;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
}
.cfse-toggle {
  appearance: none;
  position: relative;
  width: 34px;
  height: 20px;
  margin: 0;
  flex-shrink: 0;
  background: var(--slate-7);
  border-radius: 999px;
  cursor: pointer;
  transition: background 0.16s;
}
.cfse-toggle::after {
  content: "";
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #fff;
  transition: transform 0.3s var(--ease-spring-2);
}
.cfse-toggle:checked {
  background: var(--accent);
}
.cfse-toggle:checked::after {
  transform: translateX(14px);
}

/* Submission viewer */
.cfse-sub-list {
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.cfse-sub-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cfse-sub-caption {
  font-size: 12.5px;
  font-weight: 500;
}
.cfse-sub-card.bad .cfse-sub-caption { color: var(--red); }
.cfse-sub-card.ok .cfse-sub-caption { color: var(--green); }
.cfse-sub-source {
  max-height: 360px;
  white-space: pre;
}

/* Toast */
.cfse-toast {
  position: absolute;
  bottom: 24px;
  left: 50%;
  max-width: calc(100% - 32px);
  padding: 8px 14px;
  background: var(--slate-12);
  border-radius: 9px;
  color: var(--slate-1);
  font-size: 12.5px;
  font-weight: 500;
  opacity: 0;
  transform: translate(-50%, 12px);
  pointer-events: none;
  transition: opacity 0.16s, transform 0.4s var(--ease-spring-2);
  z-index: 90;
}
.cfse-toast.show {
  opacity: 1;
  transform: translate(-50%, 0);
}

/* Shed detail as the panel narrows */
@container cfse-panel (max-width: 720px) {
  .cfse-kbd,
  .cfse-limits,
  .cfse-toolbar .cfse-btn span { display: none; }
  .cfse-toolbar .cfse-btn { width: 28px; padding: 0; }
}
@container cfse-panel (max-width: 520px) {
  .cfse-header .cfse-btn:is(.cfse-btn-run, .cfse-btn-stop) { min-width: 0; }
  .cfse-prob-title,
  .cfse-save-indicator { display: none; }
  .cfse-tpl-layout { grid-template-columns: minmax(0, 1fr); }
}

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
  }
  .cfse-spinner,
  .cfse-tab-dot.running {
    animation-duration: 1.4s !important;
  }
}
`;

const PANEL_CSS = CHROME_CSS + EDITOR_CSS;
return { PANEL_CSS };
})();

// --- extension/src/ui/hostStyles.js ---
const __mod_12 = (() => {
const { SCALES_DARK, SCALES_LIGHT } = __mod_9;
/** Keeps the problem statement reflowed on the left while the panel is open. */
const REFLOW_CSS = `
html.cfse-split-open {
  overflow-x: hidden !important;
}
html.cfse-split-open body {
  margin-right: var(--cfse-panel-width, 48vw) !important;
  width: auto !important;
  min-width: 0 !important;
  max-width: none !important;
  box-sizing: border-box !important;
}
html.cfse-split-open #body,
html.cfse-split-open #header,
html.cfse-split-open #footer,
html.cfse-split-open .second-level-menu,
html.cfse-split-open .menu-box,
html.cfse-split-open #pageContent {
  min-width: 0 !important;
  max-width: 100% !important;
  box-sizing: border-box !important;
}
html.cfse-split-open #body {
  margin: 0 auto !important;
  padding: 0 12px !important;
}
html.cfse-split-open.cfse-hide-sidebar #sidebar {
  display: none !important;
}
html.cfse-split-open.cfse-hide-sidebar #pageContent.content-with-sidebar {
  margin-right: 0 !important;
  width: 100% !important;
}
html.cfse-split-open .problem-statement {
  max-width: 100% !important;
  overflow-wrap: break-word !important;
}
html.cfse-split-open .problem-statement img {
  max-width: 100% !important;
  height: auto !important;
}
html.cfse-split-open .problem-statement pre {
  overflow-x: auto !important;
  max-width: 100% !important;
}
html.cfse-split-open .menu-list-container {
  overflow-x: auto !important;
}
html.cfse-split-open .menu-list {
  white-space: nowrap !important;
}
html.cfse-resizing,
html.cfse-resizing * {
  user-select: none !important;
  cursor: col-resize !important;
}
html.cfse-resizing-row,
html.cfse-resizing-row * {
  user-select: none !important;
  cursor: row-resize !important;
}
#cfse-shadow-host {
  all: initial;
  position: fixed !important;
  top: 0 !important;
  right: 0 !important;
  height: 100vh !important;
  z-index: 2147483000 !important;
  pointer-events: none !important;
}
`;

/**
 * Optional Codeforces page theme ("Match Codeforces page to editor").
 * Active only while the split view is open, so closing the panel always
 * returns the untouched site.
 */
const RESTYLE_CSS = `
html.cfse-restyle {
  ${SCALES_DARK}
  color-scheme: dark;
  background: var(--slate-1) !important;
}
html.cfse-restyle[data-cfse-theme="light"] {
  ${SCALES_LIGHT}
  color-scheme: light;
  background: var(--slate-2) !important;
}
html.cfse-restyle body {
  background: transparent !important;
  color: var(--slate-12) !important;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important;
}
html.cfse-restyle #body {
  padding: 0 24px !important;
}
html.cfse-restyle #body a:not([class*="user-"]) {
  color: var(--indigo-11) !important;
}

/* Site header and navigation */
html.cfse-restyle #header {
  padding: 10px 0 6px !important;
  color: var(--slate-9) !important;
}
html.cfse-restyle #header img[alt="Codeforces"] {
  height: 44px !important;
}
html.cfse-restyle:not([data-cfse-theme="light"]) #header img[alt="Codeforces"],
html.cfse-restyle:not([data-cfse-theme="light"]) .problem-statement img.tex-formula {
  filter: invert(1) hue-rotate(180deg);
}
html.cfse-restyle .menu-box {
  height: auto !important;
  padding: 0 !important;
  background: transparent !important;
  border: 0 !important;
  border-bottom: 1px solid var(--slate-5) !important;
  border-radius: 0 !important;
  box-shadow: none !important;
}
html.cfse-restyle .menu-list-container {
  scrollbar-width: none;
}
html.cfse-restyle .menu-box form,
html.cfse-restyle .menu-list-container > br {
  display: none !important;
}
html.cfse-restyle .menu-box .menu-list {
  display: flex !important;
  float: none !important;
  gap: 18px;
  margin: 0 !important;
  padding: 0 !important;
}
html.cfse-restyle .menu-box .menu-list li {
  float: none !important;
  margin: 0 !important;
  padding: 9px 0 !important;
  background: none !important;
  border: 0 !important;
  border-bottom: 2px solid transparent !important;
}
html.cfse-restyle .menu-box .menu-list li.current {
  border-bottom-color: var(--indigo-9) !important;
}
html.cfse-restyle .menu-box .menu-list li.backLava,
html.cfse-restyle .second-level-menu-list li.backLava {
  display: none !important;
}
html.cfse-restyle #body .menu-list li a {
  padding: 0 !important;
  color: var(--slate-11) !important;
  font-size: 13px !important;
  font-weight: 500 !important;
  letter-spacing: 0 !important;
  text-decoration: none !important;
  text-transform: none !important;
}
html.cfse-restyle #body .menu-list li.current a,
html.cfse-restyle #body .menu-list li a:hover {
  color: var(--slate-12) !important;
}
html.cfse-restyle .second-level-menu-list {
  display: flex !important;
  flex-wrap: wrap;
  gap: 2px;
  height: auto !important;
  margin: 0 0 20px -10px !important;
  padding: 0 !important;
  background: none !important;
  border: 0 !important;
}
html.cfse-restyle .second-level-menu-list li {
  float: none !important;
  height: auto !important;
  margin: 0 !important;
  padding: 0 !important;
  background: none !important;
  border: 0 !important;
}
html.cfse-restyle #body .second-level-menu-list li a {
  display: block !important;
  padding: 5px 10px !important;
  border-radius: 6px;
  color: var(--slate-11) !important;
  font-size: 13px !important;
  font-weight: 400 !important;
  line-height: 18px !important;
  text-decoration: none !important;
}
html.cfse-restyle #body .second-level-menu-list li a:hover {
  background: var(--slate-a3) !important;
}
html.cfse-restyle #body .second-level-menu-list li.current a {
  background: var(--slate-a4) !important;
  color: var(--slate-12) !important;
}

/* Statement */
html.cfse-restyle .problem-statement {
  margin: 0 !important;
  color: var(--slate-12) !important;
  font-family: inherit !important;
  font-size: 15px !important;
  line-height: 1.65 !important;
}
html.cfse-restyle .problem-statement .header {
  margin: 0 0 20px !important;
  padding: 0 !important;
  color: var(--slate-11) !important;
  font-size: 13px !important;
  line-height: 1.6 !important;
  text-align: left !important;
}
html.cfse-restyle .problem-statement .header .title {
  margin: 0 0 6px !important;
  color: var(--slate-12) !important;
  font-family: inherit !important;
  font-size: 24px !important;
  font-weight: 650 !important;
  letter-spacing: -0.015em;
  line-height: 1.25 !important;
}
html.cfse-restyle .problem-statement .header > :is(.time-limit, .memory-limit, .input-file, .output-file) {
  display: inline-block !important;
  margin: 0 16px 0 0 !important;
  padding: 0 !important;
}
html.cfse-restyle .problem-statement .header .property-title {
  color: var(--slate-10) !important;
}
html.cfse-restyle .problem-statement .header > :is(.input-standard, .output-standard) {
  display: none !important;
}
html.cfse-restyle .problem-statement .section-title {
  margin: 24px 0 6px !important;
  color: var(--slate-12) !important;
  font-family: inherit !important;
  font-size: 16px !important;
  font-weight: 650 !important;
}
html.cfse-restyle .problem-statement p {
  margin: 0 0 12px !important;
}
html.cfse-restyle .problem-statement ul {
  margin: 0 0 12px !important;
  padding-left: 22px !important;
  list-style: disc !important;
}
html.cfse-restyle .problem-statement .tex-font-style-tt {
  font-family: "JetBrains Mono", "SF Mono", Menlo, monospace !important;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--slate-a3);
  font-size: 0.92em !important;
}
html.cfse-restyle:not([data-cfse-theme="light"]) .problem-statement img:not(.tex-formula) {
  padding: 8px;
  border-radius: 8px;
  background: #fff;
}

/* Samples */
html.cfse-restyle .problem-statement .sample-test {
  overflow: hidden;
  margin: 0 0 16px !important;
  border: 1px solid var(--slate-5);
  border-radius: 10px;
  background: var(--slate-2);
}
html.cfse-restyle[data-cfse-theme="light"] .problem-statement .sample-test {
  background: var(--slate-1);
}
html.cfse-restyle .problem-statement .sample-test :is(.input, .output) {
  margin: 0 !important;
  border: 0 !important;
}
html.cfse-restyle .problem-statement .sample-test .output {
  border-top: 1px solid var(--slate-5) !important;
}
html.cfse-restyle .problem-statement .sample-test .title {
  padding: 8px 12px 0 !important;
  border: 0 !important;
  background: none !important;
  color: var(--slate-11) !important;
  font-family: inherit !important;
  font-size: 12px !important;
  font-weight: 500 !important;
  text-transform: none !important;
}
html.cfse-restyle .problem-statement .sample-test pre {
  margin: 0 !important;
  padding: 4px 12px 10px !important;
  background: none !important;
  color: var(--slate-12) !important;
  font-family: "JetBrains Mono", "SF Mono", Menlo, monospace !important;
  font-size: 13px !important;
  line-height: 1.6 !important;
}
html.cfse-restyle .test-example-line {
  margin: 0 -12px;
  padding: 0 12px;
}
html.cfse-restyle .test-example-line-odd {
  background-color: transparent !important;
}
html.cfse-restyle .test-example-line-even {
  background-color: var(--slate-a2) !important;
}
html.cfse-restyle .input-output-copier {
  margin: -2px -6px 0 0 !important;
  padding: 2px 6px !important;
  border: 0 !important;
  border-radius: 5px;
  color: var(--slate-11) !important;
  font-size: 12px !important;
  line-height: 18px !important;
}
html.cfse-restyle .input-output-copier:hover {
  background: var(--slate-a4) !important;
  color: var(--slate-12) !important;
}

/* Sidebar boxes, tables and popups that would otherwise stay white */
html.cfse-restyle :is(#sidebar, #pageContent) .roundbox,
html.cfse-restyle :is(#sidebar, #pageContent) :is(.rtable, .datatable, .datatable > div),
html.cfse-restyle :is(#sidebar, #pageContent) :is(th, td),
html.cfse-restyle :is(#facebox .content, .ac_results, .diff-popup) {
  background: var(--slate-2) !important;
  border-color: var(--slate-5) !important;
  color: var(--slate-12) !important;
}
html.cfse-restyle #sidebar .caption {
  border-color: var(--slate-5) !important;
  background: none !important;
  color: var(--slate-12) !important;
}
html.cfse-restyle #body :is(input:not([type="submit"]):not([type="button"]), textarea, select) {
  background-color: var(--slate-1) !important;
  color: var(--slate-12) !important;
}
html.cfse-restyle #footer {
  color: var(--slate-10) !important;
  font-size: 12px !important;
}
`;

const HOST_PAGE_CSS = REFLOW_CSS + RESTYLE_CSS;
return { HOST_PAGE_CSS };
})();

// --- extension/src/ui/icons.js ---
const __mod_13 = (() => {
// Generated by vendor.mjs from lucide-static 1.95.0 (ISC License, https://lucide.dev). Do not edit.
const ICONS = {
  play: `<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z" /></svg>`,
  stop: `<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2" /></svg>`,
  send: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 12H6" /> <path d="M3.1 5.43a1 1 0 0 1 1.28-1.35l17 7a1 1 0 0 1 0 1.84l-17 7a1 1 0 0 1-1.28-1.35l2.5-5.28a3 3 0 0 0 0-2.58z" /></svg>`,
  template: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="7" x="3" y="3" rx="1" /> <rect width="9" height="7" x="3" y="14" rx="1" /> <rect width="5" height="7" x="16" y="14" rx="1" /></svg>`,
  save: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 7v6" /> <path d="M15 10H9" /> <path d="M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z" /></svg>`,
  settings: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 17H5" /> <path d="M19 7h-9" /> <circle cx="17" cy="17" r="3" /> <circle cx="7" cy="7" r="3" /></svg>`,
  plus: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14" /> <path d="M12 5v14" /></svg>`,
  trash: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 11v6" /> <path d="M14 11v6" /> <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /> <path d="M3 6h18" /> <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></svg>`,
  reset: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /> <path d="M3 3v5h5" /></svg>`,
  copy: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2" ry="2" /> <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" /></svg>`,
  close: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18" /> <path d="m6 6 12 12" /></svg>`,
  chevronRight: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>`,
  chevronLeft: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>`,
  chevronDown: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>`,
  chevronUp: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m18 15-6-6-6 6" /></svg>`,
  collapse: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2" /> <path d="M15 3v18" /> <path d="m8 9 3 3-3 3" /></svg>`,
  sun: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /> <path d="M12 2v2" /> <path d="M12 20v2" /> <path d="m4.93 4.93 1.41 1.41" /> <path d="m17.66 17.66 1.41 1.41" /> <path d="M2 12h2" /> <path d="M20 12h2" /> <path d="m6.34 17.66-1.41 1.41" /> <path d="m19.07 4.93-1.41 1.41" /></svg>`,
  moon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401" /></svg>`,
  check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>`,
  star: `<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.12 2.12 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.12 2.12 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.12 2.12 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.12 2.12 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.12 2.12 0 0 0 1.597-1.16z" /></svg>`,
  starOutline: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.12 2.12 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.12 2.12 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.12 2.12 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.12 2.12 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.12 2.12 0 0 0 1.597-1.16z" /></svg>`,
  external: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6" /> <path d="M10 14 21 3" /> <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /></svg>`,
  code: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m18 16 4-4-4-4" /> <path d="m6 8-4 4 4 4" /> <path d="m14.5 4-5 16" /></svg>`,
  download: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3" /> <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /> <path d="m7 10 5 5 5-5" /></svg>`,
  upload: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12" /> <path d="m17 8-5-5-5 5" /> <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /></svg>`,
  layoutSide: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2" /> <path d="M9 3v18" /></svg>`,
  layoutBottom: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2" /> <path d="M3 15h18" /></svg>`,
};
return { ICONS };
})();

// --- extension/src/ui/panel.js ---
const __mod_14 = (() => {
const { CodeEditor } = __mod_6;
const { parseVscodeSnippets, getActiveSnippetItems } = __mod_5;
const { LANGUAGES, LANGUAGE_ORDER, expandTemplatePlaceholders, pickBestCfProgramType } = __mod_1;
const { saveSettings, saveTemplates, loadDraft, saveDraft, saveCustomTests, saveSnippetPacks, loadCachedCfCompilers, saveCachedCfCompilers, getDefaultTemplateForLang, slugifyFilename } = __mod_2;
const { fetchCfCompilers, startVerdictPolling, fetchSubmissionDetails } = __mod_7;
const { renderDiffHtml, escapeHtml } = __mod_8;
const { PANEL_CSS } = __mod_11;
const { HOST_PAGE_CSS } = __mod_12;
const { ICONS } = __mod_13;
const INSTALL_CMD = 'bash /Users/apple/Code/C_Cpp_shit/Codeforces_extension/install.sh';
const VSCODE_SNIPPETS_DIR = '~/Library/Application Support/Code/User/snippets/';
const HEADERS_DIR_DISPLAY = '~/.cf-side-editor/headers';
const BARS = '<span class="cfse-bars" aria-hidden="true"><i></i><i></i><i></i></span>';

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function verdictClass(v) {
  switch (v) {
    case 'AC': return 'ac';
    case 'WA': return 'wa';
    case 'CE': return 'ce';
    case 'TLE': return 'tle';
    case 'MLE': return 'mle';
    case 'OLE': return 'ole';
    case 'RE': return 're';
    case 'RAN': return 'ran';
    case 'RUNNING': return 'running';
    default: return 'idle';
  }
}

class SideEditorPanel {
  constructor({ problem, settings, templates, tests, snippetPacks = [] }) {
    this.problem = problem;
    this.settings = settings;
    this.templates = templates;
    this.snippetPacks = snippetPacks;
    this.tests = tests; // [{ id, name, input, expected, isSample }]
    this.testResults = new Map(); // testId -> result object
    this.activeTab = tests[0]?.id || 'log';
    this.openCards = new Set(tests[0] ? [tests[0].id] : ['log']);
    this.diffModes = new Map(); // testId -> boolean (true = show diff)
    this.compilerLog = { text: '', diagnostics: [], status: '', elapsedMs: 0, compiler: '' };
    this.localStatus = { cls: 'idle', text: 'Ready', metric: '' };
    this.cfStatus = null;
    this.isRunning = false;
    this.isSubmitting = false;
    this.pollAbort = null;
    this.toolchains = null;
    this.hostReady = false;
    this.hostError = '';
    this.cfCompilers = problem.sidebarCompilers || [];
    this.selectedTemplateId = templates.find((t) => t.language === settings.language)?.id || templates[0]?.id || null;
    this.tplFilterLang = 'all';
    this.hubTab = 'templates'; // 'templates' | 'snippets' | 'headers'
    this.selectedPackId = snippetPacks[0]?.id || null;
    this.snippetSearch = '';
    this.snippetEditMode = false;
    this.snippetDraftName = 'cpp.json';
    this.snippetDraftLang = 'cpp';
    this.snippetDraftJson = '';
    this.headersList = [];
    this.selectedHeaderName = 'debug.h';
    this.headerDraftContent = '';
    this.isOpen = Boolean(settings.autoOpen);
    this.bottomMinimized = false;
    this.draftSaveTimer = null;
    this.lintTimer = null;
    this.lintSeq = 0;
    this.toastTimer = null;
    this.currentRunId = null;

    this.mount();
  }

  mount() {
    // 1. Inject minimal host-page reflow stylesheet
    if (!document.getElementById('cfse-host-style')) {
      const style = document.createElement('style');
      style.id = 'cfse-host-style';
      style.textContent = HOST_PAGE_CSS;
      document.head.appendChild(style);
    }

    // 2. Create Shadow DOM host
    const existingHost = document.getElementById('cfse-shadow-host');
    if (existingHost) existingHost.remove();

    this.hostEl = document.createElement('div');
    this.hostEl.id = 'cfse-shadow-host';
    this.hostEl.setAttribute('data-theme', this.settings.theme || 'dark');
    this.shadow = this.hostEl.attachShadow({ mode: 'open' });

    const shadowStyle = document.createElement('style');
    shadowStyle.textContent = PANEL_CSS;
    this.shadow.appendChild(shadowStyle);

    // 3. Build skeleton markup
    const wrap = document.createElement('div');
    wrap.innerHTML = this.renderShell();
    while (wrap.firstChild) this.shadow.appendChild(wrap.firstChild);

    document.documentElement.appendChild(this.hostEl);

    this.cacheRefs();
    this.applyDimensions();
    this.applyOpenState();
    this.initEditor();
    this.bindEvents();
    this.renderTestTabs();
    this.renderActiveTestBody();
    this.renderStatusBar();
    this.loadInitialData();
  }

  renderShell() {
    const langOpts = LANGUAGE_ORDER.map(
      (id) => `<option value="${id}" ${this.settings.language === id ? 'selected' : ''}>${LANGUAGES[id].label}</option>`
    ).join('');
    const probShort = `${this.problem.contestId}${this.problem.index}`;
    const probName = this.problem.title.replace(/^[A-Z]\d*\.\s*/, '');
    const tlLabel = `${this.problem.timeLimitMs >= 1000 ? `${this.problem.timeLimitMs / 1000} s` : `${this.problem.timeLimitMs} ms`}`;
    const mlLabel = `${this.problem.memoryLimitMb} MB`;

    return `
      <button class="cfse-reopen-tab" id="cfse-reopen" title="Open Side Editor (Cmd+Shift+E)">
        ${BARS}
        <span>Editor</span>
      </button>

      <aside class="cfse-root ${this.isSideLayout() ? 'layout-side' : ''}" id="cfse-root" aria-label="Codeforces Side Editor">
        <div class="cfse-resize-x" id="cfse-resize-x" title="Drag to resize editor width"></div>

        <header class="cfse-header">
          <div class="cfse-header-left">
            ${BARS}
            <span class="cfse-prob-badge" title="${escapeHtml(this.problem.title)}">${escapeHtml(probShort)}<span class="cfse-prob-title"> ${escapeHtml(probName)}</span></span>
            <span class="cfse-limits">${escapeHtml(tlLabel)}, ${escapeHtml(mlLabel)}</span>
            <button class="cfse-host-dot" id="cfse-host-dot" title="Checking local Mac runner…" aria-label="Local runner status"></button>
          </div>
          <div class="cfse-header-right">
            <div class="cfse-icon-group">
              <button class="cfse-btn cfse-btn-ghost cfse-btn-icon" id="cfse-layout-btn" title="${this.isSideLayout() ? 'Move tests below the editor' : 'Move tests beside the editor'}">
                ${this.isSideLayout() ? ICONS.layoutBottom : ICONS.layoutSide}
              </button>
              <button class="cfse-btn cfse-btn-ghost cfse-btn-icon" id="cfse-theme-btn" title="Toggle dark/light theme">
                ${this.settings.theme === 'light' ? ICONS.moon : ICONS.sun}
              </button>
              <button class="cfse-btn cfse-btn-ghost cfse-btn-icon" id="cfse-settings-btn" title="Settings">
                ${ICONS.settings}
              </button>
              <button class="cfse-btn cfse-btn-ghost cfse-btn-icon" id="cfse-collapse-btn" title="Hide editor (Cmd+Shift+E)">
                ${ICONS.collapse}
              </button>
            </div>
            <button class="cfse-btn cfse-btn-run" id="cfse-run-btn" title="Run local tests (Cmd+')">
              ${ICONS.play}<span>Run</span><span class="cfse-kbd">⌘'</span>
            </button>
            <button class="cfse-btn cfse-btn-submit" id="cfse-submit-btn" title="Submit to Codeforces (Cmd+Enter)">
              <span>Submit</span><span class="cfse-kbd">⌘↵</span>
            </button>
          </div>
        </header>

        <div class="cfse-banner" id="cfse-host-banner">
          <div style="min-width:0;">
            <strong>Local runner offline.</strong>
            Run in Terminal: <code>${escapeHtml(INSTALL_CMD)}</code>, then reload extension.
          </div>
          <div class="cfse-row" style="flex-shrink:0;">
            <button class="cfse-btn cfse-btn-sm" id="cfse-copy-install">${ICONS.copy}<span>Copy</span></button>
            <button class="cfse-btn cfse-btn-sm" id="cfse-retry-host">${ICONS.reset}<span>Retry</span></button>
          </div>
        </div>

        <div class="cfse-workspace" id="cfse-workspace">
          <section class="cfse-editor-pane" aria-label="Code">
            <div class="cfse-toolbar">
              <div class="cfse-toolbar-left">
                <select class="cfse-select" id="cfse-lang-select" title="Language">
                  ${langOpts}
                </select>
                <button class="cfse-btn cfse-btn-ghost" id="cfse-templates-btn" title="Templates, snippets and headers">
                  ${ICONS.template}<span>Templates</span>
                </button>
                <span class="cfse-save-indicator" id="cfse-save-indicator"></span>
              </div>
              <div class="cfse-toolbar-right">
                <button class="cfse-btn cfse-btn-ghost cfse-btn-icon" id="cfse-save-tpl-btn" title="Save current code as a template">
                  ${ICONS.save}
                </button>
                <button class="cfse-btn cfse-btn-ghost cfse-btn-icon" id="cfse-reset-code-btn" title="Clear code and restore default template (⌘Z to undo)">
                  ${ICONS.reset}
                </button>
              </div>
            </div>
            <div class="cfse-editor-wrap" id="cfse-editor-mount"></div>
          </section>

          <div class="cfse-resize-y" id="cfse-resize-y" title="Drag to resize test results pane"></div>

          <section class="cfse-bottom" id="cfse-bottom">
            <div class="cfse-status-bar">
              <div class="cfse-status-left" id="cfse-local-status"></div>
              <div class="cfse-status-right">
                <div id="cfse-cf-status"></div>
                <button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon" id="cfse-bottom-toggle" title="Minimize/expand test pane">
                  ${this.isSideLayout() ? ICONS.chevronLeft : ICONS.chevronDown}
                </button>
              </div>
            </div>
            <div class="cfse-test-tabs" id="cfse-test-tabs"></div>
            <div class="cfse-test-body" id="cfse-test-body"></div>
            <div class="cfse-cph-footer" id="cfse-cph-footer">
              <button class="cfse-btn cfse-btn-ghost cfse-cph-new-btn" id="cfse-cph-new-test">
                ${ICONS.plus}<span>Add test</span>
              </button>
              <button class="cfse-btn cfse-btn-ghost cfse-btn-icon" id="cfse-cph-reset-tests" title="Reset to problem samples">
                ${ICONS.reset}
              </button>
            </div>
          </section>
        </div>

        <!-- Templates / Snippets / Headers Hub Modal -->
        <div class="cfse-modal-backdrop" id="cfse-tpl-modal">
          <div class="cfse-modal" role="dialog" aria-modal="true" aria-label="Library">
            <div class="cfse-modal-head">
              <h3 class="cfse-modal-title">Library</h3>
              <button class="cfse-btn cfse-btn-ghost cfse-btn-icon" data-close-modal="tpl">${ICONS.close}</button>
            </div>
            <div class="cfse-modal-tabs" id="cfse-hub-tabs">
              <button class="cfse-modal-tab active" data-hub-tab="templates">Templates</button>
              <button class="cfse-modal-tab" data-hub-tab="snippets">Snippets</button>
              <button class="cfse-modal-tab" data-hub-tab="headers">Headers</button>
            </div>
            <div class="cfse-modal-body" id="cfse-tpl-modal-body"></div>
          </div>
        </div>

        <!-- Settings Modal -->
        <div class="cfse-modal-backdrop" id="cfse-settings-modal">
          <div class="cfse-modal" role="dialog" aria-modal="true" aria-label="Settings">
            <div class="cfse-modal-head">
              <h3 class="cfse-modal-title">Settings</h3>
              <button class="cfse-btn cfse-btn-ghost cfse-btn-icon" data-close-modal="settings">${ICONS.close}</button>
            </div>
            <div class="cfse-modal-body" id="cfse-settings-modal-body"></div>
          </div>
        </div>

        <!-- Submission Details Modal -->
        <div class="cfse-modal-backdrop" id="cfse-sub-modal">
          <div class="cfse-modal" role="dialog" aria-modal="true" aria-label="Submission Details">
            <div class="cfse-modal-head">
              <h3 class="cfse-modal-title" id="cfse-sub-title">Submission Details</h3>
              <div class="cfse-row">
                <a class="cfse-btn cfse-btn-sm" id="cfse-sub-open-ext" href="#" target="_blank" rel="noopener noreferrer">${ICONS.external}<span>Open Tab</span></a>
                <button class="cfse-btn cfse-btn-ghost cfse-btn-icon" data-close-modal="sub">${ICONS.close}</button>
              </div>
            </div>
            <div class="cfse-modal-body" id="cfse-sub-modal-body"></div>
          </div>
        </div>

        <div class="cfse-toast" id="cfse-toast"></div>
      </aside>
    `;
  }

  cacheRefs() {
    const q = (id) => this.shadow.getElementById(id);
    this.el = {
      root: q('cfse-root'),
      reopen: q('cfse-reopen'),
      resizeX: q('cfse-resize-x'),
      resizeY: q('cfse-resize-y'),
      hostDot: q('cfse-host-dot'),
      hostBanner: q('cfse-host-banner'),
      copyInstall: q('cfse-copy-install'),
      retryHost: q('cfse-retry-host'),
      runBtn: q('cfse-run-btn'),
      submitBtn: q('cfse-submit-btn'),
      langSelect: q('cfse-lang-select'),
      templatesBtn: q('cfse-templates-btn'),
      saveTplBtn: q('cfse-save-tpl-btn'),
      resetCodeBtn: q('cfse-reset-code-btn'),
      layoutBtn: q('cfse-layout-btn'),
      saveIndicator: q('cfse-save-indicator'),
      themeBtn: q('cfse-theme-btn'),
      settingsBtn: q('cfse-settings-btn'),
      collapseBtn: q('cfse-collapse-btn'),
      workspace: q('cfse-workspace'),
      editorMount: q('cfse-editor-mount'),
      bottom: q('cfse-bottom'),
      bottomToggle: q('cfse-bottom-toggle'),
      cphNewTest: q('cfse-cph-new-test'),
      cphResetTests: q('cfse-cph-reset-tests'),
      localStatus: q('cfse-local-status'),
      cfStatus: q('cfse-cf-status'),
      testTabs: q('cfse-test-tabs'),
      testBody: q('cfse-test-body'),
      tplModal: q('cfse-tpl-modal'),
      hubTabs: q('cfse-hub-tabs'),
      tplBody: q('cfse-tpl-modal-body'),
      settingsModal: q('cfse-settings-modal'),
      settingsBody: q('cfse-settings-modal-body'),
      subModal: q('cfse-sub-modal'),
      subTitle: q('cfse-sub-title'),
      subOpenExt: q('cfse-sub-open-ext'),
      subBody: q('cfse-sub-modal-body'),
      toast: q('cfse-toast'),
    };
  }

  initEditor() {
    this.editor = new CodeEditor({
      parent: this.el.editorMount,
      initialCode: '',
      language: this.settings.language,
      theme: this.settings.theme,
      tabSize: this.settings.tabSize,
      wordWrap: this.settings.wordWrap,
      autoSuggest: this.settings.autoSuggest !== false,
      onChange: (code) => this.handleCodeChange(code),
      onRun: () => this.runTests(),
      onSubmit: () => this.submitSolution(),
      onSave: () => this.handleManualSave(),
      onZoom: (delta) => this.zoomFont(delta),
      onCompleteRequest: ({ code, line, character, language }) => {
        if (!this.hostReady || this.settings.clangdEnabled !== true) {
          return Promise.resolve({ ok: false, items: [] });
        }
        return this.sendBg({
          type: 'cfse:complete',
          code,
          line,
          character,
          language,
          cppStd: this.settings.cppStd || 'c++23',
        });
      },
    });
    this.syncEditorSnippets();
  }

  syncEditorSnippets() {
    if (!this.editor) return;
    this.editor.setSnippets(getActiveSnippetItems(this.snippetPacks, this.settings.language));
  }

  async resetToDefaultTemplate() {
    const lang = this.settings.language;
    const tpl = getDefaultTemplateForLang(this.templates, lang);
    if (tpl) {
      const expanded = expandTemplatePlaceholders(tpl.code, this.problem);
      this.editor.setValue(expanded.code, { cursorOffset: expanded.cursorOffset, recordHistory: true });
      await saveDraft(this.problem.key, lang, expanded.code);
      this.showToast(`Reset to "${tpl.name}" (⌘Z to undo)`);
    } else {
      this.editor.setValue('', { cursorOffset: 0, recordHistory: true });
      await saveDraft(this.problem.key, lang, '');
      this.showToast('Cleared editor (⌘Z to undo)');
    }
    this.scheduleLint(150);
    this.editor.focus();
  }

  async loadInitialData() {
    await this.loadCodeForLanguage(this.settings.language);
    this.pingHost(false);

    // Load cached CF compilers and refresh silently in background if needed
    const cached = await loadCachedCfCompilers();
    if (this.cfCompilers.length > 0) {
      await saveCachedCfCompilers(this.cfCompilers);
    } else if (cached.length > 0) {
      this.cfCompilers = cached;
    } else {
      fetchCfCompilers(this.problem.submitUrl).then((opts) => {
        if (opts.length > 0) {
          this.cfCompilers = opts;
          saveCachedCfCompilers(opts);
        }
      });
    }
  }

  async loadCodeForLanguage(language) {
    const draft = await loadDraft(this.problem.key, language);
    const defaultTpl = getDefaultTemplateForLang(this.templates, language);
    const expanded = defaultTpl ? expandTemplatePlaceholders(defaultTpl.code, this.problem) : null;

    if (draft !== null) {
      const isUntouchedTemplate = expanded && draft === expanded.code && expanded.cursorOffset !== null;
      const cursorOffset = isUntouchedTemplate ? expanded.cursorOffset : 0;
      this.editor.setValue(draft, { cursorOffset, recordHistory: false });
      this.el.saveIndicator.textContent = 'Draft loaded';
      setTimeout(() => {
        if (this.el.saveIndicator.textContent === 'Draft loaded') this.el.saveIndicator.textContent = '';
      }, 1800);
      if (isUntouchedTemplate && this.isOpen) {
        requestAnimationFrame(() => this.editor?.focus());
      }
      return;
    }

    if (expanded) {
      this.editor.setValue(expanded.code, { cursorOffset: expanded.cursorOffset, recordHistory: false });
      this.el.saveIndicator.textContent = defaultTpl.name;
      setTimeout(() => {
        if (this.el.saveIndicator.textContent === defaultTpl.name) this.el.saveIndicator.textContent = '';
      }, 2000);
      if (this.isOpen && expanded.cursorOffset !== null) {
        requestAnimationFrame(() => this.editor?.focus());
      }
    } else {
      this.editor.setValue('', { cursorOffset: 0, recordHistory: false });
    }
  }

  handleCodeChange(code) {
    this.el.saveIndicator.textContent = 'Saving…';
    if (this.draftSaveTimer) clearTimeout(this.draftSaveTimer);
    const lang = this.settings.language;
    this.draftSaveTimer = setTimeout(async () => {
      await saveDraft(this.problem.key, lang, code);
      this.el.saveIndicator.textContent = 'Saved';
      setTimeout(() => {
        if (this.el.saveIndicator.textContent === 'Saved') this.el.saveIndicator.textContent = '';
      }, 1200);
    }, 320);
    this.scheduleLint(350);
  }

  scheduleLint(delayMs = 350) {
    if (this.lintTimer) clearTimeout(this.lintTimer);
    if (!this.hostReady || this.settings.liveDiagnostics === false) return;
    const lang = this.settings.language;
    if (lang !== 'cpp' && lang !== 'c') {
      this.editor?.clearDiagnostics();
      return;
    }
    this.lintTimer = setTimeout(() => {
      void this.runLiveLint();
    }, delayMs);
  }

  async runLiveLint() {
    if (!this.hostReady || this.settings.liveDiagnostics === false || !this.editor) return;
    const lang = this.settings.language;
    if (lang !== 'cpp' && lang !== 'c') return;
    const code = this.editor.getValue();
    const seq = ++this.lintSeq;
    const res = await this.sendBg({
      type: 'cfse:lint',
      code,
      language: lang,
      cppStd: this.settings.cppStd || 'c++23',
    });
    if (seq !== this.lintSeq) return;
    if (res?.ok && Array.isArray(res.diagnostics)) {
      this.editor.setDiagnostics(res.diagnostics);
    }
  }

  async handleManualSave() {
    const code = this.editor.getValue();
    await saveDraft(this.problem.key, this.settings.language, code);
    if (this.settings.autoSaveToDisk || this.hostReady) {
      const ext = LANGUAGES[this.settings.language]?.ext || '.cpp';
      const fileName = slugifyFilename(this.problem, ext);
      if (this.settings.autoSaveToDisk) {
        const res = await this.sendBg({
          type: 'cfse:native-save-solution',
          directory: this.settings.solutionsDir,
          fileName,
          code,
        });
        if (res?.ok) {
          this.showToast(`Saved to ${fileName}`);
          return;
        }
      }
    }
    this.el.saveIndicator.textContent = 'Saved';
    this.showToast('Draft saved');
  }

  isSideLayout() {
    return (this.settings.testsPosition || 'side') === 'side';
  }

  applyLayoutMode() {
    const side = this.isSideLayout();
    this.el.root.classList.toggle('layout-side', side);
    if (this.el.layoutBtn) {
      this.el.layoutBtn.innerHTML = side ? ICONS.layoutBottom : ICONS.layoutSide;
      this.el.layoutBtn.title = side
        ? 'Move tests below the editor'
        : 'Move tests beside the editor';
    }
    this.updateBottomToggleGlyph();
    this.renderTestTabs();
    this.renderActiveTestBody();
  }

  updateBottomToggleGlyph() {
    if (!this.el.bottomToggle) return;
    const [open, closed] = this.isSideLayout()
      ? [ICONS.chevronLeft, ICONS.chevronRight]
      : [ICONS.chevronDown, ICONS.chevronUp];
    this.el.bottomToggle.innerHTML = this.bottomMinimized ? closed : open;
  }

  applyDimensions() {
    const side = this.isSideLayout();
    const maxPct = side ? 82 : 76;
    const pct = Math.max(28, Math.min(maxPct, Number(this.settings.panelWidthPct) || (side ? 60 : 48)));
    const widthVal = `${pct}vw`;
    this.hostEl.style.setProperty('--cfse-width', widthVal);
    document.documentElement.style.setProperty('--cfse-panel-width', widthVal);

    const bh = Math.max(120, Math.min(Math.round(window.innerHeight * 0.72), Number(this.settings.bottomHeightPx) || 270));
    this.hostEl.style.setProperty('--cfse-bottom-h', `${bh}px`);

    const sw = Math.max(200, Math.min(480, Number(this.settings.sidePaneWidthPx) || 268));
    this.hostEl.style.setProperty('--cfse-side-w', `${sw}px`);

    const fs = Math.max(10.5, Math.min(20, Number(this.settings.fontSize) || 14));
    this.hostEl.style.setProperty('--cfse-font-size', `${fs}px`);

    const fontMap = {
      auto: '"JetBrains Mono", "Fira Code", "SF Mono", Menlo, Monaco, Consolas, monospace',
      fira: '"Fira Code", "JetBrains Mono", "SF Mono", Menlo, monospace',
      jetbrains: '"JetBrains Mono", "Fira Code", "SF Mono", Menlo, monospace',
      sfmono: '"SF Mono", Menlo, Monaco, Consolas, monospace',
      menlo: 'Menlo, Monaco, Consolas, monospace',
    };
    const chosenFont = fontMap[this.settings.fontFamily || 'auto'] || fontMap.auto;
    this.hostEl.style.setProperty('--font-mono', chosenFont);

    const ligOn = this.settings.fontLigatures !== false;
    this.hostEl.style.setProperty('--cfed-ligatures', ligOn ? 'contextual' : 'none');
    this.hostEl.style.setProperty('--cfed-features', ligOn ? '"liga" 1, "calt" 1' : '"liga" 0, "calt" 0');

    this.applyTheme();
  }

  applyTheme() {
    const theme = this.settings.theme || 'dark';
    this.hostEl.setAttribute('data-theme', theme);
    document.documentElement.setAttribute('data-cfse-theme', theme);
  }

  applyOpenState() {
    const rootHtml = document.documentElement;
    if (this.isOpen) {
      rootHtml.classList.add('cfse-split-open');
      rootHtml.classList.toggle('cfse-hide-sidebar', Boolean(this.settings.hideSidebar));
      rootHtml.classList.toggle('cfse-restyle', this.settings.restylePage !== false);
      this.el.root.classList.remove('collapsed');
      this.el.reopen.classList.remove('visible');
    } else {
      rootHtml.classList.remove('cfse-split-open', 'cfse-hide-sidebar', 'cfse-restyle');
      this.el.root.classList.add('collapsed');
      this.el.reopen.classList.add('visible');
    }
  }

  toggleOpen(force) {
    this.isOpen = typeof force === 'boolean' ? force : !this.isOpen;
    this.applyOpenState();
    if (this.isOpen) {
      setTimeout(() => this.editor?.focus(), 60);
    }
  }

  async zoomFont(delta) {
    const next = Math.max(10.5, Math.min(20, Math.round((Number(this.settings.fontSize || 13.5) + delta) * 2) / 2));
    this.settings = await saveSettings({ fontSize: next });
    this.applyDimensions();
    this.showToast(`Font size ${next}px`);
  }

  sendBg(msg) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (res) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
          } else {
            resolve(res);
          }
        });
      } catch (err) {
        resolve({ ok: false, error: err?.message || String(err) });
      }
    });
  }

  async pingHost(refresh = false) {
    this.el.hostDot.className = 'cfse-host-dot';
    this.el.hostDot.title = 'Checking local Mac runner…';
    const res = await this.sendBg({ type: 'cfse:native-ping', refresh });
    if (res?.ok) {
      this.hostReady = true;
      this.hostError = '';
      this.toolchains = res.toolchains;
      this.el.hostDot.className = 'cfse-host-dot ok';
      const defaultCpp = res.toolchains?.cpp?.options?.[0]?.label || 'ready';
      this.el.hostDot.title = `Local runner connected (${defaultCpp}) · Node ${res.nodeVersion}`;
      this.el.hostBanner.classList.remove('visible');

      // Sync templates from disk if extension has only defaults? Let's keep extension as source of truth
      // and push a disk mirror once user saves, OR if user hits Settings.
      if (this.settings.syncTemplatesToDisk) {
        this.syncTemplatesFromDiskIfNewer();
      }
      this.syncSnippetsFromDiskIfNewer();
      this.scheduleLint(200);
    } else {
      this.hostReady = false;
      this.hostError = res?.error || 'Local runner not connected.';
      this.el.hostDot.className = 'cfse-host-dot err';
      this.el.hostDot.title = `Local runner offline: ${this.hostError}`;
      this.el.hostBanner.classList.add('visible');
    }
  }

  async syncTemplatesFromDiskIfNewer() {
    const res = await this.sendBg({ type: 'cfse:native-load-templates' });
    if (res?.ok && res.exists && Array.isArray(res.templates) && res.templates.length > 0) {
      // Only pull from disk when disk has newer updates than local storage
      const localMax = Math.max(0, ...this.templates.map((t) => Number(t.updatedAt) || 0));
      const diskMax = Math.max(0, ...res.templates.map((t) => Number(t.updatedAt) || 0));
      if (diskMax > localMax) {
        this.templates = await saveTemplates(res.templates);
      }
    } else if (res?.ok && !res.exists) {
      await this.sendBg({ type: 'cfse:native-save-templates', templates: this.templates });
    }
  }

  async persistTemplates(nextTemplates) {
    this.templates = await saveTemplates(nextTemplates);
    if (this.settings.syncTemplatesToDisk && this.hostReady) {
      await this.sendBg({ type: 'cfse:native-save-templates', templates: this.templates });
    }
  }

  async syncSnippetsFromDiskIfNewer() {
    const res = await this.sendBg({ type: 'cfse:snippets-load' });
    if (res?.ok && res.exists && Array.isArray(res.packs) && res.packs.length > 0) {
      const localMax = Math.max(0, ...this.snippetPacks.map((p) => Number(p.updatedAt) || 0));
      const diskMax = Math.max(0, ...res.packs.map((p) => Number(p.updatedAt) || 0));
      if (diskMax > localMax) {
        this.snippetPacks = await saveSnippetPacks(res.packs);
        this.syncEditorSnippets();
      }
    } else if (res?.ok && !res.exists && this.snippetPacks.length > 0) {
      await this.sendBg({ type: 'cfse:snippets-save', packs: this.snippetPacks });
    }
  }

  async persistSnippetPacks(nextPacks) {
    this.snippetPacks = await saveSnippetPacks(nextPacks);
    this.syncEditorSnippets();
    if (this.hostReady) {
      await this.sendBg({ type: 'cfse:snippets-save', packs: this.snippetPacks });
    }
  }

  bindEvents() {
    this.el.collapseBtn.addEventListener('click', () => this.toggleOpen(false));
    this.el.reopen.addEventListener('click', () => this.toggleOpen(true));
    this.el.hostDot.addEventListener('click', () => this.openSettingsModal());

    this.el.copyInstall.addEventListener('click', async () => {
      await navigator.clipboard.writeText(INSTALL_CMD).catch(() => {});
      this.showToast('Install command copied!');
    });
    this.el.retryHost.addEventListener('click', () => this.pingHost(true));

    this.el.runBtn.addEventListener('click', () => {
      if (this.isRunning) {
        this.cancelRun();
      } else {
        this.runTests();
      }
    });

    this.el.submitBtn.addEventListener('click', () => this.submitSolution());

    this.el.langSelect.addEventListener('change', async () => {
      const nextLang = this.el.langSelect.value;
      // Save current language draft immediately
      await saveDraft(this.problem.key, this.settings.language, this.editor.getValue());
      this.settings = await saveSettings({ language: nextLang });
      this.editor.setLanguage(nextLang);
      this.editor.clearDiagnostics();
      this.syncEditorSnippets();
      await this.loadCodeForLanguage(nextLang);
      this.scheduleLint(200);
    });

    this.el.themeBtn.addEventListener('click', async () => {
      const nextTheme = this.settings.theme === 'light' ? 'dark' : 'light';
      this.settings = await saveSettings({ theme: nextTheme });
      this.applyTheme();
      this.editor.setTheme(nextTheme);
      this.el.themeBtn.innerHTML = nextTheme === 'light' ? ICONS.moon : ICONS.sun;
    });

    this.el.templatesBtn.addEventListener('click', () => this.openHubModal('templates'));
    this.el.saveTplBtn.addEventListener('click', () => this.quickSaveCurrentAsTemplate());
    this.el.resetCodeBtn.addEventListener('click', () => this.resetToDefaultTemplate());
    this.el.layoutBtn.addEventListener('click', async () => {
      const nextPos = this.isSideLayout() ? 'bottom' : 'side';
      const patch = { testsPosition: nextPos };
      // Automatically widen slightly when switching to 3-column CPH view if currently narrow
      if (nextPos === 'side' && (Number(this.settings.panelWidthPct) || 48) < 56) {
        patch.panelWidthPct = 62;
      }
      this.bottomMinimized = false;
      this.el.bottom.classList.remove('minimized');
      this.settings = await saveSettings(patch);
      this.applyDimensions();
      this.applyLayoutMode();
      this.showToast(nextPos === 'side' ? 'Side results layout (CPH style)' : 'Bottom results layout');
    });
    this.el.settingsBtn.addEventListener('click', () => this.openSettingsModal());

    this.el.cphNewTest.addEventListener('click', () => this.addCustomTest());
    this.el.cphResetTests.addEventListener('click', () => this.resetTestsToSamples());

    this.el.hubTabs.querySelectorAll('[data-hub-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.hubTab = btn.getAttribute('data-hub-tab');
        this.renderHubActiveTab();
      });
    });

    this.el.bottomToggle.addEventListener('click', () => {
      this.bottomMinimized = !this.bottomMinimized;
      this.el.bottom.classList.toggle('minimized', this.bottomMinimized);
      this.updateBottomToggleGlyph();
    });

    // Modal close handlers
    this.shadow.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const which = btn.getAttribute('data-close-modal');
        if (which === 'tpl') this.el.tplModal.classList.remove('open');
        if (which === 'settings') this.el.settingsModal.classList.remove('open');
        if (which === 'sub') this.el.subModal.classList.remove('open');
      });
    });
    [this.el.tplModal, this.el.settingsModal, this.el.subModal].forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) backdrop.classList.remove('open');
      });
    });

    // Global shortcuts anywhere inside the side editor panel
    this.shadow.addEventListener('keydown', (e) => {
      if (e.defaultPrevented) return;
      const mod = e.metaKey || e.ctrlKey;
      if (e.key === 'Escape') {
        this.el.tplModal.classList.remove('open');
        this.el.settingsModal.classList.remove('open');
        this.el.subModal.classList.remove('open');
        return;
      }
      if (mod && (e.key === "'" || e.code === 'Quote') && !e.altKey) {
        e.preventDefault();
        if (this.isRunning) this.cancelRun();
        else this.runTests();
        return;
      }
      if (mod && e.key === 'Enter' && !e.altKey && !e.shiftKey) {
        // Don't accidentally trigger Submit while typing inside modal dialogs
        const inModal =
          this.el.tplModal.classList.contains('open') ||
          this.el.settingsModal.classList.contains('open') ||
          this.el.subModal.classList.contains('open');
        if (!inModal) {
          e.preventDefault();
          this.submitSolution();
        }
      }
    });

    // Horizontal width resize
    this.bindWidthResize();
    // Vertical bottom pane resize
    this.bindHeightResize();

    // Listen to background worker events (native runner stream + submit lifecycle + shortcut)
    chrome.runtime.onMessage.addListener((msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'cfse:toggle-panel') {
        this.toggleOpen();
      } else if (msg.type === 'cfse:native-event') {
        this.handleNativeEvent(msg.event);
      } else if (msg.type === 'cfse:submit-event') {
        this.handleSubmitEvent(msg.event);
      }
    });
  }

  bindWidthResize() {
    let dragging = false;
    this.el.resizeX.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      dragging = true;
      this.el.resizeX.classList.add('dragging');
      document.documentElement.classList.add('cfse-resizing');
    });

    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const vw = window.innerWidth || 1280;
      const rawPct = ((vw - e.clientX) / vw) * 100;
      const maxPct = this.isSideLayout() ? 82 : 76;
      const pct = Math.max(28, Math.min(maxPct, Math.round(rawPct * 10) / 10));
      this.settings.panelWidthPct = pct;
      this.hostEl.style.setProperty('--cfse-width', `${pct}vw`);
      document.documentElement.style.setProperty('--cfse-panel-width', `${pct}vw`);
    });

    window.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      this.el.resizeX.classList.remove('dragging');
      document.documentElement.classList.remove('cfse-resizing');
      saveSettings({ panelWidthPct: this.settings.panelWidthPct });
    });
  }

  bindHeightResize() {
    let dragging = false;
    let dragSide = false;
    let startX = 0;
    let startY = 0;
    let startW = 268;
    let startH = 270;

    this.el.resizeY.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      dragging = true;
      dragSide = this.isSideLayout();
      startX = e.clientX;
      startY = e.clientY;
      const rect = this.el.bottom.getBoundingClientRect();
      startW = rect.width;
      startH = rect.height;
      this.bottomMinimized = false;
      this.el.bottom.classList.remove('minimized');
      this.updateBottomToggleGlyph();
      this.el.resizeY.classList.add('dragging');
      document.documentElement.classList.add(dragSide ? 'cfse-resizing' : 'cfse-resizing-row');
    });

    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      if (dragSide) {
        const delta = e.clientX - startX;
        const maxW = Math.min(520, Math.round(this.el.root.getBoundingClientRect().width * 0.56));
        const nextW = Math.max(195, Math.min(Math.max(220, maxW), Math.round(startW + delta)));
        this.settings.sidePaneWidthPx = nextW;
        this.hostEl.style.setProperty('--cfse-side-w', `${nextW}px`);
      } else {
        const delta = startY - e.clientY;
        const maxH = Math.round(window.innerHeight * 0.72);
        const nextH = Math.max(120, Math.min(maxH, Math.round(startH + delta)));
        this.settings.bottomHeightPx = nextH;
        this.hostEl.style.setProperty('--cfse-bottom-h', `${nextH}px`);
      }
    });

    window.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      this.el.resizeY.classList.remove('dragging');
      document.documentElement.classList.remove('cfse-resizing', 'cfse-resizing-row');
      if (dragSide) saveSettings({ sidePaneWidthPx: this.settings.sidePaneWidthPx });
      else saveSettings({ bottomHeightPx: this.settings.bottomHeightPx });
    });
  }

  setRunningState(running) {
    this.isRunning = running;
    if (running) {
      this.el.runBtn.className = 'cfse-btn cfse-btn-stop';
      this.el.runBtn.innerHTML = `${ICONS.stop}<span>Stop</span>`;
      this.el.runBtn.title = 'Cancel running tests';
    } else {
      this.el.runBtn.className = 'cfse-btn cfse-btn-run';
      this.el.runBtn.innerHTML = `${ICONS.play}<span>Run</span><span class="cfse-kbd">⌘'</span>`;
      this.el.runBtn.title = "Run local tests (Cmd+')";
    }
  }

  async runTests(singleTestId = null) {
    if (this.isRunning) return;
    if (this.bottomMinimized) {
      this.bottomMinimized = false;
      this.el.bottom.classList.remove('minimized');
      this.updateBottomToggleGlyph();
    }

    const targetTests = singleTestId
      ? this.tests.filter((t) => t.id === singleTestId)
      : this.tests;

    if (targetTests.length === 0) {
      this.showToast('No test cases yet. Add one first.');
      return;
    }

    const code = this.editor.getValue();
    await saveDraft(this.problem.key, this.settings.language, code);

    // Optional disk auto-save
    if (this.settings.autoSaveToDisk && this.hostReady) {
      const ext = LANGUAGES[this.settings.language]?.ext || '.cpp';
      void this.sendBg({
        type: 'cfse:native-save-solution',
        directory: this.settings.solutionsDir,
        fileName: slugifyFilename(this.problem, ext),
        code,
      });
    }

    const runId = `run_${Date.now()}`;
    this.currentRunId = runId;
    this.editor.clearDiagnostics();
    this.compilerLog = { text: '', diagnostics: [], status: '', elapsedMs: 0, compiler: '' };
    if (!singleTestId) this.testResults.clear();
    for (const t of targetTests) {
      this.testResults.set(t.id, { verdict: 'RUNNING' });
    }

    this.setRunningState(true);
    this.localStatus = { cls: 'running', text: 'Compiling…', metric: '' };
    this.renderStatusBar();
    this.renderTestTabs();
    this.renderActiveTestBody();

    const timeLimitMs = Number(this.problem.timeLimitMsOverride) || this.problem.timeLimitMs || 2000;
    const memoryLimitMb = Number(this.problem.memoryLimitMbOverride) || this.problem.memoryLimitMb || 256;

    const startRes = await this.sendBg({
      type: 'cfse:native-run',
      payload: {
        runId,
        language: this.settings.language,
        code,
        tests: targetTests.map((t) => ({ id: t.id, input: t.input, expected: t.expected })),
        timeLimitMs,
        memoryLimitMb,
        compareMode: this.settings.compareMode || 'tokens',
        floatEps: Number(this.settings.floatEps) || 1e-6,
        settings: {
          cppCompiler: this.settings.cppCompiler,
          cppStd: this.settings.cppStd,
          cCompiler: this.settings.cCompiler,
          cStd: this.settings.cStd,
          pythonBin: this.settings.pythonBin,
          compileFlags: this.settings.compileFlags,
          defineLocal: this.settings.defineLocal,
        },
      },
    });

    if (!startRes?.ok) {
      this.setRunningState(false);
      this.hostReady = false;
      this.el.hostDot.className = 'cfse-host-dot err';
      this.el.hostBanner.classList.add('visible');
      this.localStatus = { cls: 'ce', text: 'Local runner offline', metric: '' };
      this.compilerLog = {
        text: `${startRes?.error || 'Could not reach native host.'}\n\nRun once in Terminal:\n${INSTALL_CMD}`,
        diagnostics: [],
        status: 'host_error',
        elapsedMs: 0,
        compiler: '',
      };
      this.activeTab = 'log';
      this.openCards.add('log');
      this.renderStatusBar();
      this.renderTestTabs();
      this.renderActiveTestBody();
    }
  }

  async cancelRun() {
    await this.sendBg({ type: 'cfse:native-cancel' });
    this.setRunningState(false);
    this.localStatus = { cls: 'idle', text: 'Cancelled', metric: '' };
    for (const [id, r] of this.testResults.entries()) {
      if (r.verdict === 'RUNNING') this.testResults.delete(id);
    }
    this.renderStatusBar();
    this.renderTestTabs();
    this.renderActiveTestBody();
  }

  handleNativeEvent(ev) {
    if (!ev || (ev.runId && ev.runId !== this.currentRunId)) return;

    if (ev.type === 'host_error') {
      this.setRunningState(false);
      this.hostReady = false;
      this.el.hostDot.className = 'cfse-host-dot err';
      this.el.hostBanner.classList.add('visible');
      this.localStatus = { cls: 'ce', text: 'Runner disconnected', metric: '' };
      this.compilerLog = { text: ev.error || 'Native host disconnected.', diagnostics: [], status: 'host_error' };
      this.activeTab = 'log';
      this.openCards.add('log');
      this.renderStatusBar();
      this.renderTestTabs();
      this.renderActiveTestBody();
      return;
    }

    if (ev.type === 'compile_start') {
      this.localStatus = { cls: 'running', text: `Compiling (${ev.compiler})…`, metric: '' };
      this.renderStatusBar();
      return;
    }

    if (ev.type === 'compile_error') {
      this.setRunningState(false);
      this.hostReady = true;
      this.el.hostDot.className = 'cfse-host-dot ok';
      this.compilerLog = {
        text: ev.output || 'Compilation failed.',
        diagnostics: ev.diagnostics || [],
        status: 'error',
        elapsedMs: ev.elapsedMs || 0,
        compiler: ev.compiler || '',
      };
      this.editor.setDiagnostics(ev.diagnostics || []);
      const errCount = (ev.diagnostics || []).filter((d) => d.severity === 'error').length;
      this.localStatus = {
        cls: 'ce',
        text: errCount > 0 ? `CE · ${errCount} error${errCount > 1 ? 's' : ''}` : 'Compilation Error',
        metric: ev.elapsedMs ? `${ev.elapsedMs} ms` : '',
      };
      for (const [id, r] of this.testResults.entries()) {
        if (r.verdict === 'RUNNING') this.testResults.delete(id);
      }
      this.activeTab = 'log';
      this.openCards.add('log');
      this.renderStatusBar();
      this.renderTestTabs();
      this.renderActiveTestBody();
      return;
    }

    if (ev.type === 'compile_done') {
      this.hostReady = true;
      this.el.hostDot.className = 'cfse-host-dot ok';
      this.compilerLog = {
        text: ev.warnings || '',
        diagnostics: ev.diagnostics || [],
        status: ev.warnings ? 'warning' : 'ok',
        elapsedMs: ev.elapsedMs || 0,
        compiler: ev.compiler || '',
      };
      if (ev.diagnostics?.length) {
        this.editor.setDiagnostics(ev.diagnostics);
      }
      this.localStatus = {
        cls: 'running',
        text: 'Running tests…',
        metric: ev.elapsedMs ? `compile ${ev.elapsedMs} ms` : '',
      };
      this.renderStatusBar();
      return;
    }

    if (ev.type === 'test_start') {
      this.testResults.set(ev.testId, { verdict: 'RUNNING' });
      this.localStatus = { cls: 'running', text: `Running test ${ev.index + 1}…`, metric: '' };
      this.renderStatusBar();
      this.renderTestTabs();
      if (this.isSideLayout() || this.activeTab === ev.testId) this.renderActiveTestBody();
      return;
    }

    if (ev.type === 'test_result') {
      this.testResults.set(ev.testId, ev);
      // Auto-open diff view when WA
      if (ev.verdict === 'WA') {
        this.diffModes.set(ev.testId, true);
      }
      this.renderTestTabs();
      if (this.isSideLayout() || this.activeTab === ev.testId) this.renderActiveTestBody();
      return;
    }

    if (ev.type === 'run_complete') {
      this.setRunningState(false);
      const memStr = formatBytes(ev.maxMemoryBytes);
      const metric = [`${ev.maxTimeMs ?? 0} ms`, memStr].filter(Boolean).join(' · ');
      const v = ev.overallVerdict;
      if (v === 'AC') {
        this.localStatus = { cls: 'ac', text: `AC · ${ev.passedCount}/${ev.totalCount} passed`, metric };
      } else if (v === 'NO_TESTS') {
        this.localStatus = { cls: 'idle', text: 'No tests', metric };
      } else {
        // Focus first failing test automatically so user immediately sees why it failed
        const firstFail = this.tests.find((t) => {
          const r = this.testResults.get(t.id);
          return r && r.verdict !== 'AC' && r.verdict !== 'RAN';
        });
        if (firstFail) {
          this.activeTab = firstFail.id;
          this.openCards.add(firstFail.id);
        }
        this.localStatus = {
          cls: verdictClass(v),
          text: `${v} · ${ev.passedCount}/${ev.totalCount} passed`,
          metric,
        };
      }
      this.renderStatusBar();
      this.renderTestTabs();
      this.renderActiveTestBody();
      return;
    }

    if (ev.type === 'run_cancelled') {
      this.setRunningState(false);
      this.localStatus = { cls: 'idle', text: 'Cancelled', metric: '' };
      this.renderStatusBar();
      this.renderTestTabs();
      this.renderActiveTestBody();
      return;
    }

    if (ev.type === 'run_error') {
      this.setRunningState(false);
      this.localStatus = { cls: 're', text: 'Runner error', metric: '' };
      this.compilerLog = { text: ev.error || 'Unknown error', diagnostics: [], status: 'error' };
      this.activeTab = 'log';
      this.openCards.add('log');
      this.renderStatusBar();
      this.renderTestTabs();
      this.renderActiveTestBody();
    }
  }

  async submitSolution() {
    if (this.isSubmitting) return;
    const code = this.editor.getValue();
    if (!code.trim()) {
      this.showToast('Editor is empty — write some code first');
      return;
    }

    await saveDraft(this.problem.key, this.settings.language, code);

    if (this.pollAbort) {
      this.pollAbort.abort();
      this.pollAbort = null;
    }

    this.isSubmitting = true;
    this.el.submitBtn.disabled = true;
    this.cfStatus = { cls: 'running', text: 'Submitting…', url: null };
    this.renderStatusBar();

    const lang = LANGUAGES[this.settings.language] || LANGUAGES.cpp;
    const savedProgramType = this.settings.programTypeByLang?.[this.settings.language] || '';
    const programTypeId = pickBestCfProgramType(this.cfCompilers, this.settings.language, savedProgramType);

    const res = await this.sendBg({
      type: 'cfse:submit',
      job: {
        submitUrl: this.problem.submitUrl,
        submissionBaseUrl: this.problem.submissionBaseUrl,
        contestId: this.problem.contestId,
        index: this.problem.index,
        code,
        programTypeId,
        matchPatterns: lang.cfMatchPatterns.map((r) => r.source),
        submitMode: this.settings.submitMode || 'background',
      },
    });

    if (!res?.ok) {
      this.isSubmitting = false;
      this.el.submitBtn.disabled = false;
      this.cfStatus = { cls: 'wa', text: res?.error || 'Submit failed', url: null };
      this.renderStatusBar();
    }
  }

  handleSubmitEvent(ev) {
    if (!ev) return;

    if (Array.isArray(ev.compilers) && ev.compilers.length > 0) {
      this.cfCompilers = ev.compilers;
      saveCachedCfCompilers(ev.compilers);
    }

    if (ev.status === 'opening' || ev.status === 'submitting') {
      this.cfStatus = { cls: 'running', text: ev.message || 'Submitting…', url: null };
      this.renderStatusBar();
      return;
    }

    this.isSubmitting = false;
    this.el.submitBtn.disabled = false;

    if (ev.status === 'prefilled') {
      this.cfStatus = { cls: 'idle', text: 'Pre-filled in submit tab', url: null };
      this.showToast('Submit tab opened with code pre-filled');
      this.renderStatusBar();
      return;
    }

    if (ev.status === 'login_required') {
      this.cfStatus = { cls: 'tle', text: 'Log in to Codeforces', url: null };
      this.showToast('Please log in to Codeforces in the opened tab');
      this.renderStatusBar();
      return;
    }

    if (ev.status === 'verification_required') {
      this.cfStatus = { cls: 'tle', text: 'Complete verification in tab', url: null };
      this.showToast('Code pre-filled — complete verification in the opened tab');
      this.renderStatusBar();
      return;
    }

    if (ev.status === 'error') {
      this.cfStatus = { cls: 'wa', text: ev.message || 'Submit failed', url: null };
      this.showToast(ev.message || 'Submit failed', 3600);
      this.renderStatusBar();
      return;
    }

    if (ev.status === 'submitted') {
      const subId = ev.submissionId || null;
      const subUrl = subId ? `${this.problem.submissionBaseUrl}/${subId}` : this.problem.mySubmissionsUrl;
      this.cfStatus = { cls: 'running', text: 'In queue…', url: subUrl };
      this.showToast('Submitted to Codeforces!');
      this.renderStatusBar();

      this.pollAbort = new AbortController();
      startVerdictPolling({
        problem: this.problem,
        submissionId: subId,
        signal: this.pollAbort.signal,
        onUpdate: (status) => {
          const metricParts = [];
          if (status.timeMs !== null) metricParts.push(`${status.timeMs} ms`);
          if (status.memoryBytes) metricParts.push(formatBytes(status.memoryBytes));
          this.cfStatus = {
            cls: status.cls,
            text: `CF: ${status.label}${metricParts.length ? ` · ${metricParts.join(' · ')}` : ''}`,
            url: status.url || subUrl,
            submissionId: status.submissionId || subId,
            terminal: Boolean(status.terminal),
          };
          this.renderStatusBar();
          if (status.terminal && status.cls === 'ac') {
            this.showToast('Accepted on Codeforces', 3200);
          } else if (status.terminal && status.cls !== 'ac' && status.cls !== 'idle' && this.settings.openSubmissionOnFail && (status.url || subUrl)) {
            this.sendBg({ type: 'cfse:open-url', url: status.url || subUrl });
          }
        },
      });
    }
  }

  renderStatusBar() {
    const ls = this.localStatus;
    const spinner = ls.cls === 'running' ? '<span class="cfse-spinner"></span>' : '';
    const metricHtml = ls.metric ? `<span class="cfse-metric">${escapeHtml(ls.metric)}</span>` : '';
    const landed = ls.cls !== this.lastStatusCls && !['idle', 'running'].includes(ls.cls) ? ' landed' : '';
    this.lastStatusCls = ls.cls;
    this.el.localStatus.innerHTML =
      `<span class="cfse-pill ${ls.cls}${landed}" title="${escapeHtml(ls.text)}">${spinner}<span>${escapeHtml(ls.text)}</span></span>${metricHtml}`;

    if (!this.cfStatus) {
      this.el.cfStatus.innerHTML = '';
      return;
    }
    const cf = this.cfStatus;
    const cfSpinner = cf.cls === 'running' ? '<span class="cfse-spinner"></span>' : '';
    if (cf.url) {
      this.el.cfStatus.innerHTML =
        `<div class="cfse-cf-wrap">` +
        `<span class="cfse-pill ${cf.cls}" title="${escapeHtml(cf.text)}">${cfSpinner}<span>${escapeHtml(cf.text)}</span></span>` +
        (cf.submissionId
          ? `<button class="cfse-btn cfse-btn-sm" id="cfse-sub-view-btn" title="View submitted code &amp; judge test details inside extension">View</button>`
          : '') +
        `<a class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon" href="${escapeHtml(cf.url)}" target="_blank" rel="noopener noreferrer" title="Open submission on Codeforces in new tab">${ICONS.external}</a>` +
        `</div>`;
      this.el.cfStatus.querySelector('#cfse-sub-view-btn')?.addEventListener('click', () => {
        void this.openSubmissionModal(cf.url, cf.submissionId);
      });
    } else {
      this.el.cfStatus.innerHTML =
        `<span class="cfse-pill ${cf.cls}" title="${escapeHtml(cf.text)}">${cfSpinner}<span>${escapeHtml(cf.text)}</span></span>`;
    }
  }

  async openSubmissionModal(url, submissionId = null) {
    this.el.subTitle.textContent = submissionId ? `Submission #${submissionId}` : 'Submission Details';
    this.el.subOpenExt.href = url || this.problem.mySubmissionsUrl;
    this.el.subModal.classList.add('open');
    this.el.subBody.innerHTML = `<div class="cfse-empty"><span class="cfse-spinner" style="display:inline-block;margin-right:6px;"></span>Loading submission from Codeforces…</div>`;

    try {
      const details = await fetchSubmissionDetails(url);
      const tests = details.tests || [];
      const activeSubTab = tests.length > 0 ? 'tests' : details.compilerMessage ? 'ce' : 'code';
      let currentTab = activeSubTab;

      const render = () => {
        const metaParts = [details.time, details.memory].filter(Boolean).join(' · ');
        const vLower = (details.verdict || '').toLowerCase();
        const vCls = vLower.includes('accepted') ? 'ac' : vLower.includes('wrong') ? 'wa' : vLower.includes('time') ? 'tle' : vLower.includes('compilation') ? 'ce' : vLower.includes('runtime') ? 're' : 'idle';

        let contentHtml = '';
        if (currentTab === 'tests') {
          contentHtml = tests.length === 0
            ? `<div class="cfse-empty">Codeforces hides individual test case details for this submission (for example during live contests or gyms). You can still view your submitted code or open the submission page in a new tab.</div>`
            : `<div class="cfse-sub-list">${tests.map((t, idx) => {
              const bad = t.verdict && t.verdict !== 'OK';
              const ok = t.verdict === 'OK';
              return `
                <div class="cfse-sub-card ${bad ? 'bad' : ok ? 'ok' : ''}">
                  <div class="cfse-row" style="justify-content:space-between;">
                    <span class="cfse-sub-caption">${escapeHtml(t.caption || `Test #${t.index}`)}</span>
                    ${t.input ? `<button class="cfse-btn cfse-btn-sm" data-sub-add-test="${idx}">${ICONS.plus}<span>Add to Tests</span></button>` : ''}
                  </div>
                  ${t.input ? `<div class="cfse-field"><span class="cfse-label">Input</span><pre class="cfse-pre">${escapeHtml(t.input)}</pre></div>` : ''}
                  ${t.answer && t.output ? `<div class="cfse-field"><span class="cfse-label">Diff (Expected vs Your Output)</span>${renderDiffHtml(t.answer, t.output)}</div>` : (
                    `${t.output ? `<div class="cfse-field"><span class="cfse-label">Your Output</span><pre class="cfse-pre">${escapeHtml(t.output)}</pre></div>` : ''}` +
                    `${t.answer ? `<div class="cfse-field"><span class="cfse-label">Expected</span><pre class="cfse-pre">${escapeHtml(t.answer)}</pre></div>` : ''}`
                  )}
                  ${t.checker ? `<div class="cfse-field"><span class="cfse-label">Checker</span><pre class="cfse-pre stderr">${escapeHtml(t.checker)}</pre></div>` : ''}
                </div>
              `;
            }).join('')}</div>`;
        } else if (currentTab === 'ce') {
          contentHtml = `<pre class="cfse-pre err" style="max-height:360px;">${escapeHtml(details.compilerMessage || 'No compiler message.')}</pre>`;
        } else {
          contentHtml = details.source
            ? `<div class="cfse-field"><div class="cfse-field-head"><span class="cfse-label">Submitted Source Code</span><button class="cfse-btn cfse-btn-sm" id="cfse-sub-copy-src">${ICONS.copy}<span>Copy</span></button></div><pre class="cfse-pre cfse-sub-source">${escapeHtml(details.source)}</pre></div>`
            : `<div class="cfse-empty">Source code is not visible here. Click <strong>Open Tab</strong> above to view it on Codeforces.</div>`;
        }

        this.el.subBody.innerHTML = `
          <div class="cfse-row" style="justify-content:space-between;margin-bottom:10px;">
            <div class="cfse-row">
              <span class="cfse-pill ${vCls}">${escapeHtml(details.verdict || this.cfStatus?.text || 'Submission')}</span>
              ${metaParts ? `<span class="cfse-metric">${escapeHtml(metaParts)}</span>` : ''}
            </div>
            <div class="cfse-row">
              <button class="cfse-btn cfse-btn-sm ${currentTab === 'tests' ? '' : 'cfse-btn-ghost'}" data-sub-tab="tests">Tests (${tests.length})</button>
              ${details.compilerMessage ? `<button class="cfse-btn cfse-btn-sm ${currentTab === 'ce' ? '' : 'cfse-btn-ghost'}" data-sub-tab="ce">Compile Error</button>` : ''}
              <button class="cfse-btn cfse-btn-sm ${currentTab === 'code' ? '' : 'cfse-btn-ghost'}" data-sub-tab="code">Code</button>
            </div>
          </div>
          ${contentHtml}
        `;

        this.el.subBody.querySelectorAll('[data-sub-tab]').forEach((btn) => {
          btn.addEventListener('click', () => {
            currentTab = btn.getAttribute('data-sub-tab');
            render();
          });
        });
        this.el.subBody.querySelector('#cfse-sub-copy-src')?.addEventListener('click', () => {
          this.copyText(details.source, 'Submitted code copied');
        });
        this.el.subBody.querySelectorAll('[data-sub-add-test]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const t = tests[Number(btn.getAttribute('data-sub-add-test'))];
            if (!t) return;
            const newTest = {
              id: `judge-${Date.now()}`,
              name: `Judge #${t.index}`,
              input: t.input,
              expected: t.answer || '',
              isSample: false,
            };
            this.tests.push(newTest);
            await saveCustomTests(this.problem.key, this.tests);
            this.activeTab = newTest.id;
            this.openCards.add(newTest.id);
            this.renderTestTabs();
            this.renderActiveTestBody();
            this.el.subModal.classList.remove('open');
            this.showToast(`Added Judge #${t.index} to testcases!`);
          });
        });
      };

      render();
    } catch (err) {
      this.el.subBody.innerHTML = `<div class="cfse-empty">Could not load submission details inline (${escapeHtml(err?.message || String(err))}).<br /><br /><a class="cfse-btn cfse-btn-submit cfse-btn-sm" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${ICONS.external}<span>Open on Codeforces</span></a></div>`;
    }
  }

  async addCustomTest() {
    const customCount = this.tests.filter((t) => !t.isSample).length + 1;
    const newTest = {
      id: `custom-${Date.now()}`,
      name: `Custom ${customCount}`,
      input: '',
      expected: '',
      isSample: false,
    };
    this.tests.push(newTest);
    await saveCustomTests(this.problem.key, this.tests);
    this.activeTab = newTest.id;
    this.openCards.add(newTest.id);
    this.renderTestTabs();
    this.renderActiveTestBody();
    const targetInput = this.el.testBody.querySelector(`[data-input-for="${CSS.escape(newTest.id)}"], #cfse-input-edit`);
    targetInput?.focus();
  }

  async resetTestsToSamples() {
    this.tests = this.problem.samples.map((s) => ({ ...s }));
    this.testResults.clear();
    this.diffModes.clear();
    await saveCustomTests(this.problem.key, this.tests);
    this.activeTab = this.tests[0]?.id || 'log';
    this.openCards = new Set(this.tests[0] ? [this.tests[0].id] : ['log']);
    this.renderTestTabs();
    this.renderActiveTestBody();
    this.showToast('Reset to problem samples');
  }

  renderTestTabs() {
    const parts = [];
    for (const t of this.tests) {
      const res = this.testResults.get(t.id);
      const dotCls = res ? verdictClass(res.verdict) : '';
      const active = this.activeTab === t.id ? 'active' : '';
      parts.push(
        `<button class="cfse-tab ${active}" data-tab-id="${escapeHtml(t.id)}">` +
        `<span class="cfse-tab-dot ${dotCls}"></span>` +
        `<span>${escapeHtml(t.name)}</span>` +
        `</button>`
      );
    }

    const logActive = this.activeTab === 'log' ? 'active' : '';
    const logDot = this.compilerLog.status === 'error' || this.compilerLog.status === 'host_error'
      ? 'ce'
      : this.compilerLog.status === 'warning'
        ? 'tle'
        : this.compilerLog.status === 'ok'
          ? 'ac'
          : '';
    parts.push(
      `<button class="cfse-tab ${logActive}" data-tab-id="log">` +
      `<span class="cfse-tab-dot ${logDot}"></span>` +
      `<span>Log</span>` +
      `</button>`
    );

    parts.push('<span class="cfse-tab-spacer"></span>');
    parts.push(`<button class="cfse-btn cfse-btn-ghost cfse-btn-sm" id="cfse-add-test" title="Add custom test case">${ICONS.plus}<span>Test</span></button>`);
    parts.push(`<button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon" id="cfse-reset-tests" title="Reset to problem sample tests">${ICONS.reset}</button>`);

    this.el.testTabs.innerHTML = parts.join('');

    this.el.testTabs.querySelectorAll('[data-tab-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeTab = btn.getAttribute('data-tab-id');
        this.renderTestTabs();
        this.renderActiveTestBody();
      });
    });

    this.el.testTabs.querySelector('#cfse-add-test')?.addEventListener('click', () => this.addCustomTest());
    this.el.testTabs.querySelector('#cfse-reset-tests')?.addEventListener('click', () => this.resetTestsToSamples());
  }

  renderCphSideCards() {
    const cards = [];

    for (let i = 0; i < this.tests.length; i++) {
      const t = this.tests[i];
      const res = this.testResults.get(t.id);
      const hasResult = Boolean(res && res.verdict !== 'RUNNING');
      const dotCls = res ? verdictClass(res.verdict) : '';
      const isOpen = this.openCards.has(t.id);
      const isWA = hasResult && res.verdict === 'WA';
      const showDiff = isWA ? (this.diffModes.get(t.id) ?? true) : (this.diffModes.get(t.id) ?? false);
      const label = t.name;

      let pillHtml = '';
      if (hasResult) {
        const ms = Number.isFinite(res.elapsedMs) ? ` ${res.elapsedMs} ms` : '';
        pillHtml = `<span class="cfse-verdict ${verdictClass(res.verdict)}">${escapeHtml(res.verdict)}${escapeHtml(ms)}</span>`;
      }

      let bodyHtml = '';
      if (isOpen) {
        let outHtml = '';
        if (hasResult) {
          const toggleBtn = t.expected
            ? `<button class="cfse-btn cfse-btn-ghost cfse-btn-sm" data-cph-diff="${escapeHtml(t.id)}">${showDiff ? 'Raw' : 'Diff'}</button>`
            : '';
          const actualBlock = showDiff && t.expected
            ? renderDiffHtml(t.expected, res.actual || '')
            : `<pre class="cfse-pre ${res.verdict === 'RE' || res.verdict === 'TLE' || res.verdict === 'MLE' ? 'err' : ''}">${escapeHtml(res.actual || '(empty)')}</pre>`;
          outHtml += `
            <div class="cfse-field">
              <div class="cfse-field-head">
                <span class="cfse-label">${showDiff && t.expected ? 'Diff' : 'Output'}</span>
                <div class="cfse-row">
                  ${toggleBtn}
                  <button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon" data-cph-copy-act="${escapeHtml(t.id)}" title="Copy">${ICONS.copy}</button>
                </div>
              </div>
              ${actualBlock}
            </div>
          `;
          if (res.stderr && res.stderr.trim()) {
            outHtml += `
              <div class="cfse-field">
                <div class="cfse-field-head">
                  <span class="cfse-label">stderr</span>
                  <button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon" data-cph-copy-err="${escapeHtml(t.id)}" title="Copy">${ICONS.copy}</button>
                </div>
                <pre class="cfse-pre stderr">${escapeHtml(res.stderr)}</pre>
              </div>
            `;
          }
        }

        bodyHtml = `
          <div class="cfse-cph-card-body">
            <div class="cfse-field">
              <div class="cfse-field-head">
                <span class="cfse-label">Input</span>
                <button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon" data-cph-copy-in="${escapeHtml(t.id)}" title="Copy">${ICONS.copy}</button>
              </div>
              <textarea class="cfse-textarea" data-input-for="${escapeHtml(t.id)}" spellcheck="false" placeholder="stdin…">${escapeHtml(t.input)}</textarea>
            </div>
            <div class="cfse-field">
              <div class="cfse-field-head">
                <span class="cfse-label">Expected output</span>
                <button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon" data-cph-copy-exp="${escapeHtml(t.id)}" title="Copy">${ICONS.copy}</button>
              </div>
              <textarea class="cfse-textarea" data-exp-for="${escapeHtml(t.id)}" spellcheck="false" placeholder="optional stdout…">${escapeHtml(t.expected)}</textarea>
            </div>
            ${outHtml}
          </div>
        `;
      }

      cards.push(`
        <div class="cfse-cph-card ${isOpen ? 'open' : ''} ${this.justOpened === t.id ? 'just-opened' : ''}">
          <div class="cfse-cph-card-head" data-cph-toggle="${escapeHtml(t.id)}">
            <div class="cfse-cph-card-title">
              <span class="cfse-cph-chev">${ICONS.chevronRight}</span>
              <span class="cfse-tab-dot ${dotCls}"></span>
              <span>${escapeHtml(label)}</span>
              ${pillHtml}
            </div>
            <div class="cfse-cph-card-actions">
              <button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon" data-cph-run="${escapeHtml(t.id)}" title="Run ${escapeHtml(label)}">${ICONS.play}</button>
              <button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon cfse-btn-danger" data-cph-del="${escapeHtml(t.id)}" title="Delete ${escapeHtml(label)}">${ICONS.trash}</button>
            </div>
          </div>
          ${bodyHtml}
        </div>
      `);
    }

    // Compiler / Log card (always accessible, auto-opened on CE/warnings)
    const log = this.compilerLog;
    const hasLog = Boolean(log.text || (log.diagnostics && log.diagnostics.length > 0));
    const logOpen = this.openCards.has('log') && (hasLog || this.tests.length === 0);
    const logDot = log.status === 'error' || log.status === 'host_error'
      ? 'ce'
      : log.status === 'warning'
        ? 'tle'
        : log.status === 'ok'
          ? 'ac'
          : '';
    if (hasLog || this.tests.length === 0) {
      const diagItems = (log.diagnostics || []).map((d) => {
        const sev = d.severity === 'warning' ? 'warning' : d.severity === 'info' ? 'info' : 'error';
        return (
          `<button class="cfse-diag-item ${sev}" data-line="${d.line}">` +
          `<span class="cfse-diag-loc">:${d.line}:${d.col || 1}</span>` +
          `<span>${escapeHtml(d.message)}</span>` +
          `</button>`
        );
      }).join('');
      cards.push(`
        <div class="cfse-cph-card ${logOpen ? 'open' : ''} ${this.justOpened === 'log' ? 'just-opened' : ''}">
          <div class="cfse-cph-card-head" data-cph-toggle="log">
            <div class="cfse-cph-card-title">
              <span class="cfse-cph-chev">${ICONS.chevronRight}</span>
              <span class="cfse-tab-dot ${logDot}"></span>
              <span>${log.status === 'error' ? 'Compile Error' : log.status === 'warning' ? 'Warnings' : 'Compiler Log'}</span>
            </div>
          </div>
          ${logOpen ? `
            <div class="cfse-cph-card-body">
              ${diagItems ? `<div class="cfse-diag-list">${diagItems}</div>` : ''}
              <pre class="cfse-pre ${log.status === 'error' ? 'err' : ''}">${escapeHtml(log.text || 'No output.')}</pre>
            </div>
          ` : ''}
        </div>
      `);
    }

    this.el.testBody.innerHTML = cards.length > 0
      ? cards.join('')
      : `<div class="cfse-empty">No test cases yet. Use <strong>Add test</strong> below to create one.</div>`;

    // Wire CPH card events
    const autoSize = (ta, maxH = 460) => {
      if (!ta) return;
      ta.style.height = 'auto';
      const nextH = Math.min(maxH, Math.max(36, ta.scrollHeight + 2));
      ta.style.height = `${nextH}px`;
    };

    this.el.testBody.querySelectorAll('[data-cph-toggle]').forEach((head) => {
      head.addEventListener('click', (e) => {
        if (e.target.closest('[data-cph-run], [data-cph-del]')) return;
        const id = head.getAttribute('data-cph-toggle');
        if (this.openCards.has(id)) this.openCards.delete(id);
        else {
          this.openCards.add(id);
          this.justOpened = id;
        }
        this.renderCphSideCards();
        this.justOpened = null;
      });
    });

    this.el.testBody.querySelectorAll('[data-cph-run]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.getAttribute('data-cph-run');
        this.openCards.add(id);
        this.runTests(id);
      });
    });

    this.el.testBody.querySelectorAll('[data-cph-del]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const id = btn.getAttribute('data-cph-del');
        this.tests = this.tests.filter((t) => t.id !== id);
        this.testResults.delete(id);
        this.openCards.delete(id);
        await saveCustomTests(this.problem.key, this.tests);
        this.renderTestTabs();
        this.renderCphSideCards();
      });
    });

    this.el.testBody.querySelectorAll('[data-input-for]').forEach((ta) => {
      const id = ta.getAttribute('data-input-for');
      const test = this.tests.find((t) => t.id === id);
      if (!test) return;
      autoSize(ta);
      ta.addEventListener('input', () => {
        test.input = ta.value;
        autoSize(ta);
        saveCustomTests(this.problem.key, this.tests);
      });
    });

    this.el.testBody.querySelectorAll('[data-exp-for]').forEach((ta) => {
      const id = ta.getAttribute('data-exp-for');
      const test = this.tests.find((t) => t.id === id);
      if (!test) return;
      autoSize(ta);
      ta.addEventListener('input', () => {
        test.expected = ta.value;
        autoSize(ta);
        saveCustomTests(this.problem.key, this.tests);
      });
    });

    this.el.testBody.querySelectorAll('[data-cph-copy-in]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const t = this.tests.find((x) => x.id === btn.getAttribute('data-cph-copy-in'));
        if (t) this.copyText(t.input, 'Input copied');
      });
    });
    this.el.testBody.querySelectorAll('[data-cph-copy-exp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const t = this.tests.find((x) => x.id === btn.getAttribute('data-cph-copy-exp'));
        if (t) this.copyText(t.expected, 'Expected output copied');
      });
    });
    this.el.testBody.querySelectorAll('[data-cph-copy-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const r = this.testResults.get(btn.getAttribute('data-cph-copy-act'));
        this.copyText(r?.actual || '', 'Output copied');
      });
    });
    this.el.testBody.querySelectorAll('[data-cph-copy-err]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const r = this.testResults.get(btn.getAttribute('data-cph-copy-err'));
        this.copyText(r?.stderr || '', 'Stderr copied');
      });
    });
    this.el.testBody.querySelectorAll('[data-cph-diff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-cph-diff');
        const r = this.testResults.get(id);
        const cur = r?.verdict === 'WA' ? (this.diffModes.get(id) ?? true) : (this.diffModes.get(id) ?? false);
        this.diffModes.set(id, !cur);
        this.renderCphSideCards();
      });
    });
    this.el.testBody.querySelectorAll('[data-line]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.editor.goToLine(Number(btn.getAttribute('data-line')));
      });
    });
  }

  renderActiveTestBody() {
    if (this.isSideLayout()) {
      this.renderCphSideCards();
      return;
    }
    if (this.activeTab === 'log') {
      this.renderLogBody();
      return;
    }

    const test = this.tests.find((t) => t.id === this.activeTab);
    if (!test) {
      this.el.testBody.innerHTML = `<div class="cfse-empty">No test cases found on this page. Click <strong>+ Test</strong> to add one.</div>`;
      return;
    }

    const res = this.testResults.get(test.id);
    const hasResult = Boolean(res && res.verdict !== 'RUNNING');
    const isWA = hasResult && res.verdict === 'WA';
    const showDiff = isWA ? (this.diffModes.get(test.id) ?? true) : (this.diffModes.get(test.id) ?? false);
    const stacked = (this.el.root.getBoundingClientRect().width || 600) < 470;

    let resultBannerHtml = '';
    if (res?.verdict === 'RUNNING') {
      resultBannerHtml = `<span class="cfse-pill running"><span class="cfse-spinner"></span>Running…</span>`;
    } else if (hasResult) {
      const meta = [];
      if (Number.isFinite(res.elapsedMs)) meta.push(`${res.elapsedMs} ms`);
      if (res.memoryBytes) meta.push(formatBytes(res.memoryBytes));
      resultBannerHtml =
        `<div class="cfse-row">` +
        `<span class="cfse-pill ${verdictClass(res.verdict)}">${escapeHtml(res.verdict)}</span>` +
        (meta.length ? `<span class="cfse-metric">${escapeHtml(meta.join(' · '))}</span>` : '') +
        (res.reason ? `<span class="cfse-hint">${escapeHtml(res.reason)}</span>` : '') +
        `</div>`;
    } else {
      resultBannerHtml = `<span class="cfse-hint">${test.isSample ? 'Scraped sample test' : 'Custom test case'}</span>`;
    }

    let outputSectionHtml = '';
    if (hasResult) {
      const toggleDiffBtn = test.expected
        ? `<button class="cfse-btn cfse-btn-ghost cfse-btn-sm" id="cfse-toggle-diff">${showDiff ? 'Raw' : 'Diff'}</button>`
        : '';
      const actualBlock = showDiff && test.expected
        ? renderDiffHtml(test.expected, res.actual || '')
        : `<pre class="cfse-pre ${res.verdict === 'RE' || res.verdict === 'TLE' || res.verdict === 'MLE' ? 'err' : ''}">${escapeHtml(res.actual || '(empty)')}</pre>`;

      outputSectionHtml += `
        <div class="cfse-field">
          <div class="cfse-field-head">
            <span class="cfse-label">${showDiff && test.expected ? 'Diff' : 'Output'}</span>
            <div class="cfse-row">
              ${toggleDiffBtn}
              <button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon" id="cfse-copy-actual" title="Copy actual output">${ICONS.copy}</button>
            </div>
          </div>
          ${actualBlock}
        </div>
      `;

      if (res.stderr && res.stderr.trim()) {
        outputSectionHtml += `
          <div class="cfse-field">
            <div class="cfse-field-head">
              <span class="cfse-label">stderr</span>
              <button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon" id="cfse-copy-stderr" title="Copy stderr">${ICONS.copy}</button>
            </div>
            <pre class="cfse-pre stderr">${escapeHtml(res.stderr)}</pre>
          </div>
        `;
      }
    }

    this.el.testBody.innerHTML = `
      <div class="cfse-test-meta-row">
        ${resultBannerHtml}
        <div class="cfse-row">
          <button class="cfse-btn cfse-btn-sm" id="cfse-run-single" title="Run only ${escapeHtml(test.name)}">${ICONS.play}<span>Run</span></button>
          <button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon cfse-btn-danger" id="cfse-delete-test" title="Delete ${escapeHtml(test.name)}">${ICONS.trash}</button>
        </div>
      </div>

      <div class="cfse-io-grid ${stacked ? 'stacked' : ''}">
        <div class="cfse-field">
          <div class="cfse-field-head">
            <span class="cfse-label">Input</span>
            <button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon" id="cfse-copy-input" title="Copy input">${ICONS.copy}</button>
          </div>
          <textarea class="cfse-textarea" id="cfse-input-edit" spellcheck="false" placeholder="stdin…">${escapeHtml(test.input)}</textarea>
        </div>
        <div class="cfse-field">
          <div class="cfse-field-head">
            <span class="cfse-label">Expected output</span>
            <button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon" id="cfse-copy-expected" title="Copy expected output">${ICONS.copy}</button>
          </div>
          <textarea class="cfse-textarea" id="cfse-expected-edit" spellcheck="false" placeholder="optional expected stdout…">${escapeHtml(test.expected)}</textarea>
        </div>
      </div>

      ${outputSectionHtml}
    `;

    const inputEl = this.el.testBody.querySelector('#cfse-input-edit');
    const expEl = this.el.testBody.querySelector('#cfse-expected-edit');

    const autoSizeBottom = (ta) => {
      if (!ta) return;
      ta.style.height = 'auto';
      ta.style.height = `${Math.min(280, Math.max(62, ta.scrollHeight + 2))}px`;
    };
    autoSizeBottom(inputEl);
    autoSizeBottom(expEl);

    const persistEdit = () => {
      test.input = inputEl.value;
      test.expected = expEl.value;
      autoSizeBottom(inputEl);
      autoSizeBottom(expEl);
      saveCustomTests(this.problem.key, this.tests);
    };
    inputEl?.addEventListener('input', persistEdit);
    expEl?.addEventListener('input', persistEdit);

    this.el.testBody.querySelector('#cfse-run-single')?.addEventListener('click', () => this.runTests(test.id));
    this.el.testBody.querySelector('#cfse-delete-test')?.addEventListener('click', async () => {
      this.tests = this.tests.filter((t) => t.id !== test.id);
      this.testResults.delete(test.id);
      await saveCustomTests(this.problem.key, this.tests);
      this.activeTab = this.tests[0]?.id || 'log';
      this.renderTestTabs();
      this.renderActiveTestBody();
    });
    this.el.testBody.querySelector('#cfse-toggle-diff')?.addEventListener('click', () => {
      this.diffModes.set(test.id, !showDiff);
      this.renderActiveTestBody();
    });
    this.el.testBody.querySelector('#cfse-copy-input')?.addEventListener('click', () => this.copyText(test.input, 'Input copied'));
    this.el.testBody.querySelector('#cfse-copy-expected')?.addEventListener('click', () => this.copyText(test.expected, 'Expected output copied'));
    this.el.testBody.querySelector('#cfse-copy-actual')?.addEventListener('click', () => this.copyText(res?.actual || '', 'Output copied'));
    this.el.testBody.querySelector('#cfse-copy-stderr')?.addEventListener('click', () => this.copyText(res?.stderr || '', 'Stderr copied'));
  }

  renderLogBody() {
    const log = this.compilerLog;
    if (!log.text && (!log.diagnostics || log.diagnostics.length === 0)) {
      const info = log.compiler
        ? `Compiled cleanly with ${escapeHtml(log.compiler)} in ${log.elapsedMs || 0} ms.`
        : 'Compiler output and diagnostics will appear here.';
      this.el.testBody.innerHTML = `<div class="cfse-empty">${info}</div>`;
      return;
    }

    const diagItems = (log.diagnostics || []).map((d) => {
      const sev = d.severity === 'warning' ? 'warning' : d.severity === 'info' ? 'info' : 'error';
      return (
        `<button class="cfse-diag-item ${sev}" data-line="${d.line}">` +
        `<span class="cfse-diag-loc">:${d.line}:${d.col || 1}</span>` +
        `<span>${escapeHtml(d.message)}</span>` +
        `</button>`
      );
    }).join('');

    this.el.testBody.innerHTML = `
      ${diagItems ? `<div class="cfse-diag-list">${diagItems}</div>` : ''}
      <div class="cfse-field">
        <div class="cfse-field-head">
          <span class="cfse-label">${log.status === 'error' ? 'Compiler Error' : log.status === 'warning' ? 'Compiler Warnings' : 'Log'} ${log.compiler ? `(${escapeHtml(log.compiler)})` : ''}</span>
          <button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon" id="cfse-copy-log" title="Copy log">${ICONS.copy}</button>
        </div>
        <pre class="cfse-pre ${log.status === 'error' ? 'err' : ''}" style="max-height:240px;">${escapeHtml(log.text)}</pre>
      </div>
    `;

    this.el.testBody.querySelectorAll('[data-line]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.editor.goToLine(Number(btn.getAttribute('data-line')));
      });
    });
    this.el.testBody.querySelector('#cfse-copy-log')?.addEventListener('click', () => this.copyText(log.text, 'Log copied'));
  }

  async copyText(text, toastMsg) {
    try {
      await navigator.clipboard.writeText(text);
      this.showToast(toastMsg);
    } catch {
      this.showToast('Copy failed');
    }
  }

  // -------------------- Templates / Snippets / Headers Hub --------------------

  async quickSaveCurrentAsTemplate() {
    const code = this.editor.getValue();
    const lang = this.settings.language;
    const defaultName = `${LANGUAGES[lang]?.label || lang} Template ${this.templates.filter((t) => t.language === lang).length + 1}`;
    this.selectedTemplateId = null;
    this.openHubModal('templates', {
      draftName: defaultName,
      draftLanguage: lang,
      draftCode: code,
    });
  }

  openHubModal(tab = 'templates', newDraft = null) {
    this.hubTab = tab;
    this.el.tplModal.classList.add('open');
    this.renderHubActiveTab(newDraft);
  }

  openTemplatesModal(newDraft = null) {
    this.openHubModal('templates', newDraft);
  }

  renderHubActiveTab(newDraft = null) {
    this.el.hubTabs.querySelectorAll('[data-hub-tab]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-hub-tab') === this.hubTab);
    });
    if (this.hubTab === 'snippets') {
      this.renderSnippetsTab();
    } else if (this.hubTab === 'headers') {
      void this.renderHeadersTab();
    } else {
      this.renderTemplatesModal(newDraft);
    }
  }

  renderSnippetsTab() {
    const packs = this.snippetPacks || [];
    const activePack = packs.find((p) => p.id === this.selectedPackId) || packs[0] || null;
    if (activePack) this.selectedPackId = activePack.id;
    const q = (this.snippetSearch || '').trim().toLowerCase();

    const filteredSnips = activePack
      ? activePack.snippets.filter((sn) => {
        if (!q) return true;
        return (
          sn.name.toLowerCase().includes(q) ||
          sn.prefixes.some((p) => p.toLowerCase().includes(q)) ||
          (sn.description || '').toLowerCase().includes(q)
        );
      })
      : [];

    const totalSnips = packs.reduce((acc, p) => acc + (p.snippets?.length || 0), 0);

    const packsHtml = packs.length === 0
      ? `<div class="cfse-empty" style="padding:12px;">No snippet files loaded yet.</div>`
      : packs.map((p) => `
          <button class="cfse-tpl-item ${activePack?.id === p.id ? 'active' : ''}" data-pack-id="${escapeHtml(p.id)}">
            <div style="min-width:0;">
              <div class="cfse-tpl-name">${escapeHtml(p.name)}</div>
              <div class="cfse-tpl-meta">${escapeHtml(p.language)} · ${p.snippets.length} snippets</div>
            </div>
          </button>
        `).join('');

    const snipsHtml = !activePack
      ? `<div class="cfse-empty">Upload your VS Code <code>.json</code> or <code>.code-snippets</code> file to get exact snippet autocomplete (e.g. type <code>disjointSet</code> + <code>Tab</code>).</div>`
      : filteredSnips.length === 0
        ? `<div class="cfse-empty">No snippets match "${escapeHtml(q)}".</div>`
        : filteredSnips.slice(0, 80).map((sn) => `
            <div class="cfse-snip-card">
              <div class="cfse-row" style="justify-content:space-between;">
                <div class="cfse-snip-prefixes">
                  ${sn.prefixes.map((pr) => `<span class="cfse-snip-prefix">${escapeHtml(pr)}</span>`).join('')}
                </div>
                <span class="cfse-hint">${escapeHtml(sn.name)}</span>
              </div>
              ${sn.description ? `<div class="cfse-hint">${escapeHtml(sn.description)}</div>` : ''}
              <pre class="cfse-snip-preview">${escapeHtml(sn.body.split('\n').slice(0, 3).join('\n'))}</pre>
            </div>
          `).join('');

    const buildFallbackRawJson = (pack) => {
      const obj = {};
      for (const sn of pack.snippets || []) {
        obj[sn.name] = {
          prefix: sn.prefixes.length === 1 ? sn.prefixes[0] : sn.prefixes,
          body: sn.body.split('\n'),
          ...(sn.description ? { description: sn.description } : {}),
          ...(sn.scopes?.length ? { scope: sn.scopes.join(',') } : {}),
        };
      }
      return JSON.stringify(obj, null, 2);
    };

    const showEditor = this.snippetEditMode;
    const editorLangOpts = [
      `<option value="all" ${(this.snippetDraftLang || 'all') === 'all' ? 'selected' : ''}>Auto / All langs</option>`,
      ...LANGUAGE_ORDER.map(
        (id) => `<option value="${id}" ${this.snippetDraftLang === id ? 'selected' : ''}>${LANGUAGES[id].label}</option>`
      ),
    ].join('');

    const rightPaneHtml = showEditor
      ? `
          <div class="cfse-row" style="flex-wrap:nowrap;">
            <input class="cfse-input" id="cfse-snip-draft-name" value="${escapeHtml(this.snippetDraftName || 'cpp.json')}" placeholder="cpp.json" />
            <select class="cfse-select" id="cfse-snip-draft-lang" style="height:30px;flex-shrink:0;">${editorLangOpts}</select>
            <button class="cfse-btn cfse-btn-submit cfse-btn-sm" id="cfse-snip-draft-save">${ICONS.save}<span>Save</span></button>
            <button class="cfse-btn cfse-btn-ghost cfse-btn-sm" id="cfse-snip-draft-cancel">Cancel</button>
          </div>
          <textarea class="cfse-textarea cfse-tpl-code" id="cfse-snip-draft-code" spellcheck="false" placeholder='{\n  "Disjoint Set Union": {\n    "prefix": "disjointSet",\n    "body": [\n      "struct DSU {",\n      "    $0",\n      "};"\n    ],\n    "description": "DSU"\n  }\n}'>${escapeHtml(this.snippetDraftJson)}</textarea>
          <div class="cfse-hint">
            Paste your VS Code <code>.json</code> / <code>.code-snippets</code> contents here (supports <code>//</code> comments, trailing commas, <code>$0</code>, <code>\${1:default}</code>).
          </div>
        `
      : `
          <div class="cfse-row" style="justify-content:space-between;flex-wrap:nowrap;">
            <input class="cfse-input" id="cfse-snip-search" value="${escapeHtml(this.snippetSearch)}" placeholder="Search ${totalSnips} snippet(s) by prefix or name…" />
            ${activePack ? `<button class="cfse-btn cfse-btn-sm" id="cfse-pack-edit" title="Edit ${escapeHtml(activePack.name)} JSON">Edit</button>` : ''}
            ${activePack ? `<button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-danger" id="cfse-pack-delete" title="Remove ${escapeHtml(activePack.name)}">${ICONS.trash}<span>Remove</span></button>` : ''}
          </div>
          <div style="display:flex;flex-direction:column;gap:6px;overflow:auto;max-height:290px;">
            ${snipsHtml}
          </div>
          <div class="cfse-hint">
            Supports JSONC (<code>//</code> comments, trailing commas), <code>prefix</code> strings/arrays, <code>body</code>, <code>scope</code>, <code>$0</code>, and <code>\${1:default}</code> placeholders. Synced to <code>~/.cf-side-editor/snippets.json</code>.
          </div>
        `;

    this.el.tplBody.innerHTML = `
      <div class="cfse-tpl-layout">
        <div class="cfse-tpl-sidebar">
          <button class="cfse-btn cfse-btn-sm" id="cfse-snip-upload" style="width:100%;">
            ${ICONS.upload}<span>Upload VS Code .json</span>
          </button>
          <button class="cfse-btn cfse-btn-sm" id="cfse-snip-new" style="width:100%;">
            ${ICONS.plus}<span>New / Paste .json</span>
          </button>
          <input type="file" id="cfse-snip-file" accept=".json,.code-snippets,application/json" multiple style="display:none;" />
          <div class="cfse-row" style="gap:4px;">
            <select class="cfse-select" id="cfse-snip-lang" style="flex:1;height:25px;font-size:11px;" title="Language for newly uploaded snippet files">
              <option value="all">Auto / All langs</option>
              ${LANGUAGE_ORDER.map((id) => `<option value="${id}">${LANGUAGES[id].label}</option>`).join('')}
            </select>
          </div>
          <div class="cfse-tpl-list">${packsHtml}</div>
          <div class="cfse-hint" style="margin-top:auto;padding-top:6px;border-top:1px solid var(--border);">
            VS Code folder (press <code>⌘⇧G</code> in Finder dialog):<br />
            <code class="cfse-code-chip" style="display:inline-block;margin-top:3px;">${escapeHtml(VSCODE_SNIPPETS_DIR)}</code>
            <button class="cfse-btn cfse-btn-ghost cfse-btn-sm" id="cfse-copy-vsc-dir" style="margin-top:4px;width:100%;">${ICONS.copy}<span>Copy Path</span></button>
          </div>
        </div>

        <div class="cfse-tpl-editor">
          ${rightPaneHtml}
        </div>
      </div>
    `;

    const fileInput = this.el.tplBody.querySelector('#cfse-snip-file');
    const langSelect = this.el.tplBody.querySelector('#cfse-snip-lang');
    this.el.tplBody.querySelector('#cfse-snip-upload')?.addEventListener('click', () => fileInput?.click());
    this.el.tplBody.querySelector('#cfse-snip-new')?.addEventListener('click', () => {
      this.snippetEditMode = true;
      this.snippetDraftName = `${this.settings.language || 'cpp'}.json`;
      this.snippetDraftLang = this.settings.language || 'cpp';
      this.snippetDraftJson = '';
      this.renderSnippetsTab();
      this.el.tplBody.querySelector('#cfse-snip-draft-code')?.focus();
    });
    this.el.tplBody.querySelector('#cfse-copy-vsc-dir')?.addEventListener('click', () => {
      this.copyText(VSCODE_SNIPPETS_DIR, 'VS Code snippets path copied');
    });

    fileInput?.addEventListener('change', async () => {
      const files = Array.from(fileInput.files || []);
      if (files.length === 0) return;
      const chosenLang = langSelect?.value || 'all';
      const nextPacks = [...this.snippetPacks];
      let addedCount = 0;

      for (const file of files) {
        try {
          const text = await file.text();
          const pack = parseVscodeSnippets(text, file.name, chosenLang);
          pack.rawJson = text;
          const existingIdx = nextPacks.findIndex((p) => p.name === file.name);
          if (existingIdx !== -1) nextPacks[existingIdx] = pack;
          else nextPacks.push(pack);
          this.selectedPackId = pack.id;
          addedCount += pack.snippets.length;
        } catch (err) {
          this.showToast(`${file.name}: ${err.message}`, 3600);
        }
      }

      if (addedCount > 0) {
        this.snippetEditMode = false;
        await this.persistSnippetPacks(nextPacks);
        this.renderSnippetsTab();
        this.showToast(`Loaded ${addedCount} snippet(s)!`);
      }
    });

    this.el.tplBody.querySelectorAll('[data-pack-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.snippetEditMode = false;
        this.selectedPackId = btn.getAttribute('data-pack-id');
        this.renderSnippetsTab();
      });
    });

    if (showEditor) {
      const nameInput = this.el.tplBody.querySelector('#cfse-snip-draft-name');
      const dLang = this.el.tplBody.querySelector('#cfse-snip-draft-lang');
      const codeInput = this.el.tplBody.querySelector('#cfse-snip-draft-code');

      nameInput?.addEventListener('input', () => { this.snippetDraftName = nameInput.value; });
      dLang?.addEventListener('change', () => { this.snippetDraftLang = dLang.value; });
      codeInput?.addEventListener('input', () => { this.snippetDraftJson = codeInput.value; });

      this.el.tplBody.querySelector('#cfse-snip-draft-cancel')?.addEventListener('click', () => {
        this.snippetEditMode = false;
        this.renderSnippetsTab();
      });

      this.el.tplBody.querySelector('#cfse-snip-draft-save')?.addEventListener('click', async () => {
        const rawName = (nameInput?.value || '').trim() || 'snippets.json';
        const fileName = /\.(json|code-snippets)$/i.test(rawName) ? rawName : `${rawName}.json`;
        const chosenLang = dLang?.value || 'all';
        const rawText = codeInput?.value || '';
        try {
          const pack = parseVscodeSnippets(rawText, fileName, chosenLang);
          pack.rawJson = rawText;
          const nextPacks = [...this.snippetPacks];
          const existingIdx = nextPacks.findIndex((p) => p.name === fileName);
          if (existingIdx !== -1) nextPacks[existingIdx] = pack;
          else nextPacks.push(pack);
          this.selectedPackId = pack.id;
          this.snippetEditMode = false;
          await this.persistSnippetPacks(nextPacks);
          this.renderSnippetsTab();
          this.showToast(`Saved ${pack.snippets.length} snippet(s) in ${fileName}!`);
        } catch (err) {
          this.showToast(`Invalid JSON: ${err.message}`, 3800);
        }
      });
      return;
    }

    this.el.tplBody.querySelector('#cfse-pack-edit')?.addEventListener('click', () => {
      if (!activePack) return;
      this.snippetEditMode = true;
      this.snippetDraftName = activePack.name;
      this.snippetDraftLang = activePack.language || 'all';
      this.snippetDraftJson = activePack.rawJson || buildFallbackRawJson(activePack);
      this.renderSnippetsTab();
    });

    this.el.tplBody.querySelector('#cfse-pack-delete')?.addEventListener('click', async () => {
      if (!activePack) return;
      const next = this.snippetPacks.filter((p) => p.id !== activePack.id);
      this.selectedPackId = next[0]?.id || null;
      await this.persistSnippetPacks(next);
      this.renderSnippetsTab();
      this.showToast(`Removed ${activePack.name}`);
    });

    const searchInput = this.el.tplBody.querySelector('#cfse-snip-search');
    searchInput?.addEventListener('input', () => {
      this.snippetSearch = searchInput.value;
      this.renderSnippetsTab();
      const refocused = this.el.tplBody.querySelector('#cfse-snip-search');
      if (refocused) {
        refocused.focus();
        const len = refocused.value.length;
        refocused.setSelectionRange(len, len);
      }
    });
  }

  async renderHeadersTab() {
    if (!this.hostReady) {
      this.el.tplBody.innerHTML = `<div class="cfse-empty">Local runner daemon is offline. Start it with <code>${escapeHtml(INSTALL_CMD)}</code> to manage headers in <code>${escapeHtml(HEADERS_DIR_DISPLAY)}</code>.</div>`;
      return;
    }

    const listRes = await this.sendBg({ type: 'cfse:headers-list' });
    this.headersList = listRes?.ok && Array.isArray(listRes.headers) ? listRes.headers : [];

    if (!this.selectedHeaderName && this.headersList.length > 0) {
      this.selectedHeaderName = this.headersList[0].name;
    }

    if (this.selectedHeaderName) {
      const readRes = await this.sendBg({ type: 'cfse:headers-read', name: this.selectedHeaderName });
      if (readRes?.ok && readRes.exists) {
        this.headerDraftContent = readRes.content || '';
      }
    }

    const listHtml = this.headersList.length === 0
      ? `<div class="cfse-empty" style="padding:10px;">No custom headers yet.<br />Upload <code>debug.h</code> below.</div>`
      : this.headersList.map((h) => `
          <button class="cfse-tpl-item ${this.selectedHeaderName === h.name ? 'active' : ''}" data-hdr-name="${escapeHtml(h.name)}">
            <div style="min-width:0;">
              <div class="cfse-tpl-name">${escapeHtml(h.name)}</div>
              <div class="cfse-tpl-meta">${h.size} bytes</div>
            </div>
          </button>
        `).join('');

    this.el.tplBody.innerHTML = `
      <div class="cfse-tpl-layout">
        <div class="cfse-tpl-sidebar">
          <button class="cfse-btn cfse-btn-sm" id="cfse-hdr-upload" style="width:100%;">
            ${ICONS.upload}<span>Upload .h File</span>
          </button>
          <input type="file" id="cfse-hdr-file" accept=".h,.hpp,.hh,.hxx" style="display:none;" />
          <button class="cfse-btn cfse-btn-sm" id="cfse-hdr-new" style="width:100%;">
            ${ICONS.plus}<span>New Header</span>
          </button>
          <div class="cfse-tpl-list">${listHtml}</div>
          <div class="cfse-hint" style="margin-top:auto;padding-top:6px;border-top:1px solid var(--border);">
            Auto-included via <code>-I</code>:<br />
            <code class="cfse-code-chip" style="display:inline-block;margin-top:3px;">${escapeHtml(HEADERS_DIR_DISPLAY)}</code>
          </div>
        </div>

        <div class="cfse-tpl-editor">
          <div class="cfse-row" style="flex-wrap:nowrap;">
            <input class="cfse-input" id="cfse-hdr-name" value="${escapeHtml(this.selectedHeaderName || 'debug.h')}" placeholder="debug.h" />
            <button class="cfse-btn cfse-btn-submit cfse-btn-sm" id="cfse-hdr-save">${ICONS.save}<span>Save</span></button>
            ${this.headersList.some((h) => h.name === this.selectedHeaderName) ? `<button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon cfse-btn-danger" id="cfse-hdr-delete" title="Delete header">${ICONS.trash}</button>` : ''}
          </div>
          <textarea class="cfse-textarea cfse-tpl-code" id="cfse-hdr-code" spellcheck="false" placeholder="Paste your debug.h content here…">${escapeHtml(this.headerDraftContent)}</textarea>
          <div class="cfse-hint">
            Any <code>#include "debug.h"</code> in local Run automatically resolves to <code>${escapeHtml(HEADERS_DIR_DISPLAY)}/debug.h</code>. Because local runs define <code>-DLOCAL</code> (not <code>ONLINE_JUDGE</code>), your <code>#ifdef ONLINE_JUDGE</code> guard works automatically!
          </div>
        </div>
      </div>
    `;

    const fileInput = this.el.tplBody.querySelector('#cfse-hdr-file');
    const nameInput = this.el.tplBody.querySelector('#cfse-hdr-name');
    const codeInput = this.el.tplBody.querySelector('#cfse-hdr-code');

    this.el.tplBody.querySelector('#cfse-hdr-upload')?.addEventListener('click', () => fileInput?.click());
    fileInput?.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      const content = await file.text();
      const saveRes = await this.sendBg({ type: 'cfse:headers-save', name: file.name, content });
      if (saveRes?.ok) {
        this.selectedHeaderName = saveRes.name;
        this.headerDraftContent = content;
        this.showToast(`Saved ${saveRes.name} to headers folder!`);
        void this.renderHeadersTab();
      } else {
        this.showToast(saveRes?.error || 'Failed to save header', 3200);
      }
    });

    this.el.tplBody.querySelector('#cfse-hdr-new')?.addEventListener('click', () => {
      this.selectedHeaderName = 'custom.h';
      this.headerDraftContent = '#pragma once\n';
      nameInput.value = 'custom.h';
      codeInput.value = '#pragma once\n';
      nameInput.focus();
      nameInput.select();
    });

    this.el.tplBody.querySelectorAll('[data-hdr-name]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedHeaderName = btn.getAttribute('data-hdr-name');
        void this.renderHeadersTab();
      });
    });

    this.el.tplBody.querySelector('#cfse-hdr-save')?.addEventListener('click', async () => {
      const name = (nameInput.value || '').trim();
      const content = codeInput.value;
      const saveRes = await this.sendBg({ type: 'cfse:headers-save', name, content });
      if (saveRes?.ok) {
        this.selectedHeaderName = saveRes.name;
        this.headerDraftContent = content;
        this.showToast(`Saved ${saveRes.name}`);
        void this.renderHeadersTab();
      } else {
        this.showToast(saveRes?.error || 'Failed to save header', 3200);
      }
    });

    this.el.tplBody.querySelector('#cfse-hdr-delete')?.addEventListener('click', async () => {
      const name = this.selectedHeaderName;
      if (!name) return;
      const delRes = await this.sendBg({ type: 'cfse:headers-delete', name });
      if (delRes?.ok) {
        this.selectedHeaderName = '';
        this.headerDraftContent = '';
        this.showToast(`Deleted ${name}`);
        void this.renderHeadersTab();
      }
    });
  }

  renderTemplatesModal(newDraft = null) {
    const filterLang = this.tplFilterLang;
    const visible = filterLang === 'all'
      ? this.templates
      : this.templates.filter((t) => t.language === filterLang);

    const selected = newDraft
      ? { id: null, name: newDraft.draftName, language: newDraft.draftLanguage, code: newDraft.draftCode, isDefault: false }
      : (visible.find((t) => t.id === this.selectedTemplateId) ||
         this.templates.find((t) => t.id === this.selectedTemplateId) ||
         visible[0] ||
         null);

    if (selected && selected.id) this.selectedTemplateId = selected.id;

    const listHtml = visible.length === 0
      ? `<div class="cfse-empty" style="padding:10px;">No templates</div>`
      : visible.map((t) => `
          <button class="cfse-tpl-item ${selected?.id === t.id ? 'active' : ''}" data-tpl-id="${escapeHtml(t.id)}">
            <div style="min-width:0;">
              <div class="cfse-tpl-name">${escapeHtml(t.name)}</div>
              <div class="cfse-tpl-meta">${escapeHtml(LANGUAGES[t.language]?.label || t.language)}${t.isDefault ? ' · default' : ''}</div>
            </div>
            ${t.isDefault ? `<span class="cfse-tpl-star" title="Default template for ${escapeHtml(t.language)}">${ICONS.star}</span>` : ''}
          </button>
        `).join('');

    const langOptions = LANGUAGE_ORDER.map(
      (id) => `<option value="${id}" ${(selected?.language || this.settings.language) === id ? 'selected' : ''}>${LANGUAGES[id].label}</option>`
    ).join('');

    this.el.tplBody.innerHTML = `
      <div class="cfse-tpl-layout">
        <div class="cfse-tpl-sidebar">
          <button class="cfse-btn cfse-btn-sm" id="cfse-tpl-new-from-editor" style="width:100%;">
            ${ICONS.plus}<span>Save Current Code</span>
          </button>
          <select class="cfse-select" id="cfse-tpl-filter" style="width:100%;height:26px;font-size:11.5px;">
            <option value="all" ${filterLang === 'all' ? 'selected' : ''}>All languages</option>
            ${LANGUAGE_ORDER.map((id) => `<option value="${id}" ${filterLang === id ? 'selected' : ''}>${LANGUAGES[id].label}</option>`).join('')}
          </select>
          <div class="cfse-tpl-list">${listHtml}</div>
          <div class="cfse-row" style="margin-top:auto;padding-top:6px;border-top:1px solid var(--border);">
            <button class="cfse-btn cfse-btn-ghost cfse-btn-sm" id="cfse-tpl-export" title="Export templates JSON">${ICONS.download}<span>Export</span></button>
            <button class="cfse-btn cfse-btn-ghost cfse-btn-sm" id="cfse-tpl-import" title="Import templates JSON">${ICONS.upload}<span>Import</span></button>
            <input type="file" id="cfse-tpl-import-file" accept=".json,application/json" style="display:none;" />
          </div>
        </div>

        <div class="cfse-tpl-editor">
          ${selected ? `
            <div class="cfse-row" style="flex-wrap:nowrap;">
              <input class="cfse-input" id="cfse-tpl-name" value="${escapeHtml(selected.name)}" placeholder="Template name" />
              <select class="cfse-select" id="cfse-tpl-lang" style="height:30px;flex-shrink:0;">${langOptions}</select>
            </div>
            <textarea class="cfse-textarea cfse-tpl-code" id="cfse-tpl-code" spellcheck="false" placeholder="Write your template or snippet…">${escapeHtml(selected.code)}</textarea>
            <div class="cfse-hint">
              Placeholders: <code>{{CURSOR}}</code> <code>{{PROBLEM_NAME}}</code> <code>{{CONTEST_ID}}</code> <code>{{INDEX}}</code> <code>{{URL}}</code> <code>{{DATE}}</code> <code>{{TIME_LIMIT}}</code> <code>{{MEMORY_LIMIT}}</code>
            </div>
            <div class="cfse-row" style="justify-content:space-between;">
              <div class="cfse-row">
                <button class="cfse-btn cfse-btn-sm" id="cfse-tpl-apply">Apply</button>
                <button class="cfse-btn cfse-btn-sm" id="cfse-tpl-insert">Insert at Cursor</button>
                <button class="cfse-btn cfse-btn-sm" id="cfse-tpl-from-editor" title="Overwrite this template with editor contents">Load from Editor</button>
              </div>
              <div class="cfse-row">
                ${selected.id ? `<button class="cfse-btn cfse-btn-sm" id="cfse-tpl-default" title="Auto-load on new problems">${selected.isDefault ? ICONS.star : ICONS.starOutline}<span>${selected.isDefault ? 'Default' : 'Set Default'}</span></button>` : ''}
                <button class="cfse-btn cfse-btn-submit cfse-btn-sm" id="cfse-tpl-save">${ICONS.save}<span>${selected.id ? 'Save' : 'Create'}</span></button>
                ${selected.id ? `<button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon cfse-btn-danger" id="cfse-tpl-delete" title="Delete template">${ICONS.trash}</button>` : ''}
              </div>
            </div>
          ` : `<div class="cfse-empty">Click <strong>Save Current Code</strong> to create your first template.</div>`}
        </div>
      </div>
    `;

    this.el.tplBody.querySelector('#cfse-tpl-filter')?.addEventListener('change', (e) => {
      this.tplFilterLang = e.target.value;
      this.renderTemplatesModal();
    });

    this.el.tplBody.querySelector('#cfse-tpl-new-from-editor')?.addEventListener('click', () => {
      const lang = this.settings.language;
      this.renderTemplatesModal({
        draftName: `${LANGUAGES[lang]?.label || lang} Template ${this.templates.filter((t) => t.language === lang).length + 1}`,
        draftLanguage: lang,
        draftCode: this.editor.getValue(),
      });
    });

    this.el.tplBody.querySelectorAll('[data-tpl-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedTemplateId = btn.getAttribute('data-tpl-id');
        this.renderTemplatesModal();
      });
    });

    this.el.tplBody.querySelector('#cfse-tpl-export')?.addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(this.templates, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'cf-side-editor-templates.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.showToast('Templates exported');
    });

    const importFile = this.el.tplBody.querySelector('#cfse-tpl-import-file');
    this.el.tplBody.querySelector('#cfse-tpl-import')?.addEventListener('click', () => importFile?.click());
    importFile?.addEventListener('change', async () => {
      const file = importFile.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const list = Array.isArray(parsed) ? parsed : parsed?.templates;
        if (!Array.isArray(list)) throw new Error('Invalid JSON format');
        const cleaned = list
          .filter((t) => t && typeof t.name === 'string' && typeof t.code === 'string')
          .map((t) => ({
            id: t.id || `tpl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: t.name,
            language: LANGUAGES[t.language] ? t.language : 'cpp',
            code: t.code,
            isDefault: Boolean(t.isDefault),
            updatedAt: Date.now(),
          }));
        if (cleaned.length === 0) throw new Error('No valid templates found');
        await this.persistTemplates(cleaned);
        this.selectedTemplateId = cleaned[0].id;
        this.renderTemplatesModal();
        this.showToast(`Imported ${cleaned.length} template(s)`);
      } catch (err) {
        this.showToast(`Import failed: ${err.message}`, 3200);
      }
    });

    if (!selected) return;

    const nameInput = this.el.tplBody.querySelector('#cfse-tpl-name');
    const langInput = this.el.tplBody.querySelector('#cfse-tpl-lang');
    const codeInput = this.el.tplBody.querySelector('#cfse-tpl-code');

    this.el.tplBody.querySelector('#cfse-tpl-from-editor')?.addEventListener('click', () => {
      codeInput.value = this.editor.getValue();
      this.showToast('Loaded editor code into template preview');
    });

    this.el.tplBody.querySelector('#cfse-tpl-apply')?.addEventListener('click', async () => {
      const targetLang = langInput.value;
      const expanded = expandTemplatePlaceholders(codeInput.value, this.problem);
      if (targetLang !== this.settings.language) {
        this.settings = await saveSettings({ language: targetLang });
        this.el.langSelect.value = targetLang;
        this.editor.setLanguage(targetLang);
      }
      this.editor.setValue(expanded.code, { cursorOffset: expanded.cursorOffset, recordHistory: true });
      await saveDraft(this.problem.key, targetLang, expanded.code);
      this.el.tplModal.classList.remove('open');
      this.editor.focus();
      this.showToast(`Applied "${nameInput.value || 'template'}"`);
    });

    this.el.tplBody.querySelector('#cfse-tpl-insert')?.addEventListener('click', () => {
      const expanded = expandTemplatePlaceholders(codeInput.value, this.problem);
      this.editor.insertAtCursor(expanded.code);
      this.el.tplModal.classList.remove('open');
    });

    this.el.tplBody.querySelector('#cfse-tpl-save')?.addEventListener('click', async () => {
      const name = (nameInput.value || '').trim() || 'Untitled Template';
      const language = langInput.value;
      const code = codeInput.value;
      const now = Date.now();
      let next;
      if (selected.id) {
        next = this.templates.map((t) =>
          t.id === selected.id ? { ...t, name, language, code, updatedAt: now } : t
        );
      } else {
        const id = `tpl-${now}`;
        const hasDefault = this.templates.some((t) => t.language === language && t.isDefault);
        next = [...this.templates, { id, name, language, code, isDefault: !hasDefault, updatedAt: now }];
        this.selectedTemplateId = id;
      }
      await this.persistTemplates(next);
      this.renderTemplatesModal();
      this.showToast(selected.id ? 'Template updated' : 'Template created');
    });

    this.el.tplBody.querySelector('#cfse-tpl-default')?.addEventListener('click', async () => {
      const lang = langInput.value;
      const next = this.templates.map((t) => {
        if (t.id === selected.id) return { ...t, language: lang, isDefault: true, updatedAt: Date.now() };
        if (t.language === lang && t.isDefault) return { ...t, isDefault: false, updatedAt: Date.now() };
        return t;
      });
      await this.persistTemplates(next);
      this.renderTemplatesModal();
      this.showToast(`Default template set for ${LANGUAGES[lang]?.label || lang}`);
    });

    this.el.tplBody.querySelector('#cfse-tpl-delete')?.addEventListener('click', async () => {
      const next = this.templates.filter((t) => t.id !== selected.id);
      await this.persistTemplates(next);
      this.selectedTemplateId = next[0]?.id || null;
      this.renderTemplatesModal();
      this.showToast('Template deleted');
    });
  }

  // -------------------- Settings Modal --------------------

  async openSettingsModal() {
    this.el.settingsModal.classList.add('open');
    this.renderSettingsModal();
  }

  renderSettingsModal() {
    const s = this.settings;
    const tc = this.toolchains;

    const cppOpts = tc?.cpp?.options?.length
      ? tc.cpp.options.map(
          (o) => `<option value="${escapeHtml(o.path)}" ${(s.cppCompiler || tc.cpp.default) === o.path ? 'selected' : ''}>${escapeHtml(o.label)}</option>`
        ).join('')
      : `<option value="">Not detected (install Xcode/GCC)</option>`;

    const cOpts = tc?.c?.options?.length
      ? tc.c.options.map(
          (o) => `<option value="${escapeHtml(o.path)}" ${(s.cCompiler || tc.c.default) === o.path ? 'selected' : ''}>${escapeHtml(o.label)}</option>`
        ).join('')
      : `<option value="">Not detected</option>`;

    const currentLang = s.language;
    const savedCfId = s.programTypeByLang?.[currentLang] || '';
    const autoCfId = pickBestCfProgramType(this.cfCompilers, currentLang, savedCfId);
    const cfCompilerOpts = this.cfCompilers.length > 0
      ? `<option value="">Auto (${escapeHtml(this.cfCompilers.find((c) => c.value === autoCfId)?.label || 'best match')})</option>` +
        this.cfCompilers.map(
          (c) => `<option value="${escapeHtml(c.value)}" ${String(savedCfId) === String(c.value) ? 'selected' : ''}>${escapeHtml(c.label)}</option>`
        ).join('')
      : `<option value="">Auto-detect on submit</option>`;

    const effTL = Number(this.problem.timeLimitMsOverride) || this.problem.timeLimitMs || 2000;
    const effML = Number(this.problem.memoryLimitMbOverride) || this.problem.memoryLimitMb || 256;

    this.el.settingsBody.innerHTML = `
      <div class="cfse-settings-grid">
        <div class="cfse-settings-section">
          <h4 class="cfse-settings-title">Editor and layout</h4>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Auto-open on Codeforces problems<span class="cfse-setting-sub">Opens split editor by default on problem pages</span></div>
            <div class="cfse-setting-ctrl"><input type="checkbox" class="cfse-toggle" id="st-autoOpen" ${s.autoOpen ? 'checked' : ''} /></div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Hide Codeforces right sidebar<span class="cfse-setting-sub">Gives more room for the problem statement on the left</span></div>
            <div class="cfse-setting-ctrl"><input type="checkbox" class="cfse-toggle" id="st-hideSidebar" ${s.hideSidebar ? 'checked' : ''} /></div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Match Codeforces page to editor<span class="cfse-setting-sub">Restyles the problem page while the editor is open</span></div>
            <div class="cfse-setting-ctrl"><input type="checkbox" class="cfse-toggle" id="st-restylePage" ${s.restylePage !== false ? 'checked' : ''} /></div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Test results layout<span class="cfse-setting-sub">Sideways matches CPH Judge (Question | Results | Code)</span></div>
            <div class="cfse-setting-ctrl">
              <select class="cfse-select" id="st-testsPosition">
                <option value="side" ${this.isSideLayout() ? 'selected' : ''}>Side (CPH style)</option>
                <option value="bottom" ${!this.isSideLayout() ? 'selected' : ''}>Bottom</option>
              </select>
            </div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Tab size</div>
            <div class="cfse-setting-ctrl">
              <select class="cfse-select" id="st-tabSize">
                <option value="2" ${Number(s.tabSize) === 2 ? 'selected' : ''}>2 spaces</option>
                <option value="4" ${Number(s.tabSize) !== 2 ? 'selected' : ''}>4 spaces</option>
              </select>
            </div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Word wrap</div>
            <div class="cfse-setting-ctrl"><input type="checkbox" class="cfse-toggle" id="st-wordWrap" ${s.wordWrap ? 'checked' : ''} /></div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Live error &amp; unused checker<span class="cfse-setting-sub">Red squiggles for errors, dotted lines for unused vars</span></div>
            <div class="cfse-setting-ctrl"><input type="checkbox" class="cfse-toggle" id="st-liveDiag" ${s.liveDiagnostics !== false ? 'checked' : ''} /></div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Auto-suggestions<span class="cfse-setting-sub">Clean snippets, macros, local words &amp; STL (<code>⌃Space</code>)</span></div>
            <div class="cfse-setting-ctrl"><input type="checkbox" class="cfse-toggle" id="st-autoSuggest" ${s.autoSuggest !== false ? 'checked' : ''} /></div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">clangd C++ IntelliSense<span class="cfse-setting-sub">Optional (off by default for simpler suggestions)</span></div>
            <div class="cfse-setting-ctrl"><input type="checkbox" class="cfse-toggle" id="st-clangd" ${s.clangdEnabled === true ? 'checked' : ''} /></div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">VS Code snippets &amp; custom headers<span class="cfse-setting-sub">Import <code>.json</code> snippets or upload <code>debug.h</code></span></div>
            <div class="cfse-setting-ctrl">
              <button class="cfse-btn cfse-btn-sm" id="st-open-snippets">Snippets</button>
              <button class="cfse-btn cfse-btn-sm" id="st-open-headers">Headers</button>
            </div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Font family<span class="cfse-setting-sub">Uses Fira Code / JetBrains Mono if installed on Mac</span></div>
            <div class="cfse-setting-ctrl">
              <select class="cfse-select" id="st-fontFamily" style="width:100%;">
                <option value="auto" ${(s.fontFamily || 'auto') === 'auto' ? 'selected' : ''}>Fira Code / JetBrains Mono</option>
                <option value="fira" ${s.fontFamily === 'fira' ? 'selected' : ''}>Fira Code</option>
                <option value="jetbrains" ${s.fontFamily === 'jetbrains' ? 'selected' : ''}>JetBrains Mono</option>
                <option value="sfmono" ${s.fontFamily === 'sfmono' ? 'selected' : ''}>SF Mono</option>
                <option value="menlo" ${s.fontFamily === 'menlo' ? 'selected' : ''}>Menlo</option>
              </select>
            </div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Programming ligatures<span class="cfse-setting-sub">Renders <code>&lt;=</code>, <code>&gt;=</code>, <code>!=</code>, <code>-&gt;</code>, <code>==</code> with Fira/JetBrains Mono</span></div>
            <div class="cfse-setting-ctrl"><input type="checkbox" class="cfse-toggle" id="st-fontLigatures" ${s.fontLigatures !== false ? 'checked' : ''} /></div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Font size (px)</div>
            <div class="cfse-setting-ctrl"><input type="number" step="0.5" min="10.5" max="20" class="cfse-input" id="st-fontSize" style="width:90px;" value="${escapeHtml(s.fontSize)}" /></div>
          </div>
        </div>

        <div class="cfse-settings-section">
          <div class="cfse-row" style="justify-content:space-between;">
            <h4 class="cfse-settings-title">Local runner</h4>
            <span class="cfse-pill ${this.hostReady ? 'ac' : 'ce'}">${this.hostReady ? 'Connected' : 'Not connected'}</span>
          </div>
          ${!this.hostReady ? `<div class="cfse-hint">Run once in Terminal: <code>${escapeHtml(INSTALL_CMD)}</code></div>` : ''}
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">C++ compiler</div>
            <div class="cfse-setting-ctrl"><select class="cfse-select" id="st-cppCompiler" style="width:100%;">${cppOpts}</select></div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">C++ standard</div>
            <div class="cfse-setting-ctrl">
              <select class="cfse-select" id="st-cppStd">
                <option value="c++23" ${s.cppStd === 'c++23' ? 'selected' : ''}>C++23</option>
                <option value="c++20" ${s.cppStd === 'c++20' ? 'selected' : ''}>C++20</option>
                <option value="c++17" ${s.cppStd === 'c++17' ? 'selected' : ''}>C++17</option>
              </select>
            </div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">C compiler</div>
            <div class="cfse-setting-ctrl"><select class="cfse-select" id="st-cCompiler" style="width:100%;">${cOpts}</select></div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Define <code>-DLOCAL</code><span class="cfse-setting-sub">Enables local debug macros without affecting CF judge</span></div>
            <div class="cfse-setting-ctrl"><input type="checkbox" class="cfse-toggle" id="st-defineLocal" ${s.defineLocal !== false ? 'checked' : ''} /></div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Custom compile flags<span class="cfse-setting-sub">Leave empty for default (-std -O2 -Wall -Wextra -DLOCAL)</span></div>
            <div class="cfse-setting-ctrl"><input class="cfse-input" id="st-compileFlags" value="${escapeHtml(s.compileFlags || '')}" placeholder="optional override" /></div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Output compare mode</div>
            <div class="cfse-setting-ctrl">
              <select class="cfse-select" id="st-compareMode">
                <option value="tokens" ${s.compareMode === 'tokens' ? 'selected' : ''}>Token match (CF default)</option>
                <option value="lines" ${s.compareMode === 'lines' ? 'selected' : ''}>Line match (trimmed)</option>
                <option value="float" ${s.compareMode === 'float' ? 'selected' : ''}>Float tolerance (1e-6)</option>
                <option value="exact" ${s.compareMode === 'exact' ? 'selected' : ''}>Exact match</option>
              </select>
            </div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">This problem limits<span class="cfse-setting-sub">Local runner TL (ms) / ML (MB)</span></div>
            <div class="cfse-setting-ctrl">
              <input type="number" class="cfse-input" id="st-tl" style="width:92px;" value="${effTL}" min="100" max="30000" />
              <input type="number" class="cfse-input" id="st-ml" style="width:82px;" value="${effML}" min="16" max="2048" />
            </div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Sync templates to disk<span class="cfse-setting-sub"><code>~/.cf-side-editor/templates.json</code></span></div>
            <div class="cfse-setting-ctrl"><input type="checkbox" class="cfse-toggle" id="st-syncTpl" ${s.syncTemplatesToDisk !== false ? 'checked' : ''} /></div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Save solution copy on Run/⌘S<span class="cfse-setting-sub">Writes file into directory below</span></div>
            <div class="cfse-setting-ctrl"><input type="checkbox" class="cfse-toggle" id="st-autoSaveDisk" ${s.autoSaveToDisk ? 'checked' : ''} /></div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Solutions directory</div>
            <div class="cfse-setting-ctrl"><input class="cfse-input" id="st-solDir" value="${escapeHtml(s.solutionsDir || '~/.cf-side-editor/solutions')}" /></div>
          </div>
          ${tc ? `<div class="cfse-hint">Detected: Python ${escapeHtml(tc.python?.options?.[0]?.version || 'missing')} · Java ${tc.java?.available ? escapeHtml(tc.java.version) : 'not installed'}</div>` : ''}
        </div>

        <div class="cfse-settings-section">
          <h4 class="cfse-settings-title">Submitting</h4>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Submit behavior</div>
            <div class="cfse-setting-ctrl">
              <select class="cfse-select" id="st-submitMode" style="width:100%;">
                <option value="background" ${(s.submitMode || 'background') === 'background' ? 'selected' : ''}>Auto-submit silently + live verdict</option>
                <option value="background_open" ${s.submitMode === 'background_open' ? 'selected' : ''}>Auto-submit &amp; open submission tab</option>
                <option value="open" ${s.submitMode === 'open' ? 'selected' : ''}>Open submit tab pre-filled only</option>
              </select>
            </div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Auto-open tab on WA / error<span class="cfse-setting-sub">Opens submission page in a new tab if not Accepted</span></div>
            <div class="cfse-setting-ctrl"><input type="checkbox" class="cfse-toggle" id="st-openOnFail" ${s.openSubmissionOnFail ? 'checked' : ''} /></div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">My submissions</div>
            <div class="cfse-setting-ctrl">
              <a class="cfse-btn cfse-btn-sm" href="${escapeHtml(this.problem.mySubmissionsUrl)}" target="_blank" rel="noopener noreferrer">${ICONS.external}<span>Open My Submissions</span></a>
            </div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">CF compiler for ${escapeHtml(LANGUAGES[currentLang]?.label || currentLang)}</div>
            <div class="cfse-setting-ctrl">
              <select class="cfse-select" id="st-cfCompiler" style="flex:1;min-width:0;">${cfCompilerOpts}</select>
              <button class="cfse-btn cfse-btn-sm cfse-btn-icon" id="st-refresh-cf" title="Refresh compiler list from Codeforces">${ICONS.reset}</button>
            </div>
          </div>
          <div class="cfse-hint">
            Shortcuts: <code>⌘'</code> Run · <code>⌘↵</code> Submit · <code>⌘⇧L</code> Replace all · <code>⌥⇧↑/↓</code> Duplicate · <code>⌥↑/↓</code> Move · <code>⌘⇧K</code> Delete line · <code>⌘⇧↵</code>/<code>⌘⌥↵</code> Line above/below · <code>⌘L</code> Select line · <code>⌘D</code> Select word/next · <code>⌘[/]</code> Outdent/Indent · <code>⌘⇧\</code> Match bracket · <code>⌥⇧A</code> Block comment · <code>⌃G</code> Go to line · <code>⌘/</code> Comment · <code>⌘F</code> Find · <code>⌘S</code> Save · <code>⌘⇧E</code> Toggle panel
          </div>
        </div>
      </div>
    `;

    const bind = (id, handler) => {
      const el = this.el.settingsBody.querySelector(id);
      el?.addEventListener('change', () => handler(el));
    };

    bind('#st-autoOpen', async (el) => { this.settings = await saveSettings({ autoOpen: el.checked }); });
    bind('#st-hideSidebar', async (el) => {
      this.settings = await saveSettings({ hideSidebar: el.checked });
      this.applyOpenState();
    });
    bind('#st-restylePage', async (el) => {
      this.settings = await saveSettings({ restylePage: el.checked });
      this.applyOpenState();
    });
    bind('#st-testsPosition', async (el) => {
      const nextPos = el.value === 'bottom' ? 'bottom' : 'side';
      const patch = { testsPosition: nextPos };
      if (nextPos === 'side' && (Number(this.settings.panelWidthPct) || 48) < 56) {
        patch.panelWidthPct = 62;
      }
      this.bottomMinimized = false;
      this.el.bottom.classList.remove('minimized');
      this.settings = await saveSettings(patch);
      this.applyDimensions();
      this.applyLayoutMode();
    });
    bind('#st-tabSize', async (el) => {
      const sz = Number(el.value);
      this.settings = await saveSettings({ tabSize: sz });
      this.editor.setTabSize(sz);
    });
    bind('#st-wordWrap', async (el) => {
      this.settings = await saveSettings({ wordWrap: el.checked });
      this.editor.setWordWrap(el.checked);
    });
    bind('#st-autoSuggest', async (el) => {
      this.settings = await saveSettings({ autoSuggest: el.checked });
      this.editor.setAutoSuggest(el.checked);
    });
    bind('#st-liveDiag', async (el) => {
      this.settings = await saveSettings({ liveDiagnostics: el.checked });
      if (el.checked) this.scheduleLint(80);
      else this.editor.clearDiagnostics();
    });
    bind('#st-clangd', async (el) => {
      this.settings = await saveSettings({ clangdEnabled: el.checked });
    });
    this.el.settingsBody.querySelector('#st-open-snippets')?.addEventListener('click', () => {
      this.el.settingsModal.classList.remove('open');
      this.openHubModal('snippets');
    });
    this.el.settingsBody.querySelector('#st-open-headers')?.addEventListener('click', () => {
      this.el.settingsModal.classList.remove('open');
      this.openHubModal('headers');
    });
    bind('#st-fontFamily', async (el) => {
      this.settings = await saveSettings({ fontFamily: el.value });
      this.applyDimensions();
      this.editor?.scheduleRender();
    });
    bind('#st-fontLigatures', async (el) => {
      this.settings = await saveSettings({ fontLigatures: el.checked });
      this.applyDimensions();
      this.editor?.scheduleRender();
    });
    bind('#st-fontSize', async (el) => {
      this.settings = await saveSettings({ fontSize: Number(el.value) || 13.5 });
      this.applyDimensions();
      this.editor?.scheduleRender();
    });
    bind('#st-cppCompiler', async (el) => { this.settings = await saveSettings({ cppCompiler: el.value }); });
    bind('#st-cppStd', async (el) => { this.settings = await saveSettings({ cppStd: el.value }); });
    bind('#st-cCompiler', async (el) => { this.settings = await saveSettings({ cCompiler: el.value }); });
    bind('#st-defineLocal', async (el) => { this.settings = await saveSettings({ defineLocal: el.checked }); });
    bind('#st-compileFlags', async (el) => { this.settings = await saveSettings({ compileFlags: el.value }); });
    bind('#st-compareMode', async (el) => { this.settings = await saveSettings({ compareMode: el.value }); });
    bind('#st-tl', (el) => { this.problem.timeLimitMsOverride = Math.max(100, Number(el.value) || this.problem.timeLimitMs); });
    bind('#st-ml', (el) => { this.problem.memoryLimitMbOverride = Math.max(16, Number(el.value) || this.problem.memoryLimitMb); });
    bind('#st-syncTpl', async (el) => { this.settings = await saveSettings({ syncTemplatesToDisk: el.checked }); });
    bind('#st-autoSaveDisk', async (el) => { this.settings = await saveSettings({ autoSaveToDisk: el.checked }); });
    bind('#st-solDir', async (el) => { this.settings = await saveSettings({ solutionsDir: el.value }); });
    bind('#st-submitMode', async (el) => { this.settings = await saveSettings({ submitMode: el.value }); });
    bind('#st-openOnFail', async (el) => { this.settings = await saveSettings({ openSubmissionOnFail: el.checked }); });
    bind('#st-cfCompiler', async (el) => {
      const map = { ...(this.settings.programTypeByLang || {}), [currentLang]: el.value };
      this.settings = await saveSettings({ programTypeByLang: map });
    });

    this.el.settingsBody.querySelector('#st-refresh-cf')?.addEventListener('click', async () => {
      this.showToast('Fetching compilers from Codeforces…');
      const opts = await fetchCfCompilers(this.problem.submitUrl);
      if (opts.length > 0) {
        this.cfCompilers = opts;
        await saveCachedCfCompilers(opts);
        this.renderSettingsModal();
        this.showToast(`Loaded ${opts.length} Codeforces compilers`);
      } else {
        this.showToast('Could not fetch compiler list (are you logged in?)');
      }
    });
  }

  showToast(msg, durationMs = 2100) {
    this.el.toast.textContent = msg;
    this.el.toast.classList.add('show');
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.el.toast.classList.remove('show');
    }, durationMs);
  }
}
return { SideEditorPanel };
})();

// --- extension/src/content.js ---
const __mod_15 = (() => {
const { parseProblemPage } = __mod_0;
const { loadSettings, loadTemplates, loadCustomTests, loadSnippetPacks } = __mod_2;
const { SideEditorPanel } = __mod_14;
async function init() {
  if (window.__cfseInitialized) return;

  const problem = parseProblemPage(document, location.href);
  if (!problem) return;

  window.__cfseInitialized = true;

  const [settings, templates, savedTests, snippetPacks] = await Promise.all([
    loadSettings(),
    loadTemplates(),
    loadCustomTests(problem.key),
    loadSnippetPacks(),
  ]);

  const tests = savedTests !== null
    ? savedTests
    : problem.samples.map((s) => ({ ...s }));

  new SideEditorPanel({ problem, settings, templates, tests, snippetPacks });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  void init();
}
})();
})();
