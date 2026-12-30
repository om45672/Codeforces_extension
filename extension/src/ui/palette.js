import { EXTRAS } from '../vendor/extras.js';
import { LANGUAGES } from '../state/defaults.js';
import { keyLabel } from '../state/platform.js';
import { LOOKS, themesOfType, lookOf } from './theme.js';
import { lookGlyph, themePaint } from './appearance.js';
import { html, icon } from './dom.js';

const MAX_RESULTS = 40;
const MAX_SNIPPETS = 12;

/** ⌘K: every action, theme, template and snippet, found by typing a few letters of it. */
export class CommandPalette {
  constructor(panel, dialog) {
    this.panel = panel;
    this.dialog = dialog;
    dialog.innerHTML = html`<div class="command" data-filter="manual">
      <header>${icon('search')}<input type="text" placeholder="Search for an action, theme, template or snippet" autocomplete="off" autocorrect="off" spellcheck="false" aria-label="Search" aria-autocomplete="list" role="combobox" aria-expanded="true" aria-controls="cfse-palette-menu" /></header>
      <div role="menu" id="cfse-palette-menu" data-empty="Nothing found"></div>
    </div>`;
    this.command = dialog.firstElementChild;
    this.input = dialog.querySelector('input');
    this.menu = dialog.querySelector('[role="menu"]');
    this.input.addEventListener('input', () => this.render());
    this.menu.addEventListener('click', (e) => {
      const item = this.shown[e.target.closest('[role="menuitem"]')?.dataset.index];
      if (!item) return;
      this.chosen = true;
      const at = e.isTrusted && e.detail ? { x: e.clientX, y: e.clientY } : { x: innerWidth / 2, y: innerHeight / 3 };
      // Let the dialog close first, so focus and the reveal animation start from the page.
      setTimeout(() => item.run(at));
    });
    // Themes show themselves on the page while they are highlighted.
    new MutationObserver(() => this.preview()).observe(this.input, { attributeFilter: ['aria-activedescendant'] });
    dialog.addEventListener('close', () => {
      if (!this.chosen) this.panel.previewTheme(null);
      this.panel.editor.focus();
    });
  }

  open(query = '') {
    if (this.dialog.open) return;
    this.chosen = false;
    this.items = this.collect();
    this.input.value = query;
    this.dialog.showModal();
    this.render();
    this.input.focus();
  }

  collect() {
    const { panel } = this;
    const { settings } = panel;
    const actions = panel.commands().map((c) => ({ group: 'Actions', ...c }));
    const looks = (panel.hosted ? [] : LOOKS).map((look) => ({
      group: 'Look',
      title: look.label,
      words: 'theme mode codeforces atcoder page editor appearance',
      art: html`<span class="cfse-glyph">${lookGlyph({ ...settings, theme: look.theme, restylePage: look.restylePage })}</span>`,
      current: look === lookOf(settings),
      run: (at) => panel.appearance.setLook(look, at),
    }));
    const themes = themesOfType(settings.theme === 'light' ? 'light' : 'dark').map((theme) => ({
      group: 'Themes',
      title: theme.name,
      words: 'color theme',
      art: themePaint(theme),
      theme: theme.id,
      run: () => panel.appearance.setTheme(theme.id),
    }));
    const templates = panel.templates.map((t) => ({
      group: 'Templates', title: t.name, words: 'use template', icon: 'fileCode', note: LANGUAGES[t.language]?.label, run: () => panel.applyTemplate(t),
    }));
    const snippets = panel.activeSnippets().map((s) => ({
      group: 'Snippets', title: s.name || s.prefix, words: `insert snippet ${s.prefix}`, icon: 'puzzle', note: s.prefix, typedOnly: true, run: () => panel.editor.insertSnippet(s.body),
    }));
    return [...actions, ...looks, ...templates, ...themes, ...snippets];
  }

  search(query) {
    const line = /^:?\s*(\d+)$/.exec(query);
    if (line) return [{ group: 'Go to', title: `Line ${line[1]}`, icon: 'arrowRight', run: () => this.panel.editor.goToLine(Number(line[1])) }];
    if (query === ':') return [{ group: 'Go to', title: 'Type a line number', icon: 'hash', run: () => {} }];
    if (!query) return this.items.filter((i) => !i.typedOnly);
    let snippets = 0;
    return this.items
      .map((item) => ({ item, score: Math.max(EXTRAS.commandScore(item.title, query), 0.7 * EXTRAS.commandScore(`${item.title} ${item.words || ''}`, query)) }))
      .filter(({ score }) => score > 0.02)
      .sort((a, b) => b.score - a.score)
      .map(({ item }) => item)
      .filter((item) => item.group !== 'Snippets' || ++snippets <= MAX_SNIPPETS)
      .slice(0, MAX_RESULTS);
  }

  render() {
    this.shown = this.search(this.input.value.trim());
    const groups = Map.groupBy(this.shown.map((item, index) => ({ ...item, index })), (item) => item.group);
    this.menu.innerHTML = html`${[...groups].map(([name, items]) => html`<div role="group" aria-label="${name}"><span role="heading">${name}</span>
      ${items.map((item) => html`<div role="menuitem" data-index="${item.index}">${item.art || icon(item.icon)}<span>${item.title}</span>${item.note && html`<small>${item.note}</small>`}${item.key ? html`<span data-shortcut>${keyLabel(item.key)}</span>` : item.current && html`<span data-shortcut>now</span>`}</div>`)}</div>`)}`;
    this.menu.scrollTop = 0;
    this.command.refresh?.();
  }

  preview() {
    if (!this.dialog.open) return;
    const active = this.menu.querySelector('.active');
    this.panel.previewTheme(this.shown[active?.dataset.index]?.theme || null);
  }
}
