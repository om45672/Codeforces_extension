import { CodeEditor } from '../editor/codeEditor.js';
import { LANGUAGES, expandTemplatePlaceholders } from '../state/defaults.js';
import { COMPUTER } from '../state/platform.js';
import { loadValue, saveValue } from '../state/storage.js';
import { copyFrom, html, icon } from '../ui/dom.js';
import { toggle } from '../ui/settingsDialog.js';
import { mark } from '../ui/testsPane.js';

const MAX_VERSIONS = 60;
const MAX_PROBLEM_SIZE = 4_000_000;
/** A version costs a little more than its code. */
const OVERHEAD = 300;
const CONTEXT_LINES = 3;
const MAX_DIFF_CELLS = 4_000_000;

// ---- Versions: { id, at, language, code, submission: { id, url, verdict?, label?, accepted? } }, oldest first ----

const sizeOf = (versions) => versions.reduce((sum, v) => sum + v.code.length + OVERHEAD, 0);

/** Adds a submission, once. The same code sent twice is two versions, as each has its own verdict. */
export function recordSubmission(versions, version) {
  return versions.some((v) => v.submission.id === version.submission.id) ? versions : [...versions, version];
}

export function recordVerdict(versions, id, verdict) {
  return versions.map((v) => (v.submission.id === id ? { ...v, submission: { ...v.submission, ...verdict } } : v));
}

/** Drops the oldest versions until the rest fits. The newest one always stays. */
export function trimVersions(versions, { count = MAX_VERSIONS, size = MAX_PROBLEM_SIZE } = {}) {
  let kept = versions.slice(-count);
  while (kept.length > 1 && sizeOf(kept) > size) kept = kept.slice(1);
  return kept;
}

/** Earlier releases also kept versions from runs and typing. Those are neither shown nor written back. */
export const onlySubmitted = (versions) => versions.filter((v) => v.submission);

// ---- Judging texts ----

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

export const describeVersion = ({ submission }) => (submission.label ? `Submitted, ${lowerFirst(submission.label)}` : 'Submitted');

// ---- Storage ----

const loadVersions = async (problemKey) => onlySubmitted((await loadValue(`history:${problemKey}`))?.versions || []);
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
  }

  get on() {
    // After an update of the extension this old page can no longer save anything. The panel says so.
    return this.panel.settings.keepHistory !== false && Boolean(chrome.runtime?.id);
  }

  settings() {
    return [{ section: 'editor', fields: [toggle('keepHistory', 'Keep a history of your submissions', `The code of every submission with its verdict. It stays on this ${COMPUTER}.`)] }];
  }

  commands() {
    return this.panel.settings.keepHistory === false ? [] : [{ title: 'History of your submissions', icon: 'history', words: 'code versions older previous restore bring back', run: () => this.open() }];
  }

  codeMenu() {
    return this.panel.settings.keepHistory === false ? [] : [{ title: 'History', icon: 'history', run: () => this.open() }];
  }

  // ---- Keeping versions ----

  async change(edit) {
    this.versions = await changeVersions(this.panel.problem.key, edit);
    if (this.sheet?.dialog.open) this.renderList();
    return this.versions;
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
    const stored = chrome.runtime?.id ? await loadVersions(this.panel.problem.key) : [];
    const known = new Set(stored.map((v) => v.submission.id));
    return [...stored, ...this.sentHere.filter((v) => !known.has(v.submission.id))].sort((a, b) => a.at - b.at);
  }

  // ---- The dialog ----

  createSheet() {
    this.sheet = this.panel.sheet({ id: 'history', title: 'History of your submissions', width: 1000, height: 660 });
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
      this.panel.toast({ title: 'The extension was updated', description: 'Reload this page to see the history of your submissions.', category: 'warning' });
      return;
    }
    if (!this.sheet) this.createSheet();
    await queue;
    this.versions = await loadVersions(this.panel.problem.key);
    this.selectedId = this.versions.at(-1)?.id;
    this.sheet.body.innerHTML = this.versions.length
      ? html`<div class="cfse-split"><nav class="cfse-side" aria-label="Versions"><div class="cfse-side-list"></div></nav><div class="cfse-work"></div></div>`
      : html`<div class="cfse-empty">${icon('history')}<b>No submissions yet</b><p>Your code is kept here each time you submit it.</p></div>`;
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
      const verdict = v.submission.verdict || '';
      return html`<button type="button" class="cfse-entry" data-version="${v.id}" data-verdict="${verdict}" aria-current="${v.id === this.selectedId}" title="${new Date(v.at).toLocaleString()}">
        <b>${describeVersion(v)}</b>${verdict ? mark(verdict) : icon('send')}<small>${[formatAgo(v.at), mixed && LANGUAGES[v.language]?.label].filter(Boolean).join(', ')}</small></button>`;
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
        ${submission.url && html`<a class="btn" data-variant="ghost" href="${submission.url}" target="_blank" rel="noopener noreferrer">Open the submission${icon('external')}</a>`}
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
    this.replace(version.code);
    panel.toast({
      title: 'Brought back an older version',
      description: `${describeVersion(version)}, ${formatAgo(version.at)}`,
      undo: async () => {
        this.replace(before);
        if (language !== panel.settings.language) await panel.switchLanguage(language);
      },
    });
  }

  replace(code) {
    const { panel } = this;
    panel.editor.setValue(code, { recordHistory: true });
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
