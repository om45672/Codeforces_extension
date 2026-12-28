import { $, $$, motion } from './core.js';

/**
 * The live demos: the extension itself in a frame. Each shows a picture until it comes near the screen. What they
 * understand and answer is described in demo/README.md.
 */
const slots = [];
let look = { id: 'vesper', mode: 'split' };

class Demo {
  constructor(el) {
    this.el = el;
    this.name = el.dataset.demo;
    this.ready = false;
    this.queue = [];
    this.listeners = new Set();
    // Tab indents in the code editor, as it should. So there is a way around the demo, and it says how to get out again.
    const skip = Object.assign(document.createElement('button'), { type: 'button', className: 'skip', textContent: 'Skip the live demo. In its code, Escape and then Tab leads out.' });
    skip.addEventListener('click', () => { const to = $(el.dataset.skipTo); to.focus({ preventScroll: true }); to.scrollIntoView({ block: 'nearest', behavior: 'instant' }); });
    el.before(skip);
  }

  start() {
    if (this.frame) return;
    this.worn = { ...look };
    this.frame = Object.assign(document.createElement('iframe'), { title: 'Live demo of CF Side Editor', src: `demo/index.html?theme=${look.id}&mode=${look.mode}` });
    this.el.append(this.frame);
  }

  stop() {
    this.frame?.remove();
    this.frame = null;
    this.ready = false;
    this.queue.length = 0;
    this.el.classList.remove('live');
    this.tell({ cfseDemo: 'gone' });
  }

  send(command, args = {}) {
    if (!this.ready) { this.queue = [[command, args]]; this.start(); return; }
    this.frame.contentWindow.postMessage({ ...args, cfseDemo: command }, location.origin);
  }

  wear() {
    if (!this.ready || (this.worn.id === look.id && this.worn.mode === look.mode)) return;
    this.worn = { ...look };
    this.send('theme', { ...look, quick: true });
  }

  tell(message) { for (const listener of this.listeners) listener(message); }

  hear(message) {
    passScrolling(this.frame);
    if (message.cfseDemo === 'ready' && !this.ready) {
      this.ready = true;
      this.el.classList.add('live');
      this.wear();
      for (const [command, args] of this.queue.splice(0)) this.send(command, args);
    }
    this.tell(message);
  }
}

/**
 * Lets the page scroll on when the pointer or finger is over a demo. Until the visitor clicks into it nothing in there
 * scrolls, and after that the end of its scrolling leads on to the page. In a narrow frame the statement behind the
 * panel never scrolls, because it cannot be seen.
 */
const CALM = `
* { overscroll-behavior: auto !important; }
:host([data-calm]) :is(.cm-scroller, .cfse-tests-body, textarea) { overflow-y: hidden !important; }
#cfse-submit.ready { animation: none !important; }`; // the page itself says what to press next
const CALM_PAGE = `
:root[data-calm], :root[data-strip][data-view="panel"] { overflow-y: hidden !important; }
:root[data-calm] { scrollbar-gutter: stable; }`;

/** The demo drops whatever was added to its window when it starts over. It does not see what is added with our own function. */
const listen = (win, ...args) => EventTarget.prototype.addEventListener.call(win, ...args);
/** The demo never takes the focus by itself, so its own function refuses that. The visitor asked for it here. */
const focusInside = (el) => el && HTMLElement.prototype.focus.call(el, { preventScroll: true });

function passScrolling(frame) {
  const { contentDocument: doc, contentWindow: win } = frame;
  if (!doc.getElementById('calm')) {
    doc.head.append(Object.assign(doc.createElement('style'), { id: 'calm', textContent: CALM_PAGE }));
    const calm = (on) => { doc.documentElement.toggleAttribute('data-calm', on); passScrolling(frame); };
    listen(win, 'click', (e) => { if (e.isTrusted) calm(false); }, true);
    listen(win, 'keydown', (e) => { if (e.isTrusted) calm(false); }, true);
    listen(win, 'blur', () => calm(true));
    doc.documentElement.setAttribute('data-calm', '');
  }
  // The panel is made anew when the demo starts over.
  for (const host of doc.querySelectorAll('*')) {
    if (!host.shadowRoot) continue;
    host.toggleAttribute('data-calm', doc.documentElement.hasAttribute('data-calm'));
    if (!host.shadowRoot.getElementById('calm')) host.shadowRoot.append(Object.assign(doc.createElement('style'), { id: 'calm', textContent: CALM }));
  }
}

