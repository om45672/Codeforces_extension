import { keyLabel } from '../state/platform.js';
import { html, icon } from '../ui/dom.js';
import { toggle } from '../ui/settingsDialog.js';
import { didNotCompile, formatAgo, lowerFirst, templateOf } from './history.js';

const FAILURES = { WA: 'wrong answer', TLE: 'too slow', MLE: 'too much memory', OLE: 'too much output', RE: 'it crashed' };
const PASSABLE = ['', 'AC', 'RAN'];
/** The judge's own trouble says nothing about the code, so sending it again is right. */
const JUDGE_TROUBLE = /judge?ment failed|internal error|denial of judge?ment/i;

/**
 * Why this code should perhaps not be sent yet: [{ id, text, run }], the weightiest first, none when all is well.
 * `run` says that running the tests helps. `tests` are [{ name, verdict }] with the verdict of exactly this code, or ''.
 */
export function reasonsToAsk({ code, language, untouched, submissions = [], tests = [], running, compileFailed, hostReady, now = Date.now() }) {
  const reasons = [];
  if (untouched) reasons.push({ id: 'template', text: 'This is still your template, without a solution in it.' });

  const same = submissions.findLast((v) => v.language === language && v.code.trimEnd() === code.trimEnd());
  if (same && !JUDGE_TROUBLE.test(same.submission.label || '')) {
    const { label } = same.submission;
    reasons.push({ id: 'repeat', text: `You already sent exactly this code ${formatAgo(same.at, now)}${label ? `: ${lowerFirst(label)}` : ', and its verdict is not known yet'}.` });
  }

  const failed = tests.filter((t) => !PASSABLE.includes(t.verdict));
  if (compileFailed) reasons.push({ id: 'compile', text: 'This code does not compile here.' });
  else if (failed.length) {
    const [{ name, verdict }] = failed;
    reasons.push({ id: 'failed', text: failed.length > 1 ? `${failed.length} of ${tests.length} tests fail with this code.` : `${name} fails with this code: ${FAILURES[verdict] || 'it did not pass'}.`, run: hostReady });
  } else if (hostReady && tests.length) {
    const missing = tests.filter((t) => !t.verdict).length;
    const done = tests.length - missing;
    if (running && missing) reasons.push({ id: 'running', text: 'The tests of this code are still running.', run: true });
    else if (missing && !done) reasons.push({ id: 'notRun', text: 'You have not run the tests on this code yet.', run: true });
    else if (missing) reasons.push({ id: 'partly', text: `Only ${done} of ${tests.length} tests ${done === 1 ? 'was' : 'were'} run on this code.`, run: true });
  }
  return reasons;
}

/** Whether a result still counts: the test must be the one that ran. "Use as expected" changes both the test and its verdict. */
export const stillCounts = (ran, test, verdict) => ran.input === test.input && (ran.expected === test.expected || ran.verdict !== verdict);

const CSS = `
.cfse-guard > div { left: calc(100vw - var(--cfse-width) / 2); width: min(430px, var(--cfse-width) - 24px); }
.cfse-guard footer { flex-flow: row wrap; justify-content: flex-end; }
.cfse-guard footer .btn:first-child:nth-last-child(3) { margin-right: auto; }
`;

class SubmitGuard {
  constructor(panel) {
    this.panel = panel;
    this.id = 'submitGuard';
    this.css = CSS;
    this.about = null; // { code, language } that the results below belong to
    this.ran = new Map(); // test id -> { input, expected, verdict }
    this.compileFailed = false;
    this.waiting = null; // { code, language } to submit once its tests have passed
  }

  settings() {
    return [{ section: 'submit', fields: [toggle('submitGuard', 'Ask before a doubtful submission', `When tests fail or were not run on this code, or you already sent it. ${keyLabel('⌘↵')} again submits anyway.`)] }];
  }

  isAbout({ code, language }) {
    return this.about?.code === code && this.about.language === language;
  }

  onRunStart({ code, language }) {
    if (!this.isAbout({ code, language })) this.ran.clear();
    this.about = { code, language };
    this.compileFailed = false;
  }

  onRunDone(run) {
    const { tests, results, onlyId, completed, passed } = run;
    this.compileFailed = !completed && didNotCompile(this.panel);
    for (const t of tests) {
      const verdict = results.get(t.id)?.verdict;
      if (onlyId && t.id !== onlyId) continue;
      if (verdict) this.ran.set(t.id, { input: t.input, expected: t.expected, verdict });
      else this.ran.delete(t.id);
    }
    if (!this.waiting) return;
    const { code, language } = this.waiting;
    this.waiting = null;
    const { editor, settings } = this.panel;
    const problem = editor.getValue() !== code || settings.language !== language ? 'the code changed in the meantime'
      : this.compileFailed ? 'the code does not compile'
        : !completed ? 'the tests did not finish'
          : !passed ? (this.testStates({ code, language }).some((t) => !PASSABLE.includes(t.verdict)) ? 'a test failed' : 'not every test has an expected output to compare with')
            : '';
    if (problem) this.panel.toast({ title: 'Not submitted', description: `${problem.charAt(0).toUpperCase()}${problem.slice(1)}.`, category: 'warning', duration: 6000 });
    // The run is still being wound up here.
    else setTimeout(() => this.panel.submission.submit());
  }

