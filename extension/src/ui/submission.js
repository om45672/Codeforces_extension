import { CodeEditor } from '../editor/codeEditor.js';
import { LANGUAGES, pickBestCfProgramType } from '../state/defaults.js';
import { saveCachedCompilers } from '../state/storage.js';
import { saysAccepted, startVerdictPolling } from '../cf/submitter.js';
import { renderDiffHtml } from './diffView.js';
import { capital, copyFrom, formatBytes, formatDuration, html, icon, iconButton, prefersReducedMotion, raw } from './dom.js';
import { mark } from './testsPane.js';

/** What the extension could not finish by itself, and what the user should do about it. */
const needsUser = (site) => ({
  prefilled: { title: 'Ready in the submit tab', detail: 'Your code is filled in. Press Submit there.' },
  login_required: { title: `Log in to ${site}`, detail: 'Use the tab that just opened, then submit again.' },
  verification_required: { title: `${capital(site)} wants to verify you`, detail: 'Finish it in the tab that just opened. Your code is already filled in.' },
});

function verdictOf(text) {
  if (saysAccepted(text)) return 'AC';
  const t = (text || '').toLowerCase();
  const found = [['wrong', 'WA'], ['time', 'TLE'], ['memory', 'MLE'], ['compilation', 'CE'], ['runtime', 'RE']].find(([word]) => t.includes(word));
  return found ? found[1] : '';
}

/** Who submitted last. For events that do not say which problem they are about. */
let lastToSubmit = null;
/** The same for each problem: one can have two panels on the OCD site, in a contest and after it. */
const lastToSubmitTo = new Map();

/** Judge -> the number of the newest submission from this page. The judge's own list can lack it for a moment. */
const newestKnown = new Map();

/** That moment is hardly ever longer than this. */
const LIST_LAG_MS = 60 * 1000;
/** Problem -> what was sent to it, from the oldest on that is not in the list yet: [{ job, at, after, skip }], the last two as in `follow`. */
const lastSent = new Map();
const problemId = ({ site, problem }) => `${site.id}:${problem.judgeKey || problem.key}`;

/** With submissions on their way that nobody has seen in the list yet, how to find the next one: after those. Null when there are none. */
function unlistedOf(panel) {
  const sent = lastSent.get(problemId(panel)) || [];
  while (sent.length && (sent[0].job.id || Date.now() - sent[0].at > LIST_LAG_MS)) sent.shift();
  if (!sent.length) return null;
  const [{ after, skip }] = sent;
  return { after, skip: after === null ? 0 : skip + sent.length };
}

const section = (title, content) => html`<div class="cfse-io"><header><span>${title}</span></header>${content}</div>`;
/** Some judges only tell how a test went. */
/** Codeforces cuts long tests off and ends them with "...". */
export const isShortened = (text) => /\.\.\.\s*$/.test(text || '');
const hasContents = (t) => Boolean(t.input || t.output || t.answer || t.checker);
const verdictMark = ({ verdict }) => {
  const shown = verdict === 'OK' ? 'AC' : verdict ? 'WA' : '';
  return html`<span class="cfse-mark" data-verdict="${shown}">${mark(shown)}</span>`;
};
const pre = (text, className = '') => html`<pre class="cfse-well ${className}">${text}</pre>`;

