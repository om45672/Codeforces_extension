import { $, $$, motion } from './core.js';
import { wave } from './grid.js';

/**
 * What one submission sets off. The visitor's scrolling carries it from the shortcut to the verdict, and back. The lines
 * between the parts are drawn from where the parts are, after Animated Beam of Magic UI (MIT, https://magicui.design).
 */
/** When each line is under way, and until when the judge counts its tests. All are parts of the scrolling. */
const TRIPS = [[0.05, 0.13], [0.21, 0.27], [0.35, 0.41], [0.49, 0.57], [0.83, 0.88], [0.86, 0.91], [0.89, 0.94], [0.92, 0.97]];
const JUDGED = 0.81;
const TESTS = 24;
const LINKS = [['key', 'check'], ['check', 'heads'], ['heads', 'form'], ['form', 'verdict'], ['verdict', 'watch'], ['verdict', 'bell'], ['verdict', 'save'], ['verdict', 'push']];

export function startFlow() {
  const wires = $('#wires');
  const svg = $('svg', wires);
  const node = (name) => $(`[data-n="${name}"]`, wires);
  svg.innerHTML = LINKS.map(() => '<path pathLength="1"/>').join('') + LINKS.map((_, i) => `<path class="beam${i > 3 ? ' good' : ''}" pathLength="1"/>`).join('');
  const paths = $$('path', svg);
  const judged = $('#judged');
  judged.innerHTML = '<i></i>'.repeat(TESTS);

  const lay = () => {
    const box = wires.getBoundingClientRect();
    LINKS.forEach(([a, b], i) => {
      const p = node(a).getBoundingClientRect();
      const q = node(b).getBoundingClientRect();
      const across = q.left >= p.right - 1;
      const [x1, y1, x2, y2] = across
        ? [p.right - box.left, p.top + p.height / 2 - box.top, q.left - box.left, q.top + q.height / 2 - box.top]
        : [p.left + p.width / 2 - box.left, p.bottom - box.top, q.left + q.width / 2 - box.left, q.top - box.top];
      const d = across ? `M${x1} ${y1}C${(x1 + x2) / 2} ${y1} ${(x1 + x2) / 2} ${y2} ${x2} ${y2}` : `M${x1} ${y1}C${x1} ${(y1 + y2) / 2} ${x2} ${(y1 + y2) / 2} ${x2} ${y2}`;
      paths[i].setAttribute('d', d);
      paths[i + LINKS.length].setAttribute('d', d);
    });
  };
  new ResizeObserver(lay).observe(wires);
  document.fonts?.ready.then(lay);

  const texts = $$('[data-done]', wires).map((el) => ({ el, before: el.textContent, after: el.dataset.done, at: el.closest('.node') }));
  const say = (name, done) => { for (const t of texts) if (t.at === node(name)) t.el.textContent = done ? t.after : t.before; };
  const states = {};
  const set = (name, state) => {
    if (states[name] === state) return;
    states[name] = state;
    node(name).classList.toggle('on', state === 'on');
    node(name).classList.toggle('done', state === 'done');
    say(name, state === 'done');
  };
  const count = $('span', node('verdict'));
  let passed = -1;

  /** Draws the moment `p`, from 0 to 1. */
  const draw = (p) => {
    LINKS.forEach((_, i) => {
      const [from, to] = TRIPS[i];
      const gone = Math.min(1, Math.max(0, (p - from) / (to - from)));
      paths[i + LINKS.length].style.strokeDashoffset = 1 - gone;
      paths[i + LINKS.length].style.opacity = gone ? 1 : 0;
    });
    set('key', p < 0.02 ? '' : p < TRIPS[0][0] ? 'on' : 'done');
    for (const [i, name] of ['check', 'heads', 'form'].entries()) set(name, p < TRIPS[i][1] ? '' : p < TRIPS[i + 1][0] ? 'on' : 'done');
    const start = TRIPS[3][1];
    const accepted = states.verdict === 'done';
    set('verdict', p < start ? '' : p < JUDGED ? 'on' : 'done');
    const tests = Math.min(TESTS, Math.max(0, Math.floor(((p - start) / (JUDGED - start)) * TESTS)));
    if (tests !== passed) {
      passed = tests;
      [...judged.children].forEach((cell, i) => cell.classList.toggle('on', i < tests));
    }
    if (states.verdict === 'on') count.textContent = `Test ${Math.min(TESTS, tests + 1)}`;
    if (states.verdict === 'done' && !accepted) wave('flow', 'ok', { x: 0.6, y: 0.6 });
    LINKS.slice(4).forEach(([, name], i) => set(name, p < TRIPS[i + 4][1] ? '' : 'done'));
  };

  draw(1);
  if (!window.gsap || motion.calm) return;
  gsap.registerPlugin(ScrollTrigger);
  // Where there is room it stays on the screen meanwhile (.flow in features.css). Otherwise it runs along as it goes by.
  gsap.matchMedia().add({ held: '(min-width: 901px) and (min-height: 640px)', calm: '(prefers-reduced-motion: reduce)', any: 'all' }, ({ conditions: { held, calm } }) => {
    if (calm) { draw(1); return; }
    const at = { p: 0 };
    draw(0);
    gsap.to(at, { p: 1, ease: 'none', onUpdate: () => draw(at.p), scrollTrigger: held ? { trigger: '#flow', start: 'top 15%', end: 'bottom bottom', scrub: 0.4 } : { trigger: wires, start: 'top 60%', end: 'bottom 92%', scrub: 0.4 } });
  });
}
