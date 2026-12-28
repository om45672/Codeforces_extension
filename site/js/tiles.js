import { clockOf, expandTemplatePlaceholders, reasonsToAsk, review, THEMES } from './product.js';
import { $, $$, escapeHtml, isMac, loop, minus, motion, paint, press } from './core.js';
import { setLook } from './demo.js';

/** The small live pictures. What the extension decides (themes, questions, dates, clock, templates) comes from its own code. */

const SNIPPET = `// the best stretch of k or more
ll low = 0, best = LLONG_MIN;
for (int i = k; i <= n; i++) {
    low = min(low, pre[i - k]);
    best = max(best, pre[i] - low);
}
cout << best << '\\n';`;

function themes() {
  const code = $('#th-code');
  const dots = $('#th-dots');
  code.innerHTML = paint(SNIPPET);
  dots.innerHTML = THEMES.map((t) => `<button type="button" aria-pressed="false" data-id="${t.id}" aria-label="${escapeHtml(t.name)}" title="${escapeHtml(t.name)}" style="background:linear-gradient(135deg, ${t.vars.card} 50%, ${t.vars.primary} 50%)"></button>`).join('');
  const buttons = $$('button', dots);
  const wear = (i) => {
    const t = THEMES[i];
    for (const [name, value] of Object.entries(t.vars)) if (name === 'card' || name.startsWith('tok-')) code.style.setProperty(`--${name}`, value);
    $('#th-name').textContent = t.name;
    press(buttons, buttons[i]);
  };
  let at = THEMES.findIndex((t) => t.id === 'vesper');
  wear(at);
  const show = loop($('#t-themes'), async (step) => { await step(900); at = (at + 1) % THEMES.length; wear(at); }, 700);
  buttons.forEach((b, i) => {
    b.addEventListener('pointerenter', () => { show.hold(true); at = i; wear(i); });
    b.addEventListener('focus', () => { show.hold(true); at = i; wear(i); });
    b.addEventListener('click', () => { show.hold(true); at = i; wear(i); setLook({ id: THEMES[i].id, mode: THEMES[i].type === 'dark' ? 'split' : 'light' }); });
  });
}

const LIMITS = { n: ['1 ≤ n ≤ 200 000', 'the number of sections'], k: ['1 ≤ k ≤ n', 'the shortest stretch'], i: ['1 ≤ i ≤ n', 'one of the sections'], a_i: ['−10⁹ ≤ aᵢ ≤ 10⁹', 'the view of a section'] };
function variables() {
  const box = $('#vars');
  const card = $('#var-card');
  const all = $$('v', box);
  const name = (el) => el.dataset.v;
  for (const el of all) { el.dataset.v = el.textContent; if (el.textContent === 'a_i') el.innerHTML = 'a<sub>i</sub>'; }
  const point = (v) => {
    const uses = all.filter((el) => name(el) === v);
    for (const el of all) el.classList.toggle('on', name(el) === v);
    card.textContent = v ? `${LIMITS[v][0]}, ${LIMITS[v][1]}${uses.length > 1 ? `, used ${uses.length} times` : ''}` : '';
  };
  point('k');
  const show = loop(box, async (step) => { for (const v of ['n', 'k', 'i', 'a_i']) { point(v); await step(1700); } }, 0);
  box.addEventListener('pointerover', (e) => { const v = e.target.closest('v'); if (v) { show.hold(true); point(name(v)); } });
  box.addEventListener('pointerleave', () => show.hold(false));
}

function contest() {
  const clock = $('#clock');
  const tabs = $('#round-tabs');
  const START = { A: 'solved', B: 'solved', C: 'now', D: '', E: '' };
  const draw = (state) => { tabs.innerHTML = Object.entries(state).map(([k, s]) => `<span class="${s}">${k}</span>`).join(''); };
  let endsAt = Date.now() + 10 * 60000 + 9000;
  const tick = () => {
    const left = clockOf({ phase: 'running', endsAt });
    if (!left) { endsAt = Date.now() + 10 * 60000 + 9000; return; }
    clock.textContent = left.text;
    clock.classList.toggle('urgent', left.urgent); // the last ten minutes, as in the extension
  };
  draw(START);
  tick();
  loop($('#t-bar'), async (step) => {
    const state = { ...START };
    const show = async (change, seconds) => { Object.assign(state, change); draw(state); for (let i = 0; i < seconds; i += 1) { tick(); await step(1000); } };
    await show({}, 2);
    await show({ C: 'tried' }, 2);
    await show({ C: 'now' }, 2);
    await show({ C: 'solved', D: 'now' }, 3);
    await show({ D: 'solved', E: 'now' }, 3);
  }, 0);
}

