import { CodeEditor } from '../editor/codeEditor.js';
import { loadValue, saveValue } from '../state/storage.js';
import { html, icon } from '../ui/dom.js';
import { row } from '../ui/settingsDialog.js';

const AUTOSAVE_MS = 400;
const LANGUAGES_HERE = [['cpp', 'C++'], ['python', 'Python']];

/** Checkers to choose from. `example` shows one expected output and another one that is accepted too. */
const CHECKERS = {
  standard: { title: 'Standard', note: 'One right answer' },
  case: {
    title: 'Any letter case', note: 'Yes, YES and yes', chip: 'any letter case',
    text: 'Compares word by word, without telling capital letters from small ones.', example: ['YES\nNO', 'yes\nNo'],
  },
  lines: {
    title: 'Any order of lines', note: 'Lines may be shuffled', chip: 'any order of lines',
    text: 'All expected lines have to be there, each as often as expected, in whatever order. The order inside a line still counts.', example: ['1 2\n3 4', '3 4\n1 2'],
  },
  tokens: {
    title: 'Any order of words', note: 'Numbers may be shuffled', chip: 'any order of words',
    text: 'All expected numbers and words have to be there, each as often as expected, in whatever order and on whatever line.', example: ['1 2 3', '3 1 2'],
  },
  numbers: {
    title: 'Close numbers', note: 'With a tolerance you choose', chip: 'close numbers',
    text: 'Numbers may differ by the tolerance, absolute or relative to the expected number. Everything else has to be the same.', example: ['0.333333', '0.3333334'],
  },
  custom: { title: 'My own checker', note: 'A small program decides', chip: 'my own' },
};
const TOLERANCES = ['1e-3', '1e-4', '1e-5', '1e-6', '1e-7', '1e-8', '1e-9'];
const COMPARE_MODES = {
  tokens: 'Compares word by word. Spaces and line breaks do not matter.',
  lines: 'Compares line by line. Spaces at the end of a line do not matter.',
  float: 'Compares word by word. Numbers may differ a little.',
  exact: 'Every character has to be the same, spaces and line breaks included.',
};

/** What a new checker starts from. */
export const STARTERS = {
  checker: {
    cpp: String.raw`#include "testlib.h"

// Example problem: read s, print two positive numbers whose sum is s.
//   inf  what your program read (the input of the test)
//   ouf  what your program printed
//   ans  the expected output of the test
int main(int argc, char* argv[]) {
    registerTestlibCmd(argc, argv);

    int s = inf.readInt();
    int a = ouf.readInt(1, s);  // wrong answer if it is not between 1 and s
    int b = ouf.readInt(1, s);

    if (a + b != s) quitf(_wa, "%d + %d is not %d", a, b, s);

    // For "find the best answer" also read the expected one from ans:
    //   int best = ans.readInt();

    quitf(_ok, "%d + %d = %d", a, b, s);
}
`,
    python: String.raw`import sys

# Example problem: read s, print two positive numbers whose sum is s.
# Called with three files: what your program read, what it printed, the expected output.
# Exit code 0 means right, 1 wrong, 2 wrong format, 3 the checker cannot tell.
read_text, printed_text, expected_text = (open(name).read() for name in sys.argv[1:4])


def verdict(code, message):
    print(message, file=sys.stderr)
    sys.exit(code)


s = int(read_text)
try:
    a, b = map(int, printed_text.split())
except ValueError:
    verdict(2, "Two numbers were expected")

if a < 1 or b < 1:
    verdict(1, "Both numbers have to be positive")
if a + b != s:
    verdict(1, f"{a} + {b} is not {s}")
verdict(0, "ok")
`,
  },
};

const ANY_CASE = /\bany (?:letter )?case\b|\bcase[- ]insensitive/i;
const SEVERAL = [
  /\b(?:multiple|several|many|more than one) (?:(?:possible|valid|correct|suitable|optimal|such) )*(?:answers?|solutions?|outputs?)\b/i,
  /\b(?:print|output|report|find) any(?: one)?(?: of (?:them|these|those))?\s*(?:[.,;)]|$)/i,
  /\b(?:print|output|report|find) any (?:valid|correct|possible|suitable|optimal|such)\b/i,
  /\bany of them (?:will be|is|are) (?:accepted|acceptable|considered)/i,
  /\b(?:print|output)\b[^.]*\bin any order\b/i,
];

