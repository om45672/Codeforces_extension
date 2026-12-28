import { CodeEditor } from '../editor/codeEditor.js';
import { LANGUAGES, expandTemplatePlaceholders } from '../state/defaults.js';
import { loadValue, saveValue } from '../state/storage.js';
import { copyFrom, html, icon } from '../ui/dom.js';
import { toggle } from '../ui/settingsDialog.js';
import { mark } from '../ui/testsPane.js';

const MAX_VERSIONS = 60;
const MAX_PROBLEM_SIZE = 4_000_000;
const MAX_TOTAL_SIZE = 20_000_000;
const TYPING_INTERVAL_MS = 3 * 60_000;
/** A version costs a little more than its code. */
const OVERHEAD = 300;
const CONTEXT_LINES = 3;
const MAX_DIFF_CELLS = 4_000_000;
const INDEX_KEY = 'historyIndex';

// ---- Versions: { id, at, language, code, reason?, run?, sent?, submission? }, oldest first ----

const sizeOf = (versions) => versions.reduce((sum, v) => sum + v.code.length + OVERHEAD, 0);
/** Plain versions go first when room is needed, submissions last. */
const worth = (v) => (v.submission ? 2 : v.run || v.reason || v.sent ? 1 : 0);
const isTwin = (a, b) => a.language === b.language && a.code === b.code;

/** Adds a version. When the newest one has the same code, that one learns what is new about it instead. */
export function addVersion(versions, version) {
  // Kept only so that the text is not lost, and it is there already
  if (!version.run && !version.sent && versions.some((v) => isTwin(v, version))) return versions;
  const newest = versions.findLast((v) => v.language === version.language);
  if (!newest || newest.code !== version.code) return [...versions, version];
  return [...versions.filter((v) => v !== newest), { ...newest, ...version, id: newest.id }];
}

/** Notes how a run of this code went. */
export function recordRun(versions, { code, language, run }) {
  const at = versions.findLastIndex((v) => isTwin(v, { code, language }));
  return at < 0 ? versions : versions.with(at, { ...versions[at], run });
}

/** Marks the code as submitted. The same code sent twice is two versions, as each has its own verdict. */
export function recordSubmission(versions, { id, at, code, language, submission }) {
  if (versions.some((v) => v.submission?.id === submission.id)) return versions;
  const twin = versions.findLast((v) => isTwin(v, { code, language }) && !v.submission);
  return [...versions.filter((v) => v !== twin), { id, ...twin, at, code, language, submission }];
}

export function recordVerdict(versions, id, verdict) {
  return versions.map((v) => (v.submission?.id === id ? { ...v, submission: { ...v.submission, ...verdict } } : v));
}

/** Drops the oldest versions of the least worth until the rest fits. The newest one always stays. */
export function trimVersions(versions, { count = MAX_VERSIONS, size = MAX_PROBLEM_SIZE } = {}) {
  const kept = [...versions];
  let total = sizeOf(kept);
  while (kept.length > 1 && (kept.length > count || total > size)) {
    const older = kept.slice(0, -1);
    const least = Math.min(...older.map(worth));
    const [dropped] = kept.splice(older.findIndex((v) => worth(v) === least), 1);
    total -= sizeOf([dropped]);
  }
  return kept;
}

export const onlySubmitted = (versions) => versions.filter((v) => v.submission);

/** What the index remembers about a problem: `loose` is the part that may go when all problems together are too much. */
export const indexEntry = (versions, at) => ({ at, size: sizeOf(versions), loose: sizeOf(versions.filter((v) => !v.submission)) });

/** The problems that have to give up what was not submitted, those not opened for longest first. */
export function problemsToTrim(index, current, limit = MAX_TOTAL_SIZE) {
  let total = Object.values(index).reduce((sum, p) => sum + p.size, 0);
  const keys = [];
  for (const [key, { loose }] of Object.entries(index).sort(([, a], [, b]) => a.at - b.at)) {
    if (total <= limit) break;
    if (key === current || !loose) continue;
    keys.push(key);
    total -= loose;
  }
  return keys;
}

