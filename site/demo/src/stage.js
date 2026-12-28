import { scrollWithin } from './frame.js';

export const isCalm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Thrown out of whatever a scene is waiting for when another one begins. */
export class Stopped extends Error {}

export const wait = (ms, signal) => new Promise((resolve, reject) => {
  if (signal.aborted) {
    reject(new Stopped());
    return;
  }
  const stop = () => { clearTimeout(timer); reject(new Stopped()); };
  const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms);
  signal.addEventListener('abort', stop, { once: true });
});

/** Waits until `ready()` gives something, and resolves to it. */
export async function until(ready, signal, what, limitMs = 20000) {
  const end = Date.now() + limitMs;
  for (;;) {
    const found = ready();
    if (found) return found;
    if (Date.now() > end) throw new Error(`The demo waited in vain for ${what}`);
    await wait(40, signal);
  }
}

// Lucide "mouse-pointer-2" (ISC License).
const POINTER = '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M4.037 4.688a.495.495 0 0 1 .651-.651l16 6.5a.5.5 0 0 1-.063.947l-6.124 1.58a2 2 0 0 0-1.438 1.435l-1.579 6.126a.5.5 0 0 1-.947.063z"/></svg>';

/** The hand of the demo: a pointer that moves to a control, and a real click on it. */
export class Stage {
  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'demo-pointer';
    this.el.popover = 'manual';
    this.el.setAttribute('aria-hidden', 'true');
    this.el.innerHTML = `${POINTER}<i></i>`;
    document.body.append(this.el);
    this.at = null;
  }

  /** Shown again each time, as the newest thing in the top layer lies over the dialogs before it. */
  raise() {
    if (this.el.matches(':popover-open')) this.el.hidePopover();
    this.el.showPopover();
  }

  hide() {
    if (this.el.matches(':popover-open')) this.el.hidePopover();
    this.at = null;
  }

  async moveTo(target, signal, { ms = 420 } = {}) {
    const point = () => {
      if (Array.isArray(target)) return target;
      const { left, top, width, height } = target.getBoundingClientRect();
      return [left + Math.min(width / 2, 60), top + height / 2];
    };
    if (target instanceof Element) scrollWithin(target, { block: 'nearest' });
    const [x, y] = point();
    if (!isCalm()) {
      this.raise();
      const from = this.at || [Math.min(innerWidth - 30, x + 90), Math.min(innerHeight - 30, y + 110)];
      const place = ([left, top]) => `translate(${left}px, ${top}px)`;
      this.el.style.transform = place([x, y]);
      this.el.animate({ transform: [place(from), place([x, y])] }, { duration: ms, easing: 'cubic-bezier(.3, 0, .1, 1)' });
      await wait(ms + 60, signal);
    }
    this.at = point();
    return this.at;
  }

  /** Clicks on a control the way a visitor does, after the pointer has got there. */
  async click(target, signal, { ms, restMs = 260 } = {}) {
    if (!target) throw new Error('The demo is missing a control');
    const [clientX, clientY] = await this.moveTo(target, signal, { ms });
    if (!isCalm()) {
      this.el.classList.remove('press');
      void this.el.offsetWidth;
      this.el.classList.add('press');
      await wait(90, signal);
    }
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, detail: 1, clientX, clientY }));
    await wait(isCalm() ? 60 : restMs, signal);
  }

  /** Types into a field. */
  async type(field, text, signal, { ms = 34 } = {}) {
    const say = () => field.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText' }));
    if (isCalm()) {
      field.value += text;
      say();
      return;
    }
    for (const char of text) {
      field.value += char;
      field.scrollTop = field.scrollHeight;
      say();
      await wait(ms + (char === ' ' ? 26 : 0), signal);
    }
  }
}

export const press = (target, key, more = {}) => target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, composed: true, ...more }));
