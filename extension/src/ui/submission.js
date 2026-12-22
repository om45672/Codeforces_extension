import { CodeEditor } from '../editor/codeEditor.js';
import { LANGUAGES, pickBestCfProgramType } from '../state/defaults.js';
import { saveCachedCfCompilers } from '../state/storage.js';
import { fetchSubmissionDetails, startVerdictPolling } from '../cf/submitter.js';
import { renderDiffHtml } from './diffView.js';
import { copyFrom, formatBytes, formatDuration, html, icon, iconButton, raw } from './dom.js';
import { mark } from './testsPane.js';

/** What the extension could not finish by itself, and what the user should do about it. */
const NEEDS_USER = {
  prefilled: { title: 'Ready in the submit tab', detail: 'Your code is filled in. Press Submit there.' },
  login_required: { title: 'Log in to Codeforces', detail: 'Use the tab that just opened, then submit again.' },
  verification_required: { title: 'Codeforces wants to verify you', detail: 'Finish it in the tab that just opened. Your code is already filled in.' },
};

function verdictOf(text) {
  const t = (text || '').toLowerCase();
  const found = [['accepted', 'AC'], ['wrong', 'WA'], ['time', 'TLE'], ['memory', 'MLE'], ['compilation', 'CE'], ['runtime', 'RE']].find(([word]) => t.includes(word));
  return found ? found[1] : '';
}

const section = (title, content) => html`<div class="cfse-io"><header><span>${title}</span></header>${content}</div>`;
const pre = (text, className = '') => html`<pre class="cfse-well ${className}">${text}</pre>`;

/** Sends the code to Codeforces, follows the verdict and shows what the judge says about it. */
export class Submission {
  constructor(panel, slot, dialog) {
    this.panel = panel;
    this.slot = slot;
    this.dialog = dialog;
    this.state = null; // { running, verdict, title, detail, url, id }
    this.sending = false;
    slot.addEventListener('click', (e) => {
      const action = e.target.closest('[data-do]')?.dataset.do;
      if (action === 'details') this.openDetails();
      if (action === 'dismiss') this.set(null);
    });
    dialog.addEventListener('click', (e) => this.onDialogClick(e));
    dialog.addEventListener('close', () => { this.source?.destroy(); this.source = null; });
  }

  set(state) {
    this.state = state;
    this.panel.setBusy('submit', Boolean(state?.running));
    if (!state) {
      this.slot.innerHTML = '';
      return;
    }
    const { running, verdict = '', title, detail, url, id } = state;
    const signature = `${running}:${verdict}`;
    // Keep the card while it only changes its words, so its entrance does not replay.
    if (this.slot.dataset.signature !== signature || !this.slot.firstElementChild) {
      this.slot.innerHTML = html`<div class="cfse-sub" data-verdict="${verdict}" data-state="${running ? 'running' : 'done'}" role="status">
        <span class="cfse-mark ${running ? '' : 'landed'}">${running ? mark('RUNNING') : verdict ? mark(verdict) : icon('info')}</span><b></b><small></small><div></div>
      </div>`;
      this.slot.dataset.signature = signature;
    }
    this.slot.querySelector('b').textContent = title;
    this.slot.querySelector('b').title = title;
    this.slot.querySelector('small').textContent = detail || '';
    this.slot.querySelector('.cfse-sub > div').innerHTML = html`
      ${id && !running && iconButton('eye', 'See tests and code', 'data-do="details"')}
      ${url && html`<a class="btn" data-variant="ghost" data-size="icon-sm" href="${url}" target="_blank" rel="noopener noreferrer" data-tip="Open on Codeforces" aria-label="Open on Codeforces">${icon('external')}</a>`}
      ${!running && iconButton('close', 'Dismiss', 'data-do="dismiss"')}`;
  }

  setSending(on) {
    this.sending = on;
    this.panel.$('submit').disabled = on;
  }

