import { contestOf } from '../contest.js';
import {
  CHOICES,
  GRADES,
  addDays,
  changeRecord,
  commonReasons,
  dayOf,
  daysBetween,
  deleteRecord,
  describeProblem,
  exportText,
  formatDay,
  groupRecords,
  hasNotes,
  importRecords,
  inContest,
  isDue,
  loadRecord,
  loadRecords,
  nextInterval,
  onRecordsChanged,
  parseExport,
  plan,
  relativeDay,
  review,
  undoChanges,
  whyRevisit,
  withVerdict,
} from '../state/practice.js';
import { loadProblemMeta, saveProblemMeta } from '../state/storage.js';
import { formatDuration, html, icon, iconButton, redraw } from '../ui/dom.js';
import { toggle } from '../ui/settingsDialog.js';
import { openPractice } from './notes.js';

/** The reminder opens a problem with this at the end of its address (see background/revisit.js). */
const LIST_HASH = '#cfse-my-practice';
const OFFERED_DAYS = 7;
const SHOWN_REASONS = 6;
const LISTS = [
  ['due', 'Due now', 'circleCheck', 'Nothing is due', 'Problems you planned to revisit show up here on their day.'],
  ['soon', 'Coming up', 'calendar', 'Nothing is planned', 'Open a problem, click the light bulb at the top of the editor and pick a day.'],
  ['notes', 'With notes', 'notebook', 'No notes yet', 'Open a problem, click the light bulb at the top of the editor and write down what you learned.'],
];
const SORTS = [['due', 'Due first'], ['recent', 'Changed last'], ['name', 'By number']];
const JUDGES = { codeforces: 'Codeforces', atcoder: 'AtCoder' };
const capital = (text) => text[0].toUpperCase() + text.slice(1);
const days = (n) => (n === 1 ? '1 day' : `${n} days`);
const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
const schedule = ({ due, interval, ease, history }) => ({ due, interval, ease, history });

