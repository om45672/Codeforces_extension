import { CodeEditor } from '../editor/codeEditor.js';
import { getActiveSnippetItems } from '../editor/snippets.js';
import { installCmd, LANGUAGES, LANGUAGE_ORDER, expandTemplatePlaceholders } from '../state/defaults.js';
import { HAS_RUNNER, NO_RUNNER, TERMINAL, keyLabel } from '../state/platform.js';
import { getDefaultTemplateForLang, loadValue, saveValue } from '../state/storage.js';
import { renderDiffHtml } from '../ui/diffView.js';
import { copyFrom, html, icon, iconButton, raw, replay } from '../ui/dom.js';
import { mark } from '../ui/testsPane.js';

const SAVE_DELAY_MS = 400;
/** Longer texts are cut on screen only. */
const MAX_SHOWN_CHARS = 40_000;
const LIMITS = { stressRuns: [1, 100_000], stressSeconds: [1, 3600] };
/** What the runner needs to know from the settings, as for a normal run. */
const RUNNER_SETTINGS = ['cppCompiler', 'cppStd', 'cCompiler', 'cStd', 'pythonBin', 'compileFlags', 'defineLocal', 'debugMode'];
const HELPERS = {
  brute: { label: 'Brute force', hint: 'Slow, but surely right' },
  generator: { label: 'Generator', hint: 'Prints one random input' },
};
const PARTS = { solution: 'your solution', brute: 'the brute force', generator: 'the generator', checker: 'the checker' };
const VERDICTS = { WA: 'Wrong answer', RE: 'Runtime error', TLE: 'Time limit exceeded', MLE: 'Memory limit exceeded', OLE: 'Output limit exceeded' };

/** In Java and C, neighbouring seeds start with nearly the same numbers. The extra steps there mix them up. */
const GENERATORS = {
  cpp: `// Prints one random input. Every test has its own
// seed, and a seed always prints the same input:
// take all randomness from rng.
#include <bits/stdc++.h>
using namespace std;

int main(int argc, char** argv) {
    mt19937 rng(argc > 1 ? stoul(argv[1]) : 1);
    auto random = [&](int low, int high) {
        return uniform_int_distribution(low, high)(rng);
    };

    // Print what the problem reads. Small numbers
    // find mistakes sooner and are easy to check.
    // If the number of test cases comes first,
    // print 1 before the rest.
    int n = random(1, 6);
    cout << n << '\\n';
    for (int i = 0; i < n; i++) {
        cout << random(1, 10) << ' ';
    }
    cout << '\\n';
}
`,
  c: `// Prints one random input. Every test has its own
// seed, and a seed always prints the same input:
// take all randomness from pick().
#include <stdio.h>
#include <stdlib.h>

int pick(int low, int high) { return low + rand() % (high - low + 1); }

int main(int argc, char** argv) {
    srand(argc > 1 ? atoi(argv[1]) : 1);
    for (int i = 0; i < 10; i++) rand();

    // Print what the problem reads. Small numbers
    // find mistakes sooner and are easy to check.
    // If the number of test cases comes first,
    // print 1 before the rest.
    int n = pick(1, 6);
    printf("%d\\n", n);
    for (int i = 0; i < n; i++) printf("%d ", pick(1, 10));
    printf("\\n");
    return 0;
}
`,
  python: `# Prints one random input. Every test has its own
# seed, and a seed always prints the same input.
import random
import sys

random.seed(int(sys.argv[1]) if len(sys.argv) > 1 else 1)

# Print what the problem reads. Small numbers
# find mistakes sooner and are easy to check.
# If the number of test cases comes first,
# print 1 before the rest.
n = random.randint(1, 6)
print(n)
print(*[random.randint(1, 10) for _ in range(n)])
`,
  java: `// Prints one random input. Every test has its own
// seed, and a seed always prints the same input:
// take all randomness from random.
import java.util.Random;

public class Main {
    public static void main(String[] args) {
        long seed = args.length > 0 ? Long.parseLong(args[0]) : 1;
        Random random = new Random(seed * 0x9E3779B97F4A7C15L);

        // Print what the problem reads. Small numbers
        // find mistakes sooner and are easy to check.
        // If the number of test cases comes first,
        // print 1 before the rest.
        int n = 1 + random.nextInt(6);
        System.out.println(n);
        for (int i = 0; i < n; i++) {
            System.out.print((1 + random.nextInt(10)) + " ");
        }
        System.out.println();
    }
}
`,
};

