/**
 * Hover a variable in the statement: every place it is used lights up, and a small card repeats its
 * limits and meaning, so there is no scrolling back to the Input section.
 *
 * MathJax 2 keeps the TeX source of each formula in a <script> next to the rendered result.
 */
const FORMULA = '.problem-statement .MathJax';
const RELATION = /\\(le|leq|leqslant|lt|ge|geq|geqslant|gt|in)(?![A-Za-z])|[<>]/;
const ENDS_SENTENCE = /[;.]/;

/** Variables in a TeX source. Subscripted ones share a family: `h_1`, `h_i` and `h_n` are all "h_". */
export function variablesIn(tex) {
  const plain = tex.replace(/\\(text|mathrm|operatorname|mathtt|texttt|textbf|mathbf)\s*\{[^{}]*\}/g, ' ');
  const found = plain.match(/\\[A-Za-z]+|[A-Za-z]'*(?:\s*_\s*(?:\{[^{}]*\}|[A-Za-z0-9]))?/g) || [];
  return new Set(found.filter((t) => !t.startsWith('\\')).map((t) => (t.includes('_') ? `${t[0]}_` : t)));
}

/** The single variable a formula consists of, or null when it is a longer expression. */
export function soleVariable(tex) {
  const compact = tex.replace(/\s+/g, '');
  return /^[A-Za-z]'*(_(\{[^{}]*\}|[A-Za-z0-9]))?$/.test(compact) ? [...variablesIn(compact)][0] : null;
}

const sourceOf = (el) => document.getElementById(el.id.replace(/-Frame$/, ''))?.textContent || '';

export class VariableHints {
  constructor() {
    this.enabled = false;
    this.lit = [];
    this.onOver = (e) => this.update(e.target.closest?.(FORMULA) || null);
    this.onScroll = () => this.clear();
  }

  toggle(on) {
    if (on === this.enabled) return;
    this.enabled = on;
    const change = on ? 'addEventListener' : 'removeEventListener';
    document[change]('pointerover', this.onOver, { passive: true });
    window[change]('scroll', this.onScroll, { passive: true });
    if (!on) {
      this.clear();
      this.card?.remove();
      this.card = null;
    }
  }

  clear() {
    this.current = null;
    for (const el of this.lit) el.classList.remove('cfse-var', 'cfse-var-limit');
    this.lit = [];
    this.card?.classList.remove('show');
  }

  update(formula) {
    if (formula === this.current) return;
    this.clear();
    const name = formula && soleVariable(sourceOf(formula));
    if (!name) return;
    this.current = formula;

    const limits = new Map();
    for (const el of document.querySelectorAll(FORMULA)) {
      const tex = sourceOf(el);
      if (!variablesIn(tex).has(name)) continue;
      const isLimit = RELATION.test(tex);
      el.classList.add(soleVariable(tex) || !isLimit ? 'cfse-var' : 'cfse-var-limit');
      this.lit.push(el);
      if (isLimit && limits.size < 2 && !limits.has(tex)) limits.set(tex, el);
    }
    if (limits.size) this.showCard(formula, [...limits.values()]);
  }

  showCard(anchor, limits) {
    if (!this.card) {
      this.card = document.createElement('div');
      this.card.id = 'cfse-var-card';
      document.body.append(this.card);
    }
    this.card.replaceChildren(...limits.map((el) => {
      const row = document.createElement('div');
      row.append(strippedClone(el));
      const meaning = meaningAfter(el);
      if (meaning) {
        const note = document.createElement('span');
        note.style.opacity = '0.72';
        note.textContent = `  ${meaning}`;
        row.append(note);
      }
      return row;
    }));
    const at = anchor.getBoundingClientRect();
    const size = this.card.getBoundingClientRect();
    const above = at.top - size.height - 10;
    this.card.style.top = `${above > 8 ? above : at.bottom + 10}px`;
    this.card.style.left = `${Math.max(8, Math.min(at.left + at.width / 2 - size.width / 2, document.body.getBoundingClientRect().right - size.width - 8))}px`;
    this.card.classList.add('show');
  }
}

function strippedClone(el) {
  const copy = el.cloneNode(true);
  copy.classList.remove('cfse-var', 'cfse-var-limit');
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
    else if (node.matches?.('.MathJax')) text += sourceOf(node).replace(/[\\{}]/g, '');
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
