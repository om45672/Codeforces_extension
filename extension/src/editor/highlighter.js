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
export function highlightCode(code, language, matchPositions = null) {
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
export function findMatchingBracket(code, caretPos, language) {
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
export function buildSquiggleHtml(code, diagnostics) {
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
export function buildOccurrenceHtml(code, ranges, activeIdx = -1) {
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