/** What a helper starts with: `{ code, cursorOffset }`. */
export function starterCode(helper, language, templates, problem) {
  if (helper === 'generator') return { code: GENERATORS[language], cursorOffset: 0 };
  const { commentPrefix } = LANGUAGES[language];
  const intro = `${commentPrefix} A slow solution that is surely right, such as one\n${commentPrefix} that tries everything. Small inputs are enough.\n`;
  const template = getDefaultTemplateForLang(templates, language);
  const { code, cursorOffset } = template ? expandTemplatePlaceholders(template.code, problem) : { code: '', cursorOffset: null };
  return { code: `${intro}${code}`, cursorOffset: intro.length + (cursorOffset ?? 0) };
}

const count = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`;
const seconds = (ms) => count(Math.max(1, Math.round(ms / 1000)), 'second');

/** The line beside the progress bar. `job` is the current run, `outcome` how the last one ended. */
export function statusText(job, outcome) {
  if (job?.phase === 'compiling') return 'Compiling the three programs…';
  if (job?.phase === 'searching') return `Test ${job.done} fails. Looking for a shorter input…`;
  if (job) return `${job.done} of ${count(job.runs, 'test')} agree`;
  if (!outcome) return '';
  const { kind, done } = outcome;
  if (kind === 'found') return `Test ${done} fails`;
  if (kind === 'stopped') return [outcome.text || 'Stopped', done && (done === 1 ? 'The only test so far agreed' : `All ${done} tests so far agreed`)].filter(Boolean).join('. ');
  if (kind === 'agree') {
    const all = done < outcome.runs ? `Time is up. ${done === 1 ? 'The only test agrees' : `All ${done} tests so far agree`}` : done === 1 ? 'The test agrees' : `All ${done} tests agree`;
    return `${all}, in ${seconds(outcome.elapsedMs)}`;
  }
  return '';
}

/** How far the run is, in percent. It ends with the tests or with the time, whichever comes first. */
export const progressOf = ({ done, runs, elapsedMs, seconds: limit }) => Math.min(100, Math.round(100 * Math.max(done / runs, elapsedMs / (limit * 1000))));

/** An advice when the generator hardly varies, or ''. */
export function varietyNote({ done, different }) {
  if (done < 10 || different * 4 > done) return '';
  return different === 1
    ? 'The generator printed the same input every time. Take the random numbers from the seed.'
    : `Only ${different} of the inputs were different. Let the generator vary more, for example with larger numbers.`;
}

/** Shown in place of a run: the user types the input of an interactive solution, so there are no answers to compare. */
export const INTERACTIVE = {
  kind: 'error',
  part: 'interactive',
  title: 'Stress tests do not work for interactive problems',
  note: 'The next input depends on what your program prints, so there are no two answers to compare. Is this problem not interactive? Then turn off “Type the input myself” in the menu over the console.',
};

/** Turns a `stress_error` event into what the sheet shows. */
export function errorOutcome({ part, stage, seed, input = '', reason = '', output = '', diagnostics = [] }) {
  const name = PARTS[part] || part;
  const capital = name[0].toUpperCase() + name.slice(1);
  const title = stage === 'compile' ? `${capital} does not compile` : `${capital} failed on test ${seed}`;
  // A checker already says in its own words that it is the one that failed.
  const note = stage === 'compile' ? '' : part === 'checker' ? reason : `${reason ? `${reason}. ` : ''}This is a mistake in ${name}, not in your solution.`;
  return { kind: 'error', part, title, note, input, output, diagnostics };
}

const shorten = (text) => (text.length > MAX_SHOWN_CHARS ? `${text.slice(0, MAX_SHOWN_CHARS)}\n…` : text);
const block = (kind, title, content) => html`<div class="cfse-io" data-io="${kind}"><header><span>${title}</span>${iconButton('copy', 'Copy', `data-copy="${kind}"`)}</header>${content}</div>`;
const well = (text, className = '') => html`<pre class="cfse-well ${className}" tabindex="0">${shorten(text) || '(nothing)'}</pre>`;

const CSS = `
.cfse-stress { container: cfse-stress / inline-size; display: flex; flex: 1; flex-direction: column; gap: 10px; min-height: 0; padding: 12px 14px 14px; }
.cfse-stress > * { flex: none; }
.cfse-stress > .cfse-stress-editors { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; flex: 1; min-height: 210px; }
.cfse-stress-editors > section { display: flex; flex-direction: column; gap: 6px; min-width: 0; min-height: 0; }
.cfse-stress-editors header { display: flex; align-items: center; gap: 8px; flex: none; }
.cfse-stress-editors h3 { margin: 0; font-size: 12.5px; font-weight: 600; }
.cfse-stress-editors header .cfse-note { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cfse-stress-editors select.select { flex: none; width: 118px; }
.cfse-stress-bar { display: flex; align-items: center; gap: 12px; }
.cfse-stress-bar label { display: flex; align-items: center; gap: 7px; color: var(--muted-foreground); font-size: 12px; }
.cfse-stress-bar .input { width: 78px; }
.cfse-stress-state { display: grid; flex: 1; gap: 5px; min-width: 0; }
.cfse-stress-state p { margin: 0; overflow: hidden; font-size: 12px; font-variant-numeric: tabular-nums; text-overflow: ellipsis; white-space: nowrap; }
.cfse-stress-state p[data-verdict="AC"], .cfse-stress-state p[data-verdict="WA"] { color: var(--tone); }
.cfse-stress > .cfse-stress-result { flex: 0 1 auto; min-height: 0; max-height: 46%; overflow: auto; border: 1px solid var(--border); border-radius: 11px; background: var(--popover); }
.cfse-stress-result > header { position: sticky; top: 0; z-index: 1; display: flex; align-items: center; gap: 9px; min-height: 42px; padding: 5px 7px 5px 12px; background: inherit; }
.cfse-stress-result > header > div { flex: 1; min-width: 0; }
.cfse-stress-result > header b { font-weight: 600; }
.cfse-stress-result > header p { margin: 0; color: var(--muted-foreground); font-size: 12px; overflow-wrap: anywhere; }
.cfse-stress-result .cfse-ios { grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); padding: 0 12px 12px; }
.cfse-stress-wrap { white-space: pre-wrap; overflow-wrap: anywhere; }
.cfse-stress-result :is(.cfse-diags, [data-io="output"]) { grid-column: 1 / -1; }
@container cfse-stress (width < 640px) {
  .cfse-stress > .cfse-stress-editors { grid-template-columns: 1fr; grid-auto-rows: 230px; flex: none; }
  .cfse-stress-bar { flex-wrap: wrap; }
  .cfse-stress-state { flex: 1 0 100%; }
  .cfse-stress > .cfse-stress-result { flex: none; max-height: none; }
}
`;

/** Runs the solution against a brute force on random inputs until they disagree. */
class StressTest {
  constructor(panel) {
    this.panel = panel;
    this.editors = {};
    this.job = null; // { runId, phase: 'compiling'|'running'|'searching', done, runs, seconds, elapsedMs, tried }
    this.outcome = null; // { kind: 'agree'|'found'|'error'|'stopped', … }
    this.finished = null; // the programs that agreed last time, and the seed to go on with
    this.saved = null; // { brute: { language, code: { [language]: text } }, generator: … }
  }

  // ---- Places in the panel ----

  testsMenu() {
    return [{ title: 'Stress test', icon: 'dice', note: this.job ? 'running' : '', run: () => this.open() }];
  }

  commands() {
    return [
      { title: 'Stress test', icon: 'dice', words: 'random tests brute force generator compare find counterexample', run: () => this.open() },
      ...(this.job ? [{ title: 'Stop the stress test', icon: 'stop', run: () => this.stop() }] : []),
    ];
  }

  chips() {
    if (this.job) return [{ of: 'stress', label: this.chipLabel(), icon: 'dice', tip: 'Open the stress test', run: () => this.open(), clear: () => this.stop() }];
    if (this.outcome?.kind !== 'found' || this.outcome.added) return [];
    return [{ of: 'stress', label: 'Stress test: failing input found', icon: 'dice', tip: 'Show the input', run: () => this.open(), clear: () => { this.outcome = null; this.render(); } }];
  }

  chipLabel() {
    const { phase, done, runs } = this.job;
    return phase === 'compiling' ? 'Stress test: compiling' : phase === 'searching' ? 'Stress test: failing input found' : `Stress test: ${done} of ${runs}`;
  }

  /** Changes the text of the chip in place. Drawing it again ten times a second would swallow clicks. */
  updateChip() {
    const { panel } = this;
    const at = panel.features.shownChips.findIndex((chip) => chip.of === 'stress');
    const button = panel.$('chips').querySelector(`[data-chip="${at}"][data-does="run"]`);
    if (button) button.lastChild.textContent = this.chipLabel();
  }

  // ---- The two programs beside the solution ----

  get storageKey() {
    return `stress:${this.panel.problem.key}`;
  }

  async load() {
    if (this.saved) return;
    const stored = await loadValue(this.storageKey, {});
    this.saved ??= Object.fromEntries(Object.keys(HELPERS).map((helper) => {
      const { language, code } = stored[helper] || {};
      return [helper, { language: LANGUAGES[language] ? language : 'cpp', code: code || {} }];
    }));
  }

  starter(helper) {
    return starterCode(helper, this.saved[helper].language, this.panel.templates, this.panel.problem);
  }

  /** The text of a helper, its starter as long as nobody has changed it. */
  codeOf(helper) {
    const { language, code } = this.saved[helper];
    return code[language] ?? this.starter(helper).code;
  }

  changed(helper) {
    const { language } = this.saved[helper];
    this.saved[helper].code[language] = this.editors[helper].getValue();
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), SAVE_DELAY_MS);
  }

  async save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    try {
      await saveValue(this.storageKey, this.saved);
    } catch {
      this.say('Not saved. The extension was updated: copy your changes and reload this page.', 'WA');
    }
  }

  // ---- The sheet ----

  build() {
    this.sheet = this.panel.sheet({ id: 'stress', title: 'Stress test', width: 1080, height: 760 });
    const { dialog, body } = this.sheet;
    const number = (key, label) => html`<label>${label}<input type="number" class="input" data-setting="${key}" min="${LIMITS[key][0]}" max="${LIMITS[key][1]}" step="1" /></label>`;
    body.innerHTML = html`<div class="cfse-stress">
      <p class="cfse-note">Runs your solution and a brute force on random inputs until their answers differ, then shows you that input.</p>
      <div class="cfse-stress-editors">${Object.entries(HELPERS).map(([helper, { label, hint }]) => html`<section data-helper="${helper}">
        <header><h3>${label}</h3><span class="cfse-note">${hint}</span>
          <select class="select" data-size="sm" data-language aria-label="Language of the ${label.toLowerCase()}">${LANGUAGE_ORDER.map((id) => html`<option value="${id}">${LANGUAGES[id].label}</option>`)}</select>
          ${iconButton('eraser', 'Start over', 'data-do="startOver"')}</header>
        <div class="cfse-field-editor"></div>
      </section>`)}</div>
      <div class="cfse-stress-bar">
        <button type="button" class="btn" data-do="toggle"></button>
        ${number('stressRuns', 'Tests')}${number('stressSeconds', 'Seconds')}
        <div class="cfse-stress-state">
          <p role="status"></p>
          <div class="progress" role="progressbar" aria-label="Progress of the stress test" aria-valuemin="0" aria-valuemax="100"><span></span></div>
        </div>
      </div>
      <section class="cfse-stress-result" aria-label="Result" aria-live="polite" hidden></section>
    </div>`;
    body.addEventListener('click', (e) => this.onClick(e));
    body.addEventListener('change', (e) => this.onChange(e));
    dialog.addEventListener('close', () => this.closeEditors());
    window.addEventListener('pagehide', () => { if (this.saveTimer) this.save(); });
  }

  async open() {
    await this.load();
    if (!this.sheet) this.build();
    this.sheet.open();
    for (const helper of Object.keys(HELPERS)) this.mountEditor(helper);
    if (!this.job && this.isInteractive() !== (this.outcome === INTERACTIVE)) this.outcome = this.isInteractive() ? INTERACTIVE : null;
    this.render();
    // The first thing left to write
    this.editors[this.outcome?.part in HELPERS ? this.outcome.part : 'brute'].focus();
  }

  isOpen() {
    return Boolean(this.sheet?.dialog.open);
  }

  section(helper) {
    return this.sheet.body.querySelector(`[data-helper="${helper}"]`);
  }

  mountEditor(helper) {
    const { settings, snippetPacks } = this.panel;
    const { language, code } = this.saved[helper];
    this.editors[helper]?.destroy();
    const section = this.section(helper);
    section.querySelector('select').value = language;
    const editor = new CodeEditor({
      parent: section.querySelector('.cfse-field-editor'),
      initialCode: this.codeOf(helper),
      language,
      tabSize: settings.tabSize,
      wordWrap: settings.wordWrap,
      autoSuggest: settings.autoSuggest !== false,
      onChange: () => this.changed(helper),
      onSave: () => this.save(),
      onRun: () => this.toggle(),
    });
    editor.setSnippets(getActiveSnippetItems(snippetPacks, language));
    this.editors[helper] = editor;
    if (code[language] === undefined) editor.setValue(this.codeOf(helper), { cursorOffset: this.starter(helper).cursorOffset });
  }

  closeEditors() {
    if (this.saveTimer) this.save();
    for (const editor of Object.values(this.editors)) editor.destroy();
    this.editors = {};
  }

  onChange({ target }) {
    const { setting } = target.dataset;
    if (setting) {
      const [low, high] = LIMITS[setting];
      const value = Math.max(low, Math.min(high, Math.round(Number(target.value)) || this.panel.settings[setting]));
      target.value = value;
      this.panel.update({ [setting]: value });
    } else if ('language' in target.dataset) {
      const { helper } = target.closest('[data-helper]').dataset;
      this.saved[helper].language = target.value;
      this.save();
      this.mountEditor(helper);
      this.editors[helper].focus();
    }
  }

  onClick(e) {
    const target = e.target.closest('[data-do], [data-copy], [data-line]');
    if (!target) return;
    const { copy, line, column } = target.dataset;
    if (copy) copyFrom(target, this.outcome[copy] || '');
    else if (line) this.goTo(Number(line), Number(column));
    else this[target.dataset.do](target);
  }

  startOver(button) {
    const { helper } = button.closest('[data-helper]').dataset;
    const editor = this.editors[helper];
    const { code, cursorOffset } = this.starter(helper);
    if (editor.getValue() === code) return;
    editor.setValue(code, { cursorOffset, recordHistory: true });
    delete this.saved[helper].code[this.saved[helper].language];
    this.save();
    editor.focus();
    this.panel.toast({ title: `${HELPERS[helper].label} reset`, undo: () => { this.editors[helper]?.run('undo'); } });
  }

  goTo(line, column) {
    const { part } = this.outcome;
    if (part === 'checker') {
      this.openChecker();
    } else if (this.editors[part]) {
      this.editors[part].goToLine(line, column);
    } else {
      this.sheet.close();
      this.panel.editor.goToLine(line, column);
    }
  }

  // ---- Running ----

  toggle() {
    if (this.job) this.stop();
    else this.start();
  }

  isInteractive() {
    return Boolean(this.panel.features.get('judge')?.usesConsole?.());
  }

  /** Why it cannot start yet, and the helper to look at. */
  obstacle(code) {
    const { panel } = this;
    if (panel.tests.runId) return ['Your tests are still running. Wait for them, or stop them first.'];
    if (!code.trim()) return ['Write your solution in the editor first.'];
    for (const [helper, { label }] of Object.entries(HELPERS)) {
      if (!this.codeOf(helper).trim()) return [`The ${label.toLowerCase()} is empty.`, helper];
    }
    if (this.codeOf('brute') === this.starter('brute').code) return ['Write the brute force first: a slow solution that is surely right.', 'brute'];
    return null;
  }

  async start() {
    const { panel } = this;
    const { settings, problem } = panel;
    if (this.job) return;
    if (this.isInteractive()) {
      this.outcome = INTERACTIVE;
      this.render();
      return;
    }
    const code = panel.editor.getValue();
    const [obstacle, helper] = this.obstacle(code) || [];
    if (obstacle) {
      this.say(obstacle, 'WA');
      this.editors[helper]?.focus();
      return;
    }
    const programs = {
      solution: { language: settings.language, code },
      ...Object.fromEntries(Object.keys(HELPERS).map((each) => [each, { language: this.saved[each].language, code: this.codeOf(each) }])),
    };
    // Unchanged programs would only agree on the same inputs again, so they go on with new ones.
    const tried = JSON.stringify(programs);
    const firstSeed = this.finished?.tried === tried ? this.finished.nextSeed : 1;
    const job = { runId: `stress_${Date.now()}`, phase: 'compiling', done: 0, runs: settings.stressRuns, seconds: settings.stressSeconds, elapsedMs: 0, tried };
    this.job = job;
    this.outcome = null;
    panel.setBusy('stress', true);
    this.render();
    if (this.saveTimer) this.save();

    if (!panel.hostReady) await panel.pingHost();
    // All three programs have to run in the same place
    const places = Object.values(programs).map(({ language }) => panel.runsOn(language));
    const builtin = places.includes('builtin') && !places.includes(null) && !places.includes('runner');
    job.ready = panel.hostReady || builtin;
    const checker = job.ready ? await panel.features.get('judge')?.checkerFor?.() : null;
    if (this.job !== job) return;
    const res = job.ready && await panel.daemon('/stress', {
      runId: job.runId,
      ...programs,
      runs: job.runs,
      seconds: job.seconds,
      firstSeed,
      timeLimitMs: problem.timeLimitMsOverride || problem.timeLimitMs || 2000,
      memoryLimitMb: problem.memoryLimitMbOverride || problem.memoryLimitMb || 256,
      compareMode: settings.compareMode || 'tokens',
      floatEps: Number(settings.floatEps) || 1e-6,
      checker,
      settings: Object.fromEntries(RUNNER_SETTINGS.map((key) => [key, settings[key]])),
    }, { stream: true, builtin });
    if (this.job === job && !res?.ok) this.hostFailed(res?.error || '');
  }

  stop() {
    this.panel.send({ type: 'cfse:native-cancel' });
    this.end({ kind: 'stopped', done: this.agreed() });
  }

  /** Tests that agreed. The one that is being shortened did not. */
  agreed() {
    return this.job.phase === 'searching' ? 0 : this.job.done;
  }

  end(outcome) {
    // Stopped while looking for a shorter input: the first one is still worth a lot.
    if (outcome.kind === 'stopped' && this.outcome?.kind === 'found') outcome = this.outcome;
    this.job = null;
    this.outcome = outcome;
    this.panel.setBusy('stress', false);
    this.render();
    if (this.isOpen()) return;
    const show = { label: 'Show', run: () => this.open() };
    if (outcome.kind === 'found') this.panel.toast({ title: 'The stress test found a failing input', description: `${VERDICTS[outcome.verdict]}. ${outcome.reason}`, category: 'error', action: show });
    if (outcome.kind === 'agree') this.panel.toast({ title: statusText(null, outcome), description: varietyNote(outcome) || 'The stress test found no difference.', category: 'success' });
    if (outcome.kind === 'error') this.panel.toast({ title: outcome.title, description: outcome.note, category: 'error', action: show });
  }

  async hostFailed(error) {
    const { panel, job } = this;
    await panel.pingHost();
    if (this.job !== job) return;
    if (/context invalidated/i.test(error) || !chrome.runtime?.id) this.end({ kind: 'error', title: 'The extension was updated', note: 'Reload this page to go on.' });
    else if (!panel.hostReady && !job.ready) this.end({ kind: 'error', title: panel.builtin ? 'This needs the local runner' : 'The local runner is off', ...(HAS_RUNNER ? { note: panel.builtin ? `Without it, all three programs have to be in C++ or C. Start it once in ${TERMINAL}, then try again:` : `Start it once in ${TERMINAL}, then try again:`, command: installCmd() } : { note: NO_RUNNER }) });
    else if (/^not found/i.test(error)) this.end({ kind: 'error', title: 'The local runner is out of date', note: `Update it once in ${TERMINAL}, then try again:`, command: installCmd() });
    else this.end({ kind: 'error', title: 'The stress test was interrupted', note: error || 'Nothing answered.' });
  }

  /** The runner does one thing at a time, and the user has just asked for the other one. */
  onRunStart() {
    if (this.job) this.end({ kind: 'stopped', text: 'Stopped, because you ran your tests', done: this.agreed() });
  }

  onNativeEvent(ev) {
    const { job } = this;
    if (!job || ev?.runId !== job.runId) return;
    const { type, ...fields } = ev;
    if (type === 'stress_compiled') Object.assign(job, { phase: 'running' });
    else if (type === 'stress_progress') Object.assign(job, { done: ev.done, elapsedMs: ev.elapsedMs });
    else if (type === 'stress_found') {
      if (!ev.searching) {
        this.end({ kind: 'found', part: 'solution', ...fields });
        return;
      }
      Object.assign(job, { phase: 'searching', done: ev.done });
      this.outcome = { kind: 'found', part: 'solution', ...fields };
    } else if (type === 'stress_done') {
      this.finished = { tried: job.tried, nextSeed: ev.nextSeed };
      this.end({ kind: 'agree', ...fields, runs: job.runs });
      return;
    } else if (type === 'stress_error') {
      this.end(errorOutcome(ev));
      if (this.isOpen()) this.editors[ev.part]?.setDiagnostics(ev.diagnostics || []);
      if (ev.part === 'solution') this.panel.editor.setDiagnostics(ev.diagnostics || []);
      return;
    } else if (type === 'run_cancelled') {
      this.end({ kind: 'stopped', text: 'Stopped, because something else ran', done: this.agreed() });
      return;
    } else if (type === 'host_error' || type === 'run_error') {
      this.hostFailed(ev.error || '');
      return;
    }
    if (type === 'stress_progress') this.renderProgress();
    else this.render();
  }

  // ---- Drawing ----

  say(text, verdict = '') {
    if (!this.sheet) return;
    const line = this.sheet.body.querySelector('.cfse-stress-state p');
    line.textContent = text;
    line.title = text;
    line.dataset.verdict = verdict;
  }

  render() {
    this.panel.features.refresh();
    if (!this.isOpen()) return;
    const { settings } = this.panel;
    const { body } = this.sheet;
    const button = body.querySelector('[data-do="toggle"]');
    button.dataset.variant = this.job ? 'secondary' : 'primary';
    button.innerHTML = this.job ? html`${icon('stop')}Stop` : html`${icon('play')}Start<kbd class="kbd">${keyLabel("⌘'")}</kbd>`;
    for (const input of body.querySelectorAll('[data-setting]')) {
      input.value = settings[input.dataset.setting];
      input.disabled = Boolean(this.job);
    }
    this.renderProgress();
    this.renderResult();
  }

  renderProgress() {
    if (this.job) this.updateChip();
    if (!this.isOpen()) return;
    const { job, outcome } = this;
    const bar = this.sheet.body.querySelector('.progress');
    const percent = job ? progressOf(job) : 0;
    bar.hidden = !job;
    bar.setAttribute('aria-valuenow', percent);
    bar.firstElementChild.style.width = `${percent}%`;
    this.say(statusText(job, outcome), outcome?.kind === 'agree' ? 'AC' : outcome?.kind === 'found' ? 'WA' : '');
  }

  renderResult() {
    const { outcome, job } = this;
    const el = this.sheet.body.querySelector('.cfse-stress-result');
    const note = outcome?.kind === 'agree' ? varietyNote(outcome) : '';
    const shown = outcome && (['found', 'error'].includes(outcome.kind) || note);
    const appeared = el.hidden;
    el.hidden = !shown;
    if (!shown) {
      el.replaceChildren();
      return;
    }
    el.innerHTML = outcome.kind === 'found' ? this.foundHtml(outcome, Boolean(job)) : outcome.kind === 'error' ? this.errorHtml(outcome) : html`<header>${icon('info')}<div><p>${note}</p></div></header>`;
    el.dataset.verdict = outcome.kind === 'found' ? outcome.verdict : outcome.kind === 'error' ? 'CE' : '';
    el.scrollTop = 0;
    if (appeared) el.scrollIntoView({ block: 'nearest' });
    if (appeared && outcome.kind === 'found') replay(el.querySelector('.cfse-mark'), 'landed');
  }

  foundHtml({ verdict, reason, input, expected, actual, stderr, complete, added, diagnostics }, searching) {
    const add = added
      ? html`<button type="button" class="btn" data-variant="outline" disabled>${icon('check')}Added</button>`
      : html`<button type="button" class="btn" data-variant="outline" data-do="addTest" ${searching || !complete ? 'disabled' : ''}>${icon('filePlus')}Add to my tests</button>`;
    return html`<header><span class="cfse-mark">${mark(verdict)}</span>
        <div><b>${VERDICTS[verdict]}</b><p>${reason}${!complete && html`. This input is too long to keep as a test. Let the generator print shorter ones.`}</p></div>${add}</header>
      <div class="cfse-ios">
        ${this.diagnosticsHtml(diagnostics)}
        ${block('input', 'Input', well(input))}
        ${verdict === 'WA'
          ? block('actual', 'Difference', raw(renderDiffHtml(shorten(expected), shorten(actual))))
          : html`${block('expected', 'Expected output', well(expected))}${actual.trim() && block('actual', 'Output', well(actual, 'bad'))}`}
        ${stderr?.trim() && block('stderr', 'Debug output', well(stderr, 'log'))}
      </div>`;
  }

  errorHtml({ part, title, note, command, input, output, diagnostics = [] }) {
    return html`<header><span class="cfse-mark">${mark('CE')}</span><div><b>${title}</b><p>${note}${command && html` <code>${command}</code>`}</p></div>${command && html`<button type="button" class="btn" data-variant="outline" data-do="copyCommand">${icon('copy')}Copy</button>`}${part === 'checker' && html`<button type="button" class="btn" data-variant="outline" data-do="openChecker">${icon('gavel')}Open the checker</button>`}</header>
      ${(diagnostics.length > 0 || output || input) && html`<div class="cfse-ios">
        ${this.diagnosticsHtml(diagnostics)}
        ${input && block('input', 'Input', well(input))}
        ${output && block('output', 'What it reported', well(output, 'cfse-stress-wrap'))}
      </div>`}`;
  }

  diagnosticsHtml(diagnostics) {
    return diagnostics?.length > 0 && html`<div class="cfse-diags">${diagnostics.map((d) => html`
      <button type="button" class="${['error', 'warning'].includes(d.severity) ? d.severity : 'info'}" data-line="${d.line}" data-column="${d.col || 1}"><b>${d.line}:${d.col || 1}</b><span>${d.message}</span></button>`)}</div>`;
  }

  copyCommand(button) {
    copyFrom(button, installCmd());
  }

  openChecker() {
    this.sheet.close();
    this.panel.features.get('judge')?.openChecker?.();
  }

  async addTest() {
    const { panel, outcome } = this;
    const names = panel.tests.tests.map((t) => t.name);
    let number = 1;
    while (names.includes(`Stress ${number}`)) number += 1;
    const name = `Stress ${number}`;
    const { input, expected } = outcome;
    outcome.added = true;
    this.sheet.close();
    this.render();
    await panel.tests.add({ name, input, expected });
    const { id } = panel.tests.tests.find((t) => t.name === name);
    panel.toast({ title: `Added as ${name}`, description: 'Fix your solution, then run it on this test.', category: 'success', action: { label: 'Run it', run: () => panel.tests.run(id) } });
  }
}

export function stress(panel) {
  const test = new StressTest(panel);
  return {
    id: 'stress',
    css: CSS,
    testsMenu: () => test.testsMenu(),
    commands: () => test.commands(),
    chips: () => test.chips(),
    onRunStart: () => test.onRunStart(),
    onNativeEvent: (ev) => test.onNativeEvent(ev),
  };
}
