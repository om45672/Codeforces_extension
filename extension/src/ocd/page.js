import { OVERLAY_CSS } from '../ui/hostStyles.js';
import { VariableHints } from '../ui/variableHints.js';
import { WIDTH, tellPage } from './protocol.js';

/**
 * Stands in for ProblemPage (ui/page.js) on the OCD site. The site has its own looks and leaves room for the panel by
 * itself, so all this does to it is to say how much, and to explain variables when asked.
 */
export class OcdPage {
  constructor() {
    this.root = document.documentElement;
    this.style = Object.assign(document.createElement('style'), { textContent: OVERLAY_CSS });
    document.head.append(this.style);
    this.hints = new VariableHints();
    this.open = false;
    this.away = false; // taken off the page
    this.width = 0;
    this.watcher = new MutationObserver(() => {
      this.showWidth();
      this.onMode?.(this.mode());
    });
    this.watcher.observe(this.root, { attributeFilter: ['class', 'style'] });
  }

  mode() {
    return this.root.classList.contains('dark') ? 'dark' : 'light';
  }

  apply({ open, settings }) {
    this.open = open;
    this.showWidth();
    this.hints.toggle(open && !this.away && settings.variableHints !== false);
  }

  /** `width` is in vw, as the panel measures itself. */
  setPanelWidth(width) {
    this.width = Math.round((window.innerWidth * parseFloat(width)) / 100);
    this.showWidth();
  }

  showWidth() {
    const width = this.open && !this.away ? `${this.width}px` : '0px';
    if (this.root.style.getPropertyValue(WIDTH) !== width) this.root.style.setProperty(WIDTH, width);
  }

  tell(message) {
    tellPage(message);
  }
}
