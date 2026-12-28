import { recordedTests, codeOf, nameOf } from './runner.js';
import { scrollWithin } from './frame.js';
import { isCalm, press, until, wait } from './stage.js';

/**
 * What the demo can play. Every scene brings the panel to where it begins, then uses the same controls a visitor would.
 * `say(text)` tells the page around the demo what is happening. A scene resolves to the last thing to say.
 */

const BUG = 'int best = 0;';
const FIX = 'a[0]';
/** What the recordings were made with. */
const RUN_SETTINGS = { language: 'cpp', debugMode: false, cppStd: 'c++23', cppCompiler: '', compileFlags: '', defineLocal: true, compareMode: 'tokens', stressRuns: 500, stressSeconds: 60, liveDiagnostics: true };

export class Scenes {
  constructor(app, stage, view) {
    Object.assign(this, { app, stage, view });
  }

  get panel() { return this.app.panel; }
  $(id) { return this.panel.$(id); }
  find(selector) { return this.panel.root.querySelector(selector); }
  button(id) { return this.$(id).querySelector(':scope > button'); }

  // ---- Getting to the start of a scene ----

  /** Nothing open, nothing running, and the right problem on the page. */
  async clear(signal, { index = 'C', show = 'panel', keep = '' } = {}) {
    const { app } = this;
    app.runner.hurry = false;
    if (app.index !== index) await app.show(index);
    const { panel } = this;
    this.view.show(show);
    for (const dialog of panel.root.querySelectorAll('dialog[open]')) dialog.close();
    if (keep !== 'appearance') panel.closeMenus();
    panel.toaster.replaceChildren();
    if (panel.root.activeElement && !document.hasFocus()) panel.root.activeElement.blur();
    delete panel.app.dataset.typing;
    panel.previewTheme(null);
    if (!panel.isOpen) panel.toggleOpen(true);
    if (panel.minimized) panel.setMinimized(false);
    if (panel.focusMode && keep !== 'focus') panel.setFocusMode(false);
    if (app.runner.cancel()) await until(() => !panel.busy.size, signal, 'the run to stop');
    const changed = Object.entries(RUN_SETTINGS).filter(([key, value]) => panel.settings[key] !== value);
    if (panel.settings.language !== 'cpp') await panel.switchLanguage('cpp');
    if (changed.length) panel.update(Object.fromEntries(changed));
    if (index === 'C' && !(panel.tests.tests.length && panel.tests.tests.every((t) => recordedTests.some((r) => r.input === t.input && r.expected === t.expected)))) panel.tests.resetToSamples();
  }

  /** Puts one of the recorded programs into the editor. ⌘Z brings back what was there. */
  load(name) {
    const { panel } = this;
    if (nameOf(panel.editor.getValue()) === name) return;
    panel.editor.setValue(codeOf(name), { cursorOffset: 0, recordHistory: true });
    panel.saveDraftNow();
  }

  name() { return nameOf(this.panel.editor.getValue()); }

  async runTests(signal) {
    const { panel } = this;
    await this.stage.click(this.$('run'), signal);
    this.stage.hide();
    await until(() => !panel.tests.runId, signal, 'the tests');
    await wait(250, signal);
  }

  verdicts() { return [...this.panel.tests.results.values()].map((r) => r.verdict); }
  allPass() { return this.verdicts().length === this.panel.tests.tests.length && this.verdicts().every((v) => v === 'AC'); }

  /** Runs without anybody watching, for scenes that begin after a run. */
  async runQuietly(signal) {
    this.app.runner.hurry = true;
    this.panel.tests.run();
    await until(() => !this.panel.tests.runId, signal, 'the tests');
    this.app.runner.hurry = false;
  }

  /** The entry of a "more" menu, by its title. */
  async menu(id, title, signal) {
    await this.stage.click(this.button(id), signal);
    const entry = await until(() => [...this.$(id).querySelectorAll('[role="menuitem"]')].find((el) => el.textContent.trim().startsWith(title)), signal, `"${title}" in the menu`);
    await this.stage.click(entry, signal);
  }

