import { PAGE_FILTERS } from './hostStyles.js';
import { ReadabilityGuard } from './readability.js';
import { VariableHints } from './variableHints.js';
import { pageThemeCss } from './theme.js';
import { prefersReducedMotion } from './dom.js';

const PAGE_CLASSES = ['cfse-split-open', 'cfse-hide-sidebar', 'cfse-focus', 'cfse-restyle'];

function addStyle(id, css = '') {
  document.getElementById(id)?.remove();
  const style = document.createElement('style');
  style.id = id;
  style.textContent = css;
  document.head.append(style);
  return style;
}

/** Everything the extension does to the problem page itself. Closing the panel undoes all of it. */
export class ProblemPage {
  constructor(site) {
    addStyle('cfse-host-style', site.pageCss);
    this.themeStyle = addStyle('cfse-page-theme');
    if (!document.getElementById('cfse-filters')) document.body.insertAdjacentHTML('beforeend', PAGE_FILTERS);
    this.guard = new ReadabilityGuard(site.readableScope);
    this.hints = new VariableHints();
  }

  apply({ open, settings, theme, focus }) {
    const root = document.documentElement;
    if (!open) {
      root.classList.remove(...PAGE_CLASSES);
      this.guard.stop();
      this.hints.toggle(false);
      return;
    }
    const restyle = settings.restylePage !== false;
    this.themeStyle.textContent = restyle ? pageThemeCss(theme) : '';
    root.dataset.cfseTheme = theme.type;
    root.style.setProperty('--cfse-statement-zoom', settings.statementZoom || 1);
    root.classList.add('cfse-split-open');
    root.classList.toggle('cfse-hide-sidebar', Boolean(settings.hideSidebar));
    root.classList.toggle('cfse-focus', Boolean(focus));
    root.classList.toggle('cfse-restyle', restyle);
    if (restyle) {
      const { background, card, foreground } = theme.vars;
      this.guard.start({ background, card, foreground, dark: theme.type === 'dark' });
    } else {
      this.guard.stop();
    }
    this.hints.toggle(settings.variableHints !== false);
  }

  setPanelWidth(width) {
    document.documentElement.style.setProperty('--cfse-panel-width', width);
  }
}

let latestReveal = null;

/** Runs a change of appearance as a circle growing out of the clicked point. `panel` is the shadow root of the panel. */
export function reveal(origin, change, panel) {
  if (!origin || !document.startViewTransition || prefersReducedMotion()) {
    change();
    return;
  }
  const root = document.documentElement;
  const { x, y } = origin;
  root.classList.add('cfse-reveal');
  const transition = document.startViewTransition(change); // ends the one before, if that is still running
  latestReveal = transition;
  transition.ready.then(() => {
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    root.animate(
      { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      { duration: 520, easing: 'cubic-bezier(.4, 0, .2, 1)', pseudoElement: '::view-transition-new(root)' }
    );
  }).catch(() => {});
  // Until it ends, clicks land on a picture of the page. The first one ends it and goes to what is really there.
  const passOn = (e) => {
    if (e.target !== root || !e.isTrusted) return;
    e.stopImmediatePropagation();
    transition.skipTransition();
    const { clientX, clientY } = e;
    let target = document.elementFromPoint(clientX, clientY);
    if (target === panel.host) target = panel.elementFromPoint(clientX, clientY) || target;
    target?.dispatchEvent(new MouseEvent('click', { clientX, clientY, bubbles: true, cancelable: true, composed: true }));
  };
  document.addEventListener('click', passOn, true);
  transition.finished.finally(() => {
    document.removeEventListener('click', passOn, true);
    if (latestReveal === transition) root.classList.remove('cfse-reveal');
  });
}
