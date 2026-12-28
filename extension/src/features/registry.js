import { html, icon } from '../ui/dom.js';

/**
 * Runs the features listed in index.js. A feature is `(panel) => ({ id, ...hooks })`, all hooks optional:
 *
 * What it shows
 *   css                      CSS text for the panel
 *   commands()               entries for the ⌘K palette: [{ title, icon, key?, words?, run }]
 *   testsMenu(), codeMenu()  entries of the "more" menus over the tests and over the code: [{ title, icon, note?, checked?, run }]
 *   chips()                  what is switched on for the tests: [{ label, icon, tip, run, clear? }]
 *   bar, practice            { order, mount(el) }: a row under the header, a section of the practice popover
 *   settings()               [{ section, title?, fields: [...], body? }], fields as in settingsDialog.js
 *   keys                     [[label, shortcut]] for the list of shortcuts
 *
 * What it hears
 *   start()                  the code is loaded
 *   onKey(e, { inside })     returns a function to run when the key is one of its shortcuts
 *   onMessage(msg)           messages of the background worker; onNativeEvent(ev): events streamed by the local runner
 *   onToggle(open)           the panel was opened or hidden
 *   onCodeChange()           the user typed; onSettings(patch): settings changed
 *   onRunStart(run)          { code, language, onlyId }; onRunDone(run) adds { completed, passed, tests, results }. In the console there are no tests
 *   onSubmitted(job)         { id, code, sentCode, language, url }; onVerdict(job) adds { verdict, label, timeMs, memoryBytes, accepted, solvedIn }
 *
 * What it can change
 *   runRequest(payload)      returns the payload for /run, changed or not
 *   beforeSubmit(job)        { code, language }: resolves to false to stop the submission
 *   transformSubmit(code, job)  returns the code to send
 *
 * A feature that throws is reported in the console and never takes the panel down with it.
 */
export class Features {
  constructor(panel, factories) {
    this.panel = panel;
    this.list = [];
    for (const create of factories) {
      const feature = this.guard(create.name, () => create(panel));
      if (feature) this.list.push(feature);
    }
  }

  guard(name, action, fallback) {
    const failed = (err) => {
      console.error(`[CF Side Editor] ${name}:`, err);
      return fallback;
    };
    try {
      const result = action();
      return result instanceof Promise ? result.catch(failed) : result;
    } catch (err) {
      return failed(err);
    }
  }

  get(id) {
    return this.list.find((f) => f.id === id);
  }

  /** Everything the features offer under one name, as one list. */
  collect(hook) {
    return this.list.flatMap((f) => this.guard(f.id, () => (typeof f[hook] === 'function' ? f[hook]() : f[hook]), []) || []);
  }

  emit(hook, ...args) {
    for (const f of this.list) if (f[hook]) this.guard(f.id, () => f[hook](...args));
  }

  /** The first answer that is not empty. */
  first(hook, ...args) {
    for (const f of this.list) {
      const answer = f[hook] && this.guard(f.id, () => f[hook](...args));
      if (answer) return answer;
    }
    return null;
  }

  /** Hands a value from feature to feature. Each may return a changed one. */
  async pipe(hook, value, context) {
    for (const f of this.list) if (f[hook]) value = (await this.guard(f.id, () => f[hook](value, context), value)) ?? value;
    return value;
  }

  /** False as soon as one feature says no. */
  async allow(hook, context) {
    for (const f of this.list) if (f[hook] && (await this.guard(f.id, () => f[hook](context), true)) === false) return false;
    return true;
  }

  // ---- Places in the panel ----

  /** Puts styles, bars and practice sections in place, once. */
  mount() {
    const { panel } = this;
    const style = document.createElement('style');
    style.textContent = this.list.map((f) => f.css || '').join('\n');
    panel.app.before(style);
    for (const [hook, parent] of [['bar', panel.$('bars')], ['practice', panel.$('practice')]]) {
      for (const f of this.list.filter((each) => each[hook]).sort((a, b) => a[hook].order - b[hook].order)) {
        const el = document.createElement(hook === 'bar' ? 'div' : 'section');
        el.dataset.feature = f.id;
        parent.append(el);
        this.guard(f.id, () => f[hook].mount(el));
      }
    }
    panel.$('practice-menu').hidden = !this.list.some((f) => f.practice);
    for (const [id, hook] of [['tests-menu', 'testsMenu'], ['code-menu', 'codeMenu']]) {
      const menu = panel.$(id);
      // The entries depend on what is going on, so they are drawn right before the menu opens.
      menu.addEventListener('click', (e) => { if (e.target.closest('[aria-haspopup]')) this.renderMenu(menu, hook); }, true);
      menu.addEventListener('keydown', (e) => { if (e.target.closest('[aria-haspopup]')) this.renderMenu(menu, hook); }, true);
      menu.addEventListener('click', (e) => {
        const entry = e.target.closest('[data-entry]');
        if (entry) this.entries[hook][Number(entry.dataset.entry)].run();
      });
    }
    panel.$('chips').addEventListener('click', (e) => {
      const button = e.target.closest('[data-chip]');
      if (button) this.shownChips[Number(button.dataset.chip)][button.dataset.does]();
    });
    this.refresh();
  }

  renderMenu(menu, hook) {
    if (menu.querySelector('[aria-haspopup]').getAttribute('aria-expanded') === 'true') return;
    this.entries = { ...this.entries, [hook]: this.collect(hook) };
    menu.querySelector('[role="menu"]').innerHTML = html`${this.entries[hook].map((item, i) => html`
      <div role="menuitem" data-entry="${i}">${icon(item.icon)}${item.title}${(item.checked || item.note) && html`<small>${item.checked ? icon('check') : item.note}</small>`}</div>`)}`;
  }

  /** Draws the menus and chips again after something they show has changed. */
  refresh() {
    const { panel } = this;
    panel.$('tests-menu').hidden = !this.collect('testsMenu').length;
    panel.$('code-menu').hidden = !this.collect('codeMenu').length;
    this.shownChips = this.collect('chips');
    panel.$('chips').innerHTML = html`${this.shownChips.map((chip, i) => html`<span class="cfse-chip">
      <button type="button" data-chip="${i}" data-does="run" data-tip="${chip.tip}">${icon(chip.icon)}${chip.label}</button>${chip.clear && html`<button type="button" data-chip="${i}" data-does="clear" aria-label="Turn off ${chip.label}" data-tip="Turn off">${icon('close')}</button>`}</span>`)}`;
  }
}
