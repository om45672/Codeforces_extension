import { installCmd } from '../state/defaults.js';
import { HAS_RUNNER, TERMINAL, keyLabel } from '../state/platform.js';
import { saveCustomTests } from '../state/storage.js';
import { ConsolePane } from './consolePane.js';
import { renderDiffHtml } from './diffView.js';
import { copyFrom, formatBytes, html, icon, iconButton, raw, replay } from './dom.js';

const VERDICTS = {
  AC: { label: 'Passed', icon: 'circleCheck' },
  WA: { label: 'Wrong answer', icon: 'circleX' },
  TLE: { label: 'Time limit exceeded', icon: 'clock' },
  MLE: { label: 'Memory limit exceeded', icon: 'memory' },
  OLE: { label: 'Output limit exceeded', icon: 'warning' },
  RE: { label: 'Runtime error', icon: 'bug' },
  CE: { label: 'Compilation error', icon: 'circleX' },
  WARN: { label: 'Warnings', icon: 'warning' },
  RAN: { label: 'Finished', icon: 'info' },
  RUNNING: { label: 'Running', icon: 'loader' },
};
const LOG = 'log';
/** Everything a run needs goes to the local runner in one request of at most 8 MB. */
const MAX_EXPECTED_CHARS = 4_000_000;
const IDLE = `${keyLabel("⌘'")} runs your code on these tests`;
const CONSOLE_IDLE = `${keyLabel("⌘'")} runs your code, and you type its input`;
/** Test data ends with a newline. The fields hide it, because it looks like an empty line there. */
const forField = (text) => text.replace(/\n$/, '');
const fromField = (text) => (text && !text.endsWith('\n') ? `${text}\n` : text);
/** The pane that ran something last. Only its long outputs are still there. */
let lastToRun = null;
const isFailure = (verdict) => Boolean(verdict) && !['AC', 'RAN', 'RUNNING'].includes(verdict);

export const mark = (verdict) => {
  const { icon: name } = VERDICTS[verdict] || { icon: 'circleDashed' };
  return verdict === 'RUNNING' ? html`<span class="cfse-spin" style="display:grid">${icon(name)}</span>` : icon(name);
};

const block = (kind, title, buttons, content) => html`
  <div class="cfse-io" data-io="${kind}">
    <header><span>${title}</span>${buttons}${iconButton('copy', 'Copy', 'data-do="copy"')}</header>
    ${content}
  </div>`;

const ITEM_SHELL = (name, buttons, body) => html`
  <div class="cfse-test-head">
    <button type="button" class="cfse-test-toggle" data-do="toggle"><span class="cfse-mark"></span><span class="cfse-test-name">${name}</span><span class="cfse-test-meta"></span></button>
    ${buttons}
  </div>
  <div class="cfse-test-body"><div><div class="cfse-ios">${body}</div></div></div>`;

/** The list of tests, their results and the run that produces them. For interactive problems a console takes the place of the list. */
export class TestsPane {
  constructor(panel, el, tests) {
    this.panel = panel;
    this.el = el;
    this.tests = tests; // [{ id, name, input, expected, isSample }]
    this.results = new Map(); // test id -> last event from the runner
    this.plainView = new Map(); // test id -> true: only the output, false: compared with the expected one
    this.items = new Map(); // test id -> element
    this.open = new Set(tests.slice(0, 1).map((t) => t.id)); // unfolded, when the pane is beside the editor
    this.activeId = tests[0]?.id || null; // the selected tab, when it is below
    this.log = null; // { verdict, title, text, diagnostics }
    this.runId = null;
    this.targets = []; // what the current run covers
    this.list = el.querySelector('.cfse-list');
    this.strip = el.querySelector('.cfse-strip');
    this.score = el.querySelector('.cfse-score');
    this.text = el.querySelector('.cfse-tests-text');
    this.console = new ConsolePane(this, panel.$('console'));
    el.addEventListener('click', (e) => this.onClick(e));
    el.addEventListener('input', (e) => this.onInput(e));
    this.render();
    this.renderReset();
  }

  get(id) {
    return this.tests.find((t) => t.id === id);
  }

  save() {
    this.renderReset();
    return saveCustomTests(this.panel.problem.key, this.tests);
  }

  /** Going back to the samples is only offered when something differs from them. */
  renderReset() {
    const { samples } = this.panel.problem;
    this.panel.$('reset-tests').hidden = !samples.length || JSON.stringify(this.tests) === JSON.stringify(samples);
  }