  async command(text, signal, { enter = true } = {}) {
    const { stage } = this;
    const input = () => this.$('palette').querySelector('input');
    if (!this.$('palette').open) {
      const button = this.find('.cfse-search');
      if (button.getClientRects().length) await stage.click(button, signal);
      else this.panel.palette.open();
      await until(input, signal, 'the palette');
      await wait(250, signal);
    }
    input().value = '';
    await stage.type(input(), text, signal, { ms: 80 });
    await wait(350, signal);
    if (enter) press(input(), 'Enter');
    await wait(200, signal);
  }

  /** The practice popover. A header without room for its button has the commands instead: resolves to false. */
  async practice(signal) {
    const button = this.button('practice-menu');
    if (!button.getClientRects().length) return false;
    if (button.getAttribute('aria-expanded') !== 'true') await this.stage.click(button, signal);
    await wait(250, signal);
    return true;
  }

  async appearance(signal) {
    const button = this.find('.cfse-appearance > button');
    if (button.getAttribute('aria-expanded') !== 'true') await this.stage.click(button, signal);
    return this.$('appearance');
  }

  // ---- Solving ----

  async run({ code }, signal, say) {
    await this.clear(signal);
    if (code || !['buggy', 'fixed'].includes(this.name())) this.load(code === 'fixed' ? 'fixed' : 'buggy');
    say('Running the samples');
    await this.runTests(signal);
    if (this.allPass()) return 'Every test passes';
    const failed = this.panel.tests.tests.find((t) => this.panel.tests.results.get(t.id)?.verdict !== 'AC');
    const item = this.find(`.cfse-test[data-id="${CSS.escape(failed.id)}"]`);
    scrollWithin(item, { block: 'nearest', behavior: 'smooth' });
    return `${failed.name || 'A test'} fails. ${this.panel.tests.results.get(failed.id).reason}`;
  }

  async fix({ run = true }, signal, say) {
    await this.clear(signal);
    const { panel, stage } = this;
    if (this.name() !== 'fixed') {
      this.load('buggy');
      say('Fixing the start value of the answer');
      const { view } = panel.editor;
      const from = view.state.doc.toString().indexOf(BUG) + BUG.length - 2;
      const put = (change, head, userEvent) => view.dispatch({ changes: change, selection: { anchor: head }, scrollIntoView: true, userEvent });
      put(undefined, from + 1, 'select');
      await wait(80, signal);
      const at = view.coordsAtPos(from + 1);
      if (at) await stage.moveTo([at.left, at.top + 9], signal);
      panel.app.dataset.typing = '';
      try {
        await wait(isCalm() ? 0 : 350, signal);
        put({ from, to: from + 1 }, from, 'delete.backward');
        await wait(isCalm() ? 0 : 260, signal);
        if (isCalm()) put({ from, insert: FIX }, from + FIX.length, 'input.type');
        else for (let i = 0; i < FIX.length; i += 1) {
          put({ from: from + i, insert: FIX[i] }, from + i + 1, 'input.type');
          await wait(95, signal);
        }
        await wait(isCalm() ? 0 : 450, signal);
        if (view.dom.querySelector('.cm-tooltip-autocomplete')) press(view.contentDOM, 'Escape');
      } finally {
        delete panel.app.dataset.typing;
      }
      if (this.name() !== 'fixed') this.load('fixed');
      await panel.saveDraftNow();
    }
    if (!run) {
      stage.hide();
      return 'It now starts at the first number';
    }
    say('Running the samples again');
    await this.runTests(signal);
    return 'Every test passes';
  }