/** Whether a statement takes several answers for right: 'several', only 'case', or null. */
export function acceptsSeveralAnswers(text) {
  return SEVERAL.some((pattern) => pattern.test(text)) ? 'several' : ANY_CASE.test(text) ? 'case' : null;
}

export function isInteractive({ headings, text }) {
  return headings.some((h) => /^\s*(?:interaction|протокол взаимодействия)\s*$/i.test(h))
    || /\binteractive (?:problem|task)\b|интерактивн(?:ая|ой) задач|インタラクティブ/i.test(text);
}

function readStatement({ doc }) {
  const el = doc.querySelector('.problem-statement, #task-statement');
  return { headings: [...(el?.querySelectorAll('.section-title, h3') || [])].map((h) => h.textContent), text: (el?.textContent || '').replace(/\s+/g, ' ') };
}

const sameInAnyCase = (a, b) => {
  const words = (text) => (text || '').toLowerCase().split(/\s+/).filter(Boolean).join(' ');
  return words(a) === words(b);
};

const fresh = () => ({
  checker: 'standard',
  tolerance: '1e-6',
  console: null, // whether the user types the input; null leaves it to the statement
  checkerLanguage: 'cpp',
  checkerCode: {},
});

/** A sheet with a program in it that saves itself. */
class ProgramSheet {
  constructor(feature, { part, title }) {
    this.feature = feature;
    this.part = part;
    const { panel } = feature;
    this.sheet = panel.sheet({ id: `judge-${part}`, title, width: 980, height: 680 });
    this.el = this.sheet.body;
    this.el.addEventListener('click', (e) => {
      const target = e.target.closest('[data-do]');
      if (target) this[target.dataset.do](target);
    });
    this.el.addEventListener('change', (e) => { if (e.target.dataset.field) this.changeField(e.target.dataset.field, e.target); });
    this.sheet.dialog.addEventListener('close', () => this.leave());
  }

  get state() {
    return this.feature.state;
  }

  open() {
    this.render();
    this.sheet.open();
  }

  language() {
    return this.state[`${this.part}Language`];
  }

  code() {
    return this.state[`${this.part}Code`][this.language()] ?? STARTERS[this.part][this.language()];
  }

  languageSelect() {
    return html`<select class="select" data-field="language" aria-label="Language of the ${this.part}">${LANGUAGES_HERE.map(([id, label]) => html`<option value="${id}" ${id === this.language() ? 'selected' : ''}>${label}</option>`)}</select>`;
  }

  editorFooter(extra = '') {
    return html`<footer>${extra}<button type="button" class="btn" data-variant="ghost" data-do="startOver">${icon('reset')}Back to the example</button>
      <span class="cfse-spacer"></span><span class="cfse-note" data-status role="status"></span></footer>`;
  }

  mountEditor() {
    this.editor = new CodeEditor({
      parent: this.el.querySelector('.cfse-field-editor'),
      initialCode: this.code(),
      language: this.language(),
      tabSize: this.feature.panel.settings.tabSize,
      autoSuggest: false,
      onChange: () => this.saveSoon(),
      onSave: () => this.flush(),
    });
    const { broken } = this.feature;
    if (broken?.part === this.part && broken.code === this.code()) this.editor.setDiagnostics(broken.diagnostics);
  }

  dropEditor() {
    this.flush();
    this.editor?.destroy();
    this.editor = null;
  }

  leave() {
    this.dropEditor();
    this.el.replaceChildren();
  }

  saveSoon() {
    this.pending = true;
    this.say('');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), AUTOSAVE_MS);
  }

  /** The text is read before the first await, so the editor may go away. */
  async flush() {
    clearTimeout(this.timer);
    if (!this.pending || !this.editor) return;
    this.pending = false;
    const key = `${this.part}Code`;
    try {
      await this.feature.change({ [key]: { ...this.state[key], [this.language()]: this.editor.getValue() } });
      this.say('Saved');
    } catch (err) {
      this.say(`Not saved yet: ${err.message}`);
    }
  }

  say(text) {
    const status = this.el.querySelector('[data-status]');
    if (status) status.textContent = text;
  }

  startOver() {
    const before = this.editor.getValue();
    const example = STARTERS[this.part][this.language()];
    if (before === example) {
      this.say('This is the example');
      return;
    }
    this.editor.setValue(example, { recordHistory: true });
    this.saveSoon();
    this.feature.panel.toast({ title: 'Back to the example', undo: () => { this.editor?.setValue(before, { recordHistory: true }); this.saveSoon(); } });
  }

  async changeField(field, target) {
    this.flush();
    if (field === 'language') await this.feature.change({ [`${this.part}Language`]: target.value });
    if (field === 'tolerance') await this.feature.change({ tolerance: target.value });
    if (field === 'language') this.render();
  }
}

