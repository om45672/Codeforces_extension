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
    this.near = false;
    this.ready = false;
    this.queue = [];
    this.listeners = new Set();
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
:host([data-calm]) :is(.cm-scroller, .cfse-tests-body, textarea) { overflow-y: hidden !important; }`;
const CALM_PAGE = `
:root[data-calm], :root[data-strip][data-view="panel"] { overflow-y: hidden !important; }
:root[data-calm] { scrollbar-gutter: stable; }`;

function passScrolling(frame) {
  const { contentDocument: doc, contentWindow: win } = frame;
  if (!doc.getElementById('calm')) {
    doc.head.append(Object.assign(doc.createElement('style'), { id: 'calm', textContent: CALM_PAGE }));
    const calm = (on) => { doc.documentElement.toggleAttribute('data-calm', on); passScrolling(frame); };
    win.addEventListener('click', (e) => { if (e.isTrusted) calm(false); }, true);
    win.addEventListener('keydown', (e) => { if (e.isTrusted) calm(false); }, true);
    win.addEventListener('blur', () => calm(true));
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
function watch(slot, change) {
  const begin = () => {
    new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) slot.start(); else if (slot.frame) slot.stop();
    }, { rootMargin: '900px 0px' }).observe(slot.el);
    new IntersectionObserver(([entry]) => { slot.near = entry.isIntersecting; change(); }, { threshold: 0.3 }).observe(slot.el);
  };
  if (document.readyState === 'complete') begin(); else addEventListener('load', begin, { once: true });
}

// ---- The opening demo solves the problem, again and again ----

const HELLO = 'The extension itself, playing live. Click into it to take over.';
/** What the demo says, and how many of the six marks that fills. */
const PHASES = [
  [/^Running the samples again/, 4], [/^Running the samples/, 1], [/fails/, 2], [/^Fixing/, 3], [/^Every test passes/, 4], [/^(?:Waiting for the verdict|It asks first)/, 5], [/^Accepted/, 6],
];

export function startHero(onVerdict) {
  const slot = slots.find((s) => s.name === 'hero');
  const button = $('#play');
  const say = $('#play-say');
  const marks = $$('#phases li');
  let wanted = true; // until the visitor stops it or works in the demo
  let playing = false;
  let timer = 0;

  const label = () => { $('span', button).textContent = playing ? 'Stop' : 'Play'; $('use', button).setAttribute('href', `img/icons.svg#${playing ? 'square' : 'play'}`); };
  const fill = (n) => marks.forEach((m, i) => m.classList.toggle('on', i < n));
  const play = () => { clearTimeout(timer); playing = true; fill(0); label(); slot.send('reset'); slot.send('solve'); };
  const stop = (text) => { clearTimeout(timer); playing = false; label(); say.textContent = text; };
  const auto = () => {
    clearTimeout(timer);
    if (wanted && !playing && motion.on && slot.near && slot.ready) timer = setTimeout(play, 700);
  };

  slot.listeners.add((m) => {
    if (m.cfseDemo === 'ready') auto();
    if (m.cfseDemo === 'gone') { playing = false; fill(0); label(); say.textContent = HELLO; }
    if (m.cfseDemo !== 'state' || m.scene !== 'solve' || !playing) return;
    if (m.stopped || m.failed) { wanted = false; stop(m.stopped ? 'It is yours now. Press Play to see it again.' : 'That did not work. Press Play to try again.'); return; }
    if (m.detail) {
      say.textContent = m.detail;
      const phase = PHASES.find(([pattern]) => pattern.test(m.detail))?.[1];
      if (phase) { fill(phase); if (phase === 2) onVerdict('bad'); if (phase === 6) onVerdict('ok'); }
    }
    if (m.status === 'done') { playing = false; label(); if (wanted && motion.on) timer = setTimeout(() => { if (slot.near) play(); }, 5500); }
  });
  button.addEventListener('click', () => {
    if (playing) { wanted = false; slot.send('reset'); stop('Stopped. The extension is ready for you to use.'); } else { wanted = motion.on; play(); }
  });
  motion.watch(() => { if (!motion.on && playing) { slot.send('reset'); stop(HELLO); } else auto(); });
  watch(slot, auto);
  label();
}

// ---- The tools play one after the other, until the visitor picks one ----

export function startTools() {
  const slot = slots.find((s) => s.name === 'tools');
  const buttons = $$('[data-scene-go]');
  const caption = $('#caption');
  let at = 0;
  let touring = true;
  let playing = false;
  let timer = 0;

  const show = (i) => {
    clearTimeout(timer);
    at = i;
    buttons.forEach((b, n) => b.setAttribute('aria-pressed', String(n === i)));
    const reel = $('#reel');
    if (reel.scrollWidth > reel.clientWidth) reel.scrollTo({ left: buttons[i].offsetLeft - 24, behavior: motion.on ? 'smooth' : 'auto' });
    playing = true;
    slot.send(buttons[i].dataset.sceneGo);
  };
  const auto = () => { clearTimeout(timer); if (touring && !playing && motion.on && slot.near && slot.ready) timer = setTimeout(() => show(at), 500); };

  buttons.forEach((b, i) => b.addEventListener('click', () => { touring = false; show(i); }));
  slot.listeners.add((m) => {
    if (m.cfseDemo === 'ready') auto();
    if (m.cfseDemo === 'gone') { playing = false; caption.textContent = ''; }
    if (m.cfseDemo !== 'state' || m.scene !== buttons[at].dataset.sceneGo) return;
    if (m.stopped) { touring = false; playing = false; caption.textContent = 'It is yours now. Pick a tool to go on.'; return; }
    if (m.failed) { playing = false; caption.textContent = 'That did not work. Pick it again.'; return; }
    if (m.detail) caption.textContent = m.detail;
    if (m.status === 'done') {
      playing = false;
      if (touring && motion.on) timer = setTimeout(() => { if (slot.near) show((at + 1) % buttons.length); else at = (at + 1) % buttons.length; }, 4200);
    }
  });
  motion.watch(() => { if (motion.on) auto(); else clearTimeout(timer); });
  watch(slot, auto);
}