  /** Switches between the tests and the console. The tests are kept either way. */
  setConsole(on) {
    if (on === this.console.on) return;
    if (this.runId) this.cancel();
    this.console.setOn(on);
    this.el.classList.toggle('console', on);
    this.el.setAttribute('aria-label', on ? 'Console' : 'Tests');
    this.panel.$('tests-heading').textContent = on ? 'Console' : 'Tests';
    this.setLog(null);
    this.say(on ? CONSOLE_IDLE : IDLE);
    this.render();
  }

  // ---- Drawing ----

  render() {
    const log = this.log ? [LOG] : [];
    const tests = this.console.on ? [] : this.tests.map((t) => t.id);
    // What stopped the run comes before the tests, mere warnings after them.
    const ids = this.blocked() ? [...log, ...tests] : [...tests, ...log];
    for (const [id, item] of this.items) {
      if (ids.includes(id)) continue;
      item.remove();
      this.items.delete(id);
    }
    if (!ids.includes(this.activeId)) this.activeId = ids[0] || null;
    ids.forEach((id, i) => {
      if (!this.items.has(id)) this.items.set(id, this.createItem(id));
      const item = this.items.get(id);
      if (this.list.children[i] !== item) this.list.insertBefore(item, this.list.children[i] || null);
      this.updateItem(id);
    });
    this.el.querySelector('.cfse-empty').hidden = this.console.on || ids.length > 0;
    this.el.querySelector('.cfse-tests-status').hidden = !this.console.on && ids.length === 0;
    this.renderSummary();
  }

  /** The verdict that kept the tests from running, such as CE. */
  blocked() {
    return this.log && this.log.verdict !== 'WARN' ? this.log.verdict : '';
  }

  createItem(id) {
    const item = document.createElement('article');
    item.className = 'cfse-test';
    item.dataset.id = id;
    if (id === LOG) {
      item.innerHTML = ITEM_SHELL('', '', '');
      return item;
    }
    const test = this.get(id);
    const area = (label) => html`<textarea class="cfse-well" spellcheck="false" aria-label="${label} of ${test.name}" placeholder="${label === 'Input' ? 'What your program reads' : 'Leave empty to just see the output'}"></textarea>`;
    item.innerHTML = ITEM_SHELL(
      test.name,
      [iconButton('play', `Run ${test.name} only`, 'data-do="run"'), iconButton('trash', `Delete ${test.name}`, 'data-do="remove" data-danger')],
      html`<p class="cfse-reason" hidden></p>
        ${block('input', 'Input', '', area('Input'))}
        ${block('expected', 'Expected output', '', area('Expected output'))}
        <div data-slot="actual" hidden></div>
        <div data-slot="stderr" hidden></div>`
    );
    item.querySelector('[data-io="input"] textarea').value = forField(test.input);
    item.querySelector('[data-io="expected"] textarea').value = forField(test.expected);
    return item;
  }

  updateItem(id) {
    const item = this.items.get(id);
    const verdict = id === LOG ? this.log.verdict : this.results.get(id)?.verdict || '';
    const changed = item.dataset.verdict !== verdict;
    item.dataset.verdict = verdict;
    item.classList.toggle('open', this.open.has(id));
    item.classList.toggle('active', id === this.activeId);
    item.querySelector('.cfse-test-toggle').setAttribute('aria-expanded', String(this.open.has(id)));
    if (changed) {
      const markEl = item.querySelector('.cfse-mark');
      markEl.innerHTML = mark(verdict);
      markEl.classList.remove('landed');
      if (verdict && verdict !== 'RUNNING') replay(markEl, 'landed');
    }
    if (id === LOG) this.updateLog(item);
    else this.updateResult(item, this.get(id), this.results.get(id));
  }

