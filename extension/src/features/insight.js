import { contestOf, loadContest } from '../contest.js';
import { loadValue, saveValue } from '../state/storage.js';
import { html, icon } from '../ui/dom.js';

const EXPERIMENTAL_NOTE = 'It is marked as experimental, so take it as a rough guess.';
/** The rating from which on a name and colour applies. The colours are theme variables, so they are readable in every theme. */
const LEVELS = {
  codeforces: [
    [0, 'newbie', 'grey'], [1200, 'pupil', 'green'], [1400, 'specialist', 'cyan'], [1600, 'expert', 'blue'], [1900, 'candidate master', 'violet'],
    [2100, 'master', 'orange'], [2300, 'international master', 'orange'], [2400, 'grandmaster', 'red'],
  ],
  atcoder: [
    [0, 'grey', 'grey'], [400, 'brown', 'brown'], [800, 'green', 'green'], [1200, 'cyan', 'cyan'], [1600, 'blue', 'blue'],
    [2000, 'yellow', 'yellow'], [2400, 'orange', 'orange'], [2800, 'red', 'red'],
  ],
};
export const LEVEL_COLORS = {
  grey: 'var(--muted-foreground)',
  brown: 'color-mix(in srgb, var(--orange) 55%, var(--muted-foreground))',
  green: 'var(--success)',
  cyan: 'var(--cyan)',
  blue: 'var(--info)',
  violet: 'var(--purple)',
  yellow: 'var(--warning)',
  orange: 'var(--orange)',
  red: 'var(--destructive)',
};

/** AtCoder Problems squeezes low estimates into 0 to 400, so that none is negative. */
export const clipDifficulty = (d) => Math.round(d >= 400 ? d : 400 / Math.exp(1 - d / 400));

/** The name and the colour that go with a rating. */
export function levelOf(siteId, rating) {
  const [, name, color] = LEVELS[siteId].findLast(([from]) => rating >= from) || LEVELS[siteId][0];
  return { name, color };
}

export const UNSURE = 'Could not tell whether the contest is over.';
const RECHECK_MS = 60 * 1000;

/**
 * Why hints are off right now, or ''. What is given away here would be cheating during a contest, so one that cannot be read
 * counts as possibly running until the user says `anyway`. Only the phase counts: system tests go on after the end.
 */
export function closedBecause(contest, anyway = false) {
  switch (contest?.phase) {
    case 'over': return '';
    case 'before': return 'Not available before the contest.';
    case 'running': return contest.virtual ? 'Not available until your virtual contest is over.' : 'Not available until the contest is over.';
    default: return anyway ? '' : UNSURE;
  }
}

const gates = new WeakMap();

/**
 * Decides for everything that gives hints whether it may. `check()` looks at the contest again and resolves to the reason
 * against, or ''. One "Show anyway" opens all of them, for as long as the page is open.
 */
export function gateOf(panel) {
  if (gates.has(panel)) return gates.get(panel);
  const listeners = [];
  let anyway = false;
  let own = null; // { contest, at }: what another try found out, as `contestOf` keeps its first "unknown"
  const askAgain = async () => {
    const contest = await loadContest(panel.site, panel.problem, { again: true, doc: panel.doc }).catch(() => null);
    if (contest && contest.phase !== 'unknown') own = { contest, at: Date.now() };
  };
  const gate = {
    closed: '',
    async check() {
      let contest = await contestOf(panel);
      if (contest.phase === 'unknown' && own) {
        if (own.contest.phase !== 'over' && Date.now() - own.at > RECHECK_MS) await askAgain();
        contest = own.contest;
      }
      const before = gate.closed;
      gate.closed = closedBecause(contest, anyway);
      if (gate.closed !== before) listeners.forEach((listener) => listener());
      return gate.closed;
    },
    allow() {
      anyway = true;
      return gate.check();
    },
    async retry() {
      await askAgain();
      return gate.check();
    },
    onChange: (listener) => listeners.push(listener),
    /** What a section shows instead of its contents. AtCoder's times are on the open page, so asking again would not change them. */
    markup: () => html`<p class="cfse-note">${gate.closed}</p>${gate.closed === UNSURE && html`<div class="cfse-insight-gate">
      <button type="button" class="btn" data-variant="outline" data-size="sm" data-gate="allow">${icon('eye')}Show anyway</button>
      ${panel.site.id !== 'atcoder' && html`<button type="button" class="btn" data-variant="ghost" data-size="sm" data-gate="retry">${icon('reset')}Check again</button>`}</div>`}`,
    /** Handles clicks on that. */
    onClick(e) {
      const button = e.target.closest('[data-gate]');
      if (!button) return;
      e.stopPropagation(); // or it would count as a click outside the popover once the section is drawn again
      button.disabled = true;
      gate[button.dataset.gate]().then(() => { button.disabled = false; });
    },
    /** Says why nothing happens, for commands. `go` runs if the user wants to go on. */
    tell(go) {
      panel.toast({ title: gate.closed, action: gate.closed === UNSURE ? { label: 'Show anyway', run: async () => { if (!(await gate.allow())) go(); } } : undefined });
    },
  };
  gates.set(panel, gate);
  return gate;
}

