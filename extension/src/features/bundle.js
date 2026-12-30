import { copyText } from '../ui/dom.js';
import { toggle } from '../ui/settingsDialog.js';

/** The most source code each judge takes, in bytes. */
export const SOURCE_LIMITS = { codeforces: 64 * 1024, atcoder: 512 * 1024 };
/** Headers every compiler brings along, which people also write in quotes. */
const STANDARD = /^(?:bits|ext|sys)\/|^[a-z_]+$|^(?:assert|ctype|errno|float|limits|locale|math|setjmp|signal|stdarg|stddef|stdio|stdlib|string|time|wchar|stdint|inttypes|stdbool|complex|immintrin|unistd)\.h$/;

// ---- Reading the code: just enough of the preprocessor to find the includes that count ----

/**
 * The preprocessor lines of a text: [{ from, to, text }], where `from` and `to` span the whole line, with its line break, and `text` is
 * the line without comments. Lines inside comments and raw strings do not count, and `\` at the end of a line joins it with the next.
 */
export function directives(code) {
  const found = [];
  const n = code.length;
  let at = 0;
  while (at < n) {
    const from = at;
    let text = '';
    let start = true; // nothing but blanks and comments so far
    let isDirective = false;
    while (at < n && code[at] !== '\n') {
      const c = code[at];
      const two = code.slice(at, at + 2);
      if (two === '\\\n' || code.startsWith('\\\r\n', at)) {
        at += c === '\\' && code[at + 1] === '\r' ? 3 : 2;
      } else if (two === '//') {
        while (at < n && code[at] !== '\n') at += code.startsWith('\\\n', at) ? 2 : 1;
      } else if (two === '/*') {
        const end = code.indexOf('*/', at + 2);
        at = end < 0 ? n : end + 2;
        text += ' ';
      } else if (c === '"' || c === "'") {
        const word = text.slice(-32).match(/[\w']*$/)[0];
        const rawString = c === '"' && /^(?:u8|[uUL])?R$/.test(word) && code.slice(at + 1, at + 20).match(/^([^\s()\\]{0,16})\(/);
        let end;
        if (rawString && !isDirective) {
          const close = code.indexOf(`)${rawString[1]}"`, at);
          end = close < 0 ? n : close + rawString[1].length + 2;
        } else if (c === "'" && /^\d/.test(word)) {
          end = at + 1; // 1'000'000
        } else {
          end = at + 1;
          while (end < n && code[end] !== c && code[end] !== '\n') end += code[end] === '\\' ? 2 : 1;
          if (code[end] === c) end += 1;
        }
        end = Math.min(end, n);
        text += code.slice(at, end).replace(/\n/g, ' ');
        at = end;
        start = false;
      } else {
        if (start && c === '#') isDirective = true;
        if (!/\s/.test(c)) start = false;
        text += c;
        at += 1;
      }
    }
    if (at < n) at += 1;
    if (isDirective) found.push({ from, to: at, text: text.trim() });
  }
  return found;
}

const valueOf = (macros, name) => (Object.hasOwn(macros, name) ? macros[name] : null);

/**
 * The value of an #if on the judge: true, false, or null when it cannot be told. `macros` maps names to true (defined), false (not
 * defined) or null (unknown).
 */
export function evaluate(condition, macros) {
  const tokens = condition.match(/"[^"]*"|'[^']*'|&&|\|\||[=!<>]=|<<|>>|[A-Za-z_]\w*|\d[\w'.]*|\S/g) || [];
  let i = 0;
  const known = (name) => valueOf(macros, name);
  const skipGroup = () => {
    let depth = 0;
    do {
      if (tokens[i] === '(') depth += 1;
      if (tokens[i] === ')') depth -= 1;
      i += 1;
    } while (depth > 0 && i < tokens.length);
  };
  const operand = () => {
    const token = tokens[i];
    i += 1;
    if (token === '!') {
      const value = operand();
      return value === null ? null : !value;
    }
    if (token === '(') {
      const value = either();
      i += 1;
      return value;
    }
    if (token === 'defined') {
      const wrapped = tokens[i] === '(';
      const name = tokens[wrapped ? i + 1 : i];
      i += wrapped ? 3 : 1;
      return known(name);
    }
    if (/^[A-Za-z_]/.test(token || '')) {
      if (tokens[i] === '(') {
        skipGroup();
        return null;
      }
      return known(token);
    }
    if (/^\d+[uUlL]*$/.test(token || '')) return Number.parseInt(token, 10) !== 0;
    if (token === '-' || token === '+' || token === '~') operand();
    return null;
  };
  /** Comparisons and sums are more than this needs to know. */
  const term = () => {
    let value = operand();
    while (i < tokens.length && !['&&', '||', ')'].includes(tokens[i])) {
      i += 1;
      if (i < tokens.length) operand();
      value = null;
    }
    return value;
  };
  const both = () => {
    let value = term();
    while (tokens[i] === '&&') {
      i += 1;
      const right = term();
      value = value === false || right === false ? false : value === null || right === null ? null : true;
    }
    return value;
  };
  function either() {
    let value = both();
    while (tokens[i] === '||') {
      i += 1;
      const right = both();
      value = value === true || right === true ? true : value === null || right === null ? null : false;
    }
    return value;
  }
  return tokens.length ? either() : null;
}

const and = (a, b) => (a === false || b === false ? false : a === null || b === null ? null : true);
const not = (a) => (a === null ? null : !a);

/** The includes in quotes and the `#pragma once` lines: [{ kind, name, from, to, active }]. `active` is false for what the judge skips. */
export function includesOf(code, macros = { LOCAL: false, ONLINE_JUDGE: true }) {
  const lines = directives(code).map((d) => ({ ...d, parts: d.text.match(/^#\s*(\w+)\s*([\s\S]*)$/) })).filter((d) => d.parts);
  const known = { ...macros };
  const guard = guardOf(code, lines);
  const stack = []; // { outer, taken, active } for each open #if
  const found = [];
  const active = () => (stack.length ? stack.at(-1).active : true);
  const open = (value) => {
    const outer = active();
    stack.push({ outer, taken: value, active: and(outer, value) });
  };
  for (const { from, to, parts: [, word, rest] } of lines) {
    const name = rest.match(/^\w+/)?.[0];
    const top = stack.at(-1);
    if (word === 'if') open(evaluate(rest, known));
    // The first time a header is included, its own guard lets it through.
    else if (word === 'ifndef') open(guard && !stack.length && name === guard ? true : not(valueOf(known, name)));
    else if (word === 'ifdef') open(valueOf(known, name));
    else if (/^elif/.test(word) && top) {
      const value = word === 'elif' ? evaluate(rest, known) : word === 'elifdef' ? valueOf(known, name) : not(valueOf(known, name));
      top.active = and(top.outer, and(not(top.taken), value));
      top.taken = top.taken === true || value === true ? true : top.taken === null || value === null ? null : false;
    } else if (word === 'else' && top) top.active = and(top.outer, not(top.taken));
    else if (word === 'endif') stack.pop();
    else if ((word === 'define' || word === 'undef') && Object.hasOwn(known, name) && active() !== false) known[name] = active() === null ? null : word === 'define';
    else if (word === 'include' && /^"[^"]+"/.test(rest)) found.push({ kind: 'include', name: rest.match(/^"([^"]+)"/)[1], from, to, active: active() });
    else if (word === 'pragma' && name === 'once') found.push({ kind: 'once', name: '', from, to, active: active() });
  }
  return found;
}

/** The name of a classic include guard around a whole header, or ''. */
function guardOf(code, lines) {
  const [first, second] = lines.map((l) => l.parts);
  const name = first?.[1] === 'ifndef' ? first[2].match(/^\w+/)?.[0] : first?.[1] === 'if' ? first[2].match(/^!\s*defined\s*\(?\s*(\w+)\s*\)?\s*$/)?.[1] : '';
  return name && second?.[1] === 'define' && second[2].match(/^\w+/)?.[0] === name && lines.at(-1).parts[1] === 'endif' ? name : '';
}

/** "a/../b.h" as "b.h", or '' for a path that leaves the folder. */
function tidy(name) {
  const parts = [];
  for (const part of name.split('/')) {
    if (part === '..') {
      if (!parts.length) return '';
      parts.pop();
    } else if (part && part !== '.') parts.push(part);
  }
  return name.startsWith('/') ? '' : parts.join('/');
}

/** Where a header may be, as the compiler looks: first beside the file that includes it, then in the folder itself. */
const placesOf = (name, from) => [...new Set([tidy(`${from.split('/').slice(0, -1).join('/')}/${name}`.replace(/^\//, '')), tidy(name)])].filter(Boolean);

/**
 * Puts the user's own headers into the code. `files` maps names to their text, or null for those that do not exist.
 * Returns { code, included, missing, wanted }; `wanted` are names that `files` does not know about yet.
 */
export function bundle(code, files, { judgeHas = () => false } = {}) {
  const included = [];
  const missing = [];
  const wanted = new Set();
  const done = new Map(); // name → true once it is in the code for sure, false when only under a condition nobody can tell
  const add = (list, item) => { if (!list.includes(item)) list.push(item); };

  function expand(text, file, outer, stack) {
    let out = '';
    let last = 0;
    for (const { kind, name, from, to, active: own } of includesOf(text)) {
      const active = and(outer, own);
      if (kind === 'once') {
        if (!file) continue;
        out += text.slice(last, from);
        last = to;
        continue;
      }
      if (active === false || /^(?:bits|ext)\//.test(name) || judgeHas(name)) continue;
      const places = placesOf(name, file);
      const unknown = places.filter((p) => !Object.hasOwn(files, p));
      unknown.forEach((p) => wanted.add(p));
      const found = places.find((p) => typeof files[p] === 'string');
      if (!found) {
        if (!unknown.length && !STANDARD.test(name)) add(missing, name);
        continue;
      }
      out += text.slice(last, from);
      last = to;
      if (stack.includes(found) || done.get(found) === true) continue;
      const again = done.has(found);
      done.set(found, active === true);
      add(included, found);
      const body = files[found].replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
      let inner = expand(body.endsWith('\n') || !body ? body : `${body}\n`, found, active, [...stack, found]);
      // Under a condition nobody can tell here, the header may have to come twice. A guard of its own lets it count once.
      if (again || active === null) {
        const guard = `CFSE_${found.replace(/\W/g, '_').toUpperCase()}`;
        inner = `#ifndef ${guard}\n#define ${guard}\n${inner}#endif\n`;
      }
      out += inner;
    }
    return out + text.slice(last);
  }

  const result = expand(code, '', true, []);
  return { code: result, included, missing, wanted: [...wanted] };
}

/** `read(names)` resolves to { name: text or null }. Asks again until the headers of the headers are there too. */
export async function bundleWith(code, read, options) {
  const files = {};
  for (;;) {
    const result = bundle(code, files, options);
    if (!result.wanted.length) return result;
    const answer = await read(result.wanted);
    for (const name of result.wanted) files[name] = typeof answer[name] === 'string' ? answer[name] : null;
  }
}

export const byteLength = (text) => new TextEncoder().encode(text).length;
const joined = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

export function headerBundling(panel) {
  /** The code with the headers in it, or null after saying why not. */
  async function prepare(code) {
    try {
      const result = await bundleWith(code, async (names) => {
        const res = await panel.daemon('/bundle/headers', { names });
        if (!res.ok) throw new Error(res.hostMissing ? 'The local runner is off, so they could not be read.' : res.error);
        return res.files;
      }, { judgeHas: (name) => panel.site.id === 'atcoder' && name.startsWith('atcoder/') });
      const limit = SOURCE_LIMITS[panel.site.id];
      return { ...result, tooLong: result.included.length > 0 && byteLength(result.code) > limit, limit };
    } catch (err) {
      return { code, included: [], missing: [], error: err.message };
    }
  }

  const notFound = (missing) => `${joined(missing)} ${missing.length > 1 ? 'are' : 'is'} not in your headers folder, and ${panel.site.name} does not have ${missing.length > 1 ? 'them' : 'it'}.`;
  const tooLongText = ({ limit }) => `With your headers it is longer than the ${limit / 1024} KB that ${panel.site.name} takes.`;

  async function copy() {
    const code = panel.editor.getValue();
    if (!['cpp', 'c'].includes(panel.settings.language)) {
      panel.toast({ title: 'Only C and C++ have headers to include' });
      return;
    }
    const result = await prepare(code);
    if (result.error) {
      panel.toast({ title: 'Your headers could not be included', description: result.error, category: 'warning' });
      return;
    }
    try {
      await copyText(result.code);
    } catch {
      panel.toast({ title: 'The code could not be copied', description: 'Click into the page and try again.', category: 'warning' });
      return;
    }
    const { included, missing } = result;
    const notes = [included.length > 0 && `Included ${joined(included)}.`, missing.length > 0 && notFound(missing), result.tooLong && tooLongText(result)].filter(Boolean);
    panel.toast({ title: 'Copied', description: notes.join(' ') || 'The code uses none of your headers.', category: missing.length || result.tooLong ? 'warning' : 'success', duration: 5000 });
  }

  return {
    id: 'bundle',
    commands: () => [{ title: 'Copy the code with my headers included', icon: 'package', words: 'bundle inline debug.h library clipboard', run: () => copy() }],
    settings: () => [{ section: 'submit', fields: [toggle('bundleHeaders', 'Include my own headers', 'Puts files such as debug.h from your headers folder into the code you send, as the judge does not have them.')] }],
    async transformSubmit(code, { language }) {
      if (panel.settings.bundleHeaders === false || !['cpp', 'c'].includes(language)) return code;
      const result = await prepare(code);
      const { included, missing, error, tooLong } = result;
      if (error || tooLong) {
        panel.toast({ title: 'Sent without your headers', description: error || tooLongText(result), category: 'warning', duration: 8000 });
        return code;
      }
      if (missing.length) panel.toast({ title: `${joined(missing)} may be missing on ${panel.site.name}`, description: `${notFound(missing)}${included.length ? ` Included: ${joined(included)}.` : ''}`, category: 'warning', duration: 8000 });
      else if (included.length) panel.toast({ title: `Included ${joined(included)}` });
      return result.code;
    },
  };
}
