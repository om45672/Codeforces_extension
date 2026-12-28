import { App } from './app.js';
import { keepToFrame } from './frame.js';
import { SCENES, Scenes } from './scenes.js';
import { Stage, Stopped } from './stage.js';
import { Steps } from './steps.js';

// The extension hides its panel from scripts of the page. Here the page is ours and nothing can be run, and both the demo
// and the page around it need to reach the panel.
const { attachShadow } = Element.prototype;
Element.prototype.attachShadow = function attachOpen(options) { return attachShadow.call(this, { ...options, mode: 'open' }); };

const NARROW_PX = 720;
const root = document.documentElement;
const params = new URLSearchParams(location.search);

/** The page and the panel side by side, or in a narrow frame one of them with a switch over it. */
class View {
  constructor(wanted) {
    this.wanted = ['full', 'panel', 'page'].includes(wanted) ? wanted : '';
    this.shown = this.wanted === 'page' ? 'page' : 'panel';
    this.strip = document.getElementById('demo-switch');
    this.strip.addEventListener('click', (e) => {
      const { show } = e.target.closest('[data-show]')?.dataset || {};
      if (show) this.show(show);
    });
    addEventListener('resize', () => this.apply());
  }

  show(what) {
    this.shown = what;
    this.apply();
  }

  apply() {
    const both = this.wanted === 'full' || (!this.wanted && innerWidth >= NARROW_PX);
    const strip = !this.wanted && !both;
    for (const el of [root, app.panel?.host].filter(Boolean)) {
      el.dataset.view = both ? 'full' : this.shown;
      el.toggleAttribute('data-strip', strip);
    }
    for (const button of this.strip.querySelectorAll('button')) button.setAttribute('aria-pressed', String(button.dataset.show === this.shown));
  }
}

keepToFrame();
// Links of the page lead nowhere here.
document.addEventListener('click', (e) => app.followLink?.(e));
document.addEventListener('auxclick', (e) => app.followLink?.(e));
window.open = () => { app.explainLink(); return null; };

const app = new App({ settings: innerWidth < NARROW_PX ? { bottomHeightPx: 330 } : {} });
const view = new View(params.get('view'));
const stage = new Stage();
const scenes = new Scenes(app, stage, view);
app.onShow = () => view.apply();

const embedded = window.parent !== window;
const post = (message) => { if (embedded) window.parent.postMessage(message, location.origin); };
let playing = null; // { scene, stop, over }
const steps = new Steps(app, () => Boolean(playing));

/** Plays a scene. The one before is stopped first. */
function play(scene, args = {}) {
  const before = playing;
  before?.stop.abort();
  const stop = new AbortController();
  const own = { scene, stop };
  playing = own;
  const say = (status, detail = '', more = {}) => { if (playing === own) post({ cfseDemo: 'state', scene, status, detail, ...more }); };
  own.over = (async () => {
    await before?.over;
    await opened;
    if (playing !== own) return;
    say('running');
    try {
      say('done', await scenes[scene](args, stop.signal, (detail) => say('running', detail)));
    } catch (err) {
      stage.hide();
      if (err instanceof Stopped) say('done', 'Stopped', { stopped: true });
      else {
        console.error(err);
        say('done', 'This could not be shown', { failed: true });
      }
    }
    if (playing === own) playing = null;
  })();
}

// Whoever takes hold of the demo has it for themselves. Scrolling over it is not that: it may be the page around that moves.
for (const type of ['click', 'keydown']) {
  window.addEventListener(type, (e) => { if (e.isTrusted) playing?.stop.abort(); }, { capture: true, passive: true });
}

const ready = () => post({ cfseDemo: 'ready', scenes: SCENES, view: root.dataset.view });

window.addEventListener('message', async ({ source, origin, data }) => {
  if (!embedded || source !== window.parent || origin !== location.origin || typeof data?.cfseDemo !== 'string') return;
  const { cfseDemo: command, ...args } = data;
  if (command === 'steps') {
    await opened;
    steps.follow((step) => post({ cfseDemo: 'step', step }));
    return;
  }
  if (command === 'hello' || command === 'themes' || (command === 'theme' && (args.quick || args.preview))) {
    await opened;
    if (command === 'hello') ready();
    if (command === 'themes') {
      const list = app.extension.themes.map(({ id, name, type, vars }) => ({ id, name, type, swatches: [vars.card, vars.primary, vars.success, vars.warning, vars.purple] }));
      post({ cfseDemo: 'themes', list, looks: app.extension.looks.map(({ id, label, theme }) => ({ id, name: label, type: theme })) });
    }
    if (command === 'theme') {
      try {
        if (args.preview) app.panel.previewTheme(args.id || null);
        else scenes.setLook(args);
        post({ cfseDemo: 'state', scene: 'theme', status: 'done', detail: '' });
      } catch {
        post({ cfseDemo: 'state', scene: 'theme', status: 'done', detail: 'There is no such theme', failed: true });
      }
    }
    return;
  }
  if (SCENES.includes(command)) play(command, args);
});

const opened = (async () => {
  await app.reset();
  const [id, mode] = [params.get('theme'), params.get('mode')];
  if (id || mode) {
    try {
      scenes.setLook({ id, mode });
    } catch { /* an unknown theme changes nothing */ }
  }
  view.apply();
})();
opened.then(() => {
  ready();
  const scene = params.get('scene');
  if (SCENES.includes(scene)) play(scene, params.get('code') ? { code: params.get('code') } : {});
});
