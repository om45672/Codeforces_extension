import { CodeEditor } from '../editor/codeEditor.js';
import { judgeFetch } from '../judgeFetch.js';
import { loadValue, saveValue } from '../state/storage.js';
import { copyFrom, html, icon } from '../ui/dom.js';
import { gateOf } from './insight.js';

/**
 * The editorial of the problem, one paragraph at a time.
 *
 * Pages of the judges are read through `childNodes`, `localName` and `getAttribute` only, and what is shown is written
 * anew from an allow list, so nothing of a page gets into the panel as markup.
 */

// ---------------------------------------------------------------- Reading a page

const isElement = (node) => node?.nodeType === 1;
const attribute = (el, name) => el.getAttribute(name) || '';
const hasClass = (el, name) => ` ${attribute(el, 'class').replace(/\s+/g, ' ')} `.includes(` ${name} `);
const plain = (node) => (node.textContent || '').replace(/[\s\u00a0]+/g, ' ').trim();

/** Every element under a node that passes the test, in the order of the page. */
export function findAll(node, test, found = []) {
  for (const child of node.childNodes || []) {
    if (!isElement(child)) continue;
    if (test(child)) found.push(child);
    findAll(child, test, found);
  }
  return found;
}

/** The address when it leads somewhere on the web, else ''. */
export function webAddress(href, base) {
  try {
    const url = new URL(String(href).trim(), base);
    return /^https?:$/.test(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}

// ---------------------------------------------------------------- Formulas

const SYMBOLS = {
  le: '≤', leq: '≤', leqslant: '≤', ge: '≥', geq: '≥', geqslant: '≥', lt: '<', gt: '>', ne: '≠', neq: '≠', equiv: '≡', approx: '≈', sim: '∼', simeq: '≃', propto: '∝', ll: '≪', gg: '≫',
  times: '×', div: '÷', pm: '±', mp: '∓', cup: '∪', cap: '∩', setminus: '∖', oplus: '⊕', otimes: '⊗', wedge: '∧', land: '∧', vee: '∨', lor: '∨', to: '→', rightarrow: '→', leftarrow: '←', gets: '←',
  longrightarrow: '⟶', Rightarrow: '⇒', implies: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔', iff: '⇔', leftrightarrow: '↔', mapsto: '↦', in: '∈', notin: '∉', ni: '∋', subset: '⊂', subseteq: '⊆', supset: '⊃', supseteq: '⊇',
  mid: '|', nmid: '∤', parallel: '∥', perp: '⊥', colon: ':',
};
/** These sit close to what is around them. */
const LETTERS = {
  cdot: '·', ast: '∗', star: '⋆', circ: '∘', bullet: '•', ldots: '…', dots: '…', cdots: '⋯', dotsc: '…', dotsb: '⋯', vdots: '⋮', ddots: '⋱', sum: '∑', prod: '∏', int: '∫', bigcup: '⋃', bigcap: '⋂', bigoplus: '⨁', bigvee: '⋁', bigwedge: '⋀',
  infty: '∞', emptyset: '∅', varnothing: '∅', forall: '∀', exists: '∃', nexists: '∄', neg: '¬', lnot: '¬', partial: '∂', nabla: '∇', prime: '′', angle: '∠', triangle: '△', square: '□', checkmark: '✓', ell: 'ℓ', aleph: 'ℵ',
  lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉', langle: '⟨', rangle: '⟩', lbrace: '{', rbrace: '}', lbrack: '[', rbrack: ']', lvert: '|', rvert: '|', vert: '|', lVert: '‖', rVert: '‖', Vert: '‖', backslash: '\\', therefore: '∴', because: '∵',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'ϕ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
};
const FUNCTIONS = new Set('log ln lg exp min max gcd lcm sin cos tan cot arcsin arccos arctan sinh cosh tanh lim limsup liminf det dim deg arg argmin argmax Pr sup inf ker hom'.split(' '));
const BLACKBOARD = { R: 'ℝ', Z: 'ℤ', N: 'ℕ', Q: 'ℚ', C: 'ℂ', P: 'ℙ', E: '𝔼', F: '𝔽' };
const UPRIGHT = new Set(['text', 'textrm', 'textnormal', 'mathrm', 'textsf', 'mathsf', 'operatorname', 'mbox', 'hbox']);
const STYLED = { textbf: 'b', mathbf: 'b', boldsymbol: 'b', bm: 'b', textit: 'i', mathit: 'i', emph: 'i', texttt: 'tt', mathtt: 'tt' };
const ACCENTS = { hat: '\u0302', widehat: '\u0302', tilde: '\u0303', widetilde: '\u0303', vec: '\u20d7', dot: '\u0307', ddot: '\u0308' };
const IGNORED = new Set('left right middle big Big bigg Bigg bigl bigr Bigl Bigr biggl biggr Biggl Biggr displaystyle textstyle scriptstyle limits nolimits rm it bf tt cal normalsize large Large nonumber notag'.split(' '));
const SPACES = { ',': '\u2009', ':': '\u2005', ';': '\u2004', ' ': ' ', '~': ' ', '!': '', quad: '\u2003', qquad: '\u2003\u2003', enspace: '\u2002', thinspace: '\u2009' };
const ROWS = new Set(['aligned', 'align', 'align*', 'gathered', 'gather', 'gather*', 'split', 'equation', 'equation*', 'cases']);

/** Reads TeX left to right. Anything it does not know makes it give up, as half a formula would be a wrong formula. */
class TexReader {
  constructor(tex) {
    this.tokens = tex.match(/\\[a-zA-Z]+\*?|\\[\s\S]|\s+|[\s\S]/gu) || [];
    this.at = 0;
  }

  peek() {
    return this.tokens[this.at];
  }

  skipSpace() {
    while (/^\s/.test(this.peek() || '')) this.at += 1;
  }

  /** Up to the token that closes this part, which is taken too. */
  until(end) {
    const out = [];
    while (this.at < this.tokens.length) {
      if (this.peek() === end) {
        this.at += 1;
        return out;
      }
      out.push(this.next());
    }
    if (end) throw new Error('Unfinished formula');
    return out;
  }

  /** The text in braces as it is. */
  verbatim() {
    this.skipSpace();
    if (this.peek() !== '{') return this.tokens[this.at++] || '';
    let depth = 0;
    let text = '';
    do {
      const token = this.tokens[this.at++];
      if (token === undefined) throw new Error('Unfinished formula');
      depth += token === '{' ? 1 : token === '}' ? -1 : 0;
      text += token;
    } while (depth);
    return text.slice(1, -1);
  }

  argument() {
    this.skipSpace();
    if (this.at >= this.tokens.length) throw new Error('Unfinished formula');
    return this.next();
  }

  /** An argument that becomes part of a line, in brackets unless it is a single number or name. */
  operand() {
    this.skipSpace();
    const start = this.at;
    const value = this.argument();
    const source = this.tokens.slice(start, this.at).join('').replace(/^\{([\s\S]*)\}$/, '$1').trim();
    return /^(?:\w+|\\[a-zA-Z]+)$/.test(source) ? value : html`(${value})`;
  }

  next() {
    const token = this.tokens[this.at++];
    if (token === '{') return this.until('}');
    if (token === '}') throw new Error('Unexpected }');
    if (token === '^' || token === '_') {
      const value = this.argument();
      return token === '^' ? html`<sup>${value}</sup>` : html`<sub>${value}</sub>`;
    }
    if (token === '&') return ' ';
    if (token === "'") return '′';
    if (token === '~') return ' ';
    if (/^\s/.test(token)) return '';
    if (token.startsWith('\\')) return this.command(token.slice(1));
    if (token === '-') return this.isSign() ? '−' : ' − ';
    if (/^[+=<>]$/.test(token)) return this.isSign() && token === '+' ? token : ` ${token} `;
    if (token === ',') return ', ';
    return /^[a-zA-Z]$/.test(token) ? html`<i>${token}</i>` : token;
  }

  /** A minus with nothing before it belongs to the number behind it. */
  isSign() {
    let i = this.at - 2;
    while (i >= 0 && /^\s/.test(this.tokens[i])) i -= 1;
    const before = this.tokens[i];
    return before === undefined || /^(?:[{([,=<>+\-*^_&|]|\\(?:le|ge|leq|geq|lt|gt|cdot|times|\\|left|to))$/.test(before);
  }

  command(name) {
    if (name in SPACES) return SPACES[name];
    if (name in SYMBOLS) return ` ${SYMBOLS[name]} `;
    if (name in LETTERS) return LETTERS[name];
    if (/^[{}%_#$&]$/.test(name)) return name;
    if (name === '|') return '‖';
    if (name === '\\') return html`<br>`;
    if (name === '-' || name === '/') return '';
    if (FUNCTIONS.has(name)) {
      const before = /[\w)\]}|!]$/.test(this.tokens.slice(0, this.at - 1).join('').trimEnd()) ? ' ' : '';
      return `${before}${name}${/^[({^_]/.test(this.peek() || '') ? '' : ' '}`;
    }
    if (name === 'bmod') return ' mod ';
    if (name === 'mod') return ' mod ';
    if (name === 'pmod') return html` (mod ${this.argument()})`;
    if (IGNORED.has(name)) {
      this.skipSpace();
      if (/^(?:left|right|middle|[bB]ig)/.test(name) && this.peek() === '.') this.at += 1; // an invisible bracket
      return '';
    }
    if (/^[dtc]?frac$/.test(name)) {
      const top = this.operand();
      return html`${top}/${this.operand()}`;
    }
    if (/^[dt]?binom$/.test(name)) {
      const top = this.argument();
      return html`C(${top}, ${this.argument()})`;
    }
    if (name === 'sqrt') {
      this.skipSpace();
      let degree = '';
      if (this.peek() === '[') {
        this.at += 1;
        degree = html`<sup>${this.until(']')}</sup>`;
      }
      return html`${degree}√${this.operand()}`;
    }
    if (UPRIGHT.has(name)) return this.verbatimText();
    if (name in STYLED) {
      const text = this.verbatimText();
      return STYLED[name] === 'b' ? html`<b>${text}</b>` : STYLED[name] === 'i' ? html`<i>${text}</i>` : html`<code>${text}</code>`;
    }
    if (name === 'mathcal' || name === 'mathscr' || name === 'mathfrak') return html`<i>${this.argument()}</i>`;
    if (name === 'mathbb') {
      const letter = this.verbatim().trim();
      if (!(letter in BLACKBOARD)) throw new Error('Unknown set');
      return BLACKBOARD[letter];
    }
    if (name === 'overline' || name === 'bar') return html`<span class="cfse-editorial-over">${this.argument()}</span>`;
    if (name === 'underline') return html`<u>${this.argument()}</u>`;
    if (name in ACCENTS) {
      const text = this.verbatim().trim();
      if (!/^[a-zA-Z]$/.test(text)) throw new Error('Accent over more than a letter');
      return html`<i>${text}${ACCENTS[name]}</i>`;
    }
    if (name === 'color') {
      this.verbatim();
      return '';
    }
    if (name === 'textcolor') {
      this.verbatim();
      return this.argument();
    }
    if (name === 'boxed') return this.argument();
    if (name === 'begin') return this.rows(this.verbatim());
    throw new Error(`Unknown command ${name}`);
  }

  /** Words inside a formula. They may hold a formula again, which is rare enough to give up on. */
  verbatimText() {
    const text = this.verbatim();
    if (/[\\$^{}]/.test(text.replace(/\\[_%#&$ ,]/g, ''))) throw new Error('Formula inside words');
    return text.replace(/\\([_%#&$ ,])/g, '$1');
  }

  rows(name) {
    if (!ROWS.has(name)) throw new Error(`Unknown block ${name}`);
    this.skipSpace();
    const out = [];
    while (this.peek() !== '\\end') {
      if (this.at >= this.tokens.length) throw new Error('Unfinished block');
      out.push(this.next());
    }
    this.at += 1;
    if (this.verbatim() !== name) throw new Error('Unfinished block');
    return name === 'cases' ? html`<span class="cfse-editorial-cases">${out}</span>` : html`${out}`;
  }
}

/** Simple TeX as HTML with sub- and superscripts. Falls back to the TeX itself, which competitive programmers can read. */
export function texToHtml(tex) {
  const source = String(tex).trim();
  try {
    return html`<span class="cfse-editorial-math">${new TexReader(source).until()}</span>`;
  } catch {
    return html`<code>${source.replace(/\s+/g, ' ')}</code>`;
  }
}

/** Codeforces writes $$$n$$$ and $$$$$$n$$$$$$, AtCoder \(n\) and \[n\]. The longer ones stand on a line of their own. */
const FORMULA = /\$\$\$\$\$\$([\s\S]+?)\$\$\$\$\$\$|\$\$\$([\s\S]+?)\$\$\$|\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]/g;

export function renderText(text) {
  const out = [];
  let end = 0;
  for (const m of text.matchAll(FORMULA)) {
    out.push(text.slice(end, m.index));
    const display = m[1] ?? m[4];
    out.push(display !== undefined ? html`<span class="cfse-editorial-display">${texToHtml(display)}</span>` : texToHtml(m[2] ?? m[3]));
    end = m.index + m[0].length;
  }
  out.push(text.slice(end));
  return html`${out}`;
}

// ---------------------------------------------------------------- Writing it anew

const DROPPED = new Set(['script', 'style', 'template', 'iframe', 'object', 'embed', 'svg', 'math', 'form', 'input', 'button', 'textarea', 'select', 'noscript', 'link', 'meta', 'audio', 'video', 'canvas']);
const KEPT = {
  p: (inner) => html`<p>${inner}</p>`,
  ul: (inner) => html`<ul>${inner}</ul>`,
  ol: (inner) => html`<ol>${inner}</ol>`,
  li: (inner) => html`<li>${inner}</li>`,
  b: (inner) => html`<b>${inner}</b>`,
  i: (inner) => html`<i>${inner}</i>`,
  em: (inner) => html`<em>${inner}</em>`,
  strong: (inner) => html`<strong>${inner}</strong>`,
  s: (inner) => html`<s>${inner}</s>`,
  sub: (inner) => html`<sub>${inner}</sub>`,
  sup: (inner) => html`<sup>${inner}</sup>`,
  blockquote: (inner) => html`<blockquote>${inner}</blockquote>`,
  table: (inner) => html`<table>${inner}</table>`,
  thead: (inner) => html`<thead>${inner}</thead>`,
  tbody: (inner) => html`<tbody>${inner}</tbody>`,
  tr: (inner) => html`<tr>${inner}</tr>`,
  th: (inner) => html`<th>${inner}</th>`,
  td: (inner) => html`<td>${inner}</td>`,
};
const JUDGE_PICTURES = /^https:\/\/(?:[a-z0-9-]+\.)*(?:codeforces\.com|codeforces\.org|atcoder\.jp)\//i;

/** The text of a listing. Line breaks can be tags, and prettifiers make list items of the lines. */
export function listingText(el) {
  const lines = findAll(el, (e) => e.localName === 'li');
  if (lines.length && attribute(el, 'class').includes('prettyprint')) return lines.map((li) => li.textContent.replace(/\u00a0/g, ' ')).join('\n');
  const text = (node) => (node.nodeType === 3 ? node.nodeValue : node.localName === 'br' ? '\n' : [...(node.childNodes || [])].map(text).join(''));
  return text(el).replace(/\u00a0/g, ' ').replace(/\r\n?/g, '\n').replace(/^\n+|\s+$/g, '');
}

/** Safe markup for a node of a foreign page. `base` completes relative addresses. */
export function rewrite(node, base) {
  if (node.nodeType === 3) return renderText(node.nodeValue);
  if (!isElement(node)) return '';
  const name = node.localName;
  if (DROPPED.has(name)) return '';
  const inner = () => [...node.childNodes].map((child) => rewrite(child, base));
  if (name === 'br') return html`<br>`;
  if (name === 'hr') return html`<hr>`;
  if (name === 'var') return texToHtml(node.textContent);
  if (name === 'pre') return html`<pre class="cfse-well">${listingText(node)}</pre>`;
  if (name === 'code' || name === 'tt' || name === 'kbd') return html`<code>${node.textContent}</code>`;
  if (/^h[1-6]$/.test(name)) return html`<h4>${inner()}</h4>`;
  if (name === 'img') {
    const src = webAddress(attribute(node, 'src'), base);
    if (JUDGE_PICTURES.test(src)) return html`<img src="${src}" alt="${attribute(node, 'alt')}" loading="lazy" referrerpolicy="no-referrer">`;
    return src && html`<a href="${src}" target="_blank" rel="noopener noreferrer">Picture on another site</a>`;
  }
  if (name === 'a') {
    const href = webAddress(attribute(node, 'href'), base);
    return href ? html`<a href="${href}" target="_blank" rel="noopener noreferrer">${inner()}</a>` : html`${inner()}`;
  }
  return Object.hasOwn(KEPT, name) ? KEPT[name](inner()) : html`${inner()}`;
}

// ---------------------------------------------------------------- From a page to blocks

const INLINE = new Set(['a', 'b', 'i', 'em', 'strong', 'span', 'sub', 'sup', 'code', 'tt', 'var', 'img', 'br', 'u', 's', 'font', 'small', 'kbd', 'mark', 'big', 'abbr', 'del', 'ins', 'label', 'q', 'cite', 'center']);
const LEAVES = new Set(['p', 'ul', 'ol', 'pre', 'table', 'blockquote', 'dl', 'hr']);
const BLOCKS_INSIDE = new Set(['p', 'ul', 'ol', 'pre', 'table', 'blockquote', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'details']);

/** Loose text and inline elements side by side, treated as one paragraph. */
const looseParagraph = (nodes) => ({ nodeType: 1, localName: 'p', childNodes: nodes, textContent: nodes.map((n) => n.textContent ?? n.nodeValue ?? '').join(''), getAttribute: () => null });

/**
 * A page as a flat list: `{ type: 'title' | 'tutorial' | 'block', el, text, inside }`. A title is a heading (`level` 1 to 6) or the
 * caption of a spoiler (`level` 7). `tutorial` is a part that Codeforces loads by script, with the `code` of its problem.
 * `inside` lists the containers around it.
 */
export function flatten(root, inside = [], out = []) {
  let loose = [];
  const flush = () => {
    const el = looseParagraph(loose);
    if (plain(el) || findAll(el, (e) => e.localName === 'img').length) out.push({ type: 'block', el, text: plain(el), inside });
    loose = [];
  };
  for (const node of root.childNodes || []) {
    const isCaption = isElement(node) && (hasClass(node, 'spoiler-title') || node.localName === 'summary');
    if (node.nodeType === 3 || (isElement(node) && !isCaption && INLINE.has(node.localName) && !findAll(node, (e) => BLOCKS_INSIDE.has(e.localName)).length)) {
      loose.push(node);
      continue;
    }
    if (!isElement(node) || DROPPED.has(node.localName)) continue;
    flush();
    const name = node.localName;
    if (/^h[1-6]$/.test(name)) out.push({ type: 'title', level: Number(name[1]), el: node, text: plain(node), inside });
    else if (isCaption) out.push({ type: 'title', level: 7, el: node, text: plain(node), inside });
    else if (hasClass(node, 'problemTutorial')) {
      const code = attribute(node, 'problemcode').toUpperCase();
      out.push({ type: 'tutorial', code, el: node, text: '', inside });
      if (!/loading|загруж/i.test(plain(node).slice(0, 60))) flatten(node, [...inside, node], out);
    } else if (LEAVES.has(name)) {
      if (plain(node) || findAll(node, (e) => e.localName === 'img').length) out.push({ type: 'block', el: node, text: plain(node), inside });
    } else flatten(node, [...inside, node], out);
  }
  flush();
  return out;
}

// ---------------------------------------------------------------- Finding the problem in a round's blog post

const fold = (name) => String(name || '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const PROBLEM_LINK = /\/(?:contest|gym)\/(\d+)\/problem\/([A-Za-z]\d?)(?![\w/])|\/problemset\/problem\/(\d+)\/([A-Za-z]\d?)(?![\w/])/;
/** "1999C - Showering", "Problem C. Showering", "Div. 2 C: Showering" */
const PROBLEM_TITLE = /^(?:\[?div\.?\s*\d\]?\s*[:,-]?\s*)?(?:(problem|задача)\s+)?(?:(?:cf)?\s*(\d{3,6})\s*\/?\s*)?([A-Z]\d?)(?:\s*[-–—.:)\]]+\s*(.*)|\s*)$/i;
const SHORT = 140;

/** `{ contestId, index, name }` of a problem link, or null. */
export function readProblemLink(href) {
  const m = PROBLEM_LINK.exec(href);
  return m && { contestId: m[1] || m[3], index: (m[2] || m[4]).toUpperCase() };
}

/**
 * The problem a block announces, or null: `{ contestId, index, name, sure }`. Only `sure` ones may start the part of a
 * problem; the others can still end one. A paragraph that merely mentions a problem is neither.
 */
export function announces(block) {
  if (block.type === 'tutorial') {
    const m = /^(\d+)([A-Z]\d?)$/.exec(block.code);
    return m && { contestId: m[1], index: m[2], name: '', sure: true };
  }
  if (!block.text || block.text.length > SHORT || (block.type === 'block' && block.el.localName !== 'p')) return null;

  const link = findAll(block.el, (e) => e.localName === 'a' && readProblemLink(attribute(e, 'href')))[0];
  if (link) {
    const text = plain(link);
    const before = block.text.slice(0, block.text.indexOf(text));
    const after = block.text.slice(before.length + text.length);
    // At the start of a line, and not followed by a sentence.
    if (/^(?:problem|задача|div\.?\s*\d|[\s\W\d])*$/i.test(before) && (after.length < 50 || block.type === 'title') && !/[a-z]{2,}[.!?]$/i.test(after)) {
      const title = PROBLEM_TITLE.exec(text);
      return { ...readProblemLink(attribute(link, 'href')), name: title ? title[4] || '' : text, sure: true };
    }
  }

  const m = PROBLEM_TITLE.exec(block.text);
  if (!m) return null;
  const [, word, contestId, index, name = ''] = m;
  const bold = block.type === 'block' && findAll(block.el, (e) => e.localName === 'b' || e.localName === 'strong').some((e) => plain(e) === block.text);
  const standsOut = block.type === 'title' || bold;
  if (index !== index.toUpperCase() && !contestId) return null; // "a) …"
  if (!standsOut && (name.length > 70 || /[.!?,;:]$/.test(name) || !(name || word || contestId))) return null;
  return { contestId: contestId || null, index: index.toUpperCase(), name, sure: Boolean(standsOut || contestId || word) };
}

/** Whether an announcement is about our problem: 'yes', 'no', or 'maybe' for a name-less letter. */
function matches(found, problem) {
  const sameName = found.name && problem.name && (fold(found.name) === fold(problem.name) || fold(found.name).startsWith(fold(problem.name)));
  const samePlace = found.index === problem.index && found.contestId === String(problem.contestId);
  if (sameName || samePlace) return 'yes';
  if (found.contestId || found.index !== problem.index) return 'no';
  return found.name ? 'no' : 'maybe';
}

const SECTION_WORDS = /hint|solution|tutorial|editorial|code|proof|implement|complex|idea|approach|bonus|observ|step|subtask|claim|lemma|analysis|explan|note|remark|answer|case|part|problem|подсказ|решен|разбор|код/i;

/**
 * The blocks about one problem, or null when they cannot be told apart from the rest with confidence.
 * They start at an announcement of this problem and end at that of the next, or where the box around them ends.
 */
export function partOfProblem(blocks, problem) {
  const marks = blocks.map((block) => announces(block));
  // A bare "C" is enough only when each letter comes once, so that it cannot be the C of another division.
  const letters = marks.filter((m) => m && m.sure && !m.contestId && !m.name).map((m) => m.index);
  const lettersAreUnique = new Set(letters).size === letters.length && !blocks.some((b, i) => marks[i] && /div\.?\s*\d/i.test(b.text)) && !marks.some((m) => m?.contestId && m.contestId !== String(problem.contestId));
  const isOurs = (mark) => {
    const answer = matches(mark, problem);
    return answer === 'yes' || (answer === 'maybe' && lettersAreUnique);
  };

  const parts = [];
  for (let i = 0; i < blocks.length; i += 1) {
    const mark = marks[i];
    if (!mark || !isOurs(mark) || !(mark.sure || matches(mark, problem) === 'yes')) continue;
    // The box around the announcement counts only when more than the announcement is in it. A spoiler's caption stands for its box.
    const scope = blocks[i].inside.findLast((box) => blocks.some((b, j) => j > i && b.inside.includes(box) && !(marks[j] && isOurs(marks[j]) && b.type !== 'tutorial')));
    const level = blocks[i].type === 'title' ? blocks[i].level : 7;
    const part = [];
    let j = blocks[i].type === 'tutorial' ? i : i + 1;
    for (; j < blocks.length; j += 1) {
      const block = blocks[j];
      if (scope && !block.inside.includes(scope)) break;
      if (marks[j] && !isOurs(marks[j])) break;
      if (block.type === 'title' && !marks[j] && block.level < 7 && block.level <= level && !SECTION_WORDS.test(block.text)) break;
      if (!marks[j] || block.type === 'tutorial') part.push(block);
    }
    if (part.some((b) => b.type !== 'title')) parts.push(part);
    i = j - 1;
  }
  // A table of contents, too, names every problem. The part that says most is the editorial.
  const weight = (part) => part.reduce((sum, b) => sum + (b.type === 'tutorial' ? 5000 : b.type === 'block' ? b.text.length : 0), 0);
  return parts.sort((a, b) => weight(b) - weight(a))[0] || null;
}

// ---------------------------------------------------------------- From blocks to steps

const CODE_CAPTION = /^\W*(?:sample |example |reference |solution |my |full |the )*(?:code|source|implementation|submission|solution)s?(?:\s+code)?(?:\s*\(.{1,24}\)|\s+in\s+\S+)?\W*$|^\W*(?:код|実装例|コード)|サンプルコード|解答例|code \(|(?:c\+\+|python|java|rust)(?: code| solution)?\W*$/i;
const PROGRAM = /#\s*include\s*[<"]|\busing\s+namespace\b|\bint\s+main\s*\(|\bpublic\s+static\s+void\b|\bfn\s+main\s*\(|^\s*(?:from\s+\w+\s+)?import\s+\w+|\binput\s*\(\)|\bdef\s+\w+\s*\(|\bsys\.stdin\b/m;
const CREDITS = /^\W*(?:idea|author|authors|setter|problem by|prepared|preparation|developed|development|written by|tutorial by|editorial by|editorialist|first (?:solve|blood|ac)|tester|translat(?:ed|or)|автор)\b[^.]*$/i;
const FEEDBACK = /^\W*(?:rate (?:the|this)|feedback|did you like|how was|vote)/i;

/** Whether a listing gives the solution away, unlike a drawing or a piece of input. */
export const isProgram = (text) => PROGRAM.test(text) && text.split('\n').length > 3;

/** `{ steps: [{ title, parts: [markup] }], codes: [{ title, text }], waiting }`. `waiting` when Codeforces has yet to load a part of it. */
export function toSteps(blocks, base) {
  const steps = [];
  const codes = [];
  let title = '';
  let waiting = false;
  let skipped = null;
  let last = null; // the text of the step before, while it can still grow
  let afterFormula = false;
  for (const block of blocks) {
    if (skipped && block.inside.includes(skipped)) continue;
    if (block.type === 'tutorial') {
      waiting ||= !blocks.some((b) => b.inside.includes(block.el));
      continue;
    }
    if (block.type === 'title') {
      if (FEEDBACK.test(block.text)) skipped = block.level === 7 ? block.inside.at(-1) : null;
      else title = block.text;
      last = null;
      continue;
    }
    if (block.el.localName === 'hr' || (block.text.length < SHORT && CREDITS.test(block.text))) continue;
    const listing = block.el.localName === 'pre' ? listingText(block.el) : '';
    if (listing && isProgram(listing)) {
      let caption = title;
      const before = steps.at(-1);
      if (last !== null && last.length < 60 && CODE_CAPTION.test(last)) {
        caption = last.replace(/^[\s\-–—•*]+|[\s:：]+$/g, '');
        before.parts.pop();
        if (!before.parts.length) steps.pop();
      }
      codes.push({ title: caption && !/^(?:solution|code|tutorial|editorial)$/i.test(caption) ? caption : '', text: listing });
      title = '';
      last = null;
      continue;
    }
    const markup = rewrite(block.el, base);
    const bare = block.text.replace(FORMULA, '').trim();
    // A formula on its own line, or the list after "as follows:", belongs to the sentence it comes from.
    const goesOn = last !== null && ((!bare && block.text) || (afterFormula && /^[a-zа-я,.;]/.test(block.text)) || (/[:：]$/.test(last) && block.el.localName !== 'p'));
    if (goesOn) steps.at(-1).parts.push(markup);
    else {
      steps.push({ title, parts: [markup] });
      title = '';
    }
    last = block.text;
    afterFormula = !bare;
  }
  return { steps, codes, waiting };
}

// ---------------------------------------------------------------- Codeforces

/** Addresses of the editorial's blog posts among a page's links, the English one first. */
export function tutorialLinks(doc) {
  const links = findAll(doc, (e) => e.localName === 'a' && /\/blog\/entry\/\d+/.test(attribute(e, 'href'))).map((a) => ({
    path: /\/blog\/entry\/\d+/.exec(attribute(a, 'href'))[0],
    text: plain(a),
    title: attribute(a, 'title'),
  }));
  const isTutorial = /tutorial|editorial|разбор/i;
  const named = links.filter((l) => isTutorial.test(l.text));
  const titled = links.filter((l) => isTutorial.test(l.title) && !/announcement|анонс|объявление/i.test(l.text));
  const english = (l) => (/\((?:en|eng)\)|tutorial$/i.test(l.text) ? 0 : 1);
  const found = (named.length ? named : titled).sort((a, b) => english(a) - english(b));
  return [...new Set(found.map((l) => l.path))];
}

/** The post itself, without the comments under it. */
export function blogText(doc) {
  const topic = findAll(doc, (e) => hasClass(e, 'topic'))[0];
  return topic ? findAll(topic, (e) => hasClass(e, 'ttypography'))[0] || null : null;
}

const parse = (text) => new DOMParser().parseFromString(text, 'text/html');

async function fetchPage(url, siteName) {
  const res = await judgeFetch(url, { cache: 'default', timeoutMs: 20000, tab: true }).catch((err) => {
    if (err?.code === 'verification_required') throw err;
    throw new Error(err?.name === 'TimeoutError' ? `${siteName} took too long to answer.` : `${siteName} could not be reached.`);
  });
  if (!res.ok) throw new Error(`${siteName} did not send the page (HTTP ${res.status}).`);
  return parse(await res.text());
}

/** Codeforces' own pages fill these parts in by script. This asks the way they do, with the token of the open page, so only there. */
async function loadTutorial(problem, code, hosted) {
  if (hosted) return null;
  const token = document.querySelector('meta[name="X-Csrf-Token"]')?.content || document.querySelector('.csrf-token[data-csrf]')?.dataset.csrf;
  if (!token) return null;
  try {
    const res = await fetch(`${problem.origin}/data/problemTutorial`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-Csrf-Token': token, 'X-Requested-With': 'XMLHttpRequest' },
      body: new URLSearchParams({ problemCode: code, csrf_token: token }),
      signal: AbortSignal.timeout(15000),
    });
    const answer = await res.json();
    return String(answer?.success) === 'true' && answer.html ? parse(answer.html).body : null;
  } catch {
    return null;
  }
}

/** `{ url, sources: [{ url, label, load }], links: [{ url, label }] }`; `load` resolves to steps, or null when unsure. */
async function findOnCodeforces({ problem, doc = document, hosted }) {
  const contestUrl = problem.statusUrl.replace(/\/my$/, '');
  let paths = tutorialLinks(doc);
  if (!paths.length) paths = tutorialLinks(await fetchPage(contestUrl, 'Codeforces'));
  const name = problem.title.replace(/^[A-Z]\d*\.\s*/, '');
  const sources = paths.map((path, i) => {
    const url = `${problem.origin}${path}`;
    return {
      url,
      label: paths.length > 1 ? `Editorial ${i + 1}` : 'Editorial',
      async load() {
        const post = blogText(await fetchPage(url, 'Codeforces'));
        if (!post) throw new Error('Codeforces sent a page without the editorial.');
        const part = partOfProblem(flatten(post), { ...problem, name });
        if (!part) return null;
        const blocks = [];
        for (const block of part) {
          blocks.push(block);
          if (block.type !== 'tutorial' || part.some((b) => b.inside.includes(block.el))) continue;
          const loaded = await loadTutorial(problem, block.code, hosted);
          if (loaded) blocks.push(...flatten(loaded, [...block.inside, block.el]));
        }
        return toSteps(blocks, url);
      },
    };
  });
  return { url: sources[0]?.url || '', sources, links: [] };
}

// ---------------------------------------------------------------- AtCoder

const JAPANESE = /[\u3040-\u30ff\u3400-\u9fff]/;

/** The editorials AtCoder lists for a task: `[{ url, title, by, official, japanese, onSite, overall }]`, the best to read first. */
export function editorialList(doc, contestId) {
  const base = `https://atcoder.jp/contests/${contestId}/`;
  const sections = findAll(doc, (e) => hasClass(e, 'editorial-section'));
  const list = sections.flatMap((section, at) => findAll(section, (e) => e.localName === 'li').flatMap((li) => {
    const link = findAll(li, (e) => e.localName === 'a' && !/\/print$|^\/users\//.test(attribute(e, 'href')))[0];
    let url = link && webAddress(attribute(link, 'href'), base);
    if (!url) return [];
    if (new URL(url).pathname === '/jump') url = webAddress(new URL(url).searchParams.get('url') || '', base);
    if (!url) return [];
    const title = plain(link);
    return [{
      url,
      title,
      by: plain(findAll(li, (e) => hasClass(e, 'username'))[0] || { textContent: '' }),
      official: findAll(li, (e) => hasClass(e, 'label')).some((e) => /official|公式/i.test(plain(e))),
      japanese: JAPANESE.test(title),
      onSite: new RegExp(`^https://atcoder\\.jp/contests/${contestId}/editorial/\\d+$`).test(url),
      overall: at > 0, // the second list is about the whole contest
    }];
  }));
  const rank = (e) => (e.overall ? 8 : 0) + (e.onSite ? 0 : 4) + (e.japanese ? 2 : 0) + (e.official ? 0 : 1);
  return list.sort((a, b) => rank(a) - rank(b));
}

/** The text of an editorial's page, or null when its heading names another task or none. */
export function editorialText(doc, taskId) {
  const heading = findAll(doc, (e) => e.localName === 'h2' && findAll(e, (a) => a.localName === 'a' && attribute(a, 'href').endsWith(`/tasks/${taskId}`)).length)[0];
  const siblings = heading ? [...heading.parentNode.childNodes].filter(isElement) : [];
  return siblings.slice(siblings.indexOf(heading) + 1).find((e) => e.localName === 'div' && !hasClass(e, 'clearfix')) || null;
}

const editorialLabel = (e) => [e.japanese ? `${e.title} (Japanese)` : e.title, e.by && `by ${e.by}`, e.official && 'official'].filter(Boolean).join(', ');

async function findOnAtCoder({ problem }) {
  const url = `${problem.problemUrl}/editorial`;
  const list = editorialList(await fetchPage(url, 'AtCoder'), problem.contestId);
  const readable = list.filter((e) => e.onSite && !e.overall);
  return {
    url,
    sources: readable.map((e) => ({
      url: e.url,
      label: editorialLabel(e),
      async load() {
        const text = editorialText(await fetchPage(e.url, 'AtCoder'), problem.taskId);
        return text && toSteps(flatten(text), e.url);
      },
    })),
    links: list.filter((e) => !readable.includes(e)).map((e) => ({ url: e.url, label: `${editorialLabel(e)}${e.overall ? ', whole contest' : ''}` })),
  };
}

// ---------------------------------------------------------------- The feature

const CSS_TEXT = `
.cfse-editorial-actions { display: flex; flex-wrap: wrap; gap: 6px; }
section[data-feature="editorial"] > .cfse-note + .cfse-editorial-actions { margin-top: 9px; }
section[data-feature="editorial"] > .cfse-editorial-actions + .cfse-note { margin-top: 8px; }
.cfse-editorial-source { flex: none; padding: 10px 20px 0; }
.cfse-editorial-source select.select { max-width: 100%; }
.cfse-editorial-text { flex: 1; min-height: 0; overflow: auto; padding: 16px 20px 20px; font-size: 14px; line-height: 1.65; overflow-wrap: break-word; outline: none; }
.cfse-editorial-step + .cfse-editorial-step { margin-top: 14px; }
.cfse-editorial-step.fresh { animation: cfse-rise .3s var(--ease-out-4); }
.cfse-editorial-text h4 { margin: 0 0 6px; font-size: 13px; font-weight: 650; }
.cfse-editorial-step + .cfse-editorial-step > h4 { margin-top: 22px; }
.cfse-editorial-text p { margin: 0; }
.cfse-editorial-text p + *, .cfse-editorial-text * + p { margin-top: 10px; }
.cfse-editorial-text :is(ul, ol) { margin: 0; padding-left: 22px; }
.cfse-editorial-text ul { list-style: disc; }
.cfse-editorial-text ol { list-style: decimal; }
.cfse-editorial-text li + li { margin-top: 4px; }
.cfse-editorial-text blockquote { margin: 0; padding-left: 14px; border-left: 3px solid var(--border); }
.cfse-editorial-text pre { max-height: none; }
.cfse-editorial-text table { border-collapse: collapse; }
.cfse-editorial-text :is(th, td) { padding: 4px 10px; border: 1px solid var(--border); text-align: left; }
/* Pictures of editorials are drawn for white paper, often without a background of their own. */
.cfse-editorial-text img { display: inline-block; max-width: 100%; height: auto; border-radius: 6px; background: white; vertical-align: middle; }
.cfse-editorial-math { font-family: "STIX Two Text", "Cambria", "Times New Roman", serif; font-size: 1.08em; }
.cfse-editorial-math :is(sub, sup), .cfse-editorial-text :is(sub, sup) { font-size: .72em; line-height: 0; }
.cfse-editorial-display { display: block; overflow-x: auto; margin: 10px 0; padding: 3px 0; line-height: 1.9; text-align: center; }
.cfse-editorial-over { text-decoration: overline; }
.cfse-editorial-cases { display: inline-block; padding-left: 10px; border-left: 2px solid var(--muted-foreground); text-align: left; vertical-align: middle; }
.cfse-editorial-code { margin-top: 18px; }
.cfse-editorial-code > header { display: flex; align-items: center; justify-content: space-between; min-height: 30px; font-size: 13px; font-weight: 650; }
.cfse-editorial-code .cfse-field-editor { max-height: 460px; overflow: auto; }
.cfse-editorial-code .cm-content { padding-bottom: 10px !important; } /* no room to scroll past the end */
.cfse-editorial-text .cfse-editorial-links { display: grid; gap: 4px; margin: 6px 0 0; padding: 0; list-style: none; }
.cfse-editorial-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; flex: none; min-height: 52px; box-sizing: border-box; padding: 9px 14px 9px 20px; border-top: 1px solid var(--border); }
.cfse-editorial-foot > .cfse-note { flex: 1; }
.cfse-editorial-text > .cfse-empty { padding: 60px 18px; }
`;

const languageOf = (code) => (/#\s*include|\busing\s+namespace\b/.test(code) ? 'cpp' : /\bpublic\s+static\s+void\b/.test(code) ? 'java' : 'python');

export function editorial(panel) {
  const { site, problem } = panel;
  const key = `editorial:${problem.key}`;
  let section = null;
  const gate = gateOf(panel);
  let notice = '';
  let opening = false;
  let sheet = null;
  let found = null; // what findOn… answered
  let current = null; // the source on show: { url, label, steps, codes, waiting }
  let shown = 0;
  let codeShown = false;
  let progress = {}; // paragraphs already seen, by address

  const find = async () => {
    found ??= await (site.id === 'atcoder' ? findOnAtCoder : findOnCodeforces)(panel);
    return found;
  };

  // ---- The section in the popover ----

  function renderSection() {
    if (!section) return;
    section.innerHTML = html`<h3>${icon('book')}Editorial</h3>
      ${gate.closed ? gate.markup() : html`
        <div class="cfse-editorial-actions">
          <button type="button" class="btn" data-variant="secondary" data-size="sm" data-editorial="hints">${icon('lightbulb')}Hint by hint</button>
          <button type="button" class="btn" data-variant="outline" data-size="sm" data-editorial="open" ${opening ? 'disabled' : ''}>${opening ? html`<span class="cfse-spin">${icon('loader')}</span>` : icon('external')}Open the editorial</button>
        </div>
        <p class="cfse-note">${notice || 'Hint by hint shows one paragraph at a time, and the code last.'}</p>`}`;
  }

  async function openInTab() {
    if (opening || (await gate.check())) return;
    opening = true;
    notice = '';
    renderSection();
    try {
      const url = site.id === 'atcoder' ? `${problem.problemUrl}/editorial` : (await find()).url;
      if (!url) notice = 'Codeforces links no editorial for this contest yet.';
      else if (!(await panel.send({ type: 'cfse:open-url', url }))?.ok) window.open(url, '_blank', 'noopener');
    } catch (err) {
      notice = `${err.message} Try again in a moment.`;
    }
    opening = false;
    renderSection();
  }

  // ---- The sheet ----

  const part = (name) => sheet.body.querySelector(`.cfse-editorial-${name}`);
  const message = (glyph, title, text, extra = '') => html`<div class="cfse-empty">${glyph}<b>${title}</b><p>${text}</p>${extra}</div>`;
  const openLink = (url, label) => html`<a class="btn" data-variant="outline" data-size="sm" href="${url}" target="_blank" rel="noopener noreferrer">${icon('external')}${label}</a>`;
  const otherLinks = () => found?.links.length > 0 && html`<ul class="cfse-editorial-links">${found.links.map((l) => html`<li><a href="${l.url}" target="_blank" rel="noopener noreferrer">${l.label}</a></li>`)}</ul>`;

  function buildSheet() {
    sheet = panel.sheet({ id: 'editorial', title: 'Editorial, hint by hint', width: 740, height: 700, actions: html`<a class="btn" data-variant="outline" data-size="sm" target="_blank" rel="noopener noreferrer" hidden>Open on ${site.name}${icon('external')}</a>` });
    sheet.body.innerHTML = html`<div class="cfse-editorial-source" hidden></div>
      <div class="cfse-editorial-text" aria-live="polite" tabindex="-1"></div>
      <footer class="cfse-editorial-foot" hidden></footer>`;
    sheet.body.addEventListener('click', (e) => {
      const action = e.target.closest('[data-editorial]');
      if (action?.dataset.editorial === 'next') showNext();
      if (action?.dataset.editorial === 'code') showCode();
      if (action?.dataset.editorial === 'again') startOver();
      if (action?.dataset.editorial === 'retry') load();
      if (action?.dataset.copy) copyFrom(action, current.codes[Number(action.dataset.copy)].text);
    });
    sheet.body.addEventListener('change', (e) => { if (e.target.matches('.cfse-editorial-source select')) show(found.sources[Number(e.target.value)]); });
    sheet.dialog.addEventListener('keydown', (e) => {
      if (e.key !== ' ' && e.key !== 'ArrowRight') return;
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || !current || shown >= current.steps.length) return;
      // Space keeps its meaning on every other control.
      const control = e.target.closest('button, a, select, summary, .cm-editor');
      if (control && control.dataset.editorial !== 'next') return;
      e.preventDefault();
      if (!e.repeat) showNext();
    });
  }

  async function openSheet() {
    if (await gate.check()) {
      gate.tell(openSheet);
      return;
    }
    if (!sheet) buildSheet();
    panel.closeMenus();
    sheet.open();
    if (!current) await load();
    else part('foot').querySelector('.btn[data-editorial="next"], .btn[data-editorial="code"]')?.focus();
  }

  function wait() {
    current = null;
    part('foot').hidden = true;
    part('text').innerHTML = message(html`<span class="cfse-mark"><span class="cfse-spin">${icon('loader')}</span></span>`, '', `Loading it from ${site.name}…`);
  }

  function failed(err, url) {
    part('text').innerHTML = message(icon('cloud'), 'The editorial did not load', err.message,
      html`<div class="cfse-editorial-actions"><button type="button" class="btn" data-variant="outline" data-size="sm" data-editorial="retry">${icon('reset')}Try again</button>${url && openLink(url, `Open on ${site.name}`)}</div>`);
  }

  async function load() {
    wait();
    try {
      [progress] = await Promise.all([loadValue(key, {}).catch(() => ({})), find()]);
    } catch (err) {
      failed(err, '');
      return;
    }
    const { sources, links, url } = found;
    const link = sheet.dialog.querySelector('header a.btn');
    link.hidden = !url;
    link.href = url;
    const picker = part('source');
    picker.hidden = sources.length < 2;
    picker.innerHTML = html`<select class="select" data-size="sm" aria-label="Which editorial">${sources.map((s, i) => html`<option value="${i}">${s.label}</option>`)}</select>`;
    if (sources.length) {
      await show(sources[0]);
      return;
    }
    part('text').innerHTML = links.length
      ? message(icon('book'), 'Nothing to show step by step', 'The editorials for this problem are a video, a PDF or a page on another site:', otherLinks())
      : message(icon('book'), 'No editorial yet', `${site.name} links no editorial for this ${site.id === 'atcoder' ? 'problem' : 'contest'}. It usually comes soon after the contest.`);
  }

  async function show(source) {
    wait();
    const link = sheet.dialog.querySelector('header a.btn');
    link.href = source.url;
    link.hidden = false;
    let content;
    try {
      source.loaded ??= await source.load();
      content = source.loaded;
    } catch (err) {
      failed(err, source.url);
      return;
    }
    if (link.href !== source.url) return; // another one was picked meanwhile
    if (!content || !(content.steps.length || content.codes.length)) {
      const [title, text] = content?.waiting
        ? ['Codeforces did not send this part', 'It loads the text of this editorial separately, and that did not work from here.']
        : ['Could not find this problem in the editorial', `The part about ${problem.label || `${problem.contestId}${problem.index}`} cannot be told apart from the rest for certain, and showing another solution would be worse.`];
      part('text').innerHTML = message(icon('book'), title, text, html`${openLink(source.url, 'Open the editorial')}${otherLinks()}`);
      return;
    }
    current = { url: source.url, ...content };
    shown = Math.min(Math.max(1, Number(progress[source.url]) || 1), current.steps.length);
    codeShown = false;
    part('text').innerHTML = html`${current.steps.slice(0, shown).map((s) => stepMarkup(s))}`;
    part('text').scrollTop = 0;
    renderFoot(true);
  }

  const stepMarkup = ({ title, parts }, fresh = false) => html`<div class="cfse-editorial-step ${fresh ? 'fresh' : ''}">${title && html`<h4>${title}</h4>`}${parts}</div>`;

  function renderFoot(focus = false) {
    const { steps, codes, waiting } = current;
    const foot = part('foot');
    const done = shown >= steps.length;
    const position = steps.length ? `Paragraph ${shown} of ${steps.length}` : 'There is only code';
    const end = !done ? position : waiting ? 'Codeforces did not send all of it. The rest is in the editorial.' : codes.length ? position : `${position}. That is all of it.`;
    foot.hidden = false;
    foot.innerHTML = html`<p class="cfse-note">${end}</p>
      ${(shown > 1 || codeShown) && html`<button type="button" class="btn" data-variant="ghost" data-size="sm" data-editorial="again">${icon('reset')}Hide it again</button>`}
      ${!done && html`<button type="button" class="btn" data-variant="primary" data-size="sm" data-editorial="next">Show the next paragraph<kbd class="kbd">Space</kbd></button>`}
      ${done && codes.length > 0 && !codeShown && html`<button type="button" class="btn" data-variant="outline" data-size="sm" data-editorial="code">${icon('code')}Show the solution code</button>`}`;
    // Not the button with the code: a space too many must not give it away.
    if (focus) (foot.querySelector('[data-editorial="next"]') || part('text')).focus({ preventScroll: true });
  }

  function remember() {
    progress = { ...progress, [current.url]: shown };
    saveValue(key, progress).catch(() => {}); // the extension was reloaded: reading on still works
  }

  function showNext() {
    if (!current || shown >= current.steps.length) return;
    part('text').insertAdjacentHTML('beforeend', stepMarkup(current.steps[shown], true));
    shown += 1;
    remember();
    renderFoot(true);
    part('text').lastElementChild.scrollIntoView({ block: 'nearest' });
  }

  function showCode() {
    codeShown = true;
    current.codes.forEach(({ title, text }, i) => {
      part('text').insertAdjacentHTML('beforeend', html`<div class="cfse-editorial-code"><header><span>${title || (current.codes.length > 1 ? `Solution code ${i + 1}` : 'Solution code')}</span>
        <button type="button" class="btn" data-variant="ghost" data-size="sm" data-copy="${i}">${icon('copy')}Copy</button></header><div class="cfse-field-editor"></div></div>`);
      const holder = part('text').lastElementChild;
      new CodeEditor({ parent: holder.querySelector('.cfse-field-editor'), initialCode: text, language: languageOf(text), readOnly: true });
      if (i === 0) holder.scrollIntoView({ block: 'start' });
    });
    renderFoot();
    part('text').focus({ preventScroll: true });
  }

  function startOver() {
    shown = Math.min(1, current.steps.length);
    codeShown = false;
    remember();
    part('text').innerHTML = html`${current.steps.slice(0, shown).map((s) => stepMarkup(s))}`;
    part('text').scrollTop = 0;
    renderFoot(true);
  }

  return {
    id: 'editorial',
    css: CSS_TEXT,
    commands: () => [{ title: 'Editorial, hint by hint', icon: 'book', words: 'tutorial solution hints practice', run: openSheet }],
    practice: {
      order: 20,
      mount(el) {
        section = el;
        section.addEventListener('click', (e) => {
          const action = e.target.closest('[data-editorial]')?.dataset.editorial;
          // As the section is drawn again, this would otherwise count as a click outside the popover and close it.
          if (action) e.stopPropagation();
          if (action === 'hints') openSheet();
          if (action === 'open') openInTab();
        });
        section.addEventListener('click', gate.onClick);
        gate.onChange(renderSection);
        renderSection();
      },
    },
  };
}
