import { clockOf, expandTemplatePlaceholders, reasonsToAsk, review, THEMES } from './product.js';
import { $, $$, escapeHtml, icon, isMac, loop, motion, paint, press } from './core.js';
import { setLook } from './demo.js';

/** The small live pictures. What the extension decides (themes, questions, dates, clock, templates) comes from its own code. */

/** Each picture plays once when it comes into view and rests on the frame that tells the most. Pointing at its tile plays it again. */
const once = (el, scene) => loop(el, scene, 0, { rounds: 1, again: el.closest('.tile') });

/** Draws the frame for when nothing moves: at the start, and each time motion stops. Call it before `loop`. */
function still(draw) {
  draw();
  motion.watch(() => { if (!motion.on) draw(); });
}

const SNIPPET = `// the biggest of n numbers
int best = a[0];
for (int i = 1; i < n; i++) {
    if (a[i] > best) best = a[i];
}
cout << best << '\\n';`;

function themes() {
  const code = $('#th-code');
  const dots = $('#th-dots');
  code.innerHTML = `<div>${paint(SNIPPET)}</div>`;
  dots.innerHTML = THEMES.map((t) => `<button type="button" role="radio" aria-checked="false" tabindex="-1" aria-label="${escapeHtml(t.name)}" title="${escapeHtml(t.name)}" style="--a:${t.vars.card};--b:${t.vars.primary}"></button>`).join('');
  const buttons = $$('button', dots);
  let at = THEMES.findIndex((t) => t.id === 'vesper');
  const wear = (i) => {
    const t = THEMES[i];
    for (const [name, value] of Object.entries(t.vars)) if (name === 'card' || name.startsWith('tok-')) code.style.setProperty(`--${name}`, value);
    $('#th-name').textContent = t.name;
    $('#th-at').textContent = `${i + 1} of ${THEMES.length}`;
    buttons.forEach((b, n) => { b.setAttribute('aria-checked', String(n === i)); b.tabIndex = n === i ? 0 : -1; });
  };
  wear(at);
  // The visitor picks here, so it plays once and never by itself again
  const show = loop($('#t-themes'), async (step) => {
    for (const id of ['tokyo-night', 'gruvbox-light-medium', 'dracula', 'github-light-default', 'vesper']) { await step(1200); at = THEMES.findIndex((t) => t.id === id); wear(at); }
  }, 0, { rounds: 1 });
  const choose = (i) => { show.stop(); at = i; wear(i); setLook({ id: THEMES[i].id, mode: THEMES[i].type === 'dark' ? 'split' : 'light' }); };
  // Pointing at one tries it on. Without a click the one before comes back.
  buttons.forEach((b, i) => {
    b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { show.stop(); wear(i); } });
    b.addEventListener('click', () => choose(i));
  });
  dots.addEventListener('pointerleave', () => wear(at));
  dots.addEventListener('focusin', () => show.stop());
  dots.addEventListener('keydown', (e) => {
    const n = THEMES.length;
    const to = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: n - 1 }[e.key];
    if (to === undefined || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    choose((to + n) % n);
    buttons[at].focus();
  });
}

const LIMITS = { n: ['1 ≤ n ≤ 100', 'how many numbers there are'], i: ['1 ≤ i ≤ n', 'which number it is'], a_i: ['−100 ≤ aᵢ ≤ 100', 'one of the numbers'] };
function variables() {
  const box = $('#vars');
  const card = $('#var-card');
  for (const el of $$('v', box)) {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'v', innerHTML: el.textContent === 'a_i' ? 'a<sub>i</sub>' : el.textContent });
    b.dataset.v = el.textContent;
    el.replaceWith(b);
  }
  const all = $$('.v', box);
  const point = (v) => {
    const uses = all.filter((el) => el.dataset.v === v).length;
    for (const el of all) el.classList.toggle('on', el.dataset.v === v);
    card.firstChild.textContent = LIMITS[v][0];
    card.lastChild.textContent = `${LIMITS[v][1][0].toUpperCase()}${LIMITS[v][1].slice(1)}${uses > 1 ? `, used ${uses} times` : ''}`;
  };
  still(() => point('n'));
  const show = loop(box, async (step) => { for (const v of ['i', 'a_i', 'n']) { point(v); await step(1700); } }, 0, { rounds: 1 });
  // Read aloud only when it answers somebody, not while it plays by itself
  const ask = (e) => { const v = e.target.closest?.('.v'); if (v) { show.stop(); card.setAttribute('aria-live', 'polite'); point(v.dataset.v); } };
  for (const type of ['pointerover', 'focusin', 'click']) box.addEventListener(type, ask);
}

