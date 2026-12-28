import { contestOf } from '../contest.js';
import { REASONS, changeRecord, describeProblem, hasNotes, inContest, loadRecord, onRecordsChanged } from '../state/practice.js';
import { html, icon, redraw } from '../ui/dom.js';

const SAVE_DELAY_MS = 350;
/** Whatever was clicked must be over first: a click outside closes the popover, and ⌘K gives the focus back to the code. */
const OPEN_DELAY_MS = 80;

/**
 * Opens the practice popover and focuses something in it. A narrow header has no room for its button;
 * there the sections of notes.js and revisit.js move into a sheet until it is closed.
 */
export function openPractice(panel, selector) {
  if (!panel.isOpen) panel.toggleOpen(true);
  setTimeout(() => {
    const button = panel.$('practice-menu').querySelector(':scope > button');
    if (button.getClientRects().length) {
      if (button.getAttribute('aria-expanded') !== 'true') button.click();
    } else {
      openAsSheet(panel);
    }
    const target = panel.root.querySelector(selector);
    target?.focus({ preventScroll: true });
    target?.closest('section')?.scrollIntoView({ block: 'nearest' });
  }, OPEN_DELAY_MS);
}

function openAsSheet(panel) {
  let sheet = panel.practiceSheet;
  if (!sheet) {
    // High enough for a toast to fit under the buttons.
    sheet = panel.sheet({ id: 'practice-sheet', title: 'Notes and revisits', width: 420, height: 540 });
    panel.practiceSheet = sheet;
    sheet.dialog.addEventListener('close', () => panel.$('practice').append(...sheet.body.children));
  }
  sheet.body.append(...['notes', 'revisit'].map((id) => panel.root.querySelector(`section[data-feature="${id}"]`)).filter(Boolean));
  sheet.open();
}

/** A note per problem, and why it went wrong. Saved while typing. */
export function notes(panel) {
  let el = null;
  let record = null;
  let timer = null;
  let offered = false;
  const field = () => el.querySelector('textarea');

  const status = (text, bad = false) => {
    const out = el.querySelector('.cfse-notes-status');
    out.textContent = text;
    out.toggleAttribute('data-bad', bad);
  };

  async function save(change) {
    try {
      ({ after: record } = await changeRecord(describeProblem(panel), change));
      if (!timer) status('Saved');
    } catch {
      // After an update the old page can no longer reach the storage. The text is still in the field.
      status('Not saved. Copy your note, then reload the page.', true);
    }
  }

  function saveNotes() {
    if (!timer) return;
    clearTimeout(timer);
    timer = null;
    const text = field().value;
    save((r) => (r.notes === text ? null : { notes: text }));
  }

  function drawReasons() {
    const chosen = record?.reasons || [];
    const shown = [...REASONS, ...chosen.filter((r) => !REASONS.includes(r))];
    return redraw(el.querySelector('.cfse-notes-reasons'), html`${shown.map((reason) => html`<button type="button" class="btn" data-variant="outline" data-size="sm" aria-pressed="${chosen.includes(reason)}" data-reason="${reason}">${reason}</button>`)}`);
  }

  /** Never takes away what is being typed. */
  function draw() {
    if (!timer && panel.root.activeElement !== field()) field().value = record?.notes || '';
    const focused = panel.root.activeElement?.dataset.reason;
    if (drawReasons() && focused) [...el.querySelectorAll('[data-reason]')].find((b) => b.dataset.reason === focused)?.focus();
  }

  function toggleReason(reason) {
    save((r) => ({ reasons: r.reasons.includes(reason) ? r.reasons.filter((other) => other !== reason) : [...r.reasons, reason] })).then(draw);
  }

  return {
    id: 'notes',
    css: `
      .cfse-notes-status { margin-left: auto; color: var(--muted-foreground); font-size: 11.5px; font-weight: 400; }
      .cfse-notes-status[data-bad] { color: var(--destructive); }
      .cfse-notes-label { margin: 10px 0 6px; }
      .cfse-notes-reasons { display: flex; flex-wrap: wrap; gap: 5px; }
      .cfse-notes-reasons .btn { font-weight: 450; }
      .cfse-notes-reasons .btn[aria-pressed="true"] { border-color: var(--primary-text); background: var(--accent); color: var(--primary-text); }
      section[data-feature="notes"] textarea { max-height: 220px; font-size: 12.5px; line-height: 1.5; }
      #cfse-practice-sheet section { padding: 14px 18px; }
      #cfse-practice-sheet section + section { border-top: 1px solid var(--border); }
      #cfse-practice-sheet h3 { display: flex; align-items: center; gap: 7px; margin: 0 0 8px; font-size: 12.5px; font-weight: 600; }
      #cfse-practice-sheet h3 svg { color: var(--muted-foreground); }`,

    practice: {
      order: 30,
      mount(section) {
        el = section;
        el.innerHTML = html`<h3>${icon('notebook')}Notes<span class="cfse-notes-status" role="status"></span></h3>
          <textarea class="textarea" rows="3" aria-label="Notes about this problem" placeholder="What was the idea? What will you do differently?" maxlength="20000"></textarea>
          <p class="cfse-note cfse-notes-label" id="cfse-notes-why">If it went wrong, why?</p>
          <div class="cfse-notes-reasons" role="group" aria-labelledby="cfse-notes-why"></div>`;
        drawReasons();
        field().addEventListener('input', () => {
          clearTimeout(timer);
          timer = setTimeout(saveNotes, SAVE_DELAY_MS);
          status('');
        });
        field().addEventListener('blur', saveNotes);
        window.addEventListener('pagehide', saveNotes);
        el.addEventListener('click', (e) => {
          const button = e.target.closest('[data-reason]');
          if (button) toggleReason(button.dataset.reason);
        });
        onRecordsChanged((key, next) => {
          if (key !== panel.problem.key) return;
          record = next;
          draw();
        });
      },
    },

    async start() {
      record = await loadRecord(panel.problem.key);
      draw();
    },

    commands: () => [{ title: hasNotes(record || {}) ? 'Open my note about this problem' : 'Write a note about this problem', icon: 'notebook', words: 'notes why wrong mistake', run: () => openPractice(panel, 'section[data-feature="notes"] textarea') }],

    async onVerdict({ verdict, accepted, label }) {
      if (accepted || verdict === 'CE' || offered) return;
      if (inContest(await contestOf(panel))) return;
      offered = true;
      panel.toast({ title: 'Remember why for next time?', description: label, action: { label: 'Note why', run: () => openPractice(panel, 'section[data-feature="notes"] textarea') } });
    },
  };
}