  updateResult(item, test, result) {
    const done = Boolean(result && result.verdict !== 'RUNNING');
    const failed = isFailure(result?.verdict);
    const time = done && Number.isFinite(result.elapsedMs) ? `${result.elapsedMs} ms` : '';
    item.querySelector('.cfse-test-meta').textContent = result?.judgeFailed ? 'Not judged' : failed ? [result.verdict, time].filter(Boolean).join(' · ') : time;

    const reason = item.querySelector('.cfse-reason');
    reason.hidden = !failed;
    if (failed) reason.textContent = result.reason || VERDICTS[result.verdict]?.label || result.verdict;

    const actual = item.querySelector('[data-slot="actual"]');
    actual.hidden = !done;
    if (done) {
      const canDiff = Boolean(test.expected);
      const plain = !canDiff || (this.plainView.get(test.id) ?? result.verdict !== 'WA');
      const button = (action, label, tip) => html`<button type="button" class="btn" data-variant="ghost" data-size="xs" data-do="${action}" data-tip="${tip}">${label}</button>`;
      actual.innerHTML = block(
        'actual',
        html`${plain ? 'Output' : 'Difference'} <small>${formatBytes(result.memoryBytes)}</small>`,
        [
          canDiff && (plain ? button('view', 'Show diff', 'Compare with the expected output') : button('view', 'Show output', 'Only what your program printed')),
          !canDiff && result.actual && button('accept', 'Use as expected', 'Makes this the expected output of the test'),
        ],
        plain
          ? html`<pre class="cfse-well ${failed && result.verdict !== 'WA' ? 'bad' : ''}">${result.actual || '(no output)'}</pre>`
          : raw(renderDiffHtml(test.expected, result.actual || ''))
      );
    }

    const stderr = item.querySelector('[data-slot="stderr"]');
    stderr.hidden = !(done && result.stderr?.trim());
    if (!stderr.hidden) stderr.innerHTML = block('stderr', 'Debug output', '', html`<pre class="cfse-well log">${result.stderr}</pre>`);
  }

  updateLog(item) {
    const { title, text, diagnostics } = this.log;
    item.querySelector('.cfse-test-name').textContent = title;
    item.querySelector('.cfse-test-meta').textContent = this.isOutdated() ? 'Earlier code' : '';
    item.querySelector('.cfse-ios').innerHTML = html`
      ${diagnostics.length > 0 && html`<div class="cfse-diags">${diagnostics.map((d) => html`
        <button type="button" class="${['error', 'warning'].includes(d.severity) ? d.severity : 'info'}" data-line="${d.line}" data-column="${d.col || 1}"><b>${d.line}:${d.col || 1}</b><span>${d.message}</span></button>`)}</div>`}
      ${text && html`<details ${diagnostics.length ? '' : 'open'}><summary>${diagnostics.length ? 'Full compiler output' : 'Details'}</summary>${block('log', 'Output', '', html`<pre class="cfse-well" style="white-space:pre-wrap">${text}</pre>`)}</details>`}`;
  }

  renderSummary() {
    const verdicts = this.tests.map((t) => this.results.get(t.id)?.verdict || '');
    const passed = verdicts.filter((v) => v === 'AC').length;
    const failed = verdicts.find(isFailure);
    const finished = verdicts.some((v) => v && v !== 'RUNNING');
    this.score.textContent = finished ? `${passed}/${this.tests.length}` : this.tests.length || '';
    this.score.dataset.verdict = failed || (passed && passed === this.tests.length ? 'AC' : '');
    this.strip.dataset.verdict = this.blocked();
    if (this.strip.children.length !== this.tests.length) {
      this.strip.innerHTML = html`${this.tests.map(() => html`<button type="button"></button>`)}`;
    }
    this.tests.forEach((t, i) => {
      const segment = this.strip.children[i];
      const label = verdicts[i] ? `${t.name}: ${VERDICTS[verdicts[i]]?.label || verdicts[i]}` : t.name;
      Object.assign(segment.dataset, { jump: t.id, verdict: verdicts[i], tip: label });
      segment.setAttribute('aria-label', label);
    });
  }

  /** The line under the progress strip, coloured when it announces a verdict. */
  say(text, verdict = '') {
    this.said = { text, verdict };
    this.isOld = this.isOutdated();
    const shown = this.isOld ? `Earlier code · ${text}` : text;
    this.text.textContent = shown;
    this.text.title = shown;
    this.text.dataset.verdict = this.isOld ? '' : verdict;
  }

  /** Whether what is shown is about other code than the one in the editor. */
  isOutdated() {
    const { text, verdict } = this.said || {};
    if (this.runId || !this.current || !text || [IDLE, CONSOLE_IDLE].includes(text) || !(verdict || this.log || this.results.size)) return false;
    return this.current.code !== this.panel.editor.getValue() || this.current.language !== this.panel.settings.language;
  }