  async submit(_args, signal, say) {
    await this.clear(signal);
    const { panel, stage } = this;
    this.load('fixed');
    if (!this.allPass() || panel.tests.stale) await this.runQuietly(signal);
    const before = panel.submission.job;
    await stage.click(this.$('submit'), signal);
    // It asks when exactly this code was sent before.
    await until(() => this.$('guard')?.open || panel.submission.job !== before, signal, 'the submission');
    if (this.$('guard')?.open) {
      say('It asks first, because this code was already sent');
      await wait(1100, signal);
      await stage.click(this.$('guard').querySelector('[data-choice="submit"]'), signal);
    }
    say('Waiting for the verdict');
    stage.hide();
    scrollWithin(this.$('submission'), { block: 'nearest', behavior: 'smooth' });
    await until(() => panel.submission.state && !panel.submission.state.running && panel.submission.job !== before, signal, 'the verdict', 30000);
    return panel.submission.state.title;
  }

  /** From the first run to the verdict. `from` skips what comes before `fix` or `submit`. */
  async solve({ from = 'run' }, signal, say) {
    this.app.runner.hurry = false;
    if (from === 'fix') {
      await this.clear(signal);
      this.load('buggy');
      await this.runQuietly(signal);
    } else if (from !== 'submit') {
      say(await this.run({ code: 'buggy' }, signal, say));
      await wait(2200, signal);
    }
    if (from !== 'submit') {
      say(await this.fix({}, signal, say));
      await wait(1200, signal);
    }
    return this.submit({}, signal, say);
  }

  // ---- Finding mistakes ----

  async stress(_args, signal, say) {
    await this.clear(signal);
    this.load('buggy');
    await this.menu('tests-menu', 'Stress test', signal);
    const sheet = await until(() => this.$('stress')?.open && this.$('stress'), signal, 'the stress test');
    await wait(500, signal);
    say('Comparing with a brute force on random inputs');
    await this.stage.click(sheet.querySelector('[data-do="toggle"]'), signal);
    this.stage.hide();
    const result = sheet.querySelector('.cfse-stress-result');
    await until(() => !result.hidden, signal, 'a failing input', 30000);
    scrollWithin(result, { block: 'nearest', behavior: 'smooth' });
    say('Found a failing input. Looking for a shorter one');
    await until(() => !sheet.querySelector('[data-do="addTest"]')?.disabled && sheet.querySelector('[data-do="addTest"]'), signal, 'a shorter input', 30000);
    return 'The shortest failing input: a single number below zero';
  }

  async debug(_args, signal, say) {
    await this.clear(signal);
    this.load('crash');
    say('Running a version that crashes');
    await this.runTests(signal);
    say('Runtime error, and the system only names a signal');
    const again = await until(() => [...this.panel.root.querySelectorAll('[data-toast-action]')].find((b) => b.textContent.includes('debug mode')), signal, 'the offer of debug mode');
    await wait(1400, signal);
    await this.stage.click(again, signal);
    await until(() => !this.panel.tests.runId, signal, 'the run in debug mode');
    await wait(250, signal);
    this.stage.hide();
    return [...this.panel.tests.results.values()].find((r) => /outside/.test(r.reason))?.reason || 'Debug mode names the mistake and the line';
  }

  async console(_args, signal, say) {
    await this.clear(signal, { index: 'E' });
    this.load('guess');
    const { panel, stage } = this;
    say('Running an interactive problem');
    await stage.click(this.$('run'), signal);
    const input = this.$('console').querySelector('textarea');
    // The number is 81.
    for (const [question, answer] of [['? 50', 'higher'], ['? 75', 'higher'], ['? 88', 'lower'], ['? 81', 'yes']]) {
      await until(() => panel.tests.console.live && panel.tests.console.screen.textContent.includes(question), signal, question);
      say(`The program asks ${question}`);
      await wait(700, signal);
      await stage.type(input, answer, signal, { ms: 85 });
      await wait(200, signal);
      press(input, 'Enter');
    }
    await until(() => !panel.tests.runId, signal, 'the end of the program');
    stage.hide();
    return 'The program found the number, 81';
  }