class CheckerSheet extends ProgramSheet {
  constructor(feature) {
    super(feature, { part: 'checker', title: 'Checker' });
  }

  render() {
    this.dropEditor();
    const chosen = this.state.checker;
    this.el.innerHTML = html`<div class="cfse-split">
      <div class="cfse-side">
        <div class="cfse-side-list">${Object.entries(CHECKERS).map(([id, { title, note }]) => html`
          <button type="button" class="cfse-entry cfse-judge-entry" data-do="choose" data-id="${id}" aria-current="${id === chosen}"><b>${title}</b>${id === chosen && icon('check')}<small>${note}</small></button>`)}</div>
        <p class="cfse-note">For this problem only. It decides whether an output here is right, not on ${this.feature.panel.site.name}.</p>
      </div>
      <div class="cfse-work">${this.work(chosen)}</div>
    </div>`;
    if (chosen === 'custom') this.mountEditor();
  }

  work(chosen) {
    const { title, text, example } = CHECKERS[chosen];
    if (chosen === 'custom') {
      return html`<header><p class="cfse-note cfse-judge-lead">Gets what your program read, what it printed and the expected output, and says whether that is right.</p>${this.languageSelect()}</header>
        <div class="cfse-field-editor"></div>
        ${this.editorFooter()}`;
    }
    if (chosen === 'standard') {
      return html`<div class="cfse-judge-about"><h3>${title}</h3><p>${COMPARE_MODES[this.feature.panel.settings.compareMode] || COMPARE_MODES.tokens}</p>
        <p class="cfse-note">When a problem takes any of several answers, choose another checker on the left. How the standard one compares is under Settings, for all problems.</p></div>`;
    }
    return html`<div class="cfse-judge-about"><h3>${title}</h3><p>${text}</p>
      ${chosen === 'numbers' && html`<div class="cfse-rows">${row('Tolerance', 'The statement usually names it.', html`<select class="select" id="cfse-judge-tolerance" data-field="tolerance">${TOLERANCES.map((t) => html`<option ${t === this.state.tolerance ? 'selected' : ''}>${t}</option>`)}</select>`, 'cfse-judge-tolerance')}</div>`}
      <div class="cfse-judge-example"><div class="cfse-io"><header><span>Expected</span></header><pre class="cfse-well">${example[0]}</pre></div><div class="cfse-io"><header><span>Right as well</span></header><pre class="cfse-well">${example[1]}</pre></div></div></div>`;
  }

  async choose(target) {
    this.flush();
    await this.feature.change({ checker: target.dataset.id });
    this.render();
    this.el.querySelector('[aria-current="true"]')?.focus();
  }
}