  /** The code changed. Results stay, but an error that is no longer there must not look like one of this code. */
  onCodeChange() {
    if (this.isOutdated() === Boolean(this.isOld)) return;
    this.say(this.said.text, this.said.verdict);
    if (this.items.has(LOG)) this.updateItem(LOG);
  }

  /** Unfolds a test (or the log), selects its tab and brings it into view. */
  show(id, { scroll = true } = {}) {
    this.panel.setMinimized(false);
    this.open.add(id);
    this.activeId = id;
    this.render();
    if (scroll) this.items.get(id)?.querySelector('.cfse-test-head').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  // ---- Editing ----

  onClick(e) {
    const line = e.target.closest('[data-line]');
    if (line) this.panel.editor.goToLine(Number(line.dataset.line), Number(line.dataset.column));
    const jump = e.target.closest('[data-jump]');
    if (jump) this.show(jump.dataset.jump);
    const button = e.target.closest('.cfse-test [data-do]');
    if (button) this[button.dataset.do](button.closest('.cfse-test').dataset.id, button);
  }

  onInput(e) {
    const test = this.get(e.target.closest('.cfse-test')?.dataset.id);
    const field = e.target.closest('[data-io]')?.dataset.io;
    if (!test || !['input', 'expected'].includes(field)) return;
    test[field] = fromField(e.target.value);
    this.save();
  }

  toggle(id) {
    this.activeId = id;
    if (this.panel.isSide()) {
      if (this.open.has(id)) this.open.delete(id);
      else this.open.add(id);
    }
    this.render();
  }

  view(id) {
    this.plainView.set(id, !(this.plainView.get(id) ?? this.results.get(id).verdict !== 'WA'));
    this.updateItem(id);
  }

  copy(id, button) {
    const io = button.closest('[data-io]').dataset.io;
    const result = this.results.get(id);
    const text = { input: this.get(id)?.input, expected: this.get(id)?.expected, actual: result?.actual, stderr: result?.stderr, log: this.log?.text }[io];
    return copyFrom(button, text || '');
  }

  /** The runner only sends the start of a very long output along. This gets all of it, or explains why not. */
  async fullOutput(id) {
    const { actual, actualTruncated } = this.results.get(id);
    if (!actualTruncated) return actual;
    const res = lastToRun === this
      ? await this.panel.daemon(`/run/output?testId=${encodeURIComponent(id)}`, null, { builtin: this.current?.builtin })
      : { ok: false, error: 'The full output is gone. Run the test again.' };
    if (res?.ok && res.output.length <= MAX_EXPECTED_CHARS) return res.output;
    this.panel.toast({
      title: 'This output is too long to keep',
      description: res?.ok ? 'Expected outputs can have up to 4 million characters.' : res?.error,
      category: 'warning',
    });
    return null;
  }

  async accept(id) {
    const test = this.get(id);
    const output = await this.fullOutput(id);
    if (output === null) return;
    test.expected = output;
    this.items.get(id).querySelector('[data-io="expected"] textarea').value = forField(test.expected);
    this.results.set(id, { ...this.results.get(id), verdict: 'AC' });
    this.save();
    this.render();
  }

  async add(fields = {}) {
    const number = this.tests.filter((t) => !t.isSample && !t.splitFrom).length + 1;
    const test = { id: `custom-${Date.now()}`, name: `Custom ${number}`, input: '', expected: '', isSample: false, ...fields };
    this.tests.push(test);
    if (this.console.on) {
      this.panel.toast({ title: `${test.name} is kept with the tests`, description: 'Turn off “Type the input myself” in the menu over the console to see it.' });
      await this.save();
      return;
    }
    this.show(test.id);
    this.items.get(test.id).querySelector('textarea').focus({ preventScroll: true });
    await this.save();
  }

  /** Swaps in another list of tests; the toast can bring the old one back. */
  replaceTests(next, message) {
    const before = { tests: this.tests, results: this.results };
    const apply = ({ tests, results }) => {
      this.tests = tests;
      this.results = results;
      for (const item of this.items.values()) item.remove();
      this.items.clear();
      if (!tests.some((t) => results.has(t.id))) this.say(IDLE);
      this.render();
      this.save();
    };
    apply({ tests: next, results: new Map(this.results) });
    this.panel.toast({ title: message, undo: () => apply(before) });
  }

  remove(id) {
    this.replaceTests(this.tests.filter((t) => t.id !== id), `${this.get(id).name} deleted`);
  }

  resetToSamples() {
    this.replaceTests(this.panel.problem.samples.map((s) => ({ ...s })), 'Back to the samples of this problem');
    this.results.clear();
    this.render();
  }

  // ---- Running ----

  setLog(log) {
    this.log = log && { text: '', diagnostics: [], ...log };
    if (!log) this.open.delete(LOG);
  }

  async run(onlyId = null) {
    if (this.runId) return;
    const inConsole = this.console.on;
    if (inConsole) onlyId = null;
    const targets = inConsole ? [] : onlyId ? [this.get(onlyId)] : [...this.tests];
    if (!inConsole && !targets.length) {
      this.add();
      this.panel.toast({ title: 'Add an input first', description: 'Your program needs something to read.' });
      return;
    }
    const { panel } = this;
    const { settings, problem } = panel;
    const code = panel.editor.getValue();
    const runId = `run_${Date.now()}`;
    this.runId = runId;
    this.lastRunId = runId;
    lastToRun = this;
    this.targets = targets;
    panel.setMinimized(false);
    panel.editor.clearDiagnostics();
    panel.setRunning(true);
    this.setLog(null);
    if (inConsole) this.console.clear();
    else if (!onlyId) this.results.clear();
    for (const t of targets) this.results.set(t.id, { verdict: 'RUNNING' });
    if (onlyId) this.open.add(onlyId);
    this.render();
    this.say('Compiling…');
    this.current = { code, language: settings.language, onlyId };
    panel.offered = false;
    panel.features.emit('onRunStart', this.current);
    await panel.saveDraftNow();
    if (settings.autoSaveToDisk && panel.hostReady) panel.saveToDisk(code);
    // Something may have been started since the page was opened
    if (!panel.runsOn()) await panel.pingHost();
    const builtin = panel.runsOn() === 'builtin';
    this.current.builtin = builtin;

    const res = await panel.send({
      type: 'cfse:native-run',
      builtin,
      payload: await panel.features.pipe('runRequest', {
        runId,
        language: settings.language,
        code,
        tests: targets.map(({ id, input, expected }) => ({ id, input, expected })),
        console: inConsole,
        timeLimitMs: problem.timeLimitMsOverride || problem.timeLimitMs || 2000,
        memoryLimitMb: problem.memoryLimitMbOverride || problem.memoryLimitMb || 256,
        compareMode: settings.compareMode || 'tokens',
        floatEps: Number(settings.floatEps) || 1e-6,
        settings: Object.fromEntries(['cppCompiler', 'cppStd', 'cCompiler', 'cStd', 'pythonBin', 'compileFlags', 'defineLocal', 'debugMode'].map((k) => [k, settings[k]])),
      }),
    });
    if (!res?.ok && this.runId === runId) this.hostFailed(res?.error || `The ${builtin ? 'built-in compiler' : 'local runner'} did not answer.`);
  }

  async cancel() {
    await this.panel.send({ type: 'cfse:native-cancel' });
    this.finish('Cancelled');
  }

  /** Ends the run. Tests that never got a result go back to not having one. */
  finish(text, verdict = '', completed = false) {
    this.runId = null;
    this.console.stop();
    for (const [id, r] of this.results) if (r.verdict === 'RUNNING') this.results.delete(id);
    this.panel.setRunning(false);
    this.say(text, verdict);
    this.render();
    this.panel.features.emit('onRunDone', { ...this.current, completed, passed: completed && verdict === 'AC', tests: this.console.on ? [] : this.tests, results: this.results });
  }

  /** The runner cannot be reached, or went away in the middle of a run. */
  async hostFailed(text) {
    this.panel.runnerWanted = true;
    await this.panel.pingHost();
    if (this.panel.runsOn()) {
      this.setLog({ verdict: 'RE', title: 'The run was interrupted', text });
      this.finish('Interrupted', 'RE');
      this.show(LOG);
    } else {
      this.finish(HAS_RUNNER ? 'The local runner is off' : 'Tests cannot run on this system', 'CE');
      replay(this.panel.$('banner'), 'nudge');
    }
  }

  runnerAnswered() {
    if (!this.current?.builtin) this.panel.setHost(true);
  }

  /** Events streamed from the local runner or the built-in compiler. */
  onEvent(ev) {
    if (!ev || !this.runId || (ev.runId && ev.runId !== this.runId)) return;
    const handler = {
      host_error: () => this.hostFailed(ev.error || 'The connection to the local runner was lost.'),
      compile_start: () => this.say(`Compiling with ${ev.compiler}…`),
      compile_error: () => {
        // The checker does not compile. Its lines are not lines of the solution.
        if (ev.part) {
          this.runnerAnswered();
          this.setLog({ verdict: 'CE', title: `The ${ev.part} does not compile`, text: ev.output || 'Compilation failed.' });
          this.finish(`The ${ev.part} does not compile`, 'CE');
          this.show(LOG);
          return;
        }
        const diagnostics = ev.diagnostics || [];
        const errors = diagnostics.filter((d) => d.severity === 'error').length;
        this.runnerAnswered();
        this.panel.editor.setDiagnostics(diagnostics);
        this.setLog({ verdict: 'CE', title: 'Compilation error', text: ev.output || 'Compilation failed.', diagnostics });
        this.finish(errors ? `Does not compile · ${errors} error${errors > 1 ? 's' : ''}` : 'Does not compile', 'CE');
        this.show(LOG);
      },
      compile_done: () => {
        this.runnerAnswered();
        if (ev.diagnostics?.length) this.panel.editor.setDiagnostics(ev.diagnostics);
        if (ev.warnings) this.setLog({ verdict: 'WARN', title: 'Compiler warnings', text: ev.warnings, diagnostics: ev.diagnostics || [] });
        this.say('Running…');
        this.render();
      },
      test_start: () => {
        this.results.set(ev.testId, { verdict: 'RUNNING' });
        this.say(`Running ${this.get(ev.testId)?.name || `test ${ev.index + 1}`}…`);
        this.render();
      },
      test_result: () => {
        this.results.set(ev.testId, ev);
        if (ev.verdict === 'WA') this.plainView.delete(ev.testId);
        if (ev.diagnostics?.length) this.panel.editor.setDiagnostics(ev.diagnostics);
        this.render();
      },
      console_start: () => {
        this.say('Running. Type its input below.');
        this.console.start();
      },
      console_output: () => this.console.print(ev.parts),
      console_end: () => {
        const cost = [Number.isFinite(ev.elapsedMs) && `${ev.elapsedMs} ms`, formatBytes(ev.memoryBytes)].filter(Boolean).join(' · ');
        if (ev.diagnostics?.length) this.panel.editor.setDiagnostics(ev.diagnostics);
        if (ev.verdict === 'RAN') this.finish(['Finished', cost].filter(Boolean).join(' · '), '', true);
        else this.finish(ev.verdict === 'RE' ? `Runtime error · ${ev.reason}` : ev.reason, ev.verdict, true);
      },
      run_complete: () => {
        // A runner from before the console has run no tests at all.
        if (this.console.on) {
          this.setLog({ verdict: 'WARN', title: 'The local runner is out of date', text: `Update it once in ${TERMINAL}, then run your code again:\n${installCmd()}` });
          this.finish('The local runner is out of date', 'WARN');
          this.show(LOG);
          return;
        }
        const cost = [`${ev.maxTimeMs ?? 0} ms`, formatBytes(ev.maxMemoryBytes)].filter(Boolean).join(' · ');
        const failed = this.targets.find((t) => isFailure(this.results.get(t.id)?.verdict));
        if (failed) {
          const { verdict } = this.results.get(failed.id);
          const label = this.results.get(failed.id).judgeFailed ? 'Not judged' : `${VERDICTS[verdict].label} on ${failed.name}`;
          this.finish(label, verdict, true);
          this.show(failed.id);
          return;
        }
        const passed = this.targets.every((t) => this.results.get(t.id)?.verdict === 'AC');
        this.finish(`${!passed ? 'Finished' : this.targets.length > 1 ? 'All passed' : 'Passed'} · ${cost}`, passed ? 'AC' : '', true);
        if (this.tests.every((t) => this.results.get(t.id)?.verdict === 'AC')) this.panel.suggestSubmit();
      },
      run_cancelled: () => this.finish('Cancelled'),
      run_error: () => {
        this.setLog({ verdict: 'RE', title: 'Runner error', text: ev.error || 'Unknown error' });
        this.finish('Runner error', 'RE');
        this.show(LOG);
      },
    }[ev.type];
    handler?.();
  }
}
