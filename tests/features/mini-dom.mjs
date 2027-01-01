/**
 * A page as DOMParser gives it, as far as the parsers of the judges' pages read one: it is in no window, so whoever still
 * asks `document` or `location` fails here. Selectors know tags, ids, classes, attributes, :not(), :is(), :scope, " " and ">".
 */
const VOID = new Set(['br', 'hr', 'img', 'input', 'meta', 'link']);
const RAW = new Set(['script', 'style']);
const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', nbsp: '\u00a0' };
const decode = (text) => text.replace(/&(?:#(\d+)|(\w+));/g, (all, code, name) => (code ? String.fromCodePoint(code) : ENTITIES[name] ?? all));
const encode = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

class Text {
  nodeType = 3;
  constructor(text) { this.nodeValue = text; }
  get textContent() { return this.nodeValue; }
  get outerHTML() { return encode(this.nodeValue); }
  cloneNode() { return new Text(this.nodeValue); }
}

/** The parts of "a.b[c]", split where a new one starts. */
const PIECE = /:(?:not|is)\((?:[^()]|\([^()]*\))*\)|:scope|#[\w-]+|\.[\w-]+|\[[^\]]+\]|\*|[a-z][\w-]*/gi;
const split = (text, separator) => text.split(new RegExp(`${separator}(?![^([]*[)\\]])`)).map((s) => s.trim()).filter(Boolean);

function fits(el, piece, scope) {
  if (piece === ':scope') return el === scope;
  if (piece.startsWith(':not(')) return !isMatch(el, piece.slice(5, -1), scope);
  if (piece.startsWith(':is(')) return isMatch(el, piece.slice(4, -1), scope);
  if (piece[0] === '#') return el.getAttribute('id') === piece.slice(1);
  if (piece[0] === '.') return el.classList.contains(piece.slice(1));
  if (piece[0] !== '[') return piece === '*' || el.localName === piece.toLowerCase();
  const [, name, how, wanted = ''] = /^\[([\w-]+)(?:([*^]?=)"?([^"]*)"?)?\]$/.exec(piece);
  const value = el.getAttribute(name);
  if (value === null) return false;
  return !how || { '=': value === wanted, '^=': value.startsWith(wanted), '*=': value.includes(wanted) }[how];
}

function isMatch(el, selector, scope) {
  return split(selector, ',').some((one) => {
    const steps = split(one.replace(/>/g, ' > '), '\\s+');
    const at = (node, i) => {
      if (!node || !steps[i].match(PIECE).every((piece) => fits(node, piece, scope))) return false;
      if (i === 0) return true;
      if (steps[i - 1] === '>') return at(node.parentElement, i - 2);
      for (let up = node.parentElement; up; up = up.parentElement) if (at(up, i - 1)) return true;
      return false;
    };
    return at(el, steps.length - 1);
  });
}

class Element {
  nodeType = 1;
  childNodes = [];
  parentElement = null;
  constructor(localName, attributes = {}) { Object.assign(this, { localName, attributes }); }
  get ownerDocument() { return { createTextNode: (text) => new Text(text) }; }
  get classList() { return { contains: (name) => (this.getAttribute('class') || '').split(/\s+/).includes(name) }; }
  get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
  get cells() { return this.children; }
  get cellIndex() { return this.parentElement.children.indexOf(this); }
  dispatchEvent() { return true; }
  get options() { return this.querySelectorAll('option'); }
  get value() { return this.getAttribute('value') ?? this.textContent; }
  set value(text) { this.setAttribute('value', text); }
  get scripts() { return this.querySelectorAll('script'); }
  get title() { return this.querySelector('title')?.textContent || ''; }
  get previousElementSibling() { const all = this.parentElement?.children || []; return all[all.indexOf(this) - 1] || null; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(text) { this.childNodes = [new Text(text)]; }
  get innerHTML() { return this.childNodes.map((n) => n.outerHTML).join(''); }
  get outerHTML() {
    const attributes = Object.entries(this.attributes).map(([k, v]) => ` ${k}="${encode(v)}"`).join('');
    return `<${this.localName}${attributes}>${VOID.has(this.localName) ? '' : `${this.innerHTML}</${this.localName}>`}`;
  }
  getAttribute(name) { return this.attributes[name] ?? null; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  removeAttribute(name) { delete this.attributes[name]; }
  matches(selector) { return isMatch(this, selector, this); }
  closest(selector) { return isMatch(this, selector, this) ? this : this.parentElement?.closest(selector) || null; }
  querySelectorAll(selector) {
    const found = [];
    const visit = (el) => { for (const child of el.children) { if (isMatch(child, selector, this)) found.push(child); visit(child); } };
    visit(this);
    return found;
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  appendChild(node) { this.childNodes.push(node); node.parentElement = this; return node; }
  replaceWith(text) { const all = this.parentElement.childNodes; all.splice(all.indexOf(this), 1, new Text(text)); }
  remove() { const all = this.parentElement.childNodes; all.splice(all.indexOf(this), 1); }
  cloneNode() {
    const copy = new Element(this.localName, { ...this.attributes });
    for (const child of this.childNodes) { const c = child.cloneNode(true); if (c.nodeType === 1) c.parentElement = copy; copy.childNodes.push(c); }
    return copy;
  }
}

export function parsePage(markup) {
  const root = new Element('html');
  let at = root;
  const tag = /<!--[\s\S]*?-->|<!doctype[^>]*>|<(\/?)([a-z][\w-]*)((?:\s+[\w:-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*\/?>|([^<]+)/gi;
  for (let m = tag.exec(markup); m; m = tag.exec(markup)) {
    const [, close, name, attributes, text] = m;
    if (text !== undefined) at.childNodes.push(new Text(decode(text)));
    if (!name) continue;
    if (close) {
      let up = at;
      while (up !== root && up.localName !== name.toLowerCase()) up = up.parentElement;
      if (up !== root) at = up.parentElement;
      continue;
    }
    const el = at.appendChild(new Element(name.toLowerCase(), Object.fromEntries([...attributes.matchAll(/([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g)].map((a) => [a[1], decode(a[2] ?? a[3] ?? '')]))));
    if (RAW.has(el.localName)) {
      const end = markup.indexOf(`</${el.localName}>`, tag.lastIndex);
      el.childNodes.push(new Text(markup.slice(tag.lastIndex, end)));
      tag.lastIndex = end + el.localName.length + 3;
    } else if (!VOID.has(el.localName)) at = el;
  }
  return root;
}
