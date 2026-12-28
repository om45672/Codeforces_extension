import { $, $$, loop, motion, wait } from './core.js';

export function startInstall() {
  for (const button of $$('[data-copy]')) {
    const label = $('span', button);
    button.addEventListener('click', async () => {
      const source = $(button.dataset.copy);
      try { await navigator.clipboard.writeText(source.textContent); label.textContent = 'Copied'; } catch {
        getSelection().selectAllChildren(source); // where the clipboard is not allowed, the text is at least selected
        label.textContent = 'Selected';
      }
      await wait(1800);
      label.textContent = 'Copy';
    });
  }

  // The three clicks in the browser, as a picture that plays.
  const box = $('#chrome');
  const url = $('#ch-url');
  const cursor = $('.cursor', box);
  const steps = $$('#steps li');
  const mark = (n) => steps.forEach((li, i) => li.classList.toggle('on', i < n));
  const base = box.className;
  const end = () => { box.className = `${base} dev card`; url.textContent = 'chrome://extensions'; cursor.style.display = 'none'; mark(0); };
  const move = async (step, target, ms = 700) => {
    const [a, b] = [box.getBoundingClientRect(), target.getBoundingClientRect()];
    const to = { x: b.left - a.left + b.width / 2, y: b.top - a.top + b.height / 2 };
    if (window.gsap) gsap.to(cursor, { ...to, duration: ms / 1000, ease: 'power2.inOut' });
    await step(ms + 150);
    if (window.gsap) gsap.fromTo(cursor, { scale: 1 }, { scale: 0.78, duration: 0.11, yoyo: true, repeat: 1, transformOrigin: '0 0' });
    await step(200);
  };
  end();
  motion.watch(() => { if (!motion.on) end(); });
  loop(box, async (step) => {
    box.className = base;
    url.textContent = '';
    cursor.style.display = '';
    if (window.gsap) gsap.set(cursor, { x: box.clientWidth * 0.5, y: box.clientHeight * 0.7 });
    mark(1);
    await step(500);
    for (const c of 'chrome://extensions') { url.textContent += c; await step(45); }
    await step(500);
    mark(2);
    await move(step, $('.ch-top em', box));
    box.classList.add('dev');
    await step(800);
    mark(3);
    await move(step, $('#ch-load'));
    box.classList.add('pick');
    await step(700);
    await move(step, $('#ch-folder'));
    box.classList.add('chosen');
    await step(500);
    box.classList.remove('pick');
    box.classList.add('card');
    await step(900);
    mark(4);
    await step(2800);
  }, 0);
}