/** Checkers for problems with several right answers, and the console in place of the tests for interactive problems. */
export function judge(panel) {
  const key = `judge:${panel.problem.key}`;
  let ready = Promise.resolve();
  let sheet = null;
  let interactive = false; // by its statement
  let offeredChecker = false;

  const feature = {
    id: 'judge',
    panel,
    state: fresh(),
    broken: null, // what the last run said about a checker that does not compile

    css: `
      .cfse-entry.cfse-judge-entry svg { color: var(--primary-text); fill: none; }
      .cfse-judge-lead { flex: 1; }
      .cfse-judge-about { display: grid; gap: 10px; padding: 6px 4px; }
      .cfse-judge-about :is(h3, p) { margin: 0; }
      .cfse-judge-about h3 { font-size: 13.5px; font-weight: 650; }
      .cfse-judge-about .cfse-rows { padding: 0; }
      .cfse-judge-example { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; max-width: 460px; }
      .cfse-judge-example pre { margin: 0; }
    `,

    async change(patch) {
      Object.assign(feature.state, patch);
      panel.tests.setConsole(feature.usesConsole());
      panel.features.refresh();
      await saveValue(key, feature.state);
    },

    start() {
      ready = loadValue(key).then((saved) => {
        for (const name of Object.keys(feature.state)) if (saved?.[name] !== undefined) feature.state[name] = saved[name];
        interactive = isInteractive(readStatement(panel));
        panel.tests.setConsole(feature.usesConsole());
        panel.features.refresh();
      });
    },

    openChecker() {
      sheet ||= new CheckerSheet(feature);
      sheet.open();
    },

    /** Interactive problems have no tests: the program just runs, and the user types what it reads. */
    usesConsole() {
      return feature.state.console ?? interactive;
    },

    toggleConsole() {
      return feature.change({ console: !feature.usesConsole() });
    },

    testsMenu() {
      const on = feature.usesConsole();
      return [
        ...(on ? [] : [{ title: 'Checker', icon: 'gavel', note: CHECKERS[feature.state.checker].title, run: feature.openChecker }]),
        { title: 'Type the input myself', icon: 'terminal', checked: on, run: feature.toggleConsole },
      ];
    },

    commands() {
      return [
        { title: 'Choose a checker', icon: 'gavel', words: 'several answers any order testlib compare', run: feature.openChecker },
        { title: feature.usesConsole() ? 'Use tests for this problem' : 'Type the input myself', icon: 'terminal', words: 'interactive console terminal stdin custom input', run: feature.toggleConsole },
      ];
    },

    chips() {
      const { checker, tolerance } = feature.state;
      if (checker === 'standard' || feature.usesConsole()) return [];
      const label = checker === 'numbers' ? `numbers within ${tolerance}` : CHECKERS[checker].chip;
      return [{ label: `Checker: ${label}`, icon: 'gavel', tip: 'Decides which outputs are right. Click to change it.', run: feature.openChecker, clear: () => feature.change({ checker: 'standard' }) }];
    },

    /** `request.checker` for whoever judges outputs, or null for the standard comparison. */
    checkerFor() {
      const { checker, tolerance, checkerLanguage, checkerCode } = feature.state;
      if (checker === 'standard') return null;
      if (checker === 'custom') return { kind: 'custom', language: checkerLanguage, code: checkerCode[checkerLanguage] ?? STARTERS.checker[checkerLanguage] };
      return { kind: 'builtin', name: checker, ...(checker === 'numbers' ? { tolerance: Number(tolerance) } : {}) };
    },

    async runRequest(payload) {
      await ready;
      return { ...payload, checker: feature.checkerFor() };
    },

    onRunStart() {
      feature.broken = null;
    },

    onNativeEvent(ev) {
      if (ev?.runId && ev.runId !== panel.tests.lastRunId) return; // of another problem on this page
      if (ev?.type === 'compile_error' && ev.part) {
        feature.broken = { part: ev.part, code: feature.checkerFor()?.code, diagnostics: ev.diagnostics || [] };
        panel.toast({ title: 'The checker does not compile', category: 'warning', action: { label: 'Open the checker', run: feature.openChecker } });
      }
      if (ev?.type === 'run_complete' && ev.overallVerdict === 'WARN') panel.tests.say('The checker failed', 'WARN');
    },

    onRunDone({ completed, passed, tests, results }) {
      if (!completed || passed || offeredChecker || feature.state.checker !== 'standard') return;
      const wrong = tests.map((t) => ({ expected: t.expected, ...results.get(t.id) })).filter((r) => r.verdict === 'WA');
      if (!wrong.length) return;
      const accepts = acceptsSeveralAnswers(readStatement(panel).text);
      // Most problems with a yes or no take any letter case, so that is only worth a word when it is the difference.
      const onlyCase = ANY_CASE.test(readStatement(panel).text) && wrong.every((r) => sameInAnyCase(r.expected, r.actual));
      if (!onlyCase && accepts !== 'several') return;
      offeredChecker = panel.offer(onlyCase
        ? { title: 'Only the letter case differs', description: 'This problem accepts any.', action: { label: 'Accept any case', run: () => feature.change({ checker: 'case' }) } }
        : { title: 'Several answers may be right here', description: 'The statement accepts more than the expected output. A checker can tell.', action: { label: 'Choose a checker', run: feature.openChecker } });
    },
  };
  return feature;
}