/** Brings problems back after a while, and lists everything that was noted or planned. */
export function revisit(panel) {
  if (panel.covered) return null; // the list has notes of other days, and says which judge a problem is from
  let el = null;
  let record = null;
  const about = () => describeProblem(panel);

  // ---- This problem ----

  function draw() {
    const today = dayOf();
    const focused = panel.root.activeElement?.closest('section[data-feature="revisit"]') && panel.root.activeElement.dataset;
    const choice = (attribute, id, label, small) => html`<button type="button" class="btn" data-variant="outline" data-${attribute}="${id}"><span>${label}</span><small>${small}</small></button>`;
    const choices = html`<div class="cfse-revisit-choices">${CHOICES.map(({ days: n, label }) => choice('days', n, label, formatDay(addDays(today, n), today).replace(/^\w+,? | \d{4}$/g, '')))}</div>`;
    const cancel = html`<button type="button" class="btn" data-variant="ghost" data-size="sm" data-do="cancel">${icon('close')}Do not revisit</button>`;
    const due = record?.due;
    const content = isDue(record, today)
      ? html`<h3>${icon('calendar')}How did it go?</h3>
          <p class="cfse-note">You planned to solve this again ${due === today ? 'today' : `on ${formatDay(due, today)}`}. Solve it, then choose.</p>
          <div class="cfse-revisit-choices">${GRADES.map(({ id, label }) => choice('grade', id, label, days(nextInterval(record, id))))}</div>
          <p class="cfse-note">That is how long until it comes back. The better it goes, the longer the break.</p>`
      : html`<h3>${icon('calendar')}${due ? `Comes back on ${formatDay(due, today)}` : 'Revisit this problem'}</h3>
          <p class="cfse-note">${due ? `That is ${relativeDay(due, today)}. Pick another day to move it.` : 'Solving it again after a break shows whether it stuck. When should it come back?'}</p>
          ${choices}`;
    const changed = redraw(el, html`${content}<footer class="cfse-revisit-foot">${due && cancel}<span class="cfse-spacer"></span><button type="button" class="btn" data-variant="ghost" data-size="sm" data-do="list">${icon('checklist')}My practice</button></footer>`);
    if (changed && focused) (Object.entries(focused).map(([name, value]) => el.querySelector(`[data-${name}="${CSS.escape(value)}"]`)).find(Boolean) || el.querySelector('button')).focus({ preventScroll: true });
  }

  /** Changes when the problem comes back, says so, and can take it back without touching the notes. */
  async function reschedule(change, title) {
    let before = null;
    try {
      const result = await changeRecord(about(), (r) => {
        before = schedule(r);
        return change(r);
      });
      record = result.after;
    } catch {
      panel.toast({ title: 'Not saved', description: 'The extension was updated. Reload this page and try again.', category: 'warning' });
      return;
    }
    draw();
    panel.toast({ title: title(record), undo: () => changeRecord(about(), () => before) });
  }

  const comesBack = (r) => `${r.label} comes back ${relativeDay(r.due)}`;
  const planIn = (count) => reschedule(() => plan(count), comesBack);
  const openSection = () => openPractice(panel, 'section[data-feature="revisit"] .cfse-revisit-choices button');

  function onSectionClick(e) {
    const data = e.target.closest('button')?.dataset;
    if (!data) return;
    if (data.days) planIn(Number(data.days));
    if (data.grade) reschedule((r) => review(r, data.grade), comesBack);
    if (data.do === 'cancel') reschedule(() => ({ due: null, interval: 0 }), (r) => `${r.label} will not come back`);
    if (data.do === 'list') {
      panel.closeMenus();
      panel.practiceSheet?.close();
      openList();
    }
  }

  // ---- My practice ----

  let list = null; // { sheet, records, metas, changes }

  function buildList() {
    const sheet = panel.sheet({ id: 'my-practice', title: 'My practice', width: 880, height: 640 });
    sheet.body.innerHTML = html`<div class="cfse-split cfse-revisit-split">
      <div class="cfse-side">
        <h3>Why it went wrong</h3>
        <div class="cfse-revisit-reasons"></div>
        <p class="cfse-note">Keep a copy, or move your list to another computer:</p>
        <footer>
          <button type="button" class="btn" data-variant="outline" data-size="sm" data-do="export">${icon('download')}Export</button>
          <button type="button" class="btn" data-variant="outline" data-size="sm" data-do="import">${icon('upload')}Import</button>
          <input type="file" accept=".json,application/json" hidden />
        </footer>
      </div>
      <div class="cfse-work">
        <header>
          <input type="search" class="input" placeholder="Search names, notes and reasons" aria-label="Search" spellcheck="false" autocomplete="off" />
          <select class="select" aria-label="Sort">${SORTS.map(([id, label]) => html`<option value="${id}">${label}</option>`)}</select>
        </header>
        <div class="tabs cfse-revisit-tabs">
          <nav role="tablist" aria-orientation="horizontal" aria-label="Lists">${LISTS.map(([id, label], i) => html`<button type="button" role="tab" id="cfse-revisit-tab-${id}" aria-controls="cfse-revisit-${id}" aria-selected="${i === 0}">${label}<span class="badge" data-variant="secondary"></span></button>`)}</nav>
          ${LISTS.map(([id], i) => html`<div role="tabpanel" id="cfse-revisit-${id}" aria-labelledby="cfse-revisit-tab-${id}" tabindex="-1" ${i === 0 ? '' : 'hidden'}></div>`)}
        </div>
      </div>
    </div>`;
    panel.startComponents(sheet.body);
    sheet.body.querySelector('[type="search"]').addEventListener('input', drawList);
    sheet.body.querySelector('select').addEventListener('change', drawList);
    sheet.body.querySelector('[type="file"]').addEventListener('change', (e) => importFile(e.target));
    sheet.body.addEventListener('click', (e) => {
      const button = e.target.closest('button');
      if (button?.dataset.delete) removeRecord(button.dataset.delete);
      if (button?.dataset.do === 'export') exportFile();
      if (button?.dataset.do === 'import') sheet.body.querySelector('[type="file"]').click();
    });
    return { sheet, records: [], metas: new Map() };
  }

  async function loadList() {
    list.records = await loadRecords();
    list.metas = new Map(await Promise.all(list.records.map(async ({ key }) => [key, await loadProblemMeta(key)])));
    drawList();
  }

  async function openList() {
    if (!panel.isOpen) panel.toggleOpen(true);
    list ??= buildList();
    try {
      await loadList();
    } catch {
      panel.toast({ title: 'Your list cannot be read', description: 'The extension was updated. Reload this page and try again.', category: 'warning' });
      return;
    }
    const groups = groupRecords(list.records);
    const first = LISTS.find(([id]) => groups[id].length)?.[0] || 'due';
    list.sheet.open();
    const tab = panel.$(`revisit-tab-${first}`);
    list.sheet.body.querySelector('.tabs').select(tab);
    tab.focus({ preventScroll: true });
  }

  function item(record, today) {
    const { timerMs = 0, solved = false } = list.metas.get(record.key) || {};
    const last = record.verdicts.at(-1);
    const facts = [
      JUDGES[record.site],
      record.due && (record.due < today ? `Due since ${formatDay(record.due, today)}` : capital(record.due === today ? 'due today' : `${relativeDay(record.due, today)}, ${formatDay(record.due, today)}`)),
      last && last.label,
      record.tries > 1 && `${record.tries} tries`,
      timerMs >= 1000 && (solved ? `Solved in ${formatDuration(timerMs)}` : `${formatDuration(timerMs)} spent, not solved`),
    ].filter(Boolean);
    return html`<div class="item" role="listitem" data-variant="outline" data-size="sm">
      <section>
        <h3><a href="${record.url}" target="_blank" rel="noopener noreferrer">${record.label} ${record.name}</a></h3>
        <p>${facts.join(' · ')}</p>
        ${record.reasons.length > 0 && html`<div class="cfse-revisit-badges">${record.reasons.map((reason) => html`<span class="badge" data-variant="secondary">${reason}</span>`)}</div>`}
        ${record.notes.trim() && html`<p class="cfse-revisit-note" title="${record.notes}">${record.notes.trim()}</p>`}
      </section>
      <div>${iconButton('trash', `Remove ${record.label} from My practice`, html`data-danger data-delete="${record.key}"`)}</div>
    </div>`;
  }

  function drawList() {
    const { body } = list.sheet;
    const today = dayOf();
    const query = body.querySelector('[type="search"]').value.trim();
    const groups = groupRecords(list.records, { query, sort: body.querySelector('select').value, today });
    for (const [id, , name, title, hint] of LISTS) {
      const found = groups[id];
      const badge = panel.$(`revisit-tab-${id}`).querySelector('.badge');
      badge.textContent = found.length;
      panel.$(`revisit-${id}`).innerHTML = found.length
        ? html`<div class="item-group" role="list">${found.map((r) => item(r, today))}</div>`
        : html`<div class="cfse-empty">${icon(query ? 'search' : name)}<b>${query ? 'Nothing found' : title}</b><p>${query ? `No problem here matches "${query}".` : hint}</p></div>`;
    }
    const reasons = commonReasons(list.records).slice(0, SHOWN_REASONS);
    const most = reasons[0]?.[1] || 1;
    body.querySelector('.cfse-revisit-reasons').innerHTML = reasons.length
      ? html`${reasons.map(([reason, count]) => html`<div><span>${reason}</span><small>${times(count)}</small><div class="progress" aria-hidden="true"><span style="width:${Math.round((count / most) * 100)}%"></span></div></div>`)}`
      : html`<p class="cfse-note">Mark the reason when a solution fails, and the most common ones show up here.</p>`;
    body.querySelector('[data-do="export"]').disabled = !list.records.length;
  }

  async function removeRecord(key) {
    const removed = await deleteRecord(key);
    await loadList();
    if (removed) panel.toast({ title: `${removed.label} removed`, description: 'With its notes and its next date.', undo: () => undoChanges([{ before: removed, after: null }]) });
  }

  function exportFile() {
    const url = URL.createObjectURL(new Blob([exportText(list.records)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `my-practice-${dayOf()}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    panel.toast({ title: `Exported ${list.records.length === 1 ? '1 problem' : `${list.records.length} problems`}`, description: link.download, category: 'success' });
  }

  async function importFile(input) {
    const [file] = input.files;
    input.value = ''; // so that the same file can be picked again
    if (!file) return;
    try {
      const { records, refused } = parseExport(await file.text());
      const { added, updated, kept, changed } = await importRecords(records);
      const parts = [added && `${added} added`, updated && `${updated} updated`, kept && `${kept} left alone, because yours is not older`, refused && `${refused} could not be read`].filter(Boolean);
      panel.toast({ title: changed.length ? 'Import done' : 'Nothing new in this file', description: parts.length ? `${parts.join(', ')}.` : 'The file is empty.', category: refused ? 'warning' : 'success', undo: changed.length ? () => undoChanges(changed) : undefined });
      await loadList();
    } catch (err) {
      panel.toast({ title: 'Could not import', description: err.message, category: 'warning' });
    }
  }

  // ---- When to ask ----

  async function askIfDue() {
    if (!isDue(record) || inContest(await contestOf(panel))) return;
    const today = dayOf();
    const late = daysBetween(record.due, today);
    panel.toast({ title: 'Time to revisit this problem', description: late ? `Planned for ${formatDay(record.due, today)}. Solve it, then say how it went.` : 'Solve it again, then say how it went.', action: { label: 'How did it go?', run: openSection } });
  }

  return {
    id: 'revisit',
    css: `
      .cfse-revisit-choices { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; margin: 9px 0; }
      .cfse-revisit-choices .btn { display: grid; justify-items: center; gap: 0; height: auto; padding: 5px 2px; font-size: 12px; line-height: 1.45; }
      .cfse-revisit-choices small { color: var(--muted-foreground); font-size: 11px; font-weight: 400; }
      .cfse-revisit-foot { display: flex; align-items: center; margin: 4px -8px -5px; }
      .cfse-revisit-split { flex: 1; min-height: 0; }
      .cfse-revisit-split h3 { margin: 4px 0 2px; font-size: 12.5px; font-weight: 600; }
      .cfse-revisit-split .cfse-side { gap: 9px; padding: 12px 14px; }
      .cfse-revisit-reasons { display: grid; align-content: start; gap: 11px; flex: 1; min-height: 0; overflow: auto; }
      .cfse-revisit-reasons > div { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 8px; font-size: 12px; overflow-wrap: anywhere; }
      .cfse-revisit-reasons small { color: var(--muted-foreground); font-size: 11.5px; }
      .cfse-revisit-reasons .progress { grid-column: 1 / -1; }
      .cfse-revisit-tabs { flex: 1; min-height: 0; }
      .cfse-revisit-tabs > [role="tablist"] { flex: none; }
      .cfse-revisit-tabs [role="tab"] .badge { margin-left: 6px; font-variant-numeric: tabular-nums; }
      .cfse-revisit-tabs > [role="tabpanel"] { min-height: 0; overflow: auto; }
      .cfse-revisit-tabs .item-group { gap: 7px; }
      .cfse-revisit-tabs .item { flex-wrap: nowrap; align-items: flex-start; }
      .cfse-revisit-tabs .item > section { gap: 3px; min-width: 0; }
      .cfse-revisit-tabs .item h3 { display: block; width: auto; margin: 0; font-size: 12.5px; font-weight: 600; overflow-wrap: anywhere; }
      .cfse-revisit-tabs .item h3 a { color: var(--foreground); text-decoration: none; }
      .cfse-revisit-tabs .item h3 a:hover { color: var(--primary-text); text-decoration: underline; }
      .cfse-revisit-tabs .item p { margin: 0; }
      .cfse-revisit-tabs .item .cfse-revisit-note { color: var(--foreground); white-space: pre-line; -webkit-line-clamp: 3; overflow-wrap: anywhere; }
      .cfse-revisit-badges { display: flex; flex-wrap: wrap; gap: 4px; margin: 2px 0; }
      #cfse-my-practice .cfse-sheet-body { container: cfse-revisit / inline-size; }
      @container cfse-revisit (width < 620px) {
        .cfse-revisit-split { display: flex; flex-direction: column-reverse; height: auto; }
        .cfse-revisit-split .cfse-work { flex: 1; }
        .cfse-revisit-split .cfse-side { border-top: 1px solid var(--border); border-right: 0; }
        .cfse-revisit-split .cfse-work > header { flex-wrap: wrap; }
        .cfse-revisit-split .cfse-work > header .input { flex: 1 1 180px; }
      }`,

    practice: {
      order: 40,
      mount(section) {
        el = section;
        draw();
        el.addEventListener('click', onSectionClick);
        // Reading on in the editorial (editorial.js) is a reason to offer the problem again once it is solved.
        panel.root.addEventListener('click', (e) => {
          if (e.target.closest('[data-editorial="open"], [data-editorial="next"], [data-editorial="code"]')) saveProblemMeta(panel.problem.key, { editorialSeen: true }).catch(() => {});
        });
        // The page may have been open since yesterday.
        panel.$('practice-menu').querySelector(':scope > button').addEventListener('click', draw);
        onRecordsChanged((key, next) => {
          if (key === panel.problem.key) {
            record = next;
            draw();
          }
          if (!list?.sheet.dialog.open) return;
          clearTimeout(list.redraw);
          list.redraw = setTimeout(loadList, 120);
        });
      },
    },

    settings: () => [{ section: 'appearance', title: 'Practice', fields: [toggle('revisitReminders', 'Remind me of problems to revisit', 'At most one notification a day, and the number of due problems on the toolbar icon.')] }],

    commands: () => [
      { title: isDue(record) ? 'How did it go?' : 'Revisit this problem', icon: 'calendar', words: 'revisit again later spaced repetition remind', run: openSection },
      { title: 'My practice', icon: 'checklist', words: 'due revisit notes list mistakes export import', run: openList },
    ],

    async start() {
      record = await loadRecord(panel.problem.key);
      draw();
      if (location.hash === LIST_HASH) {
        history.replaceState(history.state, '', location.pathname + location.search);
        await openList();
        return;
      }
      await askIfDue();
    },

    /** Keeps the verdict, and asks one thing at most: how a due problem went, or whether a hard one should come back. */
    async onVerdict(job) {
      const { before, after } = await changeRecord(about(), (r) => withVerdict(r, job));
      record = after;
      if (!job.accepted || before === after) return; // the same submission, seen again
      if (inContest(await contestOf(panel))) return;
      if (isDue(after)) {
        panel.toast({ title: 'Solved again. How did it go?', description: 'Your answer decides when it comes back.', action: { label: 'Answer', run: openSection } });
        return;
      }
      const why = !after.due && whyRevisit({ verdicts: after.verdicts, solvedIn: job.solvedIn, sawEditorial: Boolean((await loadProblemMeta(panel.problem.key)).editorialSeen) });
      if (why) panel.toast({ title: 'Solve this one again later?', description: `${why} The light bulb has more days.`, action: { label: 'In a week', run: () => planIn(OFFERED_DAYS) } });
    },
  };
}
