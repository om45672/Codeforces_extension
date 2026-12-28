import { DRIVER_CSS, createDriver } from '../vendor/driver.js';
import { html, prefersReducedMotion } from './dom.js';
import { SQUIGGLE } from './squiggle.js';

const CARD_WIDTH = 300;
const CARD_HEIGHT = 200; // more than any step needs
const CARD_GAP = 60; // room for the arrow
const ARROW_LENGTH = 48;
const ARROW_BOX = 12;
const ARROW_AWAY = (CARD_GAP - ARROW_BOX) / 2; // from the box at the card to the middle of the gap
const PADDING = 4;
const RADIUS = 9; // of the parts that have none of their own
const MOVE_MS = 260;

export const TOUR_CSS = `${DRIVER_CSS}
.cfse-tour { position: fixed; inset: 0; width: 100vw; max-width: none; height: 100vh; max-height: none; margin: 0; padding: 0; overflow: hidden; border: 0; background: none; color: var(--foreground); outline: none; }
.cfse-tour::backdrop { background: none; }
.cfse-tour > section { position: absolute; inset: 0; }
/* A ring around the part, in the gap that is left free around it. */
.driver-active-element { outline: 2px solid var(--primary-text) !important; outline-offset: 2px !important; }
:is(.cfse-main, .cfse-code-head, .cfse-tests-title).driver-active-element { border-radius: ${RADIUS}px; }
.driver-popover {
  --driver-popover-font-family: var(--font-ui);
  display: block;
  width: ${CARD_WIDTH}px;
  min-width: 0;
  max-width: calc(100vw - 24px);
  padding: 15px 16px 14px;
  border: 1px solid var(--input);
  border-radius: 14px;
  background: var(--popover);
  color: var(--foreground);
  font-size: 13px;
  line-height: 1.55;
  box-shadow: 0 18px 50px rgb(0 0 0 / .38);
}
.driver-popover:focus { outline: none; }
.driver-popover-title { font-size: 14.5px; font-weight: 650; line-height: 1.4; }
.driver-popover-title:not([style*="none"]) + .driver-popover-description { margin-top: 5px; }
.driver-popover-description { color: var(--muted-foreground); font-size: 13px; line-height: 1.55; text-wrap: pretty; }
.driver-popover-description .kbd { height: 18px; min-width: 0; padding: 0 5px; border-radius: 5px; background: var(--accent); color: var(--foreground); font-size: 11.5px; vertical-align: 1px; }
.driver-popover-footer { gap: 8px; margin-top: 14px; text-align: left; }
.driver-popover-progress-text { flex: 1; color: var(--muted-foreground); font-size: 12px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.driver-popover-navigation-btns { flex: none; gap: 8px; }
.driver-popover-navigation-btns button + button { margin: 0; }
.driver-popover-footer .btn { height: 30px; padding: 0 12px; border-radius: 10px; font-size: 12.5px; }
.driver-popover-footer .btn .kbd { margin-left: 1px; font-size: 11px; }
.driver-popover-footer .btn:focus-visible { outline: 2px solid var(--primary-text); outline-offset: 2px; }
/* driver.js puts a small box at the edge of the card, level with the part. The arrow goes from there to the part. */
.driver-popover-arrow { width: ${ARROW_BOX}px; height: ${ARROW_BOX}px; border: 0; background: none; }
.cfse-tour .cfse-squiggle { position: absolute; top: calc(50% - 10px); left: calc(50% - ${ARROW_LENGTH / 2}px); width: ${ARROW_LENGTH}px; height: 20px; overflow: visible; fill: none; stroke: #fff; stroke-width: 2.25; stroke-linecap: round; stroke-linejoin: round; rotate: var(--turn); translate: var(--away); pointer-events: none; }
.cfse-squiggle path { vector-effect: non-scaling-stroke; }
.driver-popover-arrow-side-left { --turn: 0deg; --away: ${ARROW_AWAY}px 0; }
.driver-popover-arrow-side-right { --turn: 180deg; --away: -${ARROW_AWAY}px 0; }
.driver-popover-arrow-side-top { --turn: 90deg; --away: 0 ${ARROW_AWAY}px; }
.driver-popover-arrow-side-bottom { --turn: -90deg; --away: 0 -${ARROW_AWAY}px; }
@media (prefers-reduced-motion: no-preference) {
  .cfse-squiggle { animation: cfse-point .9s ease-in-out .7s 2; }
  .cfse-squiggle path { stroke-dasharray: 1; animation: cfse-draw .45s ease-out backwards; }
  .cfse-squiggle path + path { animation-duration: .2s; animation-delay: .4s; }
}
@keyframes cfse-draw { from { stroke-dashoffset: 1; opacity: 0; } 1% { opacity: 1; } to { stroke-dashoffset: 0; } }
@keyframes cfse-point { 50% { transform: translateX(-6px); } }
`;

/**
 * driver.js looks things up on `document` and hangs its overlay and card on the body. Here the body is a place in the
 * panel's shadow tree, so the page can neither style nor see the tour, and keys and clicks are heard before the panel's host.
 */
