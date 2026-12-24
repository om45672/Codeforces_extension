/**
 * Point at a variable anywhere in the statement, also inside a longer formula: every place it is used
 * lights up, and a card repeats its limits and meaning. Both behave like a hover in VS Code: they come
 * after a short rest and stay for as long as the pointer is on the variable or on the card.
 *
 * Reads what is on the page rather than the TeX: MathJax 2 gives each symbol its own `.mi` element, and
 * older problems write their formulas as `.tex-span` with <i>, <sub> and <sup>. AtCoder uses KaTeX, where
 * each symbol is a `.mathnormal` and its scripts follow in a `.msupsub`.
 */
const STATEMENT = ':is(.problem-statement, #task-statement)';
const FORMULA = ':is(.MathJax, .tex-span, .katex)';
const RELATION = /[<>≤≥⩽⩾≦≧∈]/;
const ENDS_SENTENCE = /[;.]/;
const SHOW_MS = 300;
const HIDE_MS = 300; // long enough to move from the variable onto the card
const MAX_LIMITS = 2;

const lettersIn = (el) => el.textContent.normalize('NFKC').replace(/\s+/g, '');
const isMathJax = (formula) => formula.classList.contains('MathJax');
const isKatex = (formula) => formula.classList.contains('katex');
const sourceOf = (el) => isKatex(el) ? el.querySelector('annotation')?.textContent || '' : document.getElementById(el.id.replace(/-Frame$/, ''))?.textContent || '';
/** Without those of a translation that is not shown. */
const formulasOnPage = () => [...document.querySelectorAll(`${STATEMENT} ${FORMULA}`)].filter((f) => f.getClientRects().length);
/** The symbols inside part of a MathJax formula. What wraps them holds tall, invisible spacers. */
const symbolsIn = (el) => [...el.querySelectorAll('.mi, .mn, .mo, .mtext')];
const middle = (rect) => rect.top + rect.height / 2;