export function setLook(next) {
  look = next;
  for (const slot of slots) slot.wear();
}

export function startDemos() {
  slots.push(...$$('.demo').map((el) => new Demo(el)));
  addEventListener('message', (e) => {
    const slot = e.origin === location.origin && slots.find((s) => s.frame?.contentWindow === e.source);
    if (slot && e.data?.cfseDemo) slot.hear(e.data);
  });
}

/** The page itself comes first, then the frames that are near. One that is far away gives its memory back. */
function watch(slot) {
  const begin = () => {
    new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) slot.start(); else if (slot.frame) slot.stop();
    }, { rootMargin: '900px 0px' }).observe(slot.el);
  };
  if (document.readyState === 'complete') begin(); else addEventListener('load', begin, { once: true });
}

// ---- The demo of the front page: the visitor solves a problem in it, and an arrow points at what comes next ----

/** `on` finds the part in the panel, `sides` are where the text box may stand, the best one first. */
const run = (root) => root.getElementById('cfse-run');
const STEPS = {
  run: { on: run, sides: ['bottom'], say: 'This code has a bug. Press Run to try it on both samples.' },
  fix: { on: bug, sides: ['right', 'bottom', 'top'], say: 'This 0 is the bug: all numbers can be negative. Change it to a[0].', button: 'Do it for me' },
  again: { on: run, sides: ['bottom'], say: 'Fixed. Press Run again.' },
  submit: { on: (root) => root.getElementById('cfse-submit'), sides: ['bottom'], say: 'Both pass. Press Submit.' },
  done: { on: (root) => root.querySelector('#cfse-submission .cfse-sub'), sides: ['right', 'top', 'bottom'], say: 'Accepted. Install it for real problems.', button: 'Start over', install: true },
  lost: { on: run, sides: ['bottom'], say: 'The demo has no compiler, only results for its own code.', button: 'Start over' },
};
const VERDICTS = { fix: 'bad', submit: 'ok', done: 'ok' };

/** Where the start value is on the screen: it is only text in a line of the editor. */
function bug(root) {
  const line = [...root.querySelectorAll('.cfse-code .cm-line')].find((l) => l.textContent.includes('int best = 0;'));
  if (!line) return null;
  const at = line.textContent.indexOf('0;');
  const walker = line.ownerDocument.createTreeWalker(line, NodeFilter.SHOW_TEXT);
  for (let passed = 0, text = walker.nextNode(); text; passed += text.length, text = walker.nextNode()) {
    if (at >= passed + text.length) continue;
    const range = line.ownerDocument.createRange();
    range.setStart(text, at - passed);
    range.setEnd(text, at - passed + 1);
    return range;
  }
  return null;
}

const ARROW = 46;
const SPACE = 6; // at both ends of the arrow, and more than that to the edge of the frame
const TURNS = { right: 180, left: 0, bottom: -90, top: 90 };
const within = (low, value, high) => Math.max(low, Math.min(high, value));

/** Where the box and the arrow go. `to` is the part, `box` the size of the text box and `frame` that of the demo. */
function layOut(to, box, frame, sides) {
  const reach = ARROW + 2 * SPACE;
  const edge = 8;
  const fits = {
    right: to.right + reach + box.width <= frame.width - edge,
    left: to.left - reach - box.width >= edge,
    bottom: to.bottom + reach + box.height <= frame.height - edge,
    top: to.top - reach - box.height >= edge,
  };
  const side = sides.find((s) => fits[s]) || sides.at(-1);
  const [x, y] = [(to.left + to.right) / 2, (to.top + to.bottom) / 2];
  const half = SPACE + ARROW / 2;
  const tip = {
    right: [to.right + reach, y - box.height / 2],
    left: [to.left - reach - box.width, y - box.height / 2],
    bottom: [x - box.width / 2, to.bottom + reach],
    top: [x - box.width / 2, to.top - reach - box.height],
  }[side];
  const arrow = { right: [to.right + half, y], left: [to.left - half, y], bottom: [x, to.bottom + half], top: [x, to.top - half] }[side];
  return { side, arrow, tip: [within(edge, tip[0], frame.width - box.width - edge), within(edge, tip[1], frame.height - box.height - edge)] };
}

