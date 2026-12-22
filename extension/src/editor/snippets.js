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
 * Converts a VS Code snippet body to CodeMirror's template syntax: `$1` and `${1:text}` become numbered
 * fields, `$0` becomes the last one, variables fall back to their default, literal braces are escaped.
 */
export function toSnippetTemplate(rawBody) {
  const src = String(rawBody ?? '').replace(/\r\n?/g, '\n');
  const finalStop = 1 + Math.max(0, ...[...src.matchAll(/\$\{?(\d+)/g)].map((m) => Number(m[1])));
  const escape = (text) => text.replace(/[{}]/g, '\\$&');
  // `$1` repeats whatever `${1:text}` says elsewhere, so both start out the same.
  const defaults = Object.fromEntries([...src.matchAll(/\$\{(\d+):([^{}$\n]*)\}/g)].map((m) => [m[1], m[2]]));
  let hasFinalStop = false;

  const field = (number, content = defaults[number] || '') => {
    if (number === 0) hasFinalStop = true;
    const n = number || finalStop;
    if (/^[^{}\n]*$/.test(content)) return `\${${n}${content ? `:${content}` : ''}}`;
    // CodeMirror fields cannot hold braces, line breaks or other fields: keep the text, stop before it.
    return /\$\{\d/.test(content) ? content : `\${${n}}${content}`;
  };

  /** Reads from `i` to the end, or to the `}` that closes a placeholder. Returns [template, next index]. */
  const read = (i, nested) => {
    let out = '';
    while (i < src.length) {
      const rest = src.slice(i);
      let m;
      if (nested && src[i] === '}') return [out, i + 1];
      if ((m = /^\\([$}\\])/.exec(rest))) {
        out += escape(m[1]);
        i += 2;
      } else if ((m = /^\$(\d+)/.exec(rest))) {
        out += field(Number(m[1]));
        i += m[0].length;
      } else if ((m = /^\$\{(\d+)\|((?:\\.|[^|\\])*)\|\}/.exec(rest))) {
        out += field(Number(m[1]), escape(m[2].split(',')[0])); // a choice: offer the first one
        i += m[0].length;
      } else if ((m = /^\$\{(\w+)(:|\})/.exec(rest))) {
        const [content, next] = m[2] === ':' ? read(i + m[0].length, true) : [undefined, i + m[0].length];
        out += /^\d+$/.test(m[1]) ? field(Number(m[1]), content) : content || '';
        i = next;
      } else if ((m = /^\$[A-Z][A-Z_]+/.exec(rest))) {
        i += m[0].length; // $TM_FILENAME and friends mean nothing here
      } else {
        out += escape(src[i]);
        i += 1;
      }
    }
    return [out, i];
  };

  const [template] = read(0, false);
  return hasFinalStop ? template : `${template}\${${finalStop}}`;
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
