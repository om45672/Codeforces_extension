import { LANGUAGES } from '../state/defaults.js';
import { SYSTEM, keyLabel } from '../state/platform.js';
import { finishTour, isTourDue, onTourFinished } from '../state/storage.js';
import { html } from '../ui/dom.js';
import { row } from '../ui/settingsDialog.js';
import { TOUR_CSS, showTour } from '../ui/tour.js';

const SETTLE_MS = 350;
const LOOK_AGAIN_MS = 400;

const canRun = ({ system, hostReady }) => hostReady || system !== 'other';

/** What running tests takes, as far as the panel knows it at this moment. */
function aboutRunning(what, { system, hostReady, language = 'This language' }) {
  if (hostReady) return '';
  if (!canRun({ system, hostReady })) return `Running ${what} needs a computer with macOS, Windows or Linux, so here you check your code by submitting it.`;
  return `C++ and C run right here. ${language} needs the local runner, which is not connected yet: Settings has the command.`;
}

function aboutTests({ interactive, tests, ...state }) {
  if (interactive) return { title: 'Talk to your program', text: `This problem is interactive, so you type what the judge would answer. ${aboutRunning('your code', state)}` };
  if (!tests) return { title: 'Test your code', text: `This page has no samples, so add a test of your own. ${aboutRunning('it', state)}` };
  return { title: 'Test it on the samples', text: `The samples of this problem are already here. ${aboutRunning('them', state) || 'Add your own tests to catch what they miss.'}` };
}

/**
 * The steps. `parts` are selectors, the best one first: the next is used when there is no room beside it for the card.
 * `state` is asked when a step is shown, as the local runner may answer in the meantime.
 */
export function tourSteps(state) {
  const { system, hostReady, siteName, interactive } = state();
  const runs = canRun({ system, hostReady });
  const key = (keys) => html`<kbd class="kbd">${keyLabel(keys, system)}</kbd>`;
  const verdict = `the verdict appears ${interactive ? 'in the panel' : 'above the tests'}`;
  return [
    { id: 'code', parts: ['.cfse-code', '.cfse-code-head'], side: 'left', about: () => ({ title: 'Write your solution here', text: 'Pick a language at the top, and start from one of your templates. Your code is saved while you type.' }) },
    { id: 'tests', parts: ['.cfse-tests', '.cfse-tests-title'], side: 'top', about: () => aboutTests(state()) },
    {
      id: 'submit',
      parts: [runs ? '.cfse-main' : '#cfse-submit'],
      side: 'bottom',
      about: () => (runs
        ? { title: 'Run it, then submit', text: html`Run ${key("⌘'")} ${interactive ? 'starts your program' : 'tries your code on the tests'}. Submit ${key('⌘↵')} sends it to ${siteName} with your login, and ${verdict}.` }
        : { title: 'Submit from here', text: html`Submit ${key('⌘↵')} sends your code to ${siteName} with your login, and ${verdict}.` }),
    },
    { id: 'search', parts: ['.cfse-search'], side: 'bottom', about: () => ({ title: 'Find everything else', text: html`Themes, templates, notes, the editorial: type a few letters to find any action. ${key('⌘K')} opens this search from anywhere.` }) },
    { id: 'hide', parts: ['.cfse-bar [data-action="close"]'], side: 'bottom', about: () => ({ title: 'Hide it or resize it', text: html`Hide the editor here or with ${key('⌘⇧E')}, or drag its left edge to resize it. You can start this tour again in Settings.` }) },
  ];
}

/** Shows new users around, once. `show` draws it: { steps, onEnd } in, { close } out. */
export function tour(panel, show = showTour) {
  let shown = null;
  let beginning = false;

  const isSubmitting = () => Boolean(panel.submission.sending || panel.submission.state?.running);
  const isCalm = () => !document.hidden && !panel.away && !panel.root.querySelector('dialog[open]') && !isSubmitting();
  const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

  const state = () => ({
    system: SYSTEM,
    hostReady: Boolean(panel.runsOn()),
    language: LANGUAGES[panel.settings.language].label,
    siteName: panel.site.name,
    interactive: panel.tests.console.on,
    tests: panel.tests.tests.length,
  });

  /** Opens whatever is folded away, so that there is something to point at. */
  async function unfold() {
    panel.setMinimized(false);
    if (!panel.isOpen) panel.toggleOpen(true);
    await Promise.allSettled(panel.$('root').getAnimations().map((a) => a.finished));
  }

  /** `byItself`: nobody asked for it. Then it waits for an editor that is hidden, and `isOver()` ends the waiting. */
  async function begin({ byItself = false, isOver = () => false } = {}) {
    if (shown || beginning) return;
    beginning = true;
    try {
      while (!isCalm() || (byItself && !panel.isOpen)) {
        if (isOver()) return;
        await wait(LOOK_AGAIN_MS);
      }
      await unfold();
      if (!isCalm() || (byItself && !(await isTourDue()))) return;
      shown = show(panel, { steps: tourSteps(state), onEnd: () => { shown = null; } });
      // Seen is seen, however it ends: it does not begin by itself again.
      finishTour().catch(() => {}); // the extension was reloaded: nothing can be stored
    } finally {
      beginning = false;
    }
  }

  return {
    id: 'tour',
    css: TOUR_CSS,
    async start() {
      if (!(await isTourDue())) return;
      let over = false;
      onTourFinished(() => { over = true; });
      await wait(SETTLE_MS);
      await begin({ byItself: true, isOver: () => over });
    },
    async begin() {
      await null; // the dialog that asks for it closes first
      if (isSubmitting()) panel.toast({ title: 'Your code is being judged', description: 'Start the tour when the verdict is there.' });
      else await begin();
    },
    onToggle: (open) => { if (!open) shown?.close(); },
    commands: () => [{ title: 'Tour of the editor', icon: 'info', words: 'tutorial help guide introduction show me around', run: () => panel.actions().tour() }],
    settings: () => [{
      section: 'appearance',
      body: row('Tour of the editor', 'Shows the main parts again, in a few short steps.', html`<button type="button" class="btn" data-variant="outline" data-action="tour" data-close>Show me around</button>`),
    }],
  };
}