/** What a scripted symbol is: `a_i` belongs to the family "a_", `x'` is its own variable, `x^2` is just x. */
function describe(letter, base, whole, scripts) {
  const at = middle(base.getBoundingClientRect());
  if (scripts.some((s) => /^[′']+$/.test(lettersIn(s)))) return { name: `${letter}'`, parts: symbolsIn(whole) };
  const index = scripts.find((s) => {
    const [mark] = symbolsIn(s);
    return mark && middle(mark.getBoundingClientRect()) > at;
  });
  return index ? { name: `${letter}_`, parts: [base, ...symbolsIn(index)], index } : { name: letter, parts: [base] };
}

/** `segment` counts the relation signs before a variable: in "1 ≤ n ≤ m", n is in segment 1 and m in 2. */
function readMathJax(formula) {
  const variables = [];
  let segment = 0;
  for (const el of formula.querySelectorAll('.math :is(.mi, .mo)')) {
    if (el.matches('.mo')) {
      if (RELATION.test(lettersIn(el))) segment += 1;
      continue;
    }
    const letter = lettersIn(el);
    if (!/^\p{L}$/u.test(letter)) continue; // "max", "mod" and the like
    const scripted = el.closest('.msubsup');
    const [base, ...scripts] = scripted?.firstElementChild?.children || [];
    const isBase = base?.contains(el) && lettersIn(base) === letter;
    const nested = Boolean((isBase ? scripted.parentElement : el).closest('.msubsup'));
    variables.push({ formula, segment, nested, ...(isBase ? describe(letter, el, scripted, scripts) : { name: letter, parts: [el] }) });
  }
  return { variables, segments: segment + 1 };
}

function readKatex(formula) {
  const variables = [];
  let segment = 0;
  for (const el of formula.querySelectorAll('.katex-html :is(.mathnormal, .mrel)')) {
    if (el.matches('.mrel')) {
      if (RELATION.test(lettersIn(el))) segment += 1;
      continue;
    }
    const letter = lettersIn(el);
    if (!/^\p{L}$/u.test(letter)) continue;
    const nested = Boolean(el.closest('.msupsub'));
    const next = el.nextElementSibling;
    const scripts = next?.matches('.msupsub') ? [...next.querySelector('.vlist').children].map((s) => s.querySelector('.sizing')).filter(Boolean) : [];
    variables.push({ formula, segment, nested, ...describeKatex(letter, el, scripts) });
  }
  return { variables, segments: segment + 1 };
}

function describeKatex(letter, base, scripts) {
  const glyphs = (script) => [...script.querySelectorAll('*')].filter((el) => !el.children.length && el.textContent.trim());
  const at = middle(textRect(base));
  const prime = scripts.find((s) => /^[′']+$/.test(lettersIn(s)));
  if (prime) return { name: `${letter}'`, parts: [base, ...glyphs(prime)] };
  const index = scripts.find((s) => glyphs(s).length && middle(textRect(glyphs(s)[0])) > at);
  return index ? { name: `${letter}_`, parts: [base, ...glyphs(index)], index } : { name: letter, parts: [base] };
}

function readTexSpan(formula) {
  const variables = [];
  let segment = 0;
  const walker = document.createTreeWalker(formula, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode;
    const el = text.parentElement.closest('i, em');
    if (!el || !formula.contains(el)) {
      segment += text.nodeValue.match(new RegExp(RELATION, 'g'))?.length || 0;
      continue;
    }
    const letter = lettersIn(el);
    if (!/^\p{L}+$/u.test(letter)) continue;
    const next = el.nextSibling;
    const index = next?.localName === 'sub' ? next : null;
    const nested = Boolean(el.closest('sub, sup'));
    variables.push({ formula, segment, nested, name: index ? `${letter}_` : letter, parts: index ? [el, index] : [el], index });
  }
  return { variables, segments: segment + 1 };
}

/** Whether a relation limits what is in this segment: the middle of "1 ≤ n ≤ m", the left side of "n ≥ 2". */
export function isLimited(segment, segments) {
  return segments === 2 ? segment === 0 : segment > 0 && segment < segments - 1;
}

function readFormula(formula) {
  const read = isKatex(formula) ? readKatex : isMathJax(formula) ? readMathJax : readTexSpan;
  const { variables, segments } = read(formula);
  for (const v of variables) v.limited = !v.nested && isLimited(v.segment, segments); // "1 ≤ a_i ≤ n" says nothing about i
  return { formula, variables, compares: segments > 1 };
}

/** The statement's variables, and how to tell which of them are the same one. */
function readStatement() {
  const formulas = formulasOnPage().map(readFormula);
  const variables = formulas.flatMap((f) => f.variables);
  const names = new Set(variables.map((v) => v.name));
  const limited = new Set(variables.filter((v) => v.limited).map((v) => v.name));
  // "the array a" is about a_1, a_2, …; but where t has limits of its own, it is not the t of t_i.
  const same = (name) => (names.has(`${name}_`) && !limited.has(name) ? `${name}_` : name);
  for (const v of variables) v.name = same(v.name);
  return { formulas, variables, limited };
}

/** Where the text of an element is, without the padding MathJax puts around operators. */
function textRect(el) {
  const range = document.createRange();
  range.selectNodeContents(el);
  return range.getBoundingClientRect();
}

function boxOf(variable) {
  const rects = variable.parts.map(textRect).filter((r) => r.width);
  if (!rects.length) return null;
  const trim = rects[0].height * 0.1; // the line box is taller than the letter
  const left = Math.min(...rects.map((r) => r.left));
  const top = Math.min(...rects.map((r) => r.top)) + trim;
  return {
    left,
    top,
    width: Math.max(...rects.map((r) => r.right)) - left,
    height: Math.max(...rects.map((r) => r.bottom)) - trim - top,
  };
}

/** The variable of a formula under the pointer, or else the nearest one, so no part of a formula is dead. */
function variableAt(statement, formula, x, y) {
  const { variables } = statement.formulas.find((f) => f.formula === formula) || { variables: [] };
  let best = null;
  for (const variable of variables) {
    const box = boxOf(variable);
    if (!box) continue;
    const dx = Math.max(box.left - x, 0, x - box.left - box.width);
    const dy = Math.max(box.top - y, 0, y - box.top - box.height);
    const distance = Math.hypot(dx, dy);
    const area = box.width * box.height;
    // Inside a_i both a_i and its i are hit; the smaller one is what the pointer is on.
    if (!best || distance < best.distance || (distance === best.distance && area < best.area)) best = { variable, distance, area };
  }
  if (!best) return null;
  // Where only the array has limits, not the index, the array is the more useful answer.
  const owner = variables.find((v) => v !== best.variable && v.index?.contains(best.variable.parts[0]));
  return owner && statement.limited.has(owner.name) && !statement.limited.has(best.variable.name) ? owner : best.variable;
}

export class VariableHints {
  constructor() {
    this.enabled = false;
    this.onMove = (e) => this.track(e);
    this.onLeave = () => this.plan(null);
    this.onKey = (e) => { if (e.key === 'Escape') this.clear(); };
    this.onResize = () => this.clear();
  }

  toggle(on) {
    if (on === this.enabled) return;
    this.enabled = on;
    const change = on ? 'addEventListener' : 'removeEventListener';
    document[change]('pointerover', this.onMove, { passive: true }); // also fires when the page scrolls under the pointer
    document[change]('pointermove', this.onMove, { passive: true });
    document.documentElement[change]('pointerleave', this.onLeave);
    document[change]('keydown', this.onKey);
    window[change]('resize', this.onResize);
    if (!on) this.clear();
  }

  clear() {
    clearTimeout(this.timer);
    this.planned = null;
    this.shown = null;
    this.layer?.remove();
    this.layer = null;
  }

  track(e) {
    if (this.card?.isConnected && this.card.contains(e.target)) {
      this.plan(this.shown);
      return;
    }
    const formula = e.target.closest?.(`${STATEMENT} ${FORMULA}`);
    if (!formula) {
      this.plan(null);
      return;
    }
    if (!this.statement || !this.statement.formulas.some((f) => f.formula === formula)) this.statement = readStatement();
    const variable = variableAt(this.statement, formula, e.clientX, e.clientY);
    this.plan(variable);
  }

  /** Shows `variable` (or nothing) once the pointer has settled on it. */
  plan(variable) {
    const same = (a, b) => a === b || Boolean(a && b && a.formula === b.formula && a.name === b.name);
    if (same(variable, this.planned)) return;
    clearTimeout(this.timer);
    this.planned = variable;
    if (same(variable, this.shown)) return;
    this.timer = setTimeout(() => (variable?.formula.isConnected ? this.show(variable) : this.clear()), variable ? SHOW_MS : HIDE_MS);
  }

  show(variable) {
    this.clear();
    this.statement = readStatement(); // MathJax may have replaced formulas since
    this.planned = variable;
    this.shown = variable;
    const uses = this.statement.variables.filter((v) => v.name === variable.name);

    this.layer = document.createElement('div');
    this.layer.id = 'cfse-var-layer';
    document.body.append(this.layer);
    const origin = this.layer.getBoundingClientRect();
    for (const use of uses) {
      const box = boxOf(use);
      if (!box) continue;
      const mark = document.createElement('div');
      mark.className = 'cfse-var';
      place(mark, box.left - origin.left, box.top - origin.top);
      mark.style.width = `${box.width}px`;
      mark.style.height = `${box.height}px`;
      this.layer.append(mark);
    }
    this.showCard(boxOf(variable), origin, this.limitsOf(variable.name), uses.length);
  }

  /** The formulas that limit a variable, those of the Input section first. */
  limitsOf(name) {
    const comparing = this.statement.formulas.filter((f) => f.compares && f.variables.some((v) => v.name === name && !v.nested));
    const strict = comparing.filter((f) => f.variables.some((v) => v.name === name && v.limited));
    const inInput = (f) => (f.formula.closest('.input-specification') || /^(Constraints|制約)/.test(f.formula.closest('section')?.querySelector('h3')?.textContent || '') ? 0 : 1);
    const seen = new Map();
    for (const { formula } of (strict.length ? strict : comparing).sort((a, b) => inInput(a) - inInput(b))) {
      const text = isMathJax(formula) || isKatex(formula) ? sourceOf(formula) : formula.textContent;
      if (!seen.has(text)) seen.set(text, formula);
    }
    return [...seen.values()].slice(0, MAX_LIMITS);
  }

  showCard(anchor, origin, limits, uses) {
    this.card = document.createElement('div');
    this.card.id = 'cfse-var-card';
    for (const el of limits) {
      const row = document.createElement('div');
      row.append(strippedClone(el));
      const meaning = meaningAfter(el);
      if (meaning) row.append(note(`  ${meaning}`));
      this.card.append(row);
    }
    if (!limits.length) this.card.append(note(`No limits given · used ${uses === 1 ? 'once' : `${uses} times`}`));
    this.layer.append(this.card);

    const size = this.card.getBoundingClientRect();
    const above = anchor.top - size.height - 6;
    const right = document.body.getBoundingClientRect().right - size.width - 8;
    const left = Math.max(8, Math.min(anchor.left + anchor.width / 2 - size.width / 2, right));
    place(this.card, left - origin.left, (above > 8 ? above : anchor.top + anchor.height + 6) - origin.top);
  }
}

function place(el, left, top) {
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
}

function note(text) {
  const el = document.createElement('span');
  el.style.opacity = '0.72';
  el.textContent = text;
  return el;
}

function strippedClone(el) {
  const copy = el.cloneNode(true);
  for (const node of [copy, ...copy.querySelectorAll('[id]')]) node.removeAttribute('id');
  copy.querySelectorAll('.MJX_Assistive_MathML').forEach((n) => n.remove());
  return copy;
}

/** "( 1 ≤ n ≤ 10^5 ) — the number of participants;" gives "the number of participants". */
function meaningAfter(el) {
  let text = '';
  for (let node = el.nextSibling; node && text.length < 160; node = node.nextSibling) {
    if (node.nodeType === 3) text += node.nodeValue;
    else if (node.localName === 'script') continue;
    else if (node.matches?.('.MathJax, .katex')) text += sourceOf(node).replace(/[\\{}]/g, '');
    else if (!node.matches?.('.MathJax_Preview')) text += node.textContent;
    const end = text.search(ENDS_SENTENCE);
    if (end !== -1) {
      text = text.slice(0, end);
      break;
    }
  }
  const m = text.match(/^\s*\)?\s*[—–-]+\s*(.+)$/s);
  return m ? m[1].replace(/\s+/g, ' ').trim() : '';
}