/** Sends the code to the judge, follows the verdict and shows what the judge says about it. */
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
      this.reveal();
    }
    this.slot.querySelector('b').textContent = title;
    this.slot.querySelector('b').title = title;
    this.slot.querySelector('small').textContent = detail || '';
    this.slot.querySelector('.cfse-sub > div').innerHTML = html`
      ${id && !running && iconButton('eye', 'See tests and code', 'data-do="details"')}
      ${url && !this.panel.covered && html`<a class="btn" data-variant="ghost" data-size="icon-sm" href="${url}" target="_blank" rel="noopener noreferrer" data-tip="Open on ${this.panel.site.name}" aria-label="Open on ${this.panel.site.name}">${icon('external')}</a>`}
      ${!running && iconButton('close', 'Dismiss', 'data-do="dismiss"')}`;
  }

  /** The card is above the tests. Brings it into view when it appears and at the verdict, but not away from a test being edited. */
  reveal() {
    if (this.panel.root.activeElement?.closest('.cfse-list textarea, .cfse-list input')) return;
    this.slot.closest('.cfse-tests-body').scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  }

  setSending(on) {
    this.sending = on;
    this.panel.$('submit').disabled = on;
  }

  async submit() {
    const { panel } = this;
    const { settings, problem, site } = panel;
    if (this.sending) return;
    const code = panel.editor.getValue();
    if (!code.trim()) {
      panel.toast({ title: 'There is no code to submit yet' });
      return;
    }
    const { language } = settings;
    this.setSending(true);
    if (!(await panel.features.allow('beforeSubmit', { code, language }))) {
      this.setSending(false);
      return;
    }
    const sentCode = await panel.features.pipe('transformSubmit', code, { language });
    this.job = { id: null, code, sentCode, language, url: '' };
    this.sentAt = Date.now();
    lastToSubmit = this;
    lastToSubmitTo.set(problem.key, this);
    this.stopFollowing();
    panel.setMinimized(false);
    this.set({ running: true, title: 'Submitting…', detail: `Using your login on ${panel.site.name}` });
    await panel.saveDraftNow();

    const res = await panel.send({
      type: 'cfse:submit',
      job: {
        key: problem.key,
        site: site.id,
        siteName: site.name,
        taskId: problem.taskId,
        submitUrl: problem.submitUrl,
        submissionBaseUrl: problem.submissionBaseUrl,
        mySubmissionsUrl: problem.mySubmissionsUrl,
        newestKnown: newestKnown.get(site.id) || 0,
        unlisted: unlistedOf(panel),
        contestId: problem.contestId,
        index: problem.index,
        code: sentCode,
        programTypeId: pickBestCfProgramType(panel.compilers, language, settings[site.languageSetting]?.[language] || '', site.languagePatterns),
        matchPatterns: (LANGUAGES[language] || LANGUAGES.cpp)[site.languagePatterns].map((r) => r.source),
        // The other ways end on a page of the judge
        submitMode: (!panel.covered && settings.submitMode) || 'background',
      },
    });
    if (!res?.ok) this.fail(res?.error);
  }

  fail(message) {
    this.setSending(false);
    this.set({ verdict: 'WA', title: 'Could not submit', detail: message || 'Please try again.', url: this.panel.problem.submitUrl });
  }

  /** Whether an event is about what was submitted here, as several problems can be open on the OCD site. `key` is the one of the job. */
  isMine(key) {
    return Boolean(this.job) && (key ? key === this.panel.problem.key && lastToSubmitTo.get(key) === this : lastToSubmit === this);
  }

  /** Progress reported by the background worker while it fills in and sends the form. */
  onEvent(ev) {
    if (!ev) return;
    if (ev.compilers?.length) {
      this.panel.compilers = ev.compilers;
      saveCachedCompilers(this.panel.site.id, ev.compilers);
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
    const request = needsUser(this.panel.site.name)[ev.status];
    if (request) this.set({ verdict: ev.status === 'prefilled' ? 'RAN' : 'TLE', ...request });
    if (ev.handle) this.panel.problem.handle = ev.handle;
    if (ev.status === 'submitted') this.follow(ev.submissionId || null, ev.after ?? null, ev.skip || 0);
  }

  /** Tells the features which submission the code became, once. */
  reportSubmitted(job, id) {
    if (job.id) return;
    const { site } = this.panel;
    newestKnown.set(site.id, Math.max(newestKnown.get(site.id) || 0, Number(id) || 0));
    Object.assign(job, { id: String(id), url: `${this.panel.problem.submissionBaseUrl}/${id}` });
    this.panel.features.emit('onSubmitted', { ...job });
  }

  /** An earlier submission is followed on until its verdict, only the card is for the new one. Unless it cannot be told from that. */
  stopFollowing() {
    if (this.followed === this.job || !(this.followed?.id || this.isTold)) this.polling?.abort();
    clearTimeout(this.slowTimer);
  }

  /** To find it when its id is not known yet: `after` is the newest submission before it, `skip` how many others were sent in between. */
  follow(id, after = null, skip = 0) {
    const { panel } = this;
    const { problem, site } = panel;
    const { job } = this;
    this.stopFollowing();
    this.followed = job;
    this.isTold = after !== null;
    const sent = lastSent.get(problemId(panel)) || [];
    lastSent.set(problemId(panel), [...sent.filter((each) => each.job !== job), { job, at: Date.now(), after, skip }]);
    const url = id ? `${problem.submissionBaseUrl}/${id}` : problem.mySubmissionsUrl;
    job.url = url;
    if (id) this.reportSubmitted(job, id);
    this.set({ running: true, title: 'In queue', detail: id ? `Submission ${id}` : 'Waiting for the judge', url });
    this.polling = new AbortController();
    if (site.openIfUnjudgedAfterMs && !panel.covered && panel.settings.submitMode !== 'background_open') {
      this.slowTimer = setTimeout(() => {
        if (this.state?.running) panel.send({ type: 'cfse:open-url', url: this.state.url || url });
      }, site.openIfUnjudgedAfterMs);
    }
    startVerdictPolling({
      poll: site.poll,
      minDelay: site.pollDelayMs,
      problem,
      submissionId: id,
      sentAt: this.sentAt,
      after,
      skip,
      signal: this.polling.signal,
      onUpdate: (status) => {
        const isLatest = this.job === job;
        if (status.terminal && isLatest) clearTimeout(this.slowTimer);
        const verdict = status.terminal && !['idle', 'running'].includes(status.cls) ? status.cls.toUpperCase() : '';
        const cost = [status.timeMs !== null && status.timeMs !== undefined && `${status.timeMs} ms`, formatBytes(status.memoryBytes)];
        if (status.submissionId) this.reportSubmitted(job, status.submissionId);
        const accepted = verdict === 'AC';
        const solvedIn = accepted ? panel.stopwatch.solve() : 0;
        if (isLatest) this.set({
          running: !status.terminal,
          verdict,
          title: status.label,
          detail: [...cost, solvedIn > 0 && `solved in ${formatDuration(solvedIn)}`].filter(Boolean).join(' · ') || status.note || (status.submissionId ? `Submission ${status.submissionId}` : ''),
          url: status.url || url,
          id: status.submissionId || id,
        });
        if (verdict) panel.features.emit('onVerdict', { ...job, verdict, label: status.label, timeMs: status.timeMs ?? null, memoryBytes: status.memoryBytes ?? null, accepted, solvedIn });
        if (accepted) panel.celebrate();
        else if (verdict && isLatest && panel.settings.openSubmissionOnFail && !panel.covered) panel.send({ type: 'cfse:open-url', url: status.url || url });
      },
    });
  }

  // ---- Details ----

  async openDetails() {
    const { url, id, title } = this.state;
    const body = this.dialog.querySelector('.cfse-details-body');
    this.dialog.querySelector('h2').textContent = `Submission ${id}`;
    if (!this.panel.covered) this.dialog.querySelector('a.btn').href = url;
    this.dialog.querySelector('.cfse-verdict').textContent = title;
    this.dialog.querySelector('.cfse-verdict').dataset.verdict = this.state.verdict || '';
    body.innerHTML = html`<div class="cfse-empty"><span class="cfse-mark">${mark('RUNNING')}</span><p>Loading it from ${this.panel.site.name}…</p></div>`;
    this.dialog.showModal();
    try {
      this.details = await this.panel.site.fetchSubmission(url);
      this.renderDetails(body);
    } catch (err) {
      body.innerHTML = html`<div class="cfse-empty">${icon('cloud')}<b>${capital(this.panel.site.name)} did not show this submission</b><p>${this.panel.covered ? 'Please try again in a moment.' : `${err.message}. You can still open it in a tab.`}</p></div>`;
    }
  }

  renderDetails(body) {
    const { tests, compilerMessage, source, verdict, cls, time, memory } = this.details;
    if (verdict) {
      const badge = this.dialog.querySelector('.cfse-verdict');
      badge.textContent = [verdict, time, memory].filter(Boolean).join(' · ');
      badge.dataset.verdict = cls && !['idle', 'running'].includes(cls) ? cls.toUpperCase() : verdictOf(verdict);
    }
    const firstBad = tests.findIndex((t) => t.verdict && t.verdict !== 'OK');
    const tabs = [
      ['tests', `Tests${tests.length ? ` (${tests.length})` : ''}`, tests.length > 0],
      ['compiler', 'Compiler', Boolean(compilerMessage)],
      ['code', 'Code', true],
    ].filter(([, , shown]) => shown);
    const selected = tests.length ? 'tests' : compilerMessage ? 'compiler' : 'code';
    const panels = {
      tests: html`${tests.map((t, i) => (!hasContents(t) ? html`
        <div class="cfse-judge cfse-judge-row">${verdictMark(t)}<b>${t.name || `Test ${t.index}`}</b><small>${[t.verdict !== 'OK' && t.verdict, t.cost].filter(Boolean).join(' · ')}</small></div>` : html`
        <details class="cfse-judge" ${i === Math.max(0, firstBad) ? 'open' : ''}>
          <summary>${verdictMark(t)}<b>Test ${t.index}</b><small>${t.verdict && t.verdict !== 'OK' ? t.verdict.replaceAll('_', ' ').toLowerCase() : ''}</small>
            ${t.input && html`<button type="button" class="btn" data-variant="outline" data-size="sm" data-add="${i}">${icon('plus')}Add to my tests</button>`}</summary>
          <div class="cfse-ios">
            ${t.input && section('Input', pre(t.input))}
            ${t.answer && t.output ? section('Difference', raw(renderDiffHtml(t.answer, t.output))) : [t.output && section('Your output', pre(t.output)), t.answer && section('Expected output', pre(t.answer))]}
            ${t.checker && section('Checker', pre(t.checker, 'log'))}
          </div>
        </details>`))}`,
      compiler: pre(compilerMessage || '', 'log'),
      code: source ? html`<div class="cfse-field-editor"></div>` : html`<div class="cfse-empty">${icon('code')}<b>The code is not visible here</b><p>${this.panel.covered ? 'It is still in the editor and its history.' : `Open the submission on ${this.panel.site.name} to see it.`}</p></div>`,
    };
    body.innerHTML = html`
      ${!tests.some(hasContents) && html`<p class="cfse-note" style="padding:12px 18px 0">${this.panel.site.hiddenTestsNote}</p>`}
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
    // Half an input would test something else, and half an answer would turn right outputs into wrong ones.
    if (isShortened(test.input)) {
      this.panel.toast({
        title: `Test ${test.index} is not complete`,
        description: `${capital(this.panel.site.name)} only shows the start of long tests, so this one would not work here.`,
        category: 'warning',
        action: { label: 'Add anyway', run: () => this.addJudgeTest(test, '') },
      });
      return;
    }
    await this.addJudgeTest(test, isShortened(test.answer) ? '' : test.answer);
    if (isShortened(test.answer)) this.panel.toast({ title: 'Added without the expected output', description: `${capital(this.panel.site.name)} only shows the start of it.`, category: 'warning' });
  }

  async addJudgeTest(test, expected) {
    this.dialog.close();
    await this.panel.tests.add({ id: `judge-${Date.now()}`, name: `Judge ${test.index}`, input: test.input, expected: expected || '' });
  }
}
