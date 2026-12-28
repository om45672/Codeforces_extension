import { $, $$, icon, isMac, loop, motion } from './core.js';

/** Copy buttons. All their words are there from the start, one is seen, so the button keeps its width. */
function startCopy() {
  const say = $('#copy-say');
  for (const button of $$('[data-copy]')) {
    const { copy, what } = button.dataset;
    button.innerHTML = `<span class="faces"><span class="on">${icon('copy')}Copy</span><span>${icon('check')}Copied</span><span>Selected</span></span>`;
    button.setAttribute('aria-label', `Copy the ${what}`);
    const faces = $$('.faces > span', button);
    const show = (n) => faces.forEach((face, i) => face.classList.toggle('on', i === n));
    let timer = 0;
    button.addEventListener('click', async () => {
      const source = $(copy);
      let done = true;
      try { await navigator.clipboard.writeText(source.textContent); } catch {
        getSelection().selectAllChildren(source); // where the clipboard is not allowed, the text is at least selected
        done = false;
      }
      show(done ? 1 : 2);
      say.textContent = '';
      clearTimeout(timer);
      setTimeout(() => { say.textContent = done ? `The ${what} is copied.` : `Copying is not allowed here. The ${what} is selected, so press ${isMac ? 'Command' : 'Control'} C.`; }, 50);
      timer = setTimeout(() => { show(0); say.textContent = ''; }, done ? 2000 : 5000);
    });
  }
}

/** An address such as #q-password opens its question. */
function startQuestions() {
  const open = () => {
    const question = location.hash.startsWith('#q-') && document.getElementById(location.hash.slice(1));
    if (question?.tagName !== 'DETAILS') return;
    question.open = true;
    question.scrollIntoView({ behavior: 'instant' });
  };
  addEventListener('hashchange', open);
  open();
}

/** The steps in the browser, as a picture that shows all of them at once, with their numbers. It plays for who points at it or at a step. */
function startPicture() {
  const box = $('#chrome');
  const list = $('#steps');
  const url = $('#ch-url');
  const cursor = $('.cursor', box);
  const steps = $$('li', list);
  const whole = box.className;
  const mark = (n) => steps.forEach((li, i) => { li.classList.toggle('on', i === n - 1); box.classList.toggle(`s${i + 1}`, i === n - 1); });
  const end = () => { mark(0); box.className = whole; list.classList.remove('playing'); url.textContent = 'chrome://extensions'; };
  const type = async (step, text) => { url.textContent = ''; for (const c of text) { url.textContent += c; await step(40); } };
  const move = async (step, target, ms = 700) => {
    const [a, b] = [box.getBoundingClientRect(), target.getBoundingClientRect()];
    if (window.gsap) gsap.to(cursor, { x: b.left - a.left + b.width / 2, y: b.top - a.top + b.height / 2, duration: ms / 1000, ease: 'power2.inOut' });
    await step(ms + 150);
    if (window.gsap) gsap.fromTo(cursor, { scale: 1 }, { scale: 0.78, duration: 0.11, yoyo: true, repeat: 1, transformOrigin: '0 0' });
    await step(200);
  };
  motion.watch(() => { if (!motion.on) end(); });
  loop(box, async (step) => {
    box.classList.remove('dev', 'folder', 'chosen', 'card');
    box.classList.add('playing');
    list.classList.add('playing');
    if (window.gsap) gsap.set(cursor, { x: box.clientWidth * 0.5, y: box.clientHeight * 0.6 });
    mark(1);
    url.textContent = '';
    await step(500);
    await type(step, 'chrome://extensions');
    await step(500);
    mark(2);
    await move(step, $('.ch-top em', box));
    box.classList.add('dev');
    await step(800);
    mark(3);
    await move(step, $('#ch-load'));
    box.classList.add('folder');
    await step(700);
    await move(step, $('#ch-folder'));
    box.classList.add('chosen');
    await step(500);
    box.classList.add('card');
    await step(1500);
    mark(4);
    await type(step, 'codeforces.com');
    await step(3000);
    end();
  }, 1200, { rounds: 0, again: box });
  for (const type of ['pointerenter', 'focusin']) list.addEventListener(type, () => box.dispatchEvent(new Event(type)));
}

export function startInstall() {
  startCopy();
  startQuestions();
  startPicture();
  if (!isMac) for (const key of $$('[data-mod]')) key.textContent = key.textContent.replace('⌘⇧E', 'Alt+Shift+E').replace('⌘', 'Ctrl ');
}