  async submit() {
    const { panel } = this;
    const { settings, problem } = panel;
    if (this.sending) return;
    const code = panel.editor.getValue();
    if (!code.trim()) {
      panel.toast({ title: 'There is no code to submit yet' });
      return;
    }
    this.polling?.abort();
    this.setSending(true);
    panel.setMinimized(false);
    this.set({ running: true, title: 'Submitting…', detail: 'Using your Codeforces login' });
    await panel.saveDraftNow();

    const { language } = settings;
    const res = await panel.send({
      type: 'cfse:submit',
      job: {
        submitUrl: problem.submitUrl,
        submissionBaseUrl: problem.submissionBaseUrl,
        contestId: problem.contestId,
        index: problem.index,
        code,
        programTypeId: pickBestCfProgramType(panel.cfCompilers, language, settings.programTypeByLang?.[language] || ''),
        matchPatterns: (LANGUAGES[language] || LANGUAGES.cpp).cfMatchPatterns.map((r) => r.source),
        submitMode: settings.submitMode || 'background',
      },
    });
    if (!res?.ok) this.fail(res?.error);
  }

  fail(message) {
    this.setSending(false);
    this.set({ verdict: 'WA', title: 'Could not submit', detail: message || 'Please try again.', url: this.panel.problem.submitUrl });
  }

  /** Progress reported by the background worker while it fills in and sends the form. */
  onEvent(ev) {
    if (!ev) return;
    if (ev.compilers?.length) {
      this.panel.cfCompilers = ev.compilers;
      saveCachedCfCompilers(ev.compilers);
    }
    if (ev.status === 'opening' || ev.status === 'submitting') {
      this.set({ running: true, title: 'Submitting…', detail: ev.message });
      return;
    }
    if (ev.status === 'error') {
      this.fail(ev.message);
      return;
    }
    this.setSending(false);
    if (NEEDS_USER[ev.status]) this.set({ verdict: ev.status === 'prefilled' ? 'RAN' : 'TLE', ...NEEDS_USER[ev.status] });
    if (ev.status === 'submitted') this.follow(ev.submissionId || null);
  }

  follow(id) {
    const { panel } = this;
    const { problem } = panel;
    const url = id ? `${problem.submissionBaseUrl}/${id}` : problem.mySubmissionsUrl;
    this.set({ running: true, title: 'In queue', detail: id ? `Submission ${id}` : 'Waiting for the judge', url });
    this.polling = new AbortController();
    startVerdictPolling({
      problem,
      submissionId: id,
      signal: this.polling.signal,
      onUpdate: (status) => {
        const verdict = status.terminal && !['idle', 'running'].includes(status.cls) ? status.cls.toUpperCase() : '';
        const cost = [status.timeMs !== null && status.timeMs !== undefined && `${status.timeMs} ms`, formatBytes(status.memoryBytes)];
        const accepted = verdict === 'AC';
        const solvedIn = accepted ? panel.stopwatch.solve() : 0;
        this.set({
          running: !status.terminal,
          verdict,
          title: status.label,
          detail: [...cost, solvedIn > 0 && `solved in ${formatDuration(solvedIn)}`].filter(Boolean).join(' · ') || (status.submissionId ? `Submission ${status.submissionId}` : ''),
          url: status.url || url,
          id: status.submissionId || id,
        });
        if (accepted) panel.celebrate();
        else if (verdict && panel.settings.openSubmissionOnFail) panel.send({ type: 'cfse:open-url', url: status.url || url });
      },
    });
  }

  // ---- Details ----

  async openDetails() {
    const { url, id, title } = this.state;
    const body = this.dialog.querySelector('.cfse-details-body');
    this.dialog.querySelector('h2').textContent = `Submission ${id}`;
    this.dialog.querySelector('a.btn').href = url;
    this.dialog.querySelector('.cfse-verdict').textContent = title;
    this.dialog.querySelector('.cfse-verdict').dataset.verdict = this.state.verdict || '';
    body.innerHTML = html`<div class="cfse-empty"><span class="cfse-mark">${mark('RUNNING')}</span><p>Loading it from Codeforces…</p></div>`;
    this.dialog.showModal();
    try {
      this.details = await fetchSubmissionDetails(url);
      this.renderDetails(body);
    } catch (err) {
      body.innerHTML = html`<div class="cfse-empty">${icon('cloud')}<b>Codeforces did not show this submission</b><p>${err.message}. You can still open it in a tab.</p></div>`;
    }
  }

