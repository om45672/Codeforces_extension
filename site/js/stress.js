import { $, $$, minus, motion, wait } from './core.js';

/** The slow solution: sorts them all and takes the last. */
const slow = ({ a }) => a.toSorted((x, y) => x - y).at(-1);

/** The fast one, right or with one of two bugs. */
function fast({ a }, bug) {
  let best = bug === 'zero' ? 0 : a[0];
  const end = bug === 'last' ? a.length - 1 : a.length;
  for (let i = 0; i < end; i++) best = Math.max(best, a[i]);
  return best;
}

const between = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));
const N = 7; // as many as there are places in the row
/** `ids` say which number is which while others disappear. */
function randomInput() {
  return { a: Array.from({ length: N }, () => between(-9, 9)), ids: Array.from({ length: N }, (_, i) => i) };
}
const differs = (input, bug) => fast(input, bug) !== slow(input);

/** Every simpler input worth trying, the ones with a number less first. */
function* simpler({ a, ids }) {
  if (a.length > 1) for (let i = 0; i < a.length; i++) yield { a: a.toSpliced(i, 1), ids: ids.toSpliced(i, 1) };
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i]) > 1) yield { a: a.with(i, Math.sign(a[i])), ids };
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
  zero: 'Every number is below 0, so starting at 0 gives an answer that is not even there.',
  last: 'It never looks at the last number, and here that is the biggest.',
};

export function startStress() {
  const row = $('#st-nums');
  const go = $('#st-go');
  const say = $('#st-say');
  const label = $('span', go);
  let turn = 0; // a new run or another choice ends the run before it
  let running = false;
  const button = (text) => {
    running = text === 'Stop';
    label.textContent = text;
    $('use', go).setAttribute('href', running ? 'img/icons.svg#square' : 'img/icons.svg#dices');
  };

  const numbers = (input, bug, count) => {
    const [yours, right] = [fast(input, bug), slow(input)];
    $('#st-yours').textContent = minus(yours);
    $('#st-right').textContent = minus(right);
    $('#st-yours').className = yours === right ? 'ok' : 'bad';
    if (count) $('#st-n').textContent = count.toLocaleString('en');
  };
  const places = Array.from({ length: N }, () => { const i = document.createElement('i'); i.append(document.createElement('b')); return i; });
  /** The sign is drawn by the style, so that it never moves the digit. */
  const put = (el, n) => { el.firstChild.textContent = Math.abs(n); el.classList.toggle('neg', n < 0); };
  const draw = ({ a }) => { row.className = 'st-nums'; places.forEach((el, i) => { el.classList.remove('gone'); put(el, a[i]); }); };
  /** Every number of the first input stays in its place, and those not needed get small. */
  const cut = (input) => {
    row.className = 'st-nums cut';
    places.forEach((el, id) => {
      const i = input.ids.indexOf(id);
      el.classList.toggle('gone', i === -1);
      if (i !== -1) put(el, input.a[i]);
    });
  };

  async function run() {
    turn += 1;
    const mine = turn;
    const bug = $('input[name="bug"]:checked').value;
    button('Stop');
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
    if (!wrong) { button('Again'); say.textContent = `${count.toLocaleString('en')} random inputs and no difference. A good sign, though not a proof.`; return; }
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
    button('Again');
    const [first, last] = [input.a.length, steps.at(-1).a.length];
    say.textContent = `Found on input ${count}${first > last ? `, then cut from ${first} numbers to ${last}` : ''}. ${EXPLAIN[bug]}`;
  }

  go.addEventListener('click', () => {
    if (!running) { run(); return; }
    turn += 1;
    button('Start');
    say.textContent = 'Stopped. Press Start to go on with new inputs.';
  });
  for (const input of $$('input[name="bug"]')) input.addEventListener('change', run);
  row.replaceChildren(...places);
  draw({ a: [6, -2, 4, -7, 1, 3, -5] });
}
