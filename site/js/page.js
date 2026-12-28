import { startDemos, startTools } from './demo.js';
import { startFlow } from './flow.js';
import { startGrids } from './grid.js';
import { startHome } from './home.js';
import { startInstall } from './install.js';
import { startRun } from './run.js';
import { startStress } from './stress.js';
import { startTiles } from './tiles.js';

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