function scopedDriver(root, app, body) {
  const listenOn = (target) => ({
    addEventListener: (...args) => target(args[0]).addEventListener(...args),
    removeEventListener: (...args) => target(args[0]).removeEventListener(...args),
  });
  const call = (name) => (...args) => globalThis[name](...args);
  return createDriver({
    body,
    documentElement: app,
    get activeElement() { return root.activeElement || body; },
    createElement: (name) => document.createElement(name),
    createElementNS: (...args) => document.createElementNS(...args),
    getElementById: (id) => root.getElementById(id),
    querySelector: (selector) => root.querySelector(selector),
    querySelectorAll: (selector) => root.querySelectorAll(selector),
    ...listenOn(() => root),
  }, {
    get innerWidth() { return innerWidth; },
    get innerHeight() { return innerHeight; },
    ...Object.fromEntries(['getComputedStyle', 'setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'].map((name) => [name, call(name)])),
    ...listenOn((type) => (['resize', 'scroll', 'blur'].includes(type) ? window : root)),
  });
}

/** Whether the card fits beside a part, on any side of it. */
export function hasRoom({ left, top, right, bottom }, width, height) {
  const [x, y] = [CARD_WIDTH + CARD_GAP + PADDING, CARD_HEIGHT + CARD_GAP + PADDING];
  return left >= x || width - right >= x || top >= y || height - bottom >= y;
}

/**
 * Leads through the steps of features/tour.js. The tour is a modal dialog: nothing behind it can be clicked or typed in,
 * and Escape closes it. `onEnd` is called once, however it ends.
 */
export function showTour({ root, app }, { steps, onEnd }) {
  const dialog = Object.assign(document.createElement('dialog'), { className: 'cfse-tour' });
  dialog.setAttribute('aria-label', 'Tour of the editor');
  dialog.tabIndex = -1;
  const body = document.createElement('section');
  dialog.append(body);
  app.append(dialog);

  const isShown = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const partOf = ({ parts }) => {
    const found = parts.map((part) => root.querySelector(part)).filter((el) => el && isShown(el));
    return found.find((el) => hasRoom(el.getBoundingClientRect(), innerWidth, innerHeight)) || found.at(-1);
  };
  const present = () => steps.filter(partOf);

  const driver = scopedDriver(root, app, body)({
    animate: !prefersReducedMotion(),
    duration: MOVE_MS,
    overlayColor: 'rgb(6 8 15)',
    overlayOpacity: 0.6,
    stagePadding: PADDING,
    popoverOffset: CARD_GAP,
    overlayClickBehavior: 'none',
    disableActiveInteraction: true,
    scrollIntoView: false,
    showProgress: true,
    progressText: '{{current}} of {{total}}',
    prevBtnText: 'Back',
    closeBtnLabel: 'Skip the tour',
    onHighlightStarted: (el, _step, { config }) => {
      config.stageRadius = (parseFloat(getComputedStyle(el).borderRadius) || RADIUS) + PADDING;
      // The card is away for a moment. Keys pressed until it is back must not go to the page.
      dialog.focus();
    },
    onPopoverRender: ({ wrapper, arrow, title, progress, description, closeButton, previousButton, nextButton, footer, footerButtons }, { driver: { isFirstStep } }) => {
      // Without their usual class the buttons of driver.js look like the others in the panel.
      for (const [button, className, variant] of [[closeButton, '', 'ghost'], [previousButton, 'driver-popover-prev-btn', 'outline'], [nextButton, 'driver-popover-next-btn', 'primary']]) {
        button.className = `btn ${className}`;
        button.dataset.variant = variant;
      }
      closeButton.addEventListener('click', () => dialog.close());
      closeButton.innerHTML = html`Skip<kbd class="kbd">esc</kbd>`;
      previousButton.hidden = isFirstStep();
      footer.insertBefore(closeButton, footerButtons);
      // The focus goes from one Next to the other, so that is where a screen reader hears about the step.
      progress.id = 'driver-popover-progress';
      nextButton.setAttribute('aria-describedby', [title, description, progress].map((el) => el.id).join(' '));
      wrapper.setAttribute('role', 'group');
      arrow.innerHTML = SQUIGGLE; // a new one is drawn for every step
    },
    onDestroyed: () => dialog.close(),
  });

  let shown = [];
  const drive = (from) => {
    shown = present();
    driver.setSteps(shown.map((step) => ({
      element: () => partOf(step),
      popover: {
        side: step.side,
        align: 'start',
        get title() { return step.about().title; },
        get description() { return String(html`${step.about().text}`); },
      },
    })));
    // A step that is gone gives way to the one after it.
    const next = shown.findIndex((step) => steps.indexOf(step) >= steps.indexOf(from));
    if (shown.length) driver.drive(next < 0 ? shown.length - 1 : next);
    else dialog.close();
  };

  /** Follows the window and the panel: parts move, come and go, and may lose the room beside them. */
  const follow = () => {
    if (!dialog.open || !driver.isActive()) return;
    const index = driver.getActiveIndex();
    const now = present();
    if (now.length !== shown.length || now.some((step, i) => step !== shown[i])) drive(shown[index]);
    else if (partOf(shown[index]) !== driver.getActiveElement()) driver.moveTo(index);
    else driver.refresh();
  };
  const sizes = new ResizeObserver(follow);

  dialog.addEventListener('close', () => {
    sizes.disconnect();
    window.removeEventListener('resize', follow);
    driver.destroy();
    dialog.remove();
    onEnd();
  }, { once: true });
  // A click beside the card would take the focus out of it, and the arrow keys with it.
  dialog.addEventListener('mousedown', (e) => e.preventDefault());

  dialog.showModal();
  drive(steps[0]);
  window.addEventListener('resize', follow);
  for (const el of root.querySelectorAll('.cfse-bar, .cfse-workspace, .cfse-pane')) sizes.observe(el);
  return { close: () => dialog.close() };
}
