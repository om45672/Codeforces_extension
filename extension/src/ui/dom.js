import { ICONS } from './icons.js';
import { escapeHtml } from './diffView.js';

/** Markup that is already safe to insert. */
class Markup {
  constructor(text) {
    this.text = text;
  }

  toString() {
    return this.text;
  }
}

export const raw = (text) => new Markup(String(text));
export const icon = (name) => raw(ICONS[name]);

function render(value) {
  if (value instanceof Markup) return value.text;
  if (Array.isArray(value)) return value.map(render).join('');
  return value === false || value === null || value === undefined ? '' : escapeHtml(value);
}

/** Attributes that need the word "false": left empty, a screen reader does not say that the button is a switch. */
const STATE_ATTRIBUTE = /\saria-(?:pressed|selected|current|expanded|checked|hidden|disabled)="$/;

/** Tagged template that escapes everything put into it, except other `html` results and `raw` markup. */
export const html = (strings, ...values) => raw(strings.reduce((out, text, i) => {
  const value = values[i - 1];
  return out + (value === false && STATE_ATTRIBUTE.test(strings[i - 1]) ? 'false' : render(value)) + text;
}));

const drawn = new WeakMap();

/**
 * Like setting innerHTML, but leaves the elements alone when they would come out the same. A button that is
 * replaced between press and release loses the click. Returns whether it drew.
 */
export function redraw(el, markup) {
  const text = String(markup);
  if (drawn.get(el) === text) return false;
  drawn.set(el, text);
  el.innerHTML = text;
  return true;
}

/** An outline icon as a CSS url(), for masks and backgrounds. */
export const svgUrl = (paths, stroke = '#000') =>
  `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`
  )}")`;

export const prefersReducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** For a name that starts a sentence. */
export const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDuration(ms) {
  const s = Math.floor(ms / 1000);
  const two = (n) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  return `${h ? `${h}:${two(Math.floor(s / 60) % 60)}` : Math.floor(s / 60)}:${two(s % 60)}`;
}

export const formatLimit = (ms) => (ms >= 1000 ? `${ms / 1000} s` : `${ms} ms`);

/** Makes a CSS class restart its animation. */
export function replay(el, className) {
  el.classList.remove(className);
  void el.offsetWidth;
  el.classList.add(className);
}

/** An icon-only button. `attributes` is markup; `key` is the shortcut its tooltip mentions. */
export const iconButton = (name, label, attributes = '', key = '') =>
  html`<button type="button" class="btn" data-variant="ghost" data-size="icon-sm" aria-label="${label}" data-tip="${label}" ${key && html`data-key="${key}"`} ${raw(attributes)}>${icon(name)}</button>`;

/** The OCD site refuses to paste into a contest what was copied elsewhere, so it is told about copies made here. */
export async function copyText(text) {
  await navigator.clipboard.writeText(text);
  document.dispatchEvent(new Event('cfse:copied'));
}

/** Shows a tick on a copy button for a moment, which says enough without a message. */
export async function copyFrom(button, text) {
  await copyText(text);
  const label = button.querySelector('svg');
  const before = label.outerHTML;
  if (button.classList.contains('done')) return;
  label.outerHTML = ICONS.check;
  button.classList.add('done');
  setTimeout(() => {
    button.querySelector('svg').outerHTML = before;
    button.classList.remove('done');
  }, 1200);
}