export function startHero(onVerdict) {
  const slot = slots.find((s) => s.name === 'hero');
  const [guide, say, button, install, heard] = ['#guide', '#guide-say', '#guide-do', '#guide-install', '#guide-heard'].map((s) => $(s));
  const [arrow, tip] = [$('.squiggle', guide), $('.tip', guide)];
  let step = '';
  let shown = false; // is the demo on the screen?
  let frame = 0;
  let byKeyboard = false; // then the focus goes along to the part, because the button is gone after it was pressed

  const panel = () => slot.frame?.contentDocument?.getElementById('cfse-shadow-host')?.shadowRoot;

  /** The parts move when the visitor scrolls, resizes or folds something, so it looks again before every picture. */
  const follow = () => {
    cancelAnimationFrame(frame);
    if (!shown || !STEPS[step]) { guide.hidden = true; return; }
    const { on, sides } = STEPS[step];
    const root = panel();
    const part = root && on(root);
    const el = part?.startContainer?.parentElement || part;
    const to = el?.checkVisibility({ visibilityProperty: true }) && part.getBoundingClientRect();
    // Scrolled out of its pane it is not there to point at.
    const pane = to && el.closest('.cm-scroller, .cfse-tests-body')?.getBoundingClientRect();
    const there = to && to.width > 0 && (!pane || (to.bottom > pane.top + 4 && to.top < pane.bottom - 4));
    guide.hidden = !there;
    if (there) {
      const { side, arrow: [x, y], tip: [left, top] } = layOut(to, { width: tip.offsetWidth, height: tip.offsetHeight }, { width: slot.el.clientWidth, height: slot.el.clientHeight }, sides);
      arrow.style.setProperty('--turn', `${TURNS[side]}deg`);
      arrow.style.translate = `${x - ARROW / 2}px ${y - 10}px`;
      tip.style.translate = `${Math.round(left)}px ${Math.round(top)}px`;
    }
    frame = requestAnimationFrame(follow);
  };

  const go = (next) => {
    step = next;
    guide.hidden = true; // so that the arrow is drawn anew
    const now = STEPS[step];
    if (now) {
      say.textContent = now.say;
      button.textContent = now.button || '';
      button.hidden = !now.button;
      install.hidden = !now.install;
      if (shown) heard.textContent = now.say;
      if (byKeyboard && !now.button) { byKeyboard = false; focusInside(now.on(panel())); }
    }
    follow();
    if (VERDICTS[step]) onVerdict(VERDICTS[step]);
  };

  slot.listeners.add((m) => {
    if (m.cfseDemo === 'ready') slot.send('steps');
    if (m.cfseDemo === 'step') go(m.step);
  });
  button.addEventListener('click', (e) => { byKeyboard = e.detail === 0; if (step === 'fix') slot.send('fix', { run: false }); else slot.send('reset'); });

  return {
    warm: () => slot.start(),
    open() {
      shown = true;
      slot.start();
      if (step === 'done') slot.send('reset'); // solved the last time: it begins again
      heard.textContent = STEPS[step]?.say || '';
      follow();
    },
    /** What the visitor did in there stays. */
    close() { shown = false; follow(); },
  };
}

// ---- The visitor presses a tool to see it. The next one is always marked, and at first that is the first ----