  // ---- Practice and code ----

  async history(_args, signal, say) {
    await this.clear(signal);
    if (!this.name()) this.load('buggy');
    await this.menu('code-menu', 'History', signal);
    const sheet = await until(() => this.$('history')?.open && this.$('history'), signal, 'the history');
    say('Every submission is kept with its code and verdict');
    await wait(900, signal);
    const oldest = [...sheet.querySelectorAll('[data-version]')].at(-1);
    await this.stage.click(oldest, signal);
    await wait(800, signal);
    await this.stage.click(sheet.querySelector('#cfse-history-changes'), signal);
    this.stage.hide();
    return 'What changed since that submission';
  }

  async insight(_args, signal, say) {
    await this.clear(signal);
    const { stage } = this;
    if (!(await this.practice(signal))) {
      say('The rating, only when asked');
      await this.command('show rating', signal);
      await wait(1500, signal);
      await this.command('show a tag', signal);
      await wait(300, signal);
      stage.hide();
      return 'One tag at a time';
    }
    const control = (name) => this.find(`[data-insight="${name}"]:not(:disabled)`);
    if (control('hide')) await stage.click(control('hide'), signal);
    say('The rating, only when asked');
    await stage.click(await until(() => control('rating'), signal, 'the rating'), signal);
    await wait(900, signal);
    say('One tag at a time');
    await stage.click(await until(() => control('tag'), signal, 'a tag'), signal);
    await wait(1100, signal);
    await stage.click(await until(() => control('tag'), signal, 'another tag'), signal);
    stage.hide();
    return 'The rating and two of three tags are shown';
  }

  async editorial(_args, signal, say) {
    await this.clear(signal);
    const { stage } = this;
    if (await this.practice(signal)) await stage.click(await until(() => this.find('[data-editorial="hints"]'), signal, 'the editorial'), signal);
    else await this.command('editorial', signal);
    const sheet = await until(() => this.$('editorial')?.open && this.$('editorial'), signal, 'the editorial');
    const control = (name) => sheet.querySelector(`[data-editorial="${name}"]`);
    await until(() => control('next') || control('again'), signal, 'the first paragraph');
    if (control('again')) await stage.click(control('again'), signal);
    say('One paragraph of the editorial at a time');
    await wait(1300, signal);
    await stage.click(control('next'), signal);
    await wait(1700, signal);
    await stage.click(control('next'), signal);
    stage.hide();
    return 'Stop at the paragraph that helps';
  }

  async notes(_args, signal, say) {
    await this.clear(signal);
    const { stage } = this;
    if (!(await this.practice(signal))) await this.command('note about this problem', signal);
    const field = await until(() => { const el = this.find('section[data-feature="notes"] textarea'); return el?.getClientRects().length && el; }, signal, 'the notes');
    scrollWithin(field.closest('section'), { block: 'nearest' });
    say('A note for the next time');
    await stage.moveTo(field, signal);
    const note = 'All numbers can be below zero. Start with the first number, not with 0.';
    if (field.value !== note) {
      field.value = '';
      await stage.type(field, note, signal, { ms: 26 });
    }
    await wait(600, signal); // saving the note draws the reasons again
    const reason = () => [...this.panel.root.querySelectorAll('[data-reason]')].find((b) => /missed a case/i.test(b.textContent));
    if (reason().getAttribute('aria-pressed') !== 'true') await stage.click(reason(), signal);
    await wait(400, signal);
    const later = this.find('section[data-feature="revisit"] [data-days="3"]');
    if (later) await stage.click(later, signal);
    stage.hide();
    return 'It comes back in three days';
  }

  async library(_args, signal, say) {
    await this.clear(signal);
    await this.stage.click(this.find('.cfse-code [data-action="library"]'), signal);
    say('Templates');
    await wait(1100, signal);
    await this.stage.click(this.$('shelf-snippets'), signal);
    say('Snippets, taken over from VS Code');
    await wait(1500, signal);
    await this.stage.click(this.$('shelf-headers'), signal);
    this.stage.hide();
    return 'Your own headers';
  }

