import { $, $$, minus, motion, wait } from './core.js';

/** The slow solution: every stretch of at least k numbers. */
function slow({ k, a }) {
  let best = -Infinity;
  for (let from = 0; from < a.length; from++) {
    let sum = 0;
    for (let to = from; to < a.length; to++) {
      sum += a[to];
      if (to - from + 1 >= k) best = Math.max(best, sum);
    }
  }
  return best;
}

/** The fast one with prefix sums, right or with one of two bugs. */
function fast({ k, a }, bug) {
  const pre = [0];
  for (const x of a) pre.push(pre.at(-1) + x);
  const shortest = bug === 'short' ? 1 : k;
  let low = 0;
  let best = bug === 'zero' ? 0 : -Infinity;
  for (let i = shortest; i <= a.length; i++) {
    low = Math.min(low, pre[i - shortest]);
    best = Math.max(best, pre[i] - low);
  }
  return best;
}

const between = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));
/** `ids` say which number is which while others disappear. */
function randomInput() {
  const n = between(6, 8);
  return { k: between(1, 4), a: Array.from({ length: n }, () => between(-9, 9)), ids: Array.from({ length: n }, (_, i) => i) };
}
const differs = (input, bug) => fast(input, bug) !== slow(input);

/** Every simpler input worth trying, the ones with a number less first. */
function* simpler({ k, a, ids }) {
  if (a.length > 1) for (let i = 0; i < a.length; i++) yield { k: Math.min(k, a.length - 1), a: a.toSpliced(i, 1), ids: ids.toSpliced(i, 1) };
  if (k > 1) yield { k: k - 1, a, ids };
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i]) > 1) yield { k, a: a.with(i, Math.sign(a[i])), ids };
}

/** The whole way from the first failing input to the simplest: [input, input, …]. */
function shorten(input, bug) {
  const steps = [input];
  for (;;) {
    const next = [...simpler(steps.at(-1))].find((s) => differs(s, bug));
    if (!next) return steps;
    steps.push(next);
  }
}

const MOST = 1500;
const EXPLAIN = {
  zero: 'Every number is bad, so the right answer is below 0. Starting at 0 can never find it.',
  short: 'It takes fewer numbers in a row than the problem allows.',
};

export function startStress() {
  const box = $('#st');
  const row = $('#st-nums');
  const go = $('#st-go');
  const say = $('#st-say');
  const label = $('span', go);
  let turn = 0; // a new run or another choice ends the run before it

  const numbers = (input, bug, count) => {
    const [yours, right] = [fast(input, bug), slow(input)];
    $('#st-k').textContent = input.k;
    $('#st-yours').textContent = minus(yours);
    $('#st-right').textContent = minus(right);
    $('#st-yours').className = yours === right ? 'ok' : 'bad';
    if (count) $('#st-n').textContent = count.toLocaleString('en');
  };
  const draw = ({ a }) => { row.className = 'st-nums'; row.replaceChildren(...a.map((n) => Object.assign(document.createElement('i'), { textContent: minus(n) }))); };
  /** Every number of the first input stays in the row, and those not needed fall out of it. */
  const cut = (input) => {
    row.className = 'st-nums cut';
    [...row.children].forEach((el, id) => {
      const i = input.ids.indexOf(id);
      el.classList.toggle('gone', i === -1);
      if (i !== -1) el.textContent = minus(input.a[i]);
    });
  };

  async function run() {
    turn += 1;
    const mine = turn;
    const bug = $('input[name="bug"]:checked').value;
    label.textContent = 'Stop';
    say.textContent = 'Trying random inputs';
    let input;
    let wrong = false;
    let count = 0;
    let pause = 190;
    while (count < MOST && !wrong) {
      input = randomInput();
      count += 1;
      // The first ones agree for long enough to watch, then only some of them are drawn.
      while (count < 14 && differs(input, bug) && motion.on) input = randomInput();
      wrong = differs(input, bug);
      if (motion.on && !wrong && (count < 30 || count % 41 === 0)) {
        draw(input);
        numbers(input, bug, count);
        await wait(pause);
        pause = Math.max(34, pause * 0.88);
        if (turn !== mine) return;
      }
    }
    draw(input);
    numbers(input, bug, count);
    if (!wrong) { label.textContent = 'Again'; say.textContent = `${count.toLocaleString('en')} random inputs and no difference. A good sign, though not a proof.`; return; }
    say.textContent = `Input ${count} gives two different answers. Now everything that is not needed goes.`;
    const steps = shorten(input, bug);
    if (motion.on) await wait(1500);
    for (const next of steps.slice(1)) {
      if (turn !== mine) return;
      cut(next);
      numbers(next, bug);
      if (motion.on) await wait(520);
    }
    if (turn !== mine) return;
    label.textContent = 'Again';
    const [first, last] = [input.a.length, steps.at(-1).a.length];
    say.textContent = `Found on input ${count}${first > last ? `, then cut from ${first} numbers to ${last}` : ''}. ${EXPLAIN[bug]}`;
  }

  go.addEventListener('click', () => {
    if (label.textContent !== 'Stop') { run(); return; }
    turn += 1;
    label.textContent = 'Start';
    say.textContent = 'Stopped.';
  });
  for (const input of $$('input[name="bug"]')) input.addEventListener('change', run);
  // It begins by itself, once.
  new IntersectionObserver(([entry], observer) => {
    if (!entry.isIntersecting || !motion.on) return;
    observer.disconnect();
    if (!turn) run();
  }, { threshold: 0.6 }).observe(box);
}