export function startTools() {
  const slot = slots.find((s) => s.name === 'tools');
  const reel = $('#reel');
  const theatre = $('#theatre');
  const buttons = $$('[data-scene-go]');
  const caption = $('#caption');
  const hint = caption.parentElement;
  let at = 0;
  let byKeyboard = false;

  /** On narrow screens the tools are a row to scroll. Its ends fade where there is more, and the chosen one is in the middle. */
  const fade = () => {
    const room = reel.scrollWidth - reel.clientWidth;
    reel.style.setProperty('--before', Math.min(1, reel.scrollLeft / 24));
    reel.style.setProperty('--after', Math.min(1, Math.max(0, room - reel.scrollLeft) / 24));
  };
  const centre = (b, behavior = motion.on ? 'smooth' : 'auto') => { if (reel.scrollWidth > reel.clientWidth) reel.scrollTo({ left: b.offsetLeft - (reel.clientWidth - b.offsetWidth) / 2, behavior }); };
  /** Tab reaches the chosen tool, and the arrows go on from there. */
  const reach = (chosen) => { for (const b of buttons) b.tabIndex = b === chosen ? 0 : -1; };

  const mark = (i) => {
    buttons.forEach((b, n) => b.toggleAttribute('data-next', n === i));
    // In the row it may stand outside.
    if (buttons[i] && buttons[i].offsetLeft + buttons[i].offsetWidth > reel.scrollLeft + reel.clientWidth - 40) centre(buttons[i]);
    if (i === 0) centre(buttons[0]);
  };

  const show = (i) => {
    at = i;
    for (const b of buttons) b.setAttribute('aria-selected', String(b === buttons[i]));
    if (!reel.contains(document.activeElement)) reach(buttons[i]);
    $('#stage').setAttribute('aria-labelledby', buttons[i].id);
    $('#reel-what').textContent = $('span', buttons[i]).textContent;
    hint.classList.remove('waiting');
    caption.textContent = $('b', buttons[i]).textContent;
    centre(buttons[i]);
    mark(-1);
    slot.send(buttons[i].dataset.sceneGo);
  };

  buttons.forEach((b, i) => b.addEventListener('click', () => {
    byKeyboard = b.matches(':focus-visible');
    caption.setAttribute('aria-live', 'polite'); // read out only what the visitor asked for
    reach(b);
    show(i);
    // All of the demo should be on the screen then.
    if (slot.el.getBoundingClientRect().bottom > innerHeight + 4) theatre.scrollIntoView({ block: 'start', behavior: motion.on ? 'smooth' : 'auto' });
  }));
  reel.addEventListener('keydown', (e) => {
    const i = buttons.indexOf(document.activeElement);
    const to = { ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1, Home: 0, End: buttons.length - 1 }[e.key];
    if (to === undefined || i === -1 || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    const b = buttons.at(to % buttons.length);
    reach(b);
    b.focus({ preventScroll: reel.scrollWidth > reel.clientWidth });
    centre(b);
  });
  reel.addEventListener('focusout', (e) => { if (!reel.contains(e.relatedTarget)) reach(buttons.find((b) => b.getAttribute('aria-selected') === 'true')); });
  reel.addEventListener('scroll', fade, { passive: true });
  new ResizeObserver(() => {
    const row = getComputedStyle(reel).display === 'flex';
    reel.setAttribute('aria-orientation', row ? 'horizontal' : 'vertical');
    centre(buttons.find((b) => b.getAttribute('aria-selected') === 'true'), 'auto');
    fade();
  }).observe(reel);

  slot.listeners.add((m) => {
    if (m.cfseDemo === 'gone') { caption.textContent = 'Pick a tool to see it work.'; mark(at); }
    if (m.cfseDemo !== 'state' || m.scene !== buttons[at].dataset.sceneGo) return;
    if (m.stopped) { caption.textContent = 'It is yours now. Pick a tool to go on.'; return; }
    if (m.failed) { caption.textContent = 'That did not work. Pick it again.'; return; }
    if (m.detail) caption.textContent = m.detail;
    if (m.status === 'done') {
      // Some tools take the focus while they play. Who came with the keyboard gets it back.
      if (byKeyboard && document.activeElement === slot.frame) buttons[at].focus({ preventScroll: true });
      mark((at + 1) % buttons.length);
    }
  });
  mark(0);
  watch(slot);
}
