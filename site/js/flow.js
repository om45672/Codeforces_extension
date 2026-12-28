import { $, $$, loop, motion } from './core.js';
import { wave } from './grid.js';

/**
 * What one submission sets off. The lines between the parts are drawn from where the parts are, and a beam runs along
 * them, after Animated Beam of Magic UI (MIT, https://magicui.design).
 */
const LINKS = [['key', 'check'], ['check', 'heads'], ['heads', 'form'], ['form', 'verdict'], ['verdict', 'watch'], ['verdict', 'bell'], ['verdict', 'save'], ['verdict', 'push']];

export function startFlow() {
  const wires = $('#wires');
  const svg = $('svg', wires);
  const node = (name) => $(`[data-n="${name}"]`, wires);
  svg.innerHTML = LINKS.map(() => '<path pathLength="1"/>').join('') + LINKS.map((_, i) => `<path class="beam${i > 3 ? ' good' : ''}" pathLength="1"/>`).join('');
  const paths = $$('path', svg);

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
  const set = (name, state) => { node(name).classList.toggle('on', state === 'on'); node(name).classList.toggle('done', state === 'done'); say(name, state === 'done'); };
  const names = [...new Set(LINKS.flat())];
  const beam = (i, ms) => paths[i + LINKS.length].animate([{ strokeDashoffset: 0.3, opacity: 1 }, { strokeDashoffset: -1, opacity: 1 }], { duration: ms, easing: 'cubic-bezier(.4, 0, .3, 1)' });
  const all = (state) => { for (const n of names) set(n, state); };

  all('done');
  loop(wires, async (step) => {
    all('');
    await step(500);
    set('key', 'on');
    await step(650);
    for (const [i, [from, to]] of LINKS.slice(0, 4).entries()) {
      set(from, 'done');
      beam(i, 620);
      await step(480);
      set(to, 'on');
      if (to !== 'verdict') { await step(900); continue; }
      const count = $('span', node(to));
      for (const n of [1, 2, 4, 7, 9, 12, 16, 20, 23, 26]) { count.textContent = `Test ${n}`; await step(150); }
    }
    set('verdict', 'done');
    wave('flow', 'ok', { x: 0.74, y: 0.62 });
    for (const [i, [, to]] of LINKS.slice(4).entries()) { beam(i + 4, 520); await step(200); set(to, 'done'); }
    await step(2600);
  });
  motion.watch(() => { if (!motion.on) all('done'); });
}