function questions() {
  const say = $('#ask-say');
  const samples = (...v) => v.map((verdict, i) => ({ name: `Sample ${i + 1}`, verdict }));
  const base = { code: 'x', language: 'cpp', hostReady: true };
  const texts = [
    { tests: samples('AC', 'WA') },
    { tests: samples('', '') },
    { tests: samples('AC', 'AC'), submissions: [{ language: 'cpp', code: 'x', at: Date.now() - 4 * 60000, submission: { label: 'Wrong answer on test 7' } }] },
  ].map((s) => reasonsToAsk({ ...base, ...s }).map((r) => r.text).join(' '));
  [say.textContent] = texts;
  loop($('#t-ask'), async (step) => {
    for (const text of texts) {
      say.textContent = text;
      if (window.gsap) gsap.fromTo('#t-ask .ask', { y: 22, opacity: 0 }, { y: 0, opacity: 1, duration: 0.45, ease: 'power3.out' });
      await step(2900);
    }
  }, 0);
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
    const x = (d) => 5 + (d / end) * (w - 12);
    const arcs = days.slice(1).map((d, i) => { const [a, b] = [x(days[i]), x(d)]; const h = Math.min(104, 14 + (b - a) * 0.55); return `<path d="M${a} 120C${a} ${120 - h} ${b} ${120 - h} ${b} 120"/>`; }).join('');
    box.innerHTML = `<svg aria-hidden="true"><line x1="0" y1="120" x2="${w}" y2="120"/>${arcs}</svg>${days.map((d) => `<i style="left:${x(d)}px"></i>`).join('')}<span style="left:0">Solved</span><span style="left:auto;right:0;transform:none">${last === 1 ? 'Tomorrow' : `Next in ${last} days`}</span>`;
    return $$('path', box).at(-1);
  };
  const FULL = ['good', 'good', 'good', 'easy'];
  draw(FULL);
  new ResizeObserver(() => { if (!motion.on) draw(FULL); }).observe(box);
  motion.watch(() => { if (!motion.on) draw(FULL); });
  loop(box, async (step) => {
    for (let i = 0; i <= FULL.length; i += 1) {
      const arc = draw(FULL.slice(0, i));
      const length = arc.getTotalLength();
      arc.animate([{ strokeDasharray: length, strokeDashoffset: length }, { strokeDasharray: length, strokeDashoffset: 0 }], { duration: 650, easing: 'cubic-bezier(.3, .8, .3, 1)' });
      await step(1500);
    }
  }, 1200);
}

function commits() {
  const [local, remote] = $$('#git ul');
  const say = $('#git-say');
  const names = ['A. Night Train', 'B. Tunnel Vision', 'C. Window Seat'];
  const item = (text) => Object.assign(document.createElement('li'), { textContent: text });
  const both = () => { local.replaceChildren(...names.map(item)); remote.replaceChildren(...names.map(item)); say.textContent = 'Contest over. Pushed.'; };
  const from = (li, x) => { if (window.gsap) gsap.from(li, { x, opacity: 0, duration: 0.5, ease: 'power3.out' }); };
  both();
  motion.watch(() => { if (!motion.on) both(); });
  loop($('#git'), async (step) => {
    local.replaceChildren();
    remote.replaceChildren();
    say.textContent = 'The contest is running. Nothing leaves your Mac.';
    for (const n of names) { await step(1100); const li = item(n); local.append(li); from(li, -24); }
    await step(1400);
    say.textContent = 'Contest over. Pushed.';
    for (const n of names) { const li = item(n); remote.append(li); from(li, -120); await step(220); }
  }, 3200);
}