  // ---- Looks ----

  async palette(_args, signal, say) {
    await this.clear(signal);
    say('Every action is one search away');
    await this.command('nord', signal, { enter: false });
    say('Themes are previewed on the whole page');
    await wait(1700, signal);
    await this.command('tests', signal, { enter: false });
    this.stage.hide();
    return 'Actions, themes and snippets in one list';
  }

  /** `id` is a theme, `mode` one of the four looks. Either can be left out. */
  look({ id, mode }) {
    const { looks, themes } = this.app.extension;
    const { settings } = this.panel;
    const theme = themes.find((t) => t.id === id);
    let look = looks.find((l) => l.id === mode);
    const type = theme?.type || look?.theme;
    if (!type) throw new Error('There is no such theme');
    if (look?.theme !== type) look = looks.find((l) => l.theme === type && l.restylePage === (look || settings).restylePage);
    return { look, theme };
  }

  async theme(args, signal) {
    const { look, theme } = this.look(args);
    const { panel, stage } = this;
    await this.clear(signal, { keep: 'appearance' });
    const el = await this.appearance(signal);
    if (el.querySelector('[data-look][aria-pressed="true"]')?.dataset.look !== look.id) await stage.click(el.querySelector(`[data-look="${look.id}"]`), signal, { restMs: 620 });
    if (theme && el.querySelector('[data-theme-id][aria-pressed="true"]')?.dataset.themeId !== theme.id) await stage.click(el.querySelector(`[data-theme-id="${theme.id}"]`), signal);
    stage.hide();
    panel.previewTheme(null);
    return [look.label, theme?.name].filter(Boolean).join(', ');
  }

  /** The same at once, without the pointer. For a page around the demo that has buttons of its own. */
  setLook(args) {
    const { look, theme } = this.look(args);
    this.panel.previewTheme(null);
    this.panel.update({ theme: look.theme, restylePage: look.restylePage, ...(theme && { [`${theme.type}Theme`]: theme.id }) });
  }

  async focus({ on = true }, signal) {
    await this.clear(signal, { keep: 'focus' });
    const { panel, stage } = this;
    if (panel.focusMode !== on) {
      const el = await this.appearance(signal);
      const box = el.querySelector('input[name="focus"]');
      await stage.moveTo(box, signal);
      box.click();
      await wait(500, signal);
      panel.closeMenus();
      await wait(250, signal);
    }
    stage.hide();
    this.view.show('page');
    return on ? 'Only the problem is left on the page' : 'The whole page is back';
  }

  async hints(_args, signal, say) {
    await this.clear(signal, { show: 'page' });
    say('Pointing at a variable');
    for (const [text, nth] of [['n', 0], ['n', 1]]) {
      const el = [...document.querySelectorAll('.problem-statement .tex-span')].filter((f) => f.textContent.trim() === text)[nth];
      const [clientX, clientY] = await this.stage.moveTo(el, signal, { ms: 700 });
      const { left, width } = el.getBoundingClientRect();
      const target = document.elementFromPoint(left + width / 2, clientY) || el;
      for (const type of ['pointerover', 'pointermove']) target.dispatchEvent(new PointerEvent(type, { bubbles: true, composed: true, pointerType: 'mouse', clientX: Math.min(clientX, left + width / 2), clientY }));
      await wait(1500, signal);
    }
    return 'Its limits, and every place it is used';
  }

  async reset() {
    await this.app.reset({ keepLook: true });
    this.view.show('panel');
    return 'Everything is as it was at the start';
  }
}

export const SCENES = ['run', 'fix', 'submit', 'solve', 'stress', 'debug', 'console', 'history', 'insight', 'editorial', 'notes', 'library', 'palette', 'theme', 'focus', 'hints', 'reset'];