  renderDetails(body) {
    const { tests, compilerMessage, source, verdict, time, memory } = this.details;
    if (verdict) {
      const badge = this.dialog.querySelector('.cfse-verdict');
      badge.textContent = [verdict, time, memory].filter(Boolean).join(' · ');
      badge.dataset.verdict = verdictOf(verdict);
    }
    const firstBad = tests.findIndex((t) => t.verdict && t.verdict !== 'OK');
    const tabs = [
      ['tests', `Tests${tests.length ? ` (${tests.length})` : ''}`, tests.length > 0],
      ['compiler', 'Compiler', Boolean(compilerMessage)],
      ['code', 'Code', true],
    ].filter(([, , shown]) => shown);
    const selected = tests.length ? 'tests' : compilerMessage ? 'compiler' : 'code';
    const panels = {
      tests: html`${tests.map((t, i) => html`
        <details class="cfse-judge" ${i === Math.max(0, firstBad) ? 'open' : ''}>
          <summary><span class="cfse-mark" data-verdict="${t.verdict === 'OK' ? 'AC' : t.verdict ? 'WA' : ''}">${mark(t.verdict === 'OK' ? 'AC' : t.verdict ? 'WA' : '')}</span><b>Test ${t.index}</b><small>${t.verdict && t.verdict !== 'OK' ? t.verdict.replaceAll('_', ' ').toLowerCase() : ''}</small>
            ${t.input && html`<button type="button" class="btn" data-variant="outline" data-size="sm" data-add="${i}">${icon('plus')}Add to my tests</button>`}</summary>
          <div class="cfse-ios">
            ${t.input && section('Input', pre(t.input))}
            ${t.answer && t.output ? section('Difference', raw(renderDiffHtml(t.answer, t.output))) : [t.output && section('Your output', pre(t.output)), t.answer && section('Expected output', pre(t.answer))]}
            ${t.checker && section('Checker', pre(t.checker, 'log'))}
          </div>
        </details>`)}`,
      compiler: pre(compilerMessage || '', 'log'),
      code: source ? html`<div class="cfse-field-editor"></div>` : html`<div class="cfse-empty">${icon('code')}<b>The code is not visible here</b><p>Open the submission on Codeforces to see it.</p></div>`,
    };
    body.innerHTML = html`
      ${!tests.length && html`<p class="cfse-note" style="padding:12px 18px 0">Codeforces hides the tests of this submission, which it does during contests and in some gyms.</p>`}
      <div class="tabs cfse-details-tabs">
        <nav role="tablist" data-variant="line" aria-orientation="horizontal">${tabs.map(([id, label]) => html`<button type="button" role="tab" id="cfse-details-${id}" aria-controls="cfse-details-${id}-panel" aria-selected="${id === selected}">${label}</button>`)}</nav>
        ${tabs.map(([id]) => html`<div role="tabpanel" id="cfse-details-${id}-panel" aria-labelledby="cfse-details-${id}" ${id === selected ? '' : 'hidden'}>${panels[id]}</div>`)}
        ${source && html`<button type="button" class="btn cfse-copy-source" data-variant="ghost" data-size="sm">${icon('copy')}Copy code</button>`}
      </div>`;
    this.panel.startComponents(body);
    const holder = body.querySelector('.cfse-field-editor');
    if (holder) this.source = new CodeEditor({ parent: holder, initialCode: source, language: this.panel.settings.language, readOnly: true });
  }

  async onDialogClick(e) {
    const copy = e.target.closest('.cfse-copy-source');
    if (copy) copyFrom(copy, this.details.source);
    const add = e.target.closest('[data-add]');
    if (!add) return;
    e.preventDefault();
    const test = this.details.tests[Number(add.dataset.add)];
    this.dialog.close();
    await this.panel.tests.add({ id: `judge-${Date.now()}`, name: `Judge ${test.index}`, input: test.input, expected: test.answer || '' });
  }
}