/** Rating and tags from the texts of the tag boxes in Codeforces' sidebar. Null when it shows none, which can also be a setting there. */
export function readTagBoxes(boxes) {
  const texts = boxes.map((el) => ({ text: el.textContent.replace(/\s+/g, ' ').trim(), title: el.getAttribute('title') || '' })).filter(({ text }) => text);
  if (!texts.length) return null;
  const difficulty = texts.find(({ text, title }) => /^\*\d+$/.test(text) || (title === 'Difficulty' && /\d/.test(text)));
  return {
    rating: difficulty ? Number(difficulty.text.replace(/\D/g, '')) : 0,
    tags: texts.filter((each) => each !== difficulty).map(({ text }) => text),
  };
}

const CSS_TEXT = `
.cfse-insight-row { display: flex; align-items: center; gap: 6px; min-height: 28px; }
.cfse-insight-row + .cfse-insight-row { margin-top: 6px; }
.cfse-insight-row > span:first-child { flex: none; width: 62px; color: var(--muted-foreground); font-size: 12px; }
.cfse-insight-row > div { display: flex; flex: 1; flex-wrap: wrap; align-items: center; gap: 5px 6px; min-width: 0; }
.cfse-insight-row b { font-size: 14px; font-weight: 650; font-variant-numeric: tabular-nums; }
.cfse-insight-level { display: inline-flex; align-items: center; gap: 6px; font-weight: 550; }
.cfse-insight-level::before { content: ""; width: 8px; height: 8px; border-radius: 50%; background: currentColor; }
.cfse-practice h3 > .cfse-insight-again { margin: -4px -4px -4px auto; }
section[data-feature="insight"] > .cfse-insight-row ~ .cfse-note { margin-top: 8px; }
.cfse-insight-gate { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
`;

/**
 * Codeforces shows the tags beside the statement. They go only while the panel is open and its sidebar is not hidden:
 * `cfse-split-open` leaves with the panel, and then the page is as it was.
 */
const PAGE_CSS = `
html.cfse-split-open .cfse-spoiler { display: none !important; }
.cfse-show-spoilers { display: none; }
html.cfse-split-open .cfse-show-spoilers { display: inline-block; }
`;

