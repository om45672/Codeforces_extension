import { keyLabel } from '../state/platform.js';
import { html } from './dom.js';

const DELAY_MS = 380;
const GAP = 7;

/** One tooltip for everything with `data-tip` (and an optional shortcut in `data-key`, as on a Mac). */
export function installTooltips(root, container) {
  const tip = document.createElement('div');
  tip.className = 'cfse-tip';
  tip.popover = 'manual'; // the top layer keeps it above dialogs
  tip.setAttribute('role', 'tooltip');
  container.append(tip);
  let target = null;
  let timer = null;
  let hiddenAt = 0;

  const hide = () => {
    clearTimeout(timer);
    if (tip.matches(':popover-open')) {
      tip.hidePopover();
      hiddenAt = Date.now();
    }
    target = null;
  };
  const show = () => {
    if (!target?.isConnected) return;
    tip.innerHTML = html`${target.dataset.tip}${target.dataset.key && html`<kbd class="kbd">${keyLabel(target.dataset.key)}</kbd>`}`;
    tip.showPopover();
    const at = target.getBoundingClientRect();
    const size = tip.getBoundingClientRect();
    const below = at.bottom + GAP + size.height < innerHeight;
    tip.style.left = `${Math.max(6, Math.min(at.left + at.width / 2 - size.width / 2, innerWidth - size.width - 6))}px`;
    tip.style.top = `${below ? at.bottom + GAP : at.top - GAP - size.height}px`;
  };
  const enter = (e, delay) => {
    const next = e.target.closest?.('[data-tip]') || null;
    if (next === target) return;
    hide();
    if (!next) return;
    target = next;
    timer = setTimeout(show, Date.now() - hiddenAt < 250 ? 0 : delay);
  };

  root.addEventListener('pointerover', (e) => enter(e, DELAY_MS));
  root.addEventListener('pointerleave', hide, true);
  root.host.addEventListener('pointerleave', hide);
  root.addEventListener('focusin', (e) => { if (e.target.matches(':focus-visible')) enter(e, DELAY_MS); });
  root.addEventListener('focusout', hide);
  root.addEventListener('pointerdown', hide, true);
  root.addEventListener('keydown', hide, true);
}
