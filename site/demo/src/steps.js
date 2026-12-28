import { nameOf } from './runner.js';

const BUG = 'int best = 0;';
const LOOK_MS = 120;

/**
 * What to do next to solve the problem, read from the panel as it is, so it does not matter who did what in there:
 * run, fix, again (run the fixed code), submit, done. Or nothing for now: busy, typing (code without a recording that was
 * not run) and lost (it was run, and there is no result to show).
 */
export class Steps {
  constructor(app, isPlaying) {
    Object.assign(this, { app, isPlaying, step: '', panel: null, running: '', ran: null, byMouse: false });
    addEventListener('pointerdown', (e) => { this.byMouse = e.pointerType === 'mouse'; }, true);
    addEventListener('keydown', () => { this.byMouse = false; }, true);
  }

  follow(tell) {
    clearInterval(this.timer);
    this.step = '';
    this.timer = setInterval(() => {
      const step = this.read();
      if (step === this.step) return;
      this.step = step;
      if (step === 'fix') this.showBug();
      tell(step);
    }, LOOK_MS);
  }

  read() {
    const { panel, index } = this.app;
    if (panel !== this.panel) Object.assign(this, { panel, running: '', ran: null });
    if (!panel?.hostReady || index !== 'C' || !panel.isOpen) return 'busy';
    const { tests, submission, editor } = panel;
    const code = editor.getValue();
    if (tests.runId) { this.running ||= code; return 'busy'; }
    if (this.running) { this.ran = this.running; this.running = ''; }
    if (this.isPlaying() || submission.sending || submission.state?.running || panel.root.querySelector('dialog[open]')) return 'busy';

    const name = panel.settings.language === 'cpp' ? nameOf(code) : undefined;
    if (name === 'fixed' && submission.job?.code === code && /^Accepted/.test(submission.state?.title)) return 'done';
    const verdicts = tests.tests.map((t) => tests.results.get(t.id)?.verdict);
    const known = verdicts.length > 0 && verdicts.every(Boolean);
    if (this.ran === code) {
      if (!known || !['buggy', 'fixed'].includes(name)) return 'lost';
      return verdicts.every((v) => v === 'AC') ? 'submit' : 'fix';
    }
    return { buggy: 'run', fixed: 'again' }[name] || 'typing';
  }

  /** Brings the mistake into view and selects it. Who works with the mouse can type over it at once. */
  showBug() {
    const { view } = this.app.panel.editor;
    const at = view.state.doc.toString().indexOf(BUG);
    if (at === -1) return;
    const from = at + BUG.length - 2;
    view.dispatch({ selection: { anchor: from, head: from + 1 }, scrollIntoView: true, userEvent: 'select' });
    if (this.byMouse && document.hasFocus() && matchMedia('(hover: hover)').matches) view.focus();
  }
}
