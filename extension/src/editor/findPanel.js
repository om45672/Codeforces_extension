import { CM } from '../vendor/codemirror.js';
import { hasMainKey } from '../state/platform.js';
import { ICONS } from '../ui/icons.js';

const MAX_COUNTED = 999;

/** Find and replace bar for CodeMirror's search, built from Basecoat inputs and buttons. */
export function createFindPanel(view) {
  const dom = document.createElement('div');
  dom.className = 'cfse-find';
  dom.innerHTML = `
    <button type="button" class="btn" data-variant="ghost" data-size="icon-sm" data-find="expand" aria-expanded="false" data-tip="Replace" data-key="⌥⌘F" aria-label="Show replace">${ICONS.chevronRight}</button>
    <div class="cfse-find-rows">
      <div class="cfse-find-row">
        <label class="cfse-find-box">
          ${ICONS.search}
          <input type="text" name="search" main-field="true" placeholder="Find" aria-label="Find" autocomplete="off" spellcheck="false" />
          <output></output>
          <button type="button" class="cfse-find-flag" data-flag="caseSensitive" aria-pressed="false" data-tip="Match case" aria-label="Match case">${ICONS.caseSensitive}</button>
          <button type="button" class="cfse-find-flag" data-flag="wholeWord" aria-pressed="false" data-tip="Whole word" aria-label="Whole word">${ICONS.wholeWord}</button>
          <button type="button" class="cfse-find-flag" data-flag="regexp" aria-pressed="false" data-tip="Regular expression" aria-label="Regular expression"><span aria-hidden="true">.*</span></button>
        </label>
        <button type="button" class="btn" data-variant="ghost" data-size="icon-sm" data-find="prev" data-tip="Previous match" data-key="⇧↵" aria-label="Previous match">${ICONS.chevronUp}</button>
        <button type="button" class="btn" data-variant="ghost" data-size="icon-sm" data-find="next" data-tip="Next match" data-key="↵" aria-label="Next match">${ICONS.chevronDown}</button>
        <button type="button" class="btn" data-variant="ghost" data-size="sm" data-find="select" data-tip="Put a cursor at every match">Select all</button>
        <button type="button" class="btn" data-variant="ghost" data-size="icon-sm" data-find="close" data-tip="Close" data-key="esc" aria-label="Close find">${ICONS.close}</button>
      </div>
      <div class="cfse-find-row" data-replace-row hidden>
        <label class="cfse-find-box">${ICONS.replace}<input type="text" name="replace" placeholder="Replace with" aria-label="Replace with" autocomplete="off" spellcheck="false" /></label>
        <button type="button" class="btn" data-variant="outline" data-size="sm" data-find="replace">Replace</button>
        <button type="button" class="btn" data-variant="outline" data-size="sm" data-find="replaceAll">All</button>
      </div>
    </div>`;

  const find = dom.querySelector('[name="search"]');
  const replace = dom.querySelector('[name="replace"]');
  const count = dom.querySelector('output');
  const flags = [...dom.querySelectorAll('[data-flag]')];
  const expand = dom.querySelector('[data-find="expand"]');
  const replaceRow = dom.querySelector('[data-replace-row]');

  const show = (query) => {
    if (find.value !== query.search) find.value = query.search;
    if (replace.value !== query.replace) replace.value = query.replace;
    for (const flag of flags) flag.setAttribute('aria-pressed', query[flag.dataset.flag]);
  };
  const commit = () => {
    const query = new CM.SearchQuery({
      search: find.value,
      replace: replace.value,
      ...Object.fromEntries(flags.map((f) => [f.dataset.flag, f.getAttribute('aria-pressed') === 'true'])),
    });
    if (query.eq(CM.getSearchQuery(view.state))) return;
    view.dispatch({ effects: CM.setSearchQuery.of(query) });
    if (query.valid) jump(query);
  };
  /** Goes to the first match from the cursor on. CM.findNext would also select the text in the field, so the next key would replace it. */
  const jump = (query) => {
    const hit = [view.state.selection.main.from, 0].map((from) => query.getCursor(view.state, from).next()).find((result) => !result.done)?.value;
    if (!hit) return;
    view.dispatch({ selection: { anchor: hit.from, head: hit.to }, effects: CM.EditorView.scrollIntoView(hit.from, { y: 'center' }), userEvent: 'select.search' });
  };
  const recount = (state) => {
    const query = CM.getSearchQuery(state);
    let total = 0;
    let current = 0;
    if (query.valid) {
      const { from, to } = state.selection.main;
      const cursor = query.getCursor(state);
      for (let hit = cursor.next(); !hit.done && total < MAX_COUNTED; hit = cursor.next()) {
        total += 1;
        if (hit.value.from === from && hit.value.to === to) current = total;
      }
    }
    count.textContent = !find.value ? '' : total === 0 ? 'No results' : `${current || '–'} / ${total}${total === MAX_COUNTED ? '+' : ''}`;
    count.classList.toggle('none', Boolean(find.value) && total === 0);
  };
  const toggleReplace = (open) => {
    replaceRow.hidden = !open;
    expand.setAttribute('aria-expanded', String(open));
  };

  const actions = {
    expand: () => toggleReplace(replaceRow.hidden),
    next: CM.findNext,
    prev: CM.findPrevious,
    select: (v) => { CM.selectMatches(v); v.focus(); },
    replace: CM.replaceNext,
    replaceAll: CM.replaceAll,
    close: (v) => { CM.closeSearchPanel(v); v.focus(); },
  };
  dom.addEventListener('click', (e) => {
    const flag = e.target.closest('[data-flag]');
    if (flag) {
      flag.setAttribute('aria-pressed', String(flag.getAttribute('aria-pressed') !== 'true'));
      commit();
    }
    const action = e.target.closest('[data-find]')?.dataset.find;
    if (action) actions[action](view);
  });
  dom.addEventListener('input', commit);
  dom.addEventListener('keydown', (e) => {
    const mod = e.metaKey || e.ctrlKey;
    const run = (command) => { e.preventDefault(); e.stopPropagation(); command(view); };
    if (e.key === 'Escape') run(actions.close);
    else if (e.key === 'F3' || (mod && e.key.toLowerCase() === 'g')) run(e.shiftKey ? CM.findPrevious : CM.findNext);
    else if (mod && e.key.toLowerCase() === 'f') run(() => find.select());
    else if (hasMainKey(e) && e.key.toLowerCase() === 'h') run(openReplace); // or Chrome opens its history
    else if (e.key === 'Enter' && !mod && !e.altKey) run(e.target === replace ? CM.replaceNext : e.shiftKey ? CM.findPrevious : CM.findNext);
  });
  dom.addEventListener('cfse:replace', () => { toggleReplace(true); (find.value ? replace : find).select(); });

  show(CM.getSearchQuery(view.state));
  recount(view.state);
  return {
    dom,
    top: true,
    mount: () => find.select(),
    update(u) {
      const query = CM.getSearchQuery(u.state);
      if (query !== CM.getSearchQuery(u.startState)) show(query);
      if (u.docChanged || u.selectionSet || query !== CM.getSearchQuery(u.startState)) recount(u.state);
    },
  };
}

/** Opens the bar with the replace row unfolded. */
export function openReplace(view) {
  CM.openSearchPanel(view);
  view.dom.querySelector('.cfse-find')?.dispatchEvent(new CustomEvent('cfse:replace'));
  return true;
}