function contest() {
  const clock = $('#clock');
  const tabs = $('#round-tabs');
  const START = { A: 'solved', B: 'solved', C: 'now', D: '', E: '' };
  const draw = (state) => { tabs.innerHTML = Object.entries(state).map(([k, s]) => `<span class="${s}">${k}${s === 'solved' ? icon('check') : ''}</span>`).join(''); }; // a tick for solved, a dot for tried
  const LEFT = 10 * 60000 + 9000;
  let endsAt = Date.now() + LEFT;
  const tick = () => {
    const left = clockOf({ phase: 'running', endsAt });
    clock.textContent = left.text;
    clock.classList.toggle('urgent', left.urgent); // the last ten minutes, as in the extension
  };
  still(() => { endsAt = Date.now() + LEFT; draw({ ...START, C: 'tried', D: 'solved', E: 'now' }); tick(); });
  once($('#t-bar'), async (step) => {
    const state = { ...START };
    endsAt = Date.now() + LEFT;
    const show = async (change, seconds) => { Object.assign(state, change); draw(state); for (let i = 0; i < seconds; i += 1) { tick(); await step(1000); } };
    await show({}, 2);
    await show({ C: 'tried' }, 2);
    await show({ D: 'now' }, 3);
    await show({ D: 'solved', E: 'now' }, 1);
  });
}

function questions() {
  const say = $('#ask-say');
  const samples = (...v) => v.map((verdict, i) => ({ name: `Sample ${i + 1}`, verdict }));
  const base = { code: 'x', language: 'cpp', hostReady: true };
  const texts = [
    { tests: samples('', '') },
    { tests: samples('AC', 'AC'), submissions: [{ language: 'cpp', code: 'x', at: Date.now() - 4 * 60000, submission: { label: 'Wrong answer on test 7' } }] },
    { tests: samples('AC', 'WA') },
  ].map((s) => reasonsToAsk({ ...base, ...s }).map((r) => r.text).join(' '));
  still(() => { say.textContent = texts.at(-1); });
  once($('#t-ask'), async (step) => {
    for (const text of texts) {
      say.textContent = text;
      if (window.gsap) gsap.fromTo('#t-ask .ask', { y: 12, opacity: 0 }, { y: 0, opacity: 1, duration: 0.28, ease: 'power3.out' });
      await step(2900);
    }
  });
}

function revisits() {
  const box = $('#again');
  const plan = (grades) => {
    let record = { interval: 1, ease: 2.5 };
    const days = [0, 1];
    for (const g of grades) { const next = review(record, g); record = { interval: next.interval, ease: next.ease }; days.push(days.at(-1) + next.interval); }
    return { days, last: record.interval };
  };
  const draw = (grades) => {
    const { days, last } = plan(grades);
    const w = box.clientWidth;
    const end = days.at(-1);
    const x = (d) => 5 + (d / end) ** 0.7 * (w - 10); // the first days would lie on top of each other
    const arcs = days.slice(1).map((d, i) => { const [a, b] = [x(days[i]), x(d)]; const h = Math.min(200, 14 + (b - a) * 0.75); return `<path d="M${a} 160C${a} ${160 - h} ${b} ${160 - h} ${b} 160"/>`; }).join('');
    box.innerHTML = `<svg aria-hidden="true"><line x1="0" y1="160" x2="${w}" y2="160"/>${arcs}</svg>${days.map((d) => `<i style="left:${x(d)}px"></i>`).join('')}<span>Solved</span><span>${last === 1 ? 'Tomorrow' : `Next in ${last} days`}</span>`;
    return $$('path', box).at(-1);
  };
  const FULL = ['good', 'good', 'good', 'easy'];
  let grades = FULL;
  still(() => { grades = FULL; draw(grades); });
  new ResizeObserver(() => draw(grades)).observe(box);
  once(box, async (step) => {
    for (let i = 0; i <= FULL.length; i += 1) {
      grades = FULL.slice(0, i);
      const arc = draw(grades);
      const length = arc.getTotalLength();
      arc.animate([{ strokeDasharray: length, strokeDashoffset: length }, { strokeDasharray: length, strokeDashoffset: 0 }], { duration: 650, easing: 'cubic-bezier(.3, .8, .3, 1)' });
      await step(1500);
    }
  });
}

