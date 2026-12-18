/**
 * Parses VS Code JSONC (.json / .code-snippets) safely:
 * strips line/block comments outside string literals and trailing commas.
 */
export function parseJsonc(raw) {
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
export function parseVscodeSnippets(rawText, fileName = 'snippets.json', defaultLanguage = 'all') {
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
export function expandSnippetBody(rawBody, lineIndent = '') {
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
export function getActiveSnippetItems(packs, language) {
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
