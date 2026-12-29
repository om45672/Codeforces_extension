import { $, $$, isMac } from './core.js';
import { startDemos, startTools } from './demo.js';
import { startFlow } from './flow.js';
import { startGrids } from './grid.js';
import { startHome } from './home.js';
import { startInstall } from './install.js';
import { pcLabel } from './keys.js';
import { startRun } from './run.js';
import { startStress } from './stress.js';
import { startTiles } from './tiles.js';

// The visitor's own keys, before anything is measured.
if (!isMac) {
  document.documentElement.classList.add('pc');
  for (const key of $$('[data-mod], .keys .kbd')) key.textContent = pcLabel(key.textContent);
  $('.key kbd').textContent = $('.key kbd').textContent.replace('+', '+\u200b'); // written so big that it takes two lines
}

startGrids();
startDemos();
startHome();
startRun();
startFlow();
startTools();
startStress();
startTiles();
startInstall();

// ScrollTrigger measures the page from its top, which loses the part that the address asks for.
if (location.hash && location.hash !== '#demo' && performance.getEntriesByType('navigation')[0]?.type === 'navigate') {
  const go = () => requestAnimationFrame(() => document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: 'instant' }));
  if (document.readyState === 'complete') go(); else addEventListener('load', go, { once: true });
}