function commits() {
  const [local, remote] = $$('#git ul');
  const say = $('#git-say');
  const names = ['A. Add Two Numbers', 'B. Even or Odd', 'C. Biggest Number'];
  const item = (text) => Object.assign(document.createElement('li'), { textContent: text });
  const both = () => { local.replaceChildren(...names.map(item)); remote.replaceChildren(...names.map(item)); say.textContent = 'The contest is over. Pushed.'; };
  const from = (li, x) => { if (window.gsap) gsap.from(li, { x, opacity: 0, duration: 0.28, ease: 'power3.out' }); };
  still(both);
  once($('#git'), async (step) => {
    local.replaceChildren();
    remote.replaceChildren();
    say.textContent = 'The contest is running. Nothing leaves your Mac.';
    for (const n of names) { await step(1100); const li = item(n); local.append(li); from(li, -16); }
    await step(1400);
    say.textContent = 'The contest is over. Pushed.';
    for (const n of names) { const li = item(n); remote.append(li); from(li, -40); await step(220); }
  });
}

const ROWS = [
  ['`', ...'1234567890-=', '⌫:1.6'], ['⇥:1.6', ...'QWERTYUIOP[]\\'], ['⇪:1.9', ..."ASDFGHJKL;'", '↵:1.9'],
  ['⇧:2.4', ...'ZXCVBNM,./', '⇧:2.4'], ['⌃:1.2', '⌥:1.2', '⌘:1.4', ' :5.6', '⌘:1.4', '⌥:1.2', '←', '↑', '↓', '→'],
];
const CODES = { Backquote: '`', Minus: '-', Equal: '=', Backspace: '⌫', Tab: '⇥', BracketLeft: '[', BracketRight: ']', Backslash: '\\', CapsLock: '⇪', Semicolon: ';', Quote: "'", Enter: '↵', ShiftLeft: '⇧', ShiftRight: '⇧', Comma: ',', Period: '.', Slash: '/', ControlLeft: '⌃', ControlRight: '⌃', AltLeft: '⌥', AltRight: '⌥', MetaLeft: '⌘', MetaRight: '⌘', Space: ' ', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' };
const WORDS = { '⌃': 'Control', '⌥': 'Option', '⇧': 'Shift', '⌘': 'Command', '↵': 'Enter', '↑': 'Up', '→': 'Right', '/': 'Slash', "'": 'Apostrophe' };
const PC = { '⌃': 'Ctrl', '⌥': 'Alt', '⇧': 'Shift', '⌘': 'Win', '↵': 'Enter' };
const COMBOS = isMac
  ? [["⌘'", 'Run the tests'], ['⌘↵', 'Submit'], ['⌘K', 'Command palette'], ['⌃⌘→', 'Next problem'], ['⌘D', 'Select the word'], ['⌥↑', 'Move the line up'], ['⌘/', 'Comment the line'], ['⌘⇧E', 'Hide the editor']]
  : [['⌃↵', 'Submit'], ['⌃F', 'Find'], ['⌃G', 'Go to line'], ['⌃L', 'Select the line'], ['⌃D', 'Select the word'], ['⌥↑', 'Move the line up'], ['⌃/', 'Comment the line'], ['⌥⇧E', 'Hide the editor']];
function keyboard() {
  const board = $('#kb');
  const group = $('#combos');
  const label = (k) => (isMac ? k : PC[k] || k);
  const spoken = (combo) => [...combo].map((k) => (!isMac && PC[k]) || WORDS[k] || k).join(' ');
  board.innerHTML = ROWS.map((row) => `<div>${row.map((k) => { const [name, flex] = k.length > 1 ? k.split(':') : [k]; return `<i data-k="${escapeHtml(name)}"${flex ? ` style="--f:${flex}"` : ''}>${escapeHtml(label(name))}</i>`; }).join('')}</div>`).join('');
  group.innerHTML = COMBOS.map(([combo, what]) => `<button type="button" aria-pressed="false" aria-label="${escapeHtml(`${what}: ${spoken(combo)}`)}"><kbd class="kbd">${isMac ? escapeHtml(combo) : [...combo].map(label).join('+')}</kbd><span>${what}</span></button>`).join('');
  const keys = $$('i', board);
  const buttons = $$('button', group);
  const light = (names) => { for (const k of keys) k.classList.toggle('on', names.includes(k.dataset.k)); };
  let shown = 0;
  const show = (i) => { shown = i; light([...COMBOS[i][0]]); press(buttons, buttons[i]); };
  still(() => show(0));
  const tour = loop($('#t-keys'), async (step) => { for (let i = 1; i <= COMBOS.length; i += 1) { show(i % COMBOS.length); await step(1500); } }, 0, { rounds: 1 });
  buttons.forEach((b, i) => b.addEventListener('click', () => { tour.stop(); show(i); }));
  group.addEventListener('focusin', () => tour.stop());
  // A drawn key shows the next shortcut it is part of
  let last = -1;
  board.addEventListener('click', (e) => {
    const k = e.target.dataset.k;
    if (!k) return;
    tour.stop();
    const using = COMBOS.flatMap(([combo], i) => (combo.includes(k) ? [i] : []));
    last = using.find((i) => i > last) ?? using[0] ?? -1;
    if (last < 0) { light([k]); press(buttons, null); } else show(last);
  });
  // Real keys light up too, and nothing is taken from them. Moving about the page and typing somewhere else are not meant for this.
  const down = new Set();
  let timer = 0;
  const rest = () => { clearTimeout(timer); timer = setTimeout(() => show(shown), 2500); };
  const nameOf = (e) => CODES[e.code] || e.code.replace(/^(?:Key|Digit)/, '');
  let seen = false;
  new IntersectionObserver(([entry]) => { seen = entry.isIntersecting; if (!seen) down.clear(); }).observe(board);
  addEventListener('keydown', (e) => {
    const free = !e.metaKey && !e.ctrlKey && !e.altKey;
    if (!seen || e.target.closest?.('#code, input, textarea, select, iframe') || (free && (e.key === 'Tab' || e.target.closest?.('a, button, summary')))) return;
    tour.stop();
    clearTimeout(timer);
    down.add(nameOf(e));
    light([...down]);
    const known = COMBOS.findIndex(([combo]) => combo.length === down.size && [...combo].every((k) => down.has(k)));
    if (known >= 0) shown = known;
    press(buttons, buttons[known]);
  });
  addEventListener('keyup', (e) => {
    if (!down.delete(nameOf(e))) return;
    if (e.key === 'Meta') down.clear(); // macOS does not report other keys released before ⌘
    if (!down.size) rest(); // what was pressed stays lit for a moment
  });
  addEventListener('blur', () => { if (down.size) { down.clear(); rest(); } });
  group.classList.toggle('pc', !isMac);
  if (!isMac) $('#keys-note').hidden = false;
}

function headers() {
  const el = $('#heads');
  const before = '#include <bits/stdc++.h>\nusing namespace std;\n';
  const after = '\nvoid solve() {\n    DSU d;\n}';
  const DSU = 'struct DSU {\n    vector<int> p;\n    int find(int x);\n    bool join(int a, int b);\n};';
  const draw = (who, line) => { el.innerHTML = `<span class="t-c">// ${who}</span>\n${paint(before)}<ins>${paint(line)}</ins>${paint(after)}`; };
  const sent = () => draw('what the judge gets', DSU);
  still(sent);
  once(el, async (step) => {
    draw('in your editor', '#include "dsu.h"');
    await step(2200);
    sent();
    if (window.gsap) gsap.from('#heads ins', { opacity: 0, duration: 0.28, ease: 'power2.out', clearProps: 'all' });
  });
}

function templates() {
  const el = $('#fill');
  const raw = '// {{PROBLEM_NAME}}\n// {{TIME_LIMIT}}, {{MEMORY_LIMIT}}\n// {{DATE}}\n#include <bits/stdc++.h>\nusing namespace std;\n\nvoid solve() {\n    {{CURSOR}}\n}\n\nint main() { solve(); }';
  const problems = [{ title: 'Guess the Number', timeLimitMs: 1000, memoryLimitMb: 512 }, { title: 'Biggest Number', timeLimitMs: 2000, memoryLimitMb: 256 }];
  const filled = (p) => { const { code, cursorOffset } = expandTemplatePlaceholders(raw, p); return `${paint(code.slice(0, cursorOffset))}<span class="t-ph"> </span>${paint(code.slice(cursorOffset))}`; };
  still(() => { el.innerHTML = filled(problems[1]); });
  once(el, async (step) => { for (const p of problems) { el.innerHTML = paint(raw); await step(1500); el.innerHTML = filled(p); await step(2200); } });
}

function checkers() {
  const el = $('#check');
  const cases = [
    ['Any letter case', 'Yes', 'YES', 'capital letters do not count'],
    ['Close numbers', '0.333333', '0.3333331', 'they differ by 0.0000001'],
    ['Any order', '3 1 2', '1 2 3', 'the same numbers, shuffled'],
  ];
  const draw = ([name, want, got, why], done) => { el.innerHTML = `<small>Expected</small><small>Yours</small><span>${want}</span><span>${got}</span><b class="${done ? 'ok' : 'bad'}">${done ? 'Accepted' : 'Wrong answer'}</b><em>${done ? `${name}: ${why}` : 'Standard check: one right answer'}</em>`; };
  still(() => draw(cases.at(-1), true));
  once(el, async (step) => { for (const c of cases) { draw(c, false); await step(1300); draw(c, true); await step(2100); } });
}

export function startTiles() {
  for (const start of [themes, variables, contest, questions, revisits, commits, keyboard, headers, templates, checkers]) start();
}
