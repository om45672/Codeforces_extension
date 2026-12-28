/**
 * Keeps the demo to itself when it is embedded. The panel likes to focus its editor and to scroll things into view, and
 * inside a frame of the same origin both would reach the page around it: the visitor would lose their place there.
 */
const embedded = window.parent !== window;
let pressedAt = -Infinity;
/**
 * True once the visitor has clicked or tabbed into the frame. Then the keyboard is theirs to give to the panel.
 * While the first press is being handled the frame does not have the focus yet.
 */
const isVisited = () => !embedded || document.hasFocus() || performance.now() - pressedAt < 400;

const parentOf = (el) => el.assignedSlot || el.parentElement || (el.parentNode instanceof ShadowRoot ? el.parentNode.host : null);

/** scrollIntoView that stops at the edge of the frame. */
export function scrollWithin(el, { block = 'start', behavior = 'auto' } = {}) {
  if (!el.getClientRects().length) return;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const align = (box, low, high) => {
    if (block === 'center') return (box.top + box.bottom) / 2 - (low + high) / 2;
    if (block === 'start') return box.top - low;
    if (block === 'end') return box.bottom - high;
    if (box.top < low) return box.top - low;
    return box.bottom > high ? Math.min(box.bottom - high, box.top - low) : 0;
  };
  let shift = 0;
  for (let at = parentOf(el), fixed = getComputedStyle(el).position === 'fixed'; at; at = parentOf(at)) {
    const style = getComputedStyle(at);
    const isPage = at === document.documentElement;
    if (at === document.body && !isPage && at.scrollHeight <= at.clientHeight) continue;
    if (isPage && fixed) break;
    if (isPage || (/auto|scroll|hidden/.test(style.overflowY) && at.scrollHeight > at.clientHeight + 1)) {
      const outer = isPage ? { top: 0, bottom: innerHeight } : at.getBoundingClientRect();
      const { top, bottom } = el.getBoundingClientRect();
      const by = align({ top: top - shift, bottom: bottom - shift }, outer.top, outer.bottom);
      if (by) {
        const before = at.scrollTop;
        const target = Math.max(0, Math.min(at.scrollHeight - (isPage ? innerHeight : at.clientHeight), before + by));
        at.scrollTo({ top: target, behavior: calm ? 'auto' : behavior });
        // A smooth scroll has yet to happen. The boxes around it are to be placed as if it had.
        shift += target - before - (at.scrollTop - before);
      }
    }
    fixed ||= style.position === 'fixed';
  }
}

export function keepToFrame() {
  if (!embedded) return;
  for (const type of ['pointerdown', 'click', 'keydown']) window.addEventListener(type, (e) => { if (e.isTrusted) pressedAt = performance.now(); }, { capture: true, passive: true });
  const { focus } = HTMLElement.prototype;
  HTMLElement.prototype.focus = function focusWithin(options) {
    if (!isVisited()) return;
    focus.call(this, { ...options, preventScroll: true });
    if (!options?.preventScroll) scrollWithin(this, { block: 'nearest' });
  };
  Element.prototype.scrollIntoView = function scrollIntoFrame(options) {
    scrollWithin(this, typeof options === 'object' ? options : { block: options === false ? 'end' : 'start' });
  };
  // Dialogs move the focus by themselves, both ways. They cannot while everything they could give it to is inert.
  const { showModal, close } = HTMLDialogElement.prototype;
  const without = (el, action) => {
    if (isVisited() || el.inert) return action();
    el.inert = true;
    try {
      return action();
    } finally {
      el.inert = false;
    }
  };
  HTMLDialogElement.prototype.showModal = function showQuietly() { return without(this, () => showModal.call(this)); };
  HTMLDialogElement.prototype.close = function closeQuietly(value) { return without(document.documentElement, () => (value === undefined ? close.call(this) : close.call(this, value))); };
}
