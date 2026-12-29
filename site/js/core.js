export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
export const isMac = /mac|iphone|ipad|ipod/i.test(navigator.userAgentData?.platform || navigator.platform || '');
export const icon = (name) => `<svg class="i" aria-hidden="true"><use href="img/icons.svg#${name}"/></svg>`;
export const wait = (ms) => new Promise((done) => setTimeout(done, ms));
export const escapeHtml = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const minus = (n) => String(n).replace('-', '−');

/** One of a group of buttons is pressed. */
export function press(buttons, chosen) {
  for (const b of buttons) b.setAttribute('aria-pressed', String(b === chosen));
}

// ---- Motion: off with the system's setting ----

const calm = matchMedia('(prefers-reduced-motion: reduce)');
const watchers = new Set();
export const motion = {
  get on() { return !calm.matches; },
  /** The system asks for less motion. */
  get calm() { return calm.matches; },
  watch(tell) { watchers.add(tell); },
};
calm.addEventListener('change', () => { for (const tell of watchers) tell(); });

const STOP = Symbol('stop');
/**
 * Plays `scene(step)` while `el` is on the screen. `step(ms)` waits, and ends the scene when it is no longer wanted, so
 * every scene begins by drawing its start. After `rounds` times it stays on its last picture, so that is the one that has to
 * tell the most. Pointing at `again`, tapping it or focusing something in it then plays it once more.
 * `stop()` ends it for good, because the visitor has taken over.
 */
export function loop(el, scene, rest = 1400, { rounds = Infinity, again } = {}) {
  let turn = 0;
  let left = rounds;
  let seen = false;
  let over = false;
  const play = async () => {
    turn += 1;
    const mine = turn;
    const step = async (ms) => { await wait(ms); if (mine !== turn) throw STOP; };
    try { while (left > 0) { await scene(step); left -= 1; if (left > 0) await step(rest); } } catch (error) { if (error !== STOP) throw error; }
  };
  const update = () => { if (seen && motion.on && left > 0) play(); else turn += 1; };
  new IntersectionObserver(([entry]) => { if (entry.isIntersecting !== seen) { seen = entry.isIntersecting; update(); } }, { threshold: 0.25 }).observe(el);
  motion.watch(update);
  const replay = () => { if (!over && left <= 0) { left = 1; update(); } };
  for (const type of again ? ['pointerenter', 'click', 'focusin'] : []) again.addEventListener(type, replay);
  return { stop() { over = true; left = 0; turn += 1; } };
}

// ---- Colours for short C++ examples. The extension itself highlights with CodeMirror ----

const KEYWORDS = /^(?:for|while|if|else|return|using|namespace|struct|const|auto)$/;
const TYPES = /^(?:int|ll|long|void|bool|char|vector|string|DSU)$/;
const TOKENS = /(\/\/.*)|(#\w+)|("[^"\n]*"|'[^'\n]*'|(?<=#include )<[^>\n]*>)|(\{\{\w+\}\})|\b(\d+)\b|\b([A-Za-z_]\w*)\b(\s*\()?|([&<>])/g;
export function paint(code) {
  return code.replace(TOKENS, (all, comment, prep, str, hole, num, word, call, sign) => {
    const span = (kind, text) => `<span class="t-${kind}">${escapeHtml(text)}</span>`;
    if (comment) return span('c', comment).replace(/\{\{\w+\}\}/g, (h) => `<span class="t-ph">${h}</span>`);
    if (prep) return span('p', prep);
    if (str) return span('s', str);
    if (hole) return span('ph', hole);
    if (num) return span('n', num);
    if (word) return (KEYWORDS.test(word) ? span('k', word) : TYPES.test(word) ? span('t', word) : call ? span('f', word) : word) + (call || '');
    return escapeHtml(sign);
  });
}