  /** The tests with something in them, and how exactly this code did on each. */
  testStates(job) {
    const { tests, results, console: { on } } = this.panel.tests;
    if (on) return []; // the user judges the output
    return tests.filter((t) => t.input.trim() || t.expected.trim()).map((t) => {
      const ran = this.isAbout(job) && this.ran.get(t.id);
      const verdict = results.get(t.id)?.verdict;
      return { name: t.name, verdict: ran && verdict && verdict !== 'RUNNING' && stillCounts(ran, t, verdict) ? verdict : '' };
    });
  }

  /** The current run covers all tests with exactly this code. */
  isRunning(job) {
    const { runId, current } = this.panel.tests;
    return Boolean(runId) && !current.onlyId && current.code === job.code && current.language === job.language;
  }

  async beforeSubmit(job) {
    const { panel } = this;
    this.waiting = null;
    if (panel.settings.submitGuard === false) return true;
    const template = templateOf(job.code, panel.templates, panel.problem);
    const [reason] = reasonsToAsk({
      ...job,
      // Only a template with a place to write in is unfinished for certain. Any other may be a whole solution.
      untouched: Boolean(template?.code.includes('{{CURSOR}}')),
      submissions: await panel.features.get('history').submissions(),
      tests: this.testStates(job),
      running: this.isRunning(job),
      compileFailed: this.isAbout(job) && this.compileFailed,
      hostReady: Boolean(panel.runsOn()),
    });
    if (!reason) return true;
    if (panel.away) return false; // they went to another problem at the same moment, so nobody can be asked
    const choice = await this.ask(reason);
    if (choice === 'run') this.runFirst(job);
    return choice === 'submit';
  }

  async runFirst(job) {
    const { tests } = this.panel;
    if (!this.isRunning(job)) {
      if (tests.runId) await tests.cancel();
      tests.run();
    }
    this.waiting = { code: job.code, language: job.language };
    this.panel.toast({ title: 'Your code is submitted if all tests pass' });
  }

  /** Resolves to 'submit', 'run' or 'cancel', however the dialog is closed. */
  ask({ id, text, run }) {
    if (!this.dialog) this.createDialog();
    const { dialog } = this;
    const failed = id === 'failed';
    const safeRun = run && !failed; // running again what has just failed is not the likely wish
    const button = (choice, label, key, primary) => html`<button type="button" class="btn" data-variant="${primary ? 'primary' : choice === 'cancel' ? 'ghost' : 'outline'}" data-choice="${choice}" ${primary ? 'autofocus' : ''}>${label}${key && html`<kbd class="kbd">${keyLabel(key)}</kbd>`}</button>`;
    const cancel = button('cancel', 'Cancel', safeRun ? 'esc' : '↵', !safeRun);
    const tests = run && button('run', failed ? 'Run again' : id === 'running' ? 'Wait for the tests' : 'Run the tests first', safeRun ? '↵' : '', safeRun);
    const submit = button('submit', 'Submit anyway', '⌘↵');
    // What Enter does is always the last one, in the corner.
    dialog.innerHTML = html`<div><header><h2>Submit this code?</h2><p>${text}</p></header><footer>${safeRun ? [cancel, submit, tests] : [tests, submit, cancel]}</footer></div>`;
    this.choice = 'cancel';
    return new Promise((resolve) => {
      dialog.addEventListener('close', () => {
        this.panel.editor.focus();
        resolve(this.choice);
      }, { once: true });
      dialog.showModal();
      dialog.querySelector('[autofocus]').focus();
    });
  }

  createDialog() {
    this.dialog = Object.assign(document.createElement('dialog'), { className: 'dialog cfse-guard', id: 'cfse-guard' });
    this.dialog.setAttribute('aria-label', 'Submit this code?');
    const choose = (choice) => {
      this.choice = choice;
      this.dialog.close();
    };
    this.dialog.addEventListener('click', (e) => {
      const button = e.target.closest('[data-choice]');
      if (button) choose(button.dataset.choice);
    });
    this.dialog.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return;
      e.preventDefault();
      // Holding the shortcut a little too long is not a second press.
      if (!e.repeat) choose('submit');
    });
    this.panel.app.append(this.dialog);
  }
}

export function submitGuard(panel) {
  return new SubmitGuard(panel);
}
