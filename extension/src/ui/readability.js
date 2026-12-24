/**
 * Readability guard for the restyled problem page.
 *
 * Statements can carry their own colours: `<font color="navy">`, yellow table cells, `\color{blue}`
 * maths. Those are written for a white page and can vanish on a dark one. The guard measures the
 * contrast of every piece of text against what is actually behind it and, only where that is too low,
 * moves the lightness until it reads well, keeping the hue. Undone completely by stop().
 *
 * The approach follows CF Themer (MIT, https://github.com/rigvedrajput/cf-themer).
 */
const MIN_CONTRAST = 4.5;
const TARGET_CONTRAST = 4.6;
const MATH = '.MathJax, .MathJax_CHTML, .MathJax_SVG, mjx-container, .katex';
const SKIP = `script, style, noscript, option, svg, img, button, .MathJax_Preview, .MJX_Assistive_MathML, #MathJax_Message, ${MATH}`;
/** Everything except the above. Plain maths follows the text around it through CSS... */
const ORDINARY = `:not(:is(${SKIP}), :is(${SKIP}) *)`;
/** ...so inside maths only the parts with a colour of their own need checking. */
const COLOURED_MATH = `:is(${MATH}) [style*="color" i]`;

export function parseColor(text) {
  const n = String(text || '').match(/-?\d*\.?\d+(?:e-?\d+)?%?/g);
  if (!n || n.length < 3) return null;
  const alpha = n[3] === undefined ? 1 : n[3].endsWith('%') ? parseFloat(n[3]) / 100 : Number(n[3]);
  if (/^rgb/.test(text)) return [Number(n[0]), Number(n[1]), Number(n[2]), alpha];
  if (/^color\(srgb/.test(text)) return [n[0] * 255, n[1] * 255, n[2] * 255, alpha];
  return null;
}

export function hexToRgb(hex) {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

const channel = (c) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const luminance = ([r, g, b]) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);

export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const over = (top, bottom, alpha) => [0, 1, 2].map((i) => top[i] * alpha + bottom[i] * (1 - alpha));
const css = (c) => `rgb(${c.slice(0, 3).map((v) => Math.max(0, Math.min(255, Math.round(v)))).join(', ')})`;
const isGrey = ([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b) < 26;

function toHsl([r, g, b]) {
  const [x, y, z] = [r / 255, g / 255, b / 255];
  const max = Math.max(x, y, z);
  const d = max - Math.min(x, y, z);
  const l = max - d / 2;
  if (d === 0) return [0, 0, l];
  const h = max === x ? ((y - z) / d + 6) % 6 : max === y ? (z - x) / d + 2 : (x - y) / d + 4;
  return [h * 60, d / (1 - Math.abs(2 * l - 1)), l];
}

function fromHsl(h, s, l) {
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return [f(0), f(8), f(4)];
}

/** Returns a readable replacement for `color` on `background`, or null when it is already fine. */
export function readableColor(color, background, foreground) {
  if (contrast(color, background) >= MIN_CONTRAST) return null;
  const extremes = [[255, 255, 255], [16, 18, 24]].sort((a, b) => contrast(b, background) - contrast(a, background));
  if (isGrey(color)) return contrast(foreground, background) >= TARGET_CONTRAST ? foreground : extremes[0];
  const [h, s, start] = toHsl(color);
  const step = luminance(extremes[0]) > luminance(background) ? 0.02 : -0.02;
  for (let l = start; l >= 0 && l <= 1; l += step) {
    const next = fromHsl(h, s, l);
    if (contrast(next, background) >= TARGET_CONTRAST) return next;
  }
  return extremes[0];
}

const hasOwnText = (el) => {
  for (const node of el.childNodes) if (node.nodeType === 3 && node.nodeValue.trim()) return true;
  return false;
};

export class ReadabilityGuard {
  /** `scope` is a selector for the part of the page to look after. */
  constructor(scope) {
    this.scope = scope;
    this.palette = null;
    this.touched = new Map(); // element -> { property: [value, priority] }
    this.observer = new MutationObserver(() => this.schedule(140));
    this.timer = null;
  }

  /** Starts, or re-measures everything after a theme change. */
  start({ background, card, foreground, dark }) {
    this.undo();
    this.palette = { page: hexToRgb(background), card: hexToRgb(card), foreground: hexToRgb(foreground), dark };
    const scope = document.querySelector(this.scope);
    if (!scope) return;
    // MathJax typesets long after load, so keep watching for new nodes.
    this.observer.observe(scope, { childList: true, subtree: true });
    this.schedule(0);
  }

  stop() {
    this.observer.disconnect();
    clearTimeout(this.timer);
    this.palette = null;
    this.undo();
  }

  schedule(delay) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.scan(), delay);
  }

  undo() {
    for (const [el, saved] of this.touched) {
      for (const [property, [value, priority]] of Object.entries(saved)) {
        if (value) el.style.setProperty(property, value, priority);
        else el.style.removeProperty(property);
      }
      if (el.getAttribute('style') === '') el.removeAttribute('style');
    }
    this.touched.clear();
  }

  set(el, property, value) {
    const saved = this.touched.get(el) || {};
    saved[property] ??= [el.style.getPropertyValue(property), el.style.getPropertyPriority(property)];
    this.touched.set(el, saved);
    el.style.setProperty(property, value, 'important');
  }

  /** The colour behind an element, or null when a picture or gradient makes it unknowable. */
  backdrop(el) {
    const layers = [];
    for (let node = el; node && node !== document.documentElement; node = node.parentElement) {
      const cs = getComputedStyle(node);
      if (cs.backgroundImage !== 'none') return null;
      const c = parseColor(cs.backgroundColor);
      if (!c || c[3] === 0) continue;
      layers.push(c);
      if (c[3] >= 1) break;
    }
    return layers.reduceRight((base, c) => over(c, base, c[3]), this.palette.page);
  }

  scan() {
    const scope = document.querySelector(this.scope);
    if (!this.palette || !scope) return;
    if (this.palette.dark) this.darkenSurfaces(scope);
    const fixes = [];
    const check = (el) => {
      const color = parseColor(getComputedStyle(el).color);
      const behind = color && this.backdrop(el);
      if (!behind) return;
      const fixed = readableColor(over(color, behind, color[3]), behind, this.palette.foreground);
      if (fixed) fixes.push([el, css(fixed)]);
    };
    for (const el of scope.querySelectorAll(ORDINARY)) if (hasOwnText(el)) check(el);
    scope.querySelectorAll(COLOURED_MATH).forEach(check);
    for (const [el, value] of fixes) this.set(el, 'color', value);
  }

  /** Leftover light boxes become dark ones; a coloured highlight keeps its hue. */
  darkenSurfaces(scope) {
    const changes = [];
    for (const el of scope.querySelectorAll(ORDINARY)) {
      const c = parseColor(getComputedStyle(el).backgroundColor);
      if (!c || c[3] < 0.3 || luminance(c) < 0.3) continue;
      const [h, saturation] = toHsl(c);
      changes.push([el, css(isGrey(c) ? over(c, this.palette.card, 0.08) : fromHsl(h, Math.min(saturation, 0.45), 0.24))]);
    }
    for (const [el, value] of changes) this.set(el, 'background-color', value);
  }
}