/** Rating and tags of the problem, hidden until the user asks for them. */
export function insight(panel) {
  const { site, problem } = panel;
  const onAtCoder = site.id === 'atcoder';
  const key = `insight:${problem.key}`;
  const what = onAtCoder ? 'difficulty' : 'rating';
  /** `tags` counts the revealed ones. */
  const shown = { rating: false, tags: 0 };
  let section = null;
  const gate = gateOf(panel);
  let facts;
  let busy = '';
  let error = '';
  let boxes = [];
  let pageButton = null;

  /** Codeforces' own page is the quickest source. Its list is for when the user has the tags switched off there. */
  async function loadFacts() {
    if (facts !== undefined) return;
    facts = onAtCoder ? undefined : readTagBoxes(boxes) || undefined;
    if (facts) return;
    const name = problem.title.replace(/^[A-Z]\d*\.\s*/, '');
    const res = await panel.send({ type: 'cfse:problem-rating', site: site.id, contestId: problem.contestId, index: problem.index, name, taskId: problem.taskId });
    if (!res?.ok) throw new Error(/context invalidated/i.test(res?.error) ? 'The extension was updated. Reload this page to go on.' : res?.error || 'Could not load it.');
    facts = res.found;
    if (facts && onAtCoder) facts = { ...facts, rating: clipDifficulty(facts.rating), rated: true };
  }

  const isRated = () => Boolean(facts && (facts.rated || facts.rating));
  const missing = () => {
    if (onAtCoder) return 'AtCoder Problems has no estimate for this problem yet.';
    if (!['contest', 'problemset'].includes(problem.kind) && !facts) return 'Codeforces rates only problems of its regular rounds.';
    return 'Codeforces has not rated this problem yet. That takes a few days after a contest.';
  };

  /** Shows more, and remembers it. Resolves to false when there is nothing to show now. */
  async function reveal(change, from) {
    if (busy) return false;
    busy = from;
    error = '';
    render();
    if (!(await gate.check())) {
      try {
        await loadFacts();
        Object.assign(shown, change(shown));
        saveValue(key, { ...shown }).catch(() => {}); // the extension was reloaded: it still shows, for this page
      } catch (err) {
        error = err.message;
      }
    }
    busy = '';
    render();
    renderPage();
    return !gate.closed && !error;
  }

  /** What was revealed before is shown again without asking, once it may be. */
  async function recall() {
    if (!gate.closed && (shown.rating || shown.tags)) await loadFacts().catch(() => {});
    render();
    renderPage();
  }

  const showRating = () => ({ rating: true });
  const showTag = ({ tags }) => ({ tags: Math.min(tags + 1, facts?.tags.length || 1) });
  const showTags = () => ({ tags: facts?.tags.length || 1 });

  // ---- The section in the popover ----

  const button = (action, label) => html`<button type="button" class="btn" data-variant="outline" data-size="sm" data-insight="${action}" ${busy ? 'disabled' : ''}>${busy === action ? html`<span class="cfse-spin">${icon('loader')}</span>` : icon(action === 'rating' ? 'eye' : 'tag')}${label}</button>`;

  function ratingRow() {
    if (!shown.rating || facts === undefined) return button('rating', `Show ${what}`);
    if (!isRated()) return html`<span class="cfse-note">${missing()}</span>`;
    const level = levelOf(site.id, facts.rating);
    return html`<b>${facts.rating}</b><span class="cfse-insight-level" style="color:${LEVEL_COLORS[level.color]}">${level.name}</span>`;
  }

  function tagsRow() {
    if (!shown.tags || facts === undefined) return [button('tag', 'Show a tag'), button('tags', 'Show all')];
    const tags = facts?.tags || [];
    if (!tags.length) return html`<span class="cfse-note">Codeforces lists no tags for this problem.</span>`;
    return [
      tags.slice(0, shown.tags).map((tag) => html`<span class="badge" data-variant="secondary">${tag}</span>`),
      shown.tags < tags.length && [button('tag', 'Show another'), tags.length - shown.tags > 1 && button('tags', 'Show all')],
    ];
  }

  function note() {
    if (onAtCoder && shown.rating && isRated()) {
      return html`<p class="cfse-note">Estimate by <a href="https://kenkoooo.com/atcoder/" target="_blank" rel="noopener noreferrer">AtCoder Problems</a>.${facts.experimental && ` ${EXPERIMENTAL_NOTE}`}</p>`;
    }
    return !onAtCoder && shown.rating && isRated() && html`<p class="cfse-note">About half of the people with this rating solve it in the contest.</p>`;
  }

  function render() {
    if (!section) return;
    const focused = section.getRootNode().activeElement?.dataset?.insight;
    const heading = onAtCoder ? 'Difficulty' : 'Rating and tags';
    const anything = !gate.closed && facts !== undefined && (shown.rating || shown.tags > 0);
    section.innerHTML = html`<h3>${icon('chart')}${heading}${anything && html`<button type="button" class="btn cfse-insight-again" data-variant="ghost" data-size="sm" data-insight="hide">Hide again</button>`}</h3>
      ${gate.closed ? gate.markup() : html`
        <div class="cfse-insight-row"><span>${onAtCoder ? 'Estimate' : 'Rating'}</span><div>${ratingRow()}</div></div>
        ${!onAtCoder && html`<div class="cfse-insight-row"><span>Tags</span><div>${tagsRow()}</div></div>`}
        ${error ? html`<p class="cfse-note" role="alert">${error} Try again in a moment.</p>` : note()}`}`;
    if (focused) (section.querySelector(`[data-insight="${focused}"]`) || section.querySelector('[data-insight]'))?.focus();
  }

  // ---- The tags on Codeforces' own page ----

  function mountPage() {
    if (onAtCoder) return;
    boxes = [...panel.doc.querySelectorAll('#sidebar .tag-box')];
    const box = boxes[0]?.closest('.sidebox');
    if (!box || panel.hosted) return;
    const style = document.createElement('style');
    style.id = 'cfse-spoiler-style';
    style.textContent = PAGE_CSS;
    document.getElementById(style.id)?.remove();
    document.head.append(style);
    pageButton = document.createElement('a'); // Codeforces styles buttons for its forms
    pageButton.href = '#';
    pageButton.setAttribute('role', 'button');
    pageButton.className = 'cfse-show-spoilers';
    pageButton.addEventListener('click', (e) => {
      e.preventDefault();
      const showAll = async () => {
        if (await reveal(() => ({ rating: true, ...showTags() }), 'tags')) return;
        if (gate.closed) gate.tell(showAll);
        else panel.toast({ title: error });
      };
      showAll();
    });
    boxes[0].parentElement.before(pageButton);
  }

  /** Each tag comes back to the page as it is revealed. */
  function renderPage() {
    if (!pageButton) return;
    let tag = 0;
    let hidden = 0;
    for (const el of boxes) {
      const isRating = /^\s*\*\d+\s*$/.test(el.textContent);
      const visible = !gate.closed && (isRating ? shown.rating : tag < shown.tags);
      if (!isRating) tag += 1;
      if (!visible) hidden += 1;
      // Every tag sits in a rounded box of its own, which would stay behind empty.
      const own = el.parentElement.querySelectorAll('.tag-box').length === 1 ? el.parentElement : el;
      own.classList.toggle('cfse-spoiler', !visible);
    }
    pageButton.style.display = hidden ? '' : 'none';
    pageButton.textContent = hidden === boxes.length ? 'Show rating and tags' : 'Show the rest';
  }

  // ---- From the command palette ----

  async function tellRating() {
    if (!(await reveal(showRating, 'rating'))) {
      if (gate.closed) gate.tell(tellRating);
      else panel.toast({ title: `Could not load the ${what}`, description: error, category: 'warning' });
      return;
    }
    if (!isRated()) panel.toast({ title: missing() });
    else {
      const level = levelOf(site.id, facts.rating).name;
      panel.toast({
        title: onAtCoder ? `Difficulty ${facts.rating}, ${level}` : `Rated ${facts.rating}, ${level}`,
        description: onAtCoder ? `Estimate by AtCoder Problems.${facts.experimental ? ` ${EXPERIMENTAL_NOTE}` : ''}` : undefined,
      });
    }
  }

  async function tellTag() {
    const before = shown.tags;
    if (!(await reveal(showTag, 'tag'))) {
      if (gate.closed) gate.tell(tellTag);
      else panel.toast({ title: 'Could not load the tags', description: error, category: 'warning' });
      return;
    }
    const tags = facts?.tags || [];
    if (!tags.length) panel.toast({ title: 'Codeforces lists no tags for this problem' });
    else panel.toast({ title: tags.slice(0, shown.tags).join(', '), description: before >= tags.length ? 'That is all of them.' : `${shown.tags} of ${tags.length} tags` });
  }

  return {
    id: 'insight',
    css: CSS_TEXT,
    commands: () => [
      { title: `Show ${what}`, icon: 'chart', words: 'rating difficulty hint practice', run: tellRating },
      !onAtCoder && { title: 'Show a tag', icon: 'tag', words: 'tags hint practice topic', run: tellTag },
    ].filter(Boolean),
    practice: {
      order: 10,
      mount(el) {
        section = el;
        section.addEventListener('click', (e) => {
          const action = e.target.closest('[data-insight]')?.dataset.insight;
          // The section is drawn again at once. A click that is no longer in it would count as one outside and close the popover.
          if (action) e.stopPropagation();
          if (action === 'rating') reveal(showRating, action);
          if (action === 'tag') reveal(showTag, action);
          if (action === 'tags') reveal(showTags, action);
          if (action === 'hide') reveal(() => ({ rating: false, tags: 0 }), action);
        });
        // The contest may have ended since the page was opened.
        section.closest('.popover').firstElementChild.addEventListener('click', () => gate.check());
        section.addEventListener('click', gate.onClick);
        gate.onChange(recall);
        mountPage();
        render();
        renderPage();
      },
    },
    async start() {
      Object.assign(shown, await loadValue(key));
      await gate.check();
      await recall();
    },
  };
}
