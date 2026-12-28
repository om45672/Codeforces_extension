import { $, $$, motion } from './core.js';
import { startDemos, startHero, startTools } from './demo.js';
import { startFlow } from './flow.js';
import { startGrids, wave } from './grid.js';
import { startInstall } from './install.js';
import { startRun } from './run.js';
import { startStress } from './stress.js';
import { startTiles } from './tiles.js';

const button = $('#motion');
button.addEventListener('click', () => {
  motion.pause(!motion.paused);
  button.setAttribute('aria-pressed', String(motion.paused));
  button.setAttribute('aria-label', motion.paused ? 'Play motion again' : 'Pause all motion');
});

/** The black half slides in beside the problem, as the panel of the extension does. */
function open() {
  if (!motion.on || !window.gsap) return;
  gsap.registerPlugin(ScrollTrigger);
  const beside = matchMedia('(min-width: 801px)').matches;
  if (scrollY < 200) {
    const from = beside ? { xPercent: 100 } : { yPercent: 40, opacity: 0 };
    gsap.timeline({ defaults: { ease: 'power4.out', duration: 1.1 } })
      .from('#half', from, 0.1)
      .from('h1 span:last-child, .hero-go', { x: beside ? 90 : 0, opacity: 0, stagger: 0.07, clearProps: 'all' }, 0.35)
      .from('.stage', { y: 80, opacity: 0, clearProps: 'all' }, 0.45);
  }
  for (const head of $$('.head')) {
    gsap.from(head.children, { y: 46, opacity: 0, duration: 0.9, ease: 'power3.out', stagger: 0.08, scrollTrigger: { trigger: head, start: 'top 86%', once: true } });
  }
  if (beside) {
    for (const [side, x] of [['.judges .side:first-child', -120], ['.judges .side:last-child', 120], ['.install .side:first-child', -120], ['.install .side:last-child', 120]]) {
      gsap.from(`${side} > div`, { x, opacity: 0, duration: 1, ease: 'power3.out', scrollTrigger: { trigger: side, start: 'top 72%', once: true } });
    }
  }
}

open();
startGrids();
startDemos();
startHero((verdict) => wave('hero', verdict, { x: 0.75, y: verdict === 'ok' ? 0.9 : 0.6 }));
startRun();
startFlow();
startTools();
startStress();
startTiles();
startInstall();
