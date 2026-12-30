import { contestOf, noteVerdict, onContestChanged } from '../contest.js';
import { SYSTEM } from '../state/platform.js';
import { formatDuration, html, icon } from '../ui/dom.js';

const LAST_MINUTES_MS = 10 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const STATUS_WORDS = { solved: 'solved', tried: 'tried, not solved yet' };

/** What the clock shows, or null when there is no time that is known for sure. */
export function clockOf({ phase, virtual, startsAt, endsAt }, now = Date.now()) {
  const at = { before: startsAt, running: endsAt }[phase];
  if (!at || at <= now) return null;
  const left = Math.ceil((at - now) / 1000) * 1000;
  const hours = Math.floor(left / HOUR_MS);
  const text = hours >= 48 ? `${Math.floor(hours / 24)} d ${hours % 24} h` : formatDuration(left);
  const what = virtual ? 'virtual contest' : 'contest';
  return phase === 'before'
    ? { text: `Starts in ${text}`, tip: `Until the ${what} starts`, urgent: false, at }
    : { text, tip: `Time left in the ${what}`, urgent: left <= LAST_MINUTES_MS, at };
}

/** The problem `step` places away, or null at either end. */
export function neighbour(problems, step) {
  const at = problems.findIndex((p) => p.current);
  return (at < 0 ? null : problems[at + step]) || null;
}

/**
 * ⌃⌘← and ⌃⌘→ give -1 and 1. ⌥⌘ with arrows switches tabs in Chrome, and ⌃⌥ with arrows moves windows in Rectangle and Magnet.
 * On other systems it is Shift+Alt with the arrows. `platform.js` says why.
 */
export function stepOf({ key, ctrlKey, metaKey, altKey, shiftKey }, system = SYSTEM) {
  const [held, free] = [[ctrlKey, metaKey], [altKey, shiftKey]];
  const [wanted, others] = system === 'mac' ? [held, free] : [free, held];
  if (!wanted.every(Boolean) || others.some(Boolean)) return 0;
  return { ArrowLeft: -1, ArrowRight: 1 }[key] || 0;
}