const ROWS = [
  ['`', ...'1234567890-=', '⌫:1.6'], ['⇥:1.6', ...'QWERTYUIOP[]\\'], ['⇪:1.9', ..."ASDFGHJKL;'", '↵:1.9'],
  ['⇧:2.4', ...'ZXCVBNM,./', '⇧:2.4'], ['⌃:1.2', '⌥:1.2', '⌘:1.4', ' :5.6', '⌘:1.4', '⌥:1.2', '←', '↑', '↓', '→'],
];
const CODES = { Backquote: '`', Minus: '-', Equal: '=', Backspace: '⌫', Tab: '⇥', BracketLeft: '[', BracketRight: ']', Backslash: '\\', CapsLock: '⇪', Semicolon: ';', Quote: "'", Enter: '↵', ShiftLeft: '⇧', ShiftRight: '⇧', Comma: ',', Period: '.', Slash: '/', ControlLeft: '⌃', ControlRight: '⌃', AltLeft: '⌥', AltRight: '⌥', MetaLeft: '⌘', MetaRight: '⌘', Space: ' ', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' };
function keyboard() {
  const board = $('#kb');
  const say = $('#kb-say');
  board.innerHTML = ROWS.map((row) => `<div>${row.map((k) => { const [name, flex] = k.length > 1 ? k.split(':') : [k]; return `<i data-k="${escapeHtml(name)}"${flex ? ` style="--f:${flex}"` : ''}>${escapeHtml(name)}</i>`; }).join('')}</div>`).join('');
  const keys = $$('i', board);
  const light = (names) => { for (const k of keys) k.classList.toggle('on', names.includes(k.dataset.k)); };
  const list = [["⌘'", 'Run the tests'], ['⌘↵', 'Submit'], ['⌘K', 'Command palette'], ['⌃⌘→', 'Next problem'], ['⌘D', 'Select the word, then the next one'], ['⌥↑', 'Move the line up'], ['⌘/', 'Comment the line'], ['⌘⇧E', 'Hide the editor, or bring it back']];
  const show = ([combo, what]) => { light([...combo]); say.textContent = `${combo}  ${what}`; };
  show(list[0]);
  const tour = loop($('#t-keys'), async (step) => { for (const entry of list) { show(entry); await step(1300); light([]); await step(260); } }, 0);
  // Real keys light up too, and nothing is taken from them.
  const down = new Set();
  let seen = false;
  let timer = 0;
  new IntersectionObserver(([entry]) => { seen = entry.isIntersecting; }).observe(board);
  addEventListener('keydown', (e) => {
    if (!seen || e.target.closest?.('#code')) return;
    clearTimeout(timer);
    tour.hold(true);
    down.add(CODES[e.code] || e.code.replace(/^(?:Key|Digit)/, ''));
    light([...down]);
    const known = list.find(([combo]) => combo.length === down.size && [...combo].every((k) => down.has(k)));
    say.textContent = known ? `${known[0]}  ${known[1]}` : [...down].join(' ');
  });
  addEventListener('keyup', (e) => {
    down.delete(CODES[e.code] || e.code.replace(/^(?:Key|Digit)/, ''));
    if (e.key === 'Meta') down.clear(); // macOS does not report other keys released before ⌘
    if (!seen) return;
    light([...down]);
    timer = setTimeout(() => { down.clear(); tour.hold(false); }, 2500);
  });
  if (!isMac) $('#keys-note').hidden = false;
}

function headers() {
  const el = $('#heads');
  const before = '#include <bits/stdc++.h>\nusing namespace std;\n';
  const after = '\n\nint main() {\n    DSU d(n);\n}';
  const DSU = 'struct DSU {\n    vector<int> p;\n    DSU(int n) : p(n, -1) {}\n    int find(int x);\n    bool join(int a, int b);\n};';
  const yours = () => { el.innerHTML = `<span class="t-c">// in your editor</span>\n${paint(before)}<ins>${paint('#include "dsu.h"')}</ins>${paint(after.slice(1))}`; };
  const sent = () => { el.innerHTML = `<span class="t-c">// what the judge gets</span>\n${paint(before)}<ins>${paint(DSU)}</ins>${paint(after.slice(1))}`; };
  yours();
  loop(el, async (step) => {
    yours();
    await step(2200);
    sent();
    if (window.gsap) gsap.from('#heads ins', { height: 20, duration: 0.6, ease: 'power3.inOut', overflow: 'hidden', clearProps: 'all' });
    await step(3000);
  }, 0);
}

function templates() {
  const el = $('#fill');
  const raw = '// {{PROBLEM_NAME}}\n// {{TIME_LIMIT}}, {{MEMORY_LIMIT}}\n// {{DATE}}\n\nvoid solve() {\n    {{CURSOR}}\n}';
  const problems = [{ title: 'Window Seat', timeLimitMs: 2000, memoryLimitMb: 256 }, { title: 'Stuck Lift', timeLimitMs: 1000, memoryLimitMb: 512 }];
  const filled = (p) => { const { code, cursorOffset } = expandTemplatePlaceholders(raw, p); return `${paint(code.slice(0, cursorOffset))}<span class="t-ph"> </span>${paint(code.slice(cursorOffset))}`; };
  el.innerHTML = filled(problems[0]);
  loop(el, async (step) => { for (const p of problems) { el.innerHTML = paint(raw); await step(1500); el.innerHTML = filled(p); await step(2200); } }, 0);
}

function checkers() {
  const el = $('#check');
  const cases = [
    ['Any order', '3 1 2', '1 2 3', 'Same numbers, other order'],
    ['Any case', 'Yes', 'YES', 'Letters are compared without case'],
    ['Close numbers', '0.333333', '0.3333331', `The difference is ${minus('1')}e−7`.replace('−1e', '1e')],
  ];
  const draw = ([name, want, got, why], done) => { el.innerHTML = `<small>Expected</small><small>Yours</small><span>${want}</span><span>${got}</span><b class="${done ? 'ok' : 'bad'}">${done ? 'Accepted' : 'Wrong answer'}</b><em>${done ? `${name}: ${why.toLowerCase()}` : 'Exactly this: not the same text'}</em>`; };
  draw(cases[0], true);
  loop(el, async (step) => { for (const c of cases) { draw(c, false); await step(1300); draw(c, true); await step(2100); } }, 0);
}

export function startTiles() {
  for (const start of [themes, variables, contest, questions, revisits, commits, keyboard, headers, templates, checkers]) start();
}
