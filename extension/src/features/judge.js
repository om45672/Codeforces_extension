import { CodeEditor } from '../editor/codeEditor.js';
import { loadValue, saveValue } from '../state/storage.js';
import { html, icon } from '../ui/dom.js';
import { row } from '../ui/settingsDialog.js';

const AUTOSAVE_MS = 400;
const OFFER_DELAY_MS = 900;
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

/** What a new checker or interactor starts from. */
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
  interactor: {
    cpp: String.raw`#include "testlib.h"
#include <iostream>
using namespace std;

// Example problem: guess a number from 1 to 100 with at most 7 questions.
//   Your program prints "? x". It gets "<", ">" or "=": how the hidden number compares to x.
//   At the end it prints "! x".
//
//   inf   the input of the test, here only the hidden number. Your program never sees it.
//   ouf   what your program prints
//   cout  what your program reads. End every message with endl, which also sends it.
int main(int argc, char* argv[]) {
    registerInteraction(argc, argv);

    int hidden = inf.readInt(1, 100);

    for (int questions = 0; ; questions++) {
        string kind = ouf.readToken("[?!]");
        int x = ouf.readInt(1, 100);

        if (kind == "!") {
            if (x == hidden) quitf(_ok, "found %d with %d questions", hidden, questions);
            quitf(_wa, "the hidden number is %d, not %d", hidden, x);
        }

        if (questions == 7) quitf(_wa, "more than 7 questions");
        cout << (hidden < x ? "<" : hidden > x ? ">" : "=") << endl;
    }
}
`,
    python: String.raw`import sys

# Example problem: guess a number from 1 to 100 with at most 7 questions.
#   Your program prints "? x". It gets "<", ">" or "=": how the hidden number compares to x.
#   At the end it prints "! x".
#
# The first file is the input of the test, here only the hidden number. Your program never sees it.
# input() reads what your program prints, print(..., flush=True) sends an answer.
hidden = int(open(sys.argv[1]).read())


def verdict(code, message):  # 0 right, 1 wrong, 2 wrong format, 3 the interactor cannot tell
    print(message, file=sys.stderr)
    sys.exit(code)


questions = 0
while True:
    try:
        kind, x = input().split()
        x = int(x)
    except EOFError:
        verdict(2, "Unexpected end of file: a question or an answer was expected")
    except ValueError:
        verdict(2, 'Expected "? x" or "! x"')

    if kind == "!":
        if x == hidden:
            verdict(0, f"Found {hidden} with {questions} questions")
        verdict(1, f"The hidden number is {hidden}, not {x}")

    if questions == 7:
        verdict(1, "More than 7 questions")
    questions += 1
    print("<" if hidden < x else ">" if hidden > x else "=", flush=True)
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
  return headings.some((h) => /^\s*interaction\s*$/i.test(h)) || /\binteractive (?:problem|task)\b/i.test(text);
}

function readStatement() {
  const el = document.querySelector('.problem-statement, #task-statement');
  return { headings: [...(el?.querySelectorAll('.section-title, h3') || [])].map((h) => h.textContent), text: (el?.textContent || '').replace(/\s+/g, ' ') };
}

const sameInAnyCase = (a, b) => {
  const words = (text) => (text || '').toLowerCase().split(/\s+/).filter(Boolean).join(' ');
  return words(a) === words(b);
};

const fresh = () => ({
  checker: 'standard',
  tolerance: '1e-6',
  interactive: null, // null until the user has decided
  checkerLanguage: 'cpp',
  checkerCode: {},
  interactorLanguage: 'cpp',
  interactorCode: {},
});

const talk = (messages) => html`<div class="cfse-io"><header><span>Conversation</span></header>
  <ol class="cfse-well cfse-judge-talk" tabindex="0" aria-label="Conversation">${messages.map(({ from, text }) => (from === 'cut'
    ? html`<li class="cut">${text}</li>`
    : html`<li data-from="${from}"><b>${from === 'solution' ? 'You' : 'Judge'}</b><pre>${text.replace(/\n$/, '')}</pre></li>`))}
    ${messages.length === 0 && html`<li class="cut">Nothing was sent</li>`}</ol></div>`;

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
    this.edited?.();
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
    if (field === 'interactive') await this.feature.change({ interactive: target.checked });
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

class InteractorSheet extends ProgramSheet {
  constructor(feature) {
    super(feature, { part: 'interactor', title: 'Interactive problem' });
  }

  render() {
    this.dropEditor();
    this.el.innerHTML = html`<div class="cfse-work cfse-judge-interactor">
      <div class="cfse-rows">${row('Let my program talk to a judge', 'The judge is a small program of yours, called an interactor. It reads what your program prints, and answers.', html`<input type="checkbox" role="switch" class="input" data-size="sm" id="cfse-judge-interactive" data-field="interactive" ${this.state.interactive ? 'checked' : ''} />`, 'cfse-judge-interactive')}</div>
      <div class="alert cfse-judge-alert">${icon('info')}<h2>The input of a test belongs to the judge</h2><section>Put in what the interactor has to know, such as the hidden number. Your program never sees it. The samples of the statement show a conversation, so they do not work as they are.</section></div>
      <header><p class="cfse-note cfse-judge-lead">The example plays “guess the number”. Change it to fit the problem.</p>${this.languageSelect()}</header>
      <div class="cfse-field-editor"></div>
      ${this.editorFooter(html`<button type="button" class="btn" data-variant="outline" data-do="addTest">${icon('plus')}Add a test for it</button>`)}
    </div>`;
    this.mountEditor();
  }

  /** Whoever writes an interactor wants to use it, unless they have already said no. */
  edited() {
    if (this.state.interactive !== null) return;
    this.feature.change({ interactive: true });
    this.el.querySelector('[data-field="interactive"]').checked = true;
  }

  addTest() {
    this.sheet.close();
    this.feature.change({ interactive: true });
    this.feature.panel.tests.add();
  }
}

/** Checkers for problems with several right answers, and interactors for interactive problems. */
export function judge(panel) {
  const key = `judge:${panel.problem.key}`;
  let ready = Promise.resolve();
  let sheets = {};
  let offeredChecker = false;

  const feature = {
    id: 'judge',
    panel,
    state: fresh(),
    broken: null, // what the last run said about a checker or an interactor that does not compile

    css: `
      .cfse-entry.cfse-judge-entry svg { color: var(--primary-text); fill: none; }
      .cfse-judge-lead { flex: 1; }
      .cfse-judge-about { display: grid; gap: 10px; padding: 6px 4px; }
      .cfse-judge-about :is(h3, p) { margin: 0; }
      .cfse-judge-about h3 { font-size: 13.5px; font-weight: 650; }
      .cfse-judge-about .cfse-rows { padding: 0; }
      .cfse-judge-example { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; max-width: 460px; }
      .cfse-judge-example pre { margin: 0; }
      .cfse-judge-interactor { flex: 1; }
      .cfse-judge-interactor > .cfse-rows { flex: none; padding: 0 4px; }
      .cfse-judge-alert { flex: none; font-size: 12px; }
      .cfse-judge-alert h2 { font-size: 12.5px; }
      .cfse-judge-interactor .cfse-field-editor { min-height: 150px; }
      .cfse-judge-talk { display: grid; gap: 4px; max-height: 340px; margin: 0; padding: 8px; overflow: auto; list-style: none; }
      .cfse-judge-talk li { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 0 8px; width: fit-content; max-width: 88%; padding: 2px 8px; border-left: 2px solid var(--primary-text); border-radius: 0 6px 6px 0; background: var(--card); }
      .cfse-judge-talk li[data-from="interactor"] { grid-template-columns: minmax(0, 1fr) auto; justify-self: end; border-right: 2px solid var(--success); border-left: 0; border-radius: 6px 0 0 6px; }
      .cfse-judge-talk b { color: var(--primary-text); font: 600 11px/1.75 var(--font-ui); }
      .cfse-judge-talk [data-from="interactor"] b { order: 1; color: var(--success); }
      .cfse-judge-talk pre { margin: 0; font: inherit; overflow-wrap: anywhere; white-space: pre-wrap; }
      .cfse-judge-talk li.cut { display: block; justify-self: center; padding: 2px; border: 0; background: none; color: var(--muted-foreground); font: 11.5px/1.5 var(--font-ui); }
      /* What the program printed is in the conversation, and there is no expected output to compare it with. */
      .cfse-test:has(> .cfse-test-body [data-slot="transcript"]:not([hidden])) [data-slot="actual"] { display: none; }
      .cfse-ios:has(> [data-slot="transcript"]:not([hidden])) { grid-template-columns: minmax(0, 1fr); }
    `,

    async change(patch) {
      Object.assign(feature.state, patch);
      panel.features.refresh();
      await saveValue(key, feature.state);
    },

    start() {
      ready = loadValue(key).then((saved) => {
        Object.assign(feature.state, saved);
        panel.features.refresh();
        feature.offerInteractive();
      });
      // The list of tests makes its items anew now and then, and the conversation is not part of what it draws.
      new MutationObserver(() => feature.drawTalks()).observe(panel.tests.list, { childList: true });
    },

    openChecker() {
      sheets.checker ||= new CheckerSheet(feature);
      sheets.checker.open();
    },

    openInteractive() {
      sheets.interactor ||= new InteractorSheet(feature);
      sheets.interactor.open();
    },

    testsMenu() {
      return [
        { title: 'Checker', icon: 'gavel', note: CHECKERS[feature.state.checker].title, run: feature.openChecker },
        { title: 'Interactive problem', icon: 'messages', checked: Boolean(feature.state.interactive), run: feature.openInteractive },
      ];
    },

    commands() {
      return [
        { title: 'Choose a checker', icon: 'gavel', words: 'several answers any order testlib compare', run: feature.openChecker },
        { title: 'Set up an interactive problem', icon: 'messages', words: 'interactor testlib flush conversation', run: feature.openInteractive },
      ];
    },

    chips() {
      const { checker, interactive, tolerance } = feature.state;
      // The interactor decides on its own, so a checker has nothing to say meanwhile.
      if (interactive) return [{ label: 'Interactive', icon: 'messages', tip: 'Your program talks to your interactor. Click to change it.', run: feature.openInteractive, clear: () => feature.change({ interactive: false }) }];
      if (checker === 'standard') return [];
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

    /** `request.interactor`, or null when the problem is not an interactive one. */
    interactorFor() {
      const { interactive, interactorLanguage: language, interactorCode } = feature.state;
      return interactive ? { language, code: interactorCode[language] ?? STARTERS.interactor[language] } : null;
    },

    async runRequest(payload) {
      await ready;
      const interactor = feature.interactorFor();
      return interactor ? { ...payload, interactor } : { ...payload, checker: feature.checkerFor() };
    },

    // ---- Conversations ----

    drawTalks() {
      for (const item of panel.tests.list.querySelectorAll('.cfse-test')) {
        const slot = item.querySelector('[data-slot="transcript"]');
        const messages = panel.tests.results.get(item.dataset.id)?.transcript;
        if (!slot || slot.shown === messages) continue;
        slot.shown = messages;
        slot.hidden = !messages;
        slot.innerHTML = messages ? talk(messages) : '';
        const list = slot.querySelector('ol');
        if (list) list.scrollTop = list.scrollHeight; // what went wrong is at the end
      }
    },

    onRunStart() {
      feature.broken = null;
      feature.drawTalks();
    },

    onNativeEvent(ev) {
      if (ev?.type === 'test_result') feature.drawTalks();
      if (ev?.type === 'compile_error' && ev.part) {
        const program = ev.part === 'checker' ? feature.checkerFor() : feature.interactorFor();
        feature.broken = { part: ev.part, code: program?.code, diagnostics: ev.diagnostics || [] };
        panel.toast({ title: `The ${ev.part} does not compile`, category: 'warning', action: { label: `Open the ${ev.part}`, run: ev.part === 'checker' ? feature.openChecker : feature.openInteractive } });
      }
      if (ev?.type === 'run_complete' && ev.overallVerdict === 'WARN') {
        panel.tests.say(`The ${feature.state.interactive ? 'interactor' : 'checker'} failed`, 'WARN');
      }
    },

    // ---- Offers ----

    offerInteractive() {
      if (!panel.isOpen || feature.state.interactive !== null || feature.state.offeredInteractive || !isInteractive(readStatement())) return;
      setTimeout(() => {
        // Once per problem: whoever ignores it finds it in the menu.
        feature.change({ offeredInteractive: true });
        panel.toast({ title: 'This is an interactive problem', description: 'Write a small judge for it, and your program can talk to it here.', action: { label: 'Set up', run: feature.openInteractive } });
      }, OFFER_DELAY_MS);
    },

    onRunDone({ completed, passed, tests, results }) {
      if (!completed || passed || offeredChecker || feature.state.checker !== 'standard' || feature.state.interactive) return;
      const wrong = tests.map((t) => ({ expected: t.expected, ...results.get(t.id) })).filter((r) => r.verdict === 'WA');
      if (!wrong.length) return;
      const accepts = acceptsSeveralAnswers(readStatement().text);
      // Most problems with a yes or no take any letter case, so that is only worth a word when it is the difference.
      const onlyCase = ANY_CASE.test(readStatement().text) && wrong.every((r) => sameInAnyCase(r.expected, r.actual));
      if (!onlyCase && accepts !== 'several') return;
      offeredChecker = panel.offer(onlyCase
        ? { title: 'Only the letter case differs', description: 'This problem accepts any.', action: { label: 'Accept any case', run: () => feature.change({ checker: 'case' }) } }
        : { title: 'Several answers may be right here', description: 'The statement accepts more than the expected output. A checker can tell.', action: { label: 'Choose a checker', run: feature.openChecker } });
    },
  };
  return feature;
}