/** The problems of the contest under the header, and the time that is left. */
export function contestBar(panel) {
  if (panel.hosted) return null; // the site has a contest of its own around the problem
  let el = null;
  let info = null;
  let timer = null;
  const problems = () => info?.problems || [];
  const hasTabs = () => problems().length > 1;

  async function go(problem, sure = false) {
    if (!sure && !chrome.runtime?.id) {
      panel.toast({
        title: 'Your last changes cannot be saved',
        description: 'The extension was updated. Copy your code before you leave this page.',
        category: 'warning',
        action: { label: 'Leave anyway', run: () => go(problem, true) },
      });
      return;
    }
    try {
      await panel.saveDraftNow();
    } finally {
      location.assign(problem.url);
    }
  }

  function move(step) {
    const next = neighbour(problems(), step);
    if (next) go(next);
    else panel.toast({ title: step > 0 ? 'This is the last problem' : 'This is the first problem' });
  }

  function tick() {
    clearTimeout(timer);
    const slot = el.querySelector('.cfse-contest-clock');
    if (!slot || document.hidden) return;
    const clock = clockOf(info);
    slot.hidden = !clock;
    if (!clock) return;
    slot.lastElementChild.textContent = clock.text;
    slot.dataset.tip = clock.tip;
    slot.toggleAttribute('data-urgent', clock.urgent);
    timer = setTimeout(tick, (clock.at - Date.now()) % 1000 || 1000);
  }

  /** Fades the edge behind which there are more problems. */
  function markEdges() {
    const tabs = el.querySelector('.cfse-contest-tabs');
    if (!tabs) return;
    tabs.toggleAttribute('data-before', tabs.scrollLeft > 1);
    tabs.toggleAttribute('data-after', tabs.scrollLeft + tabs.clientWidth < tabs.scrollWidth - 1);
  }

  function render() {
    if (!el) return;
    clearTimeout(timer);
    if (panel.settings.contestBar === false || !hasTabs()) {
      el.innerHTML = '';
      return;
    }
    const scrolled = el.querySelector('.cfse-contest-tabs')?.scrollLeft;
    el.innerHTML = html`<div class="cfse-contest">
      <nav class="cfse-contest-tabs" aria-label="Problems of this contest">${problems().map((p) => html`<a class="btn" data-variant="${p.current ? 'secondary' : 'ghost'}" data-size="sm" data-status="${p.status}" href="${p.url}" ${p.current ? html`aria-current="page"` : ''}
        aria-label="${[`${p.index}: ${p.name}`, STATUS_WORDS[p.status]].filter(Boolean).join(', ')}" data-tip="${[p.name || p.index, STATUS_WORDS[p.status]].filter(Boolean).join(' · ')}">${p.index}${p.status === 'solved' ? icon('check') : p.status === 'tried' && html`<i></i>`}</a>`)}</nav>
      <span class="cfse-contest-clock" role="timer" hidden>${icon('clock')}<span></span></span>
    </div>`;
    tick();
    const tabs = el.querySelector('.cfse-contest-tabs');
    const current = tabs.querySelector('[aria-current]');
    tabs.scrollLeft = scrolled ?? (current ? current.offsetLeft - tabs.offsetLeft - (tabs.clientWidth - current.offsetWidth) / 2 : 0);
    markEdges();
  }

  function mount(slot) {
    el = slot;
    el.addEventListener('click', (e) => {
      const link = e.target.closest('.cfse-contest-tabs a');
      if (!link || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // opening it elsewhere is up to the browser
      e.preventDefault();
      if (!link.hasAttribute('aria-current')) go(problems().find((p) => p.url === link.href) || { url: link.href });
    });
    el.addEventListener('scroll', markEdges, true);
    el.addEventListener('wheel', (e) => {
      const tabs = e.target.closest('.cfse-contest-tabs');
      if (!tabs || tabs.scrollWidth <= tabs.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      tabs.scrollLeft += e.deltaY;
    }, { passive: false });
    new ResizeObserver(markEdges).observe(el);
    document.addEventListener('visibilitychange', () => { if (info) tick(); });
    onContestChanged(panel, render);
    contestOf(panel).then((contest) => {
      info = contest;
      render();
    });
  }

  return {
    id: 'contestBar',
    bar: { order: 10, mount },
    css: `
.cfse-contest { display: flex; align-items: center; gap: 10px; }
.cfse-contest-tabs { display: flex; flex: 1; gap: 2px; min-width: 0; overflow: auto hidden; scrollbar-width: none !important; overscroll-behavior: contain; --before: 0px; --after: 0px; mask-image: linear-gradient(90deg, transparent, #000 var(--before), #000 calc(100% - var(--after)), transparent); }
.cfse-contest-tabs[data-before] { --before: 26px; }
.cfse-contest-tabs[data-after] { --after: 26px; }
.cfse-contest-tabs .btn { flex: none; gap: 5px; min-width: 30px; height: 26px; padding: 0 9px; font-size: 12.5px; font-weight: 550; text-decoration: none; }
.cfse-contest-tabs .btn:focus-visible { outline-offset: -2px; }
.cfse-contest-tabs .btn svg { width: 13px; height: 13px; }
.cfse-contest-tabs .btn i { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.cfse-contest-tabs .btn[data-status="solved"] { color: var(--success); }
.cfse-contest-tabs .btn[data-status="tried"] { color: var(--warning); }
.cfse-contest-clock { display: flex; align-items: center; gap: 6px; flex: none; padding-right: 6px; color: var(--muted-foreground); font-size: 12.5px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.cfse-contest-clock svg { width: 14px; height: 14px; }
.cfse-contest-clock[data-urgent] { color: var(--warning); font-weight: 600; }`,
    keys: [['Next, previous problem', '⌃⌘→  ⌃⌘←']],
    onKey(e) {
      const step = hasTabs() && stepOf(e);
      return step ? () => move(step) : null;
    },
    commands: () => (!hasTabs() ? [] : [
      { title: 'Next problem', icon: 'chevronRight', key: '⌃⌘→', words: 'contest', run: () => move(1) },
      { title: 'Previous problem', icon: 'chevronLeft', key: '⌃⌘←', words: 'contest', run: () => move(-1) },
      ...problems().filter((p) => !p.current).map((p) => ({ title: `Go to problem ${p.index}: ${p.name}`, icon: p.status === 'solved' ? 'check' : 'arrowRight', words: 'contest', typedOnly: true, run: () => go(p) })),
    ]),
    settings: () => [{
      section: 'appearance',
      fields: [{ key: 'contestBar', label: 'Problems of the contest', type: 'switch', hint: 'A row under the header with every problem, what you solved, and the time left.' }],
    }],
    onSettings(patch) {
      if ('contestBar' in patch) render();
    },
    async onVerdict({ verdict, accepted }) {
      if (verdict === 'CE') return; // no attempt on either site
      await noteVerdict(panel, accepted ? 'solved' : 'tried');
      render();
    },
  };
}