// ---- Judging texts ----

/** Whether a change replaced most of the text, such as pasting over all of it. */
export function replacedMost(before, after) {
  if (before.trim().length < 40) return false;
  const most = Math.min(before.length, after.length);
  let start = 0;
  while (start < most && before[start] === after[start]) start += 1;
  let end = 0;
  while (end < most - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end += 1;
  return start + end < before.length * 0.4;
}

/** Templates can hold the date, which is no longer today's in a draft of yesterday. */
const essence = (code) => code.replace(/\d{4}-\d\d-\d\d/g, '').replace(/[ \t]+$/gm, '').trim();

export function templateOf(code, templates, problem) {
  return templates.find((t) => essence(expandTemplatePlaceholders(t.code, problem).code) === essence(code)) || null;
}

/** The way from one text to another: [{ kind: 'same' | 'removed' | 'added', text, line }]. `line` counts in the text that has it. */
export function diffLines(from, to) {
  const a = from.replace(/\n$/, '').split('\n');
  const b = to.replace(/\n$/, '').split('\n');
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let end = 0;
  while (end < Math.min(a.length, b.length) - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1;
  const rows = a.length - start - end;
  const columns = b.length - start - end;
  // common[i][j]: how many lines the rests from i and from j have in common. Skipped for huge texts, where all lines count as changed.
  const known = rows * columns <= MAX_DIFF_CELLS;
  const common = new Uint32Array(known ? (rows + 1) * (columns + 1) : 0);
  const at = (i, j) => i * (columns + 1) + j;
  if (known) {
    for (let i = rows - 1; i >= 0; i -= 1) {
      for (let j = columns - 1; j >= 0; j -= 1) {
        common[at(i, j)] = a[start + i] === b[start + j] ? common[at(i + 1, j + 1)] + 1 : Math.max(common[at(i + 1, j)], common[at(i, j + 1)]);
      }
    }
  }
  const out = b.slice(0, start).map((text, i) => ({ kind: 'same', text, line: i + 1 }));
  let i = 0;
  let j = 0;
  while (i < rows || j < columns) {
    if (known && i < rows && j < columns && a[start + i] === b[start + j]) {
      out.push({ kind: 'same', text: b[start + j], line: start + j + 1 });
      i += 1;
      j += 1;
    } else if (i < rows && (j === columns || !known || common[at(i + 1, j)] >= common[at(i, j + 1)])) {
      out.push({ kind: 'removed', text: a[start + i], line: start + i + 1 });
      i += 1;
    } else {
      out.push({ kind: 'added', text: b[start + j], line: start + j + 1 });
      j += 1;
    }
  }
  return [...out, ...b.slice(b.length - end).map((text, k) => ({ kind: 'same', text, line: b.length - end + k + 1 }))];
}

/** Leaves out unchanged lines far from any change: `{ kind: 'gap', count }` stands for them. */
export function foldSame(lines, context = CONTEXT_LINES) {
  const near = new Set();
  lines.forEach((l, i) => { if (l.kind !== 'same') for (let k = i - context; k <= i + context; k += 1) near.add(k); });
  const out = [];
  lines.forEach((l, i) => {
    if (near.has(i)) out.push(l);
    else if (out.at(-1)?.kind === 'gap') out.at(-1).count += 1;
    else out.push({ kind: 'gap', count: 1 });
  });
  return out;
}

// ---- Words ----

export function formatAgo(at, now = Date.now()) {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  return new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export const lowerFirst = (text) => text.charAt(0).toLowerCase() + text.slice(1);

/** What a run says about the code: { passed, total, single, broken }. One that was stopped halfway says nothing. */
export function summarizeRun({ onlyId, tests, results, completed, compileFailed }) {
  const verdicts = tests.filter((t) => completed && (!onlyId || t.id === onlyId)).map((t) => results.get(t.id)?.verdict).filter((v) => v && v !== 'RAN');
  return { passed: verdicts.filter((v) => v === 'AC').length, total: verdicts.length, single: Boolean(onlyId), broken: Boolean(compileFailed) };
}

export function describeVersion({ submission, run, sent, reason }) {
  if (submission) return submission.label ? `Submitted, ${lowerFirst(submission.label)}` : 'Submitted';
  if (run?.broken) return 'Did not compile';
  if (run?.total) return run.single ? `Ran one test, ${run.passed ? 'passed' : 'failed'}` : `Ran, ${run.passed} of ${run.total} passed`;
  if (sent) return 'Before submitting';
  if (run) return 'Ran';
  return reason || 'While typing';
}

function markOf({ submission, run }) {
  if (submission) return submission.verdict || '';
  if (run?.broken) return 'CE';
  return run?.total ? (run.passed === run.total ? 'AC' : 'WA') : '';
}

// ---- Storage ----

const loadVersions = async (problemKey) => (await loadValue(`history:${problemKey}`))?.versions || [];
const saveVersions = (problemKey, versions) => saveValue(`history:${problemKey}`, { versions });

/** Keeps other tabs of the site out while a history is read and written back. A tab that does not answer is not waited for. */
async function exclusively(action) {
  let started = false;
  const once = () => {
    started = true;
    return action();
  };
  if (!globalThis.navigator?.locks) return once();
  try {
    return await navigator.locks.request('cfse-history', { signal: AbortSignal.timeout(3000) }, once);
  } catch (err) {
    if (started) throw err;
    return once();
  }
}

let queue = Promise.resolve();

/** Reads the versions of a problem, changes them and writes them back. One after another, so none undoes another. */
export function changeVersions(problemKey, edit, limits = {}) {
  const change = queue.then(() => exclusively(async () => {
    const before = await loadVersions(problemKey);
    const edited = edit(before);
    if (edited === before) return before;
    const after = trimVersions(edited, limits);
    await saveVersions(problemKey, after);
    const index = { ...(await loadValue(INDEX_KEY, {})), [problemKey]: indexEntry(after, Date.now()) };
    for (const key of problemsToTrim(index, problemKey, limits.total)) {
      const submitted = onlySubmitted(await loadVersions(key));
      await saveVersions(key, submitted);
      if (submitted.length) index[key] = indexEntry(submitted, index[key].at);
      else delete index[key];
    }
    await saveValue(INDEX_KEY, index);
    return after;
  }));
  queue = change.catch(() => {});
  return change;
}

// ---- The feature ----

const CSS = `
.cfse-history .cfse-split { flex: 1; grid-template-columns: minmax(200px, 292px) minmax(0, 1fr); min-height: 0; }
.cfse-history .cfse-entry svg { color: var(--tone, var(--muted-foreground)); fill: none; width: 15px; height: 15px; }
.cfse-history .cfse-empty { margin: auto; }
.cfse-history .tabs { flex: 1; min-height: 0; gap: 9px; }
.cfse-history .tabs > [role="tabpanel"]:not([hidden]) { display: flex; flex: 1; flex-direction: column; gap: 9px; min-height: 0; }
.cfse-history-diff { flex: 1; min-height: 0; max-height: none; }
.cfse-history-diff .diff-ln { min-width: 3ch; white-space: nowrap; }
.cfse-history-diff .cfse-history-sign { width: 1%; padding-right: 0; user-select: none; }
.cfse-history-diff .cfse-history-gap td { padding-block: 5px; color: var(--muted-foreground); font-family: var(--font-ui); font-size: 11.5px; }
`;
const SIGNS = { same: ['diff-eq', '', ' '], removed: ['diff-neq', 'diff-act', '−'], added: ['diff-neq', 'diff-exp', '+'] };

export function renderDiff(lines) {
  return html`<div class="diff-wrap cfse-history-diff" tabindex="0" role="region" aria-label="Changes"><table class="diff-table"><tbody>${foldSame(lines).map((l) => {
    if (l.kind === 'gap') return html`<tr class="cfse-history-gap"><td class="diff-ln">⋯</td><td colspan="2">${l.count === 1 ? '1 line' : `${l.count} lines`} the same</td></tr>`;
    const [row, cell, sign] = SIGNS[l.kind];
    return html`<tr class="${row}"><td class="diff-ln">${l.kind !== 'removed' && l.line}</td><td class="${cell} cfse-history-sign">${sign}</td><td class="diff-cell ${cell}">${l.text}</td></tr>`;
  })}</tbody></table></div>`;
}

class CodeHistory {
  constructor(panel) {
    this.panel = panel;
    this.id = 'history';
    this.css = CSS;
    this.sentHere = []; // submissions of this visit, known even when no history is kept
    this.keptAt = Date.now();
    this.nextReason = '';
  }

  get on() {
    // After an update of the extension this old page can no longer save anything. The panel says so.
    return this.panel.settings.keepHistory !== false && Boolean(chrome.runtime?.id);
  }

  settings() {
    return [{ section: 'editor', fields: [toggle('keepHistory', 'Keep a history of your code', 'Versions from your runs and submissions, and from before something replaces all of it. They stay on this Mac.')] }];
  }

  commands() {
    return this.panel.settings.keepHistory === false ? [] : [{ title: 'History of your code', icon: 'history', words: 'versions older previous restore bring back', run: () => this.open() }];
  }

  codeMenu() {
    return this.panel.settings.keepHistory === false ? [] : [{ title: 'History', icon: 'history', run: () => this.open() }];
  }

  // ---- Keeping versions ----

  start() {
    const { editor } = this.panel;
    this.remember();
    // Templates, "start over" and other features replace the code without onCodeChange, so this listens at the source.
    const setValue = editor.setValue.bind(editor);
    editor.setValue = (code, options) => {
      const { language } = this.panel.settings;
      // After a change of language the text on screen is the other language's draft, which is saved.
      if (language === this.last.language) this.keepReplaced(editor.getValue(), String(code ?? ''));
      setValue(code, options);
      this.remember();
    };
  }

  remember() {
    this.last = { code: this.panel.editor.getValue(), language: this.panel.settings.language };
  }

  onCodeChange() {
    if (!this.last) return;
    const { code, language } = this.last;
    this.remember();
    if (language === this.last.language && replacedMost(code, this.last.code)) this.keepReplaced(code, this.last.code);
    else this.keepNowAndThen(this.last.code);
  }

  keepNowAndThen(code) {
    if (Date.now() - this.keptAt >= TYPING_INTERVAL_MS) this.keep(code);
  }

  keepReplaced(before, after) {
    const { templates, problem } = this.panel;
    if (before === after || templateOf(before, templates, problem)) return;
    const reason = this.nextReason || (!after.trim() ? 'Before it was cleared' : templateOf(after, templates, problem) ? 'Before the template' : replacedMost(before, after) && 'Before it was replaced');
    if (reason) this.keep(before, { reason });
    else this.keepNowAndThen(before); // small changes, such as those that come from VS Code
  }

  keep(code, facts = {}, language = this.panel.settings.language) {
    if (!this.on || !code.trim()) return null;
    this.keptAt = Date.now();
    return this.change((versions) => addVersion(versions, { id: crypto.randomUUID(), at: this.keptAt, language, code, ...facts }));
  }

  async change(edit) {
    this.versions = await changeVersions(this.panel.problem.key, edit);
    if (this.sheet?.dialog.open) this.renderList();
    return this.versions;
  }

  onRunStart({ code, language }) {
    return this.keep(code, { run: { passed: 0, total: 0 } }, language);
  }

  onRunDone(run) {
    if (!this.on) return null;
    const compileFailed = !run.completed && didNotCompile(this.panel);
    const summary = summarizeRun({ ...run, compileFailed });
    return this.change((versions) => recordRun(versions, { code: run.code, language: run.language, run: summary }));
  }

  /** Runs after the submit guard, so the code is really about to be sent. Its number is known later. */
  beforeSubmit({ code, language }) {
    // Not awaited: a slow disk must not hold up a submission.
    this.keep(code, { sent: true }, language)?.catch((err) => console.error('[CF Side Editor] history:', err));
  }

  onSubmitted({ id, url, code, language }) {
    const sent = { id: crypto.randomUUID(), at: Date.now(), code, language, submission: { id, url } };
    this.sentHere = recordSubmission(this.sentHere, sent);
    return this.on ? this.change((versions) => recordSubmission(versions, sent)) : null;
  }

  onVerdict({ id, verdict, label, accepted }) {
    this.sentHere = recordVerdict(this.sentHere, id, { verdict, label, accepted });
    return this.on ? this.change((versions) => recordVerdict(versions, id, { verdict, label, accepted })) : null;
  }

  /** Every known submission of this problem, oldest first, also those sent from other tabs. */
  async submissions() {
    await queue;
    const stored = chrome.runtime?.id ? onlySubmitted(await loadVersions(this.panel.problem.key)) : [];
    const known = new Set(stored.map((v) => v.submission.id));
    return [...stored, ...this.sentHere.filter((v) => !known.has(v.submission.id))].sort((a, b) => a.at - b.at);
  }

  // ---- The dialog ----

  createSheet() {
    this.sheet = this.panel.sheet({ id: 'history', title: 'History of your code', width: 1000, height: 660 });
    const { dialog, body } = this.sheet;
    dialog.classList.add('cfse-history');
    dialog.addEventListener('close', () => {
      this.viewer?.destroy();
      this.viewer = null;
    });
    body.addEventListener('click', (e) => {
      const entry = e.target.closest('[data-version]');
      if (entry) this.select(entry.dataset.version);
      const action = e.target.closest('[data-do]');
      if (action?.dataset.do === 'restore') this.restore(this.selected());
      if (action?.dataset.do === 'copy') copyFrom(action, this.selected().code);
    });
    body.addEventListener('keydown', (e) => {
      const entry = e.target.closest('[data-version]');
      const next = entry && { ArrowDown: entry.nextElementSibling, ArrowUp: entry.previousElementSibling }[e.key];
      if (!next) return;
      e.preventDefault();
      this.select(next.dataset.version);
    });
  }

  async open() {
    if (!chrome.runtime?.id) {
      this.panel.toast({ title: 'The extension was updated', description: 'Reload this page to see the history of your code.', category: 'warning' });
      return;
    }
    if (!this.sheet) this.createSheet();
    await queue;
    this.versions = await loadVersions(this.panel.problem.key);
    this.selectedId = this.versions.at(-1)?.id;
    this.sheet.body.innerHTML = this.versions.length
      ? html`<div class="cfse-split"><nav class="cfse-side" aria-label="Versions"><div class="cfse-side-list"></div></nav><div class="cfse-work"></div></div>`
      : html`<div class="cfse-empty">${icon('history')}<b>No versions yet</b><p>Your code is kept here when you run it, submit it or replace all of it.</p></div>`;
    this.sheet.open();
    if (this.versions.length) this.select(this.selectedId);
  }

  selected() {
    return this.versions.find((v) => v.id === this.selectedId);
  }

  select(id) {
    this.selectedId = id;
    this.renderList();
    this.renderVersion();
    this.sheet.body.querySelector('[aria-current="true"]')?.focus();
  }

  renderList() {
    const list = this.sheet.body.querySelector('.cfse-side-list');
    if (!list) return;
    const mixed = new Set(this.versions.map((v) => v.language)).size > 1 || this.versions[0]?.language !== this.panel.settings.language;
    const focused = Boolean(list.querySelector(':focus'));
    list.innerHTML = html`${this.versions.toReversed().map((v) => {
      const verdict = markOf(v);
      return html`<button type="button" class="cfse-entry" data-version="${v.id}" data-verdict="${verdict}" aria-current="${v.id === this.selectedId}" title="${new Date(v.at).toLocaleString()}">
        <b>${describeVersion(v)}</b>${verdict ? mark(verdict) : v.submission && icon('send')}<small>${[formatAgo(v.at), mixed && LANGUAGES[v.language]?.label].filter(Boolean).join(', ')}</small></button>`;
    })}`;
    if (focused) list.querySelector('[aria-current="true"]')?.focus();
  }

  renderVersion() {
    const version = this.selected();
    const { code, language, submission } = version;
    const { panel } = this;
    const work = this.sheet.body.querySelector('.cfse-work');
    const current = panel.editor.getValue();
    const same = code === current && language === panel.settings.language;
    const changes = work.querySelector('#cfse-history-changes')?.getAttribute('aria-selected') === 'true';
    const tab = (id, label, on) => html`<button type="button" role="tab" id="cfse-history-${id}" aria-controls="cfse-history-${id}-panel" aria-selected="${on}">${label}</button>`;
    this.viewer?.destroy();
    work.innerHTML = html`
      <div class="tabs">
        <nav role="tablist" aria-orientation="horizontal" aria-label="How to look at it">${tab('code', 'Code', !changes)}${tab('changes', 'Compare with now', changes)}</nav>
        <div role="tabpanel" id="cfse-history-code-panel" aria-labelledby="cfse-history-code" ${changes ? 'hidden' : ''}><div class="cfse-field-editor"></div></div>
        <div role="tabpanel" id="cfse-history-changes-panel" aria-labelledby="cfse-history-changes" ${changes ? '' : 'hidden'}>
          ${same ? html`<div class="cfse-empty">${icon('circleCheck')}<b>Nothing changed</b><p>This is the code you have in the editor.</p></div>`
    : html`<p class="cfse-note">Bringing it back adds the green lines and removes the red ones.</p>${renderDiff(diffLines(current, code))}`}
        </div>
      </div>
      <footer>
        <button type="button" class="btn" data-variant="primary" data-do="restore" ${same ? 'disabled' : ''}>${icon('reset')}Bring it back</button>
        <button type="button" class="btn" data-variant="outline" data-do="copy">${icon('copy')}Copy</button>
        <span class="cfse-spacer"></span>
        ${submission?.url && html`<a class="btn" data-variant="ghost" href="${submission.url}" target="_blank" rel="noopener noreferrer">Open the submission${icon('external')}</a>`}
      </footer>`;
    panel.startComponents(work);
    this.viewer = new CodeEditor({ parent: work.querySelector('.cfse-field-editor'), initialCode: code, language, tabSize: panel.settings.tabSize, readOnly: true });
  }

  async restore(version) {
    const { panel } = this;
    const { language } = panel.settings;
    this.sheet.close();
    if (version.language !== language) await panel.switchLanguage(version.language);
    const before = panel.editor.getValue();
    this.replace(version.code, 'Before an older version');
    panel.toast({
      title: 'Brought back an older version',
      description: `${describeVersion(version)}, ${formatAgo(version.at)}`,
      undo: async () => {
        this.replace(before, 'Before undoing');
        if (language !== panel.settings.language) await panel.switchLanguage(language);
      },
    });
  }

  replace(code, reason) {
    const { panel } = this;
    this.nextReason = reason;
    panel.editor.setValue(code, { recordHistory: true });
    this.nextReason = '';
    panel.saveDraftNow();
    panel.lintSoon(150);
    panel.editor.focus();
  }
}

/** The last run stopped because the solution (not a checker) did not compile. */
export const didNotCompile = (panel) => panel.tests.log?.verdict === 'CE' && panel.tests.log.title === 'Compilation error';

export function codeHistory(panel) {
  return new CodeHistory(panel);
}
