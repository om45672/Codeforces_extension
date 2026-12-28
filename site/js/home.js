import { $, motion } from './core.js';
import { startHero } from './demo.js';
import { wave } from './grid.js';

/** The first screen: the front, or the demo in its place at #demo. The rest of the page is under it either way. */
export function startHome() {
  const root = document.documentElement;
  const [first, front, demo, openLink, closeLink, brand] = ['#first', '#front', '#demo', '#open-demo', '#close-demo', '.brand'].map((s) => $(s));
  const title = document.title;
  const wanted = () => location.hash === '#demo';
  const plain = (e) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
  let shown = null; // is the demo there? Nothing is, at first
  let leaving = false;
  const hero = startHero((verdict) => wave('hero', verdict, { x: 0.88, y: verdict === 'ok' ? 0.9 : 0.6 }));

  // Without motion the two views change places at once.
  const still = () => root.toggleAttribute('data-still', !motion.on);
  motion.watch(still);
  still();

  // Further down the menu is a bar that stays. It is there already where a link to the next part leads.
  new IntersectionObserver(([entry]) => root.toggleAttribute('data-past', !entry.isIntersecting && scrollY > 0), { rootMargin: '-120px 0px 0px' }).observe(first);

  /** The style sheet does the moving, so it can turn around at any moment. */
  function show(open) {
    leaving = false;
    if (open === shown) return;
    const start = shown === null;
    shown = open;
    root.dataset.view = open ? 'demo' : 'front';
    document.title = open ? 'Demo of CF Side Editor: C. Biggest Number' : title;
    front.inert = open;
    demo.inert = !open;
    if (!start) scrollTo({ top: 0, behavior: 'instant' });
    // The link back has the focus in there, and out here the one that led to it.
    if (open) hero.open(); else hero.close();
    if (!start) (open ? closeLink : openLink).focus({ preventScroll: true });
    if (!start) window.ScrollTrigger?.refresh(); // the first screen may have another height now
  }
  /** Shows what the address asks for. Links to the parts further down leave the first screen as it is. */
  const follow = () => { if (shown === null || wanted() || !location.hash) show(wanted()); };

  /** The demo has its own address: Back closes it, and a link can open it. */
  function close() {
    if (leaving || !shown) return;
    // Opened from here, it is one step in the history, which goes away again. A direct link has no page of ours before it.
    if (wanted() && history.state?.opened) { leaving = true; history.back(); return; }
    history.replaceState(null, '', location.pathname + location.search);
    show(false);
  }

  openLink.addEventListener('click', (e) => {
    if (!plain(e)) return;
    e.preventDefault();
    if (!wanted()) history.pushState({ opened: true }, '', '#demo');
    show(true);
  });
  closeLink.addEventListener('click', (e) => { if (plain(e)) { e.preventDefault(); close(); } });
  brand.addEventListener('click', (e) => {
    if (!plain(e)) return;
    e.preventDefault();
    if (shown) { close(); return; }
    if (location.hash) history.pushState(null, '', location.pathname + location.search);
    scrollTo({ top: 0, behavior: motion.on ? 'smooth' : 'instant' });
  });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented && !e.isComposing && scrollY < innerHeight / 2) close(); });
  addEventListener('popstate', follow);
  // The demo is large. It starts to load as soon as somebody is about to open it.
  for (const type of ['pointerenter', 'pointerdown', 'focus']) openLink.addEventListener(type, hero.warm, { once: true });
  follow();
}
