import { copyFrom, html, icon, iconButton } from './dom.js';

/** Silence after an input before the status line says what may be the matter. */
const SILENCE_MS = 2500;
const FLUSH_HINTS = {
  cpp: 'endl or cout.flush()',
  c: 'fflush(stdout)',
  python: 'print(..., flush=True)',
  java: 'System.out.flush()',
};

/**
 * Where an interactive problem is run: the program starts without any input, prints while it runs, and the user types
 * what it reads. Nothing is judged. `TestsPane` starts and ends the run, this shows it and sends the input.
 */
export class ConsolePane {
  constructor(tests, el) {
    this.tests = tests;
    this.panel = tests.panel;
    this.el = el;
    this.on = false;
    this.live = false; // the program runs and can be typed to
    this.sending = Promise.resolve();
    el.innerHTML = html`
      <div class="cfse-io">
        <header><span>Input and output</span><button type="button" class="btn" data-variant="ghost" data-size="xs" data-console="end" data-tip="No more input, for programs that read until the end" data-key="⌃D" disabled>End input</button>${iconButton('copy', 'Copy', 'data-console="copy"')}</header>
        <pre class="cfse-well cfse-console-screen" role="log" tabindex="0" aria-label="Input and output" data-empty="Run your code, then type what it should read. What it prints shows up here."></pre>
      </div>
      <form>
        <textarea class="cfse-well" rows="1" spellcheck="false" autocomplete="off" aria-label="Input for your program" readonly></textarea>
        <button type="submit" class="btn" data-variant="secondary" data-size="icon" aria-label="Send" data-tip="Send this to your program" data-key="↵" disabled>${icon('send')}</button>
      </form>`;
    this.screen = el.querySelector('.cfse-console-screen');
    this.input = el.querySelector('textarea');
    this.buttons = el.querySelectorAll('[type="submit"], [data-console="end"]');
    el.querySelector('form').addEventListener('submit', (e) => {
      e.preventDefault();
      this.send();
    });
    el.querySelector('[data-console="copy"]').addEventListener('click', (e) => copyFrom(e.currentTarget, this.screen.textContent));
    el.querySelector('[data-console="end"]').addEventListener('click', () => this.endInput());
    this.input.addEventListener('keydown', (e) => {
      if (e.isComposing || e.metaKey || e.altKey) return;
      if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey) {
        e.preventDefault();
        this.send();
      } else if (e.ctrlKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        this.endInput();
      }
    });
    // Nobody is left to type, so the program would wait forever.
    window.addEventListener('pagehide', () => { if (this.on && tests.runId) tests.cancel(); });
    this.setLive(false);
  }

  setOn(on) {
    this.on = on;
    this.el.hidden = !on;
    this.clear();
  }

  clear() {
    this.screen.replaceChildren();
    this.input.value = '';
  }

  setLive(on) {
    this.live = on;
    // Read-only instead of disabled: the field keeps the focus, so nothing typed late ends up elsewhere.
    this.input.readOnly = !on;
    this.input.placeholder = on ? 'Type input, Enter sends it' : 'Run your code first';
    for (const button of this.buttons) button.disabled = !on;
  }

  start() {
    this.setLive(true);
    if (!this.panel.root.querySelector('dialog[open]')) this.input.focus({ preventScroll: true });
  }

  stop() {
    clearTimeout(this.silence);
    this.setLive(false);
  }

  /** `from` is 'out', 'err' or 'in', what the user typed. */
  print(parts) {
    const { screen } = this;
    const atEnd = screen.scrollHeight - screen.scrollTop - screen.clientHeight < 30;
    for (const { from, text } of parts) {
      let last = screen.lastElementChild;
      if (last?.dataset.from !== from) {
        last = document.createElement('span');
        last.dataset.from = from;
        screen.append(last);
      }
      last.append(text);
    }
    if (atEnd) screen.scrollTop = screen.scrollHeight;
    if (this.live && parts.some((p) => p.from !== 'in')) {
      clearTimeout(this.silence);
      this.tests.say('Running. Type its input below.');
    }
  }

  send() {
    if (!this.live) return;
    const text = `${this.input.value.replace(/\n$/, '')}\n`;
    this.input.value = '';
    this.print([{ from: 'in', text }]);
    this.screen.scrollTop = this.screen.scrollHeight;
    this.input.focus({ preventScroll: true });
    this.deliver({ text });
    clearTimeout(this.silence);
    this.silence = setTimeout(() => {
      const flush = FLUSH_HINTS[this.panel.settings.language];
      this.tests.say(`No output yet. It may want more input, or its output is not flushed: use ${flush}.`);
    }, SILENCE_MS);
  }

  endInput() {
    if (!this.live) return;
    if (this.input.value) this.send();
    this.deliver({ end: true });
    this.setLive(false);
    clearTimeout(this.silence);
    this.input.placeholder = 'The input has ended';
    this.tests.say('Running…');
  }

  /** One after the other, so that quick inputs arrive in the order they were typed. */
  deliver(message) {
    const { runId } = this.tests;
    this.sending = this.sending.then(async () => {
      const res = await this.panel.daemon('/run/input', { runId, ...message }, { builtin: this.tests.current?.builtin });
      // A program that ended just before is said so by the status line.
      if (!res?.ok && this.tests.runId === runId && this.live) this.panel.toast({ title: 'The input was not sent', description: res?.error, category: 'warning' });
    });
  }
}
