import { $, $$, isMac, motion, press, wait } from './core.js';

/** The quick demo: the visitor's own C++, run by an interpreter in a worker (judge.js). */
// It is on the page already, so there is something to read before the editor is there.
const CODE = $('#code pre').textContent;
const RIGHT = CODE.replace('x < best', 'x > best');
const KINDS = {
  wrong: { code: CODE, find: 'x < best', with: 'x > best', hint: 'It keeps the smaller number each time. Turn < into >.' },
  slow: { code: RIGHT.replace('i < n; i++', 'i < n; '), find: 'i < n; )', with: 'i < n; i++)', hint: 'i never grows, so the loop never ends.' },
  crash: {
    code: RIGHT.replace('    int best;\n    cin >> best;\n\n    for (int i = 1; i < n; i++) {\n        int x;\n        cin >> x;\n        if (x > best) best = x;', '    int a[3];\n    for (int i = 0; i < n; i++) cin >> a[i];\n\n    int best = a[0];\n    for (int i = 1; i < n; i++) {\n        if (a[i] > best) best = a[i];'),
    find: 'a[3]', with: 'a[100]', hint: 'There is room for 3 numbers, and the second sample has 4.',
  },
  typo: { code: RIGHT.replace('best = x;', 'best = x'), find: 'best = x\n', with: 'best = x;\n', hint: 'A semicolon is missing.' },
  right: { code: RIGHT },
};
const SAMPLES = ['3\n4 9 2', '4\n-5 -2 -8 -3', '1\n7'];
const NAMES = { AC: 'Accepted', WA: 'Wrong answer', TLE: 'Time limit exceeded', RE: 'Runtime error', CE: 'Compile error' };
const TONES = { AC: 'ok', TLE: 'late' };
const LIMIT = 500;

const solve = (input) => String(Math.max(...input.split('\n')[1].split(' ').map(Number)));
/** 24 tests nobody sees, the same ones each time. */
const hidden = () => {
  let seed = 7;
  const next = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  return Array.from({ length: 24 }, (_, i) => {
    const n = [5, 3, 1][i] ?? 1 + next(8);
    return `${n}\n${Array.from({ length: n }, () => next(41) - 10).join(' ')}`;
  });
};

// ---- The worker ----

let worker;
let calls = 0;
function begin() {
  worker = new Worker('js/judge.js', { type: 'module' });
  worker.up = new Promise((done, fail) => {
    worker.addEventListener('message', done, { once: true });
    worker.addEventListener('error', fail, { once: true });
  });
}
async function judge(code, input) {
  if (!worker) begin();
  const mine = worker;
  try { await mine.up; } catch { worker = null; throw new Error('The interpreter did not load.'); }
  calls += 1;
  const id = calls;
  return new Promise((done) => {
    const finish = (result) => { clearTimeout(timer); mine.removeEventListener('message', hear); done(result); };
    const hear = ({ data }) => { if (data.id === id) finish(data); };
    // The interpreter keeps the limit itself. This is for the case that it hangs while it reads the code.
    const timer = setTimeout(() => { mine.terminate(); if (worker === mine) worker = null; finish({ verdict: 'TLE', output: '', ms: LIMIT, reason: 'It was stopped.' }); }, 3000);
    mine.addEventListener('message', hear);
    mine.postMessage({ id, code, input, expected: solve(input), limit: LIMIT });
  });
}

// ---- The editor ----

async function editor(host, value, { onRun, onSubmit, onChange }) {
  const cm = await import('../vendor/editor.js');
  const { EditorState, EditorView, StateEffect, StateField, Decoration, tags: t } = cm;
  const mark = StateEffect.define();
  const marked = StateField.define({
    create: () => Decoration.none,
    update: (deco, tr) => {
      let next = tr.docChanged ? Decoration.none : deco;
      for (const e of tr.effects) if (e.is(mark)) next = e.value ? Decoration.set([Decoration.line({ class: 'wrong' }).range(tr.state.doc.line(Math.min(e.value, tr.state.doc.lines)).from)]) : Decoration.none;
      return next;
    },
    provide: (f) => EditorView.decorations.from(f),
  });
  const grey = (color, more) => ({ color, ...more });
  const view = new EditorView({
    // In a shadow tree CodeMirror uses style sheets that the content policy of the page allows.
    parent: host.attachShadow({ mode: 'open' }),
    root: host.shadowRoot,
    state: EditorState.create({
      doc: value,
      extensions: [
        cm.lineNumbers(), cm.history(), cm.drawSelection(), cm.highlightActiveLine(), cm.bracketMatching(), cm.closeBrackets(), cm.indentUnit.of('    '), cm.cpp(), marked,
        cm.syntaxHighlighting(cm.HighlightStyle.define([
          { tag: [t.keyword, t.controlKeyword, t.typeName, t.standard(t.typeName)], ...grey('#ffffff', { fontWeight: '650' }) },
          { tag: [t.string, t.character, t.processingInstruction, t.meta], ...grey('#9a9a9a') },
          { tag: t.comment, ...grey('#8a8a8a', { fontStyle: 'italic' }) },
          { tag: t.number, ...grey('#ffffff', { textDecoration: 'underline', textDecorationColor: '#666' }) },
        ])),
        cm.keymap.of([
          { key: "Mod-'", preventDefault: true, run: () => { onRun(); return true; } },
          { key: 'Mod-Enter', preventDefault: true, run: () => { onSubmit(); return true; } },
          // Tab leaves the editor, as everywhere on the page. ⌘] and ⌘[ indent.
          ...cm.closeBracketsKeymap, ...cm.defaultKeymap, ...cm.historyKeymap,
        ]),
        EditorView.contentAttributes.of({ 'aria-label': 'C++ code of the quick demo', spellcheck: 'false', autocapitalize: 'off' }),
        EditorView.updateListener.of((u) => { if (u.docChanged) onChange(u.transactions.some((tr) => tr.isUserEvent('input') || tr.isUserEvent('delete'))); }),
        EditorView.theme({
          '&': { height: '100%', color: '#c8c8c8', background: '#000', fontSize: 'var(--code, 14px)' },
          '&.cm-focused': { outline: 'none', boxShadow: 'inset 0 0 0 1px #fff', borderRadius: 'var(--ring-r)' },
          '.cm-scroller': { fontFamily: "'Geist Mono', ui-monospace, Menlo, monospace", lineHeight: '1.62', overflow: 'auto', padding: '10px 0' },
          '.cm-content': { paddingRight: '8px' },
          '.cm-gutters': { background: '#000', color: '#7a7a7a', border: '0' },
          '.cm-lineNumbers .cm-gutterElement': { padding: 'var(--gutter, 0 14px 0 18px)' },
          '.cm-activeLine': { background: '#ffffff12', borderRadius: 'var(--r-1, 3px)' },
          '.cm-cursor': { borderLeft: '2px solid #fff' },
          '.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': { background: '#ffffff38', borderRadius: 'var(--r-1, 3px)' },
          '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': { background: 'none', outline: '1px solid #8a8a8a', borderRadius: 'var(--r-1, 3px)' },
          '.wrong': { background: '#ff5c5c33', boxShadow: 'inset 3px 0 #ff5c5c', borderRadius: 'var(--r-1, 3px)' },
        }, { dark: true }),
      ],
    }),
  });
  return {
    view,
    get value() { return view.state.doc.toString(); },
    set value(text) { view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, scrollIntoView: true, selection: { anchor: 0 } }); },
    line(n) { view.dispatch({ effects: mark.of(n || null) }); if (n) { const { from } = view.state.doc.line(Math.min(n, view.state.doc.lines)); view.dispatch({ effects: EditorView.scrollIntoView(from, { y: 'nearest' }) }); } },
  };
}

export function startRun() {
  const section = $('#try');
  const say = $('#run-say');
  const heard = $('#run-heard');
  const list = $('#tests');
  const cells = $('#cells');
  const example = $('#case');
  const show = $('#show-me');
  const go = $('#run');
  const kinds = $$('[data-kind]');
  let kind = 'wrong';
  let edit;
  let turn = 0; // another run, other code or a change ends what was running
  let running = false;
  let asked; // what the visitor pressed before the editor was there

  /** Shows how it goes. `aloud`: a screen reader hears it too, which would be too much for each test. */
  const tell = (title, text = '', tone = '', aloud = true) => {
    const b = Object.assign(document.createElement('b'), { textContent: title, className: tone });
    say.replaceChildren(b, text);
    if (aloud) heard.textContent = `${title}. ${text}`;
  };
  /** While it runs, the button stops it, like the shortcut in the extension. */
  const busy = (on) => {
    if (running === on) return;
    running = on;
    $('use', go).setAttribute('href', on ? 'img/icons.svg#square' : 'img/icons.svg#play');
    $('span', go).textContent = on ? 'Stop' : 'Run';
  };
  const make = (tag, textContent, className = '') => Object.assign(document.createElement(tag), { textContent, className });
  /** The three samples, and below them the first that fails, or else the first. */
  const draw = (results) => {
    list.replaceChildren(...SAMPLES.map((_, i) => {
      const result = results[i];
      const li = document.createElement('li');
      li.append(make('i', '', `cell ${result?.verdict || (result ? 'busy' : '')}`), `Sample ${i + 1}`, make('span', result?.verdict ? `${result.verdict}  ${result.ms} ms` : ''));
      return li;
    }));
    const failed = results.findIndex((r) => r?.verdict && r.verdict !== 'AC' && r.verdict !== 'CE');
    const i = Math.max(0, failed);
    const mine = results[i]?.verdict && results[i].verdict !== 'CE' ? results[i].output || 'nothing' : '–';
    example.replaceChildren(...[[`Sample ${i + 1}`, SAMPLES[i].replace('\n', ' / ')], ['Expected', solve(SAMPLES[i])], ['Yours', mine]].flatMap(([name, value]) => [make('dt', name), make('dd', value)]));
    if (mine !== '–') example.lastChild.className = results[i].verdict === 'AC' ? 'ok' : TONES[results[i].verdict] || 'bad';
  };
  const blank = () => cells.replaceChildren(...Array.from({ length: 24 }, () => make('i', '', 'cell')));
  const pending = (text) => { turn += 1; busy(false); draw([]); blank(); show.toggleAttribute('data-away', true); if (text) tell(...text); edit?.line(0); };

  async function run({ quiet } = {}) {
    if (!edit) { asked = () => run({ quiet }); tell('Loading', 'It runs as soon as the editor is there.'); return false; }
    pending(['Running', 'Three samples, one after the other.']);
    busy(true);
    const mine = turn;
    const results = [];
    const code = edit.value;
    for (let i = 0; i < SAMPLES.length; i += 1) {
      results[i] = {};
      draw(results);
      let result;
      try { [result] = await Promise.all([judge(code, SAMPLES[i]), wait(motion.on ? 260 : 0)]); } catch (error) { if (mine === turn) { pending(); tell('It cannot run here', error.message, 'bad'); } return false; }
      if (mine !== turn) return false;
      results[i] = result;
      draw(results);
      if (result.verdict === 'CE') break; // nothing to run
    }
    const failed = results.find((r) => r.verdict !== 'AC');
    if (!failed) {
      if (!quiet) { busy(false); tell('All samples pass', 'Now press Submit for 24 more tests.', 'ok'); }
      return true;
    }
    busy(false);
    tell(NAMES[failed.verdict], `${failed.line ? `Line ${failed.line}: ` : ''}${failed.reason}`, TONES[failed.verdict] || 'bad');
    edit.line(failed.line);
    show.toggleAttribute('data-away', !(KINDS[kind].find && edit.value.includes(KINDS[kind].find)));
    return false;
  }

  async function submit() {
    if (!edit) { asked = submit; tell('Loading', 'It is submitted as soon as the editor is there.'); return; }
    if (!await run({ quiet: true })) return;
    const mine = turn;
    tell('In queue', 'This page is the judge. Nothing is sent.');
    const code = edit.value;
    for (const [i, input] of hidden().entries()) {
      cells.children[i].className = 'cell busy';
      let result;
      try { [result] = await Promise.all([judge(code, input), wait(motion.on ? 70 : 0)]); } catch (error) { if (mine === turn) { pending(); tell('It cannot run here', error.message, 'bad'); } return; }
      if (mine !== turn) return;
      cells.children[i].className = `cell ${result.verdict}`;
      if (result.verdict !== 'AC') { busy(false); tell(`${NAMES[result.verdict]} on test ${i + 1}`, result.reason, TONES[result.verdict] || 'bad'); return; }
      tell(`Running on test ${i + 1}`, 'This page is the judge. Nothing is sent.', '', false);
    }
    busy(false);
    tell('Accepted', '24 tests, all in your browser. That is how it feels in the extension.', 'ok');
  }

  /** Types the fix where the bug is, then runs. */
  async function fix() {
    const { find, with: put, hint } = KINDS[kind];
    const { view } = edit;
    const start = edit.value.indexOf(find);
    if (start === -1) return;
    if (document.activeElement === show) go.focus({ preventScroll: true }); // the button is about to go
    pending(['Fixing it', hint]);
    press(kinds, null);
    const mine = turn;
    let same = 0;
    while (find[same] === put[same]) same += 1;
    let end = 0;
    while (end < find.length - same && end < put.length - same && find.at(-1 - end) === put.at(-1 - end)) end += 1;
    const from = start + same;
    view.dispatch({ changes: { from, to: start + find.length - end }, selection: { anchor: from }, scrollIntoView: true });
    for (const [i, c] of [...put.slice(same, put.length - end)].entries()) {
      await wait(motion.on ? 160 : 0);
      if (turn !== mine) return; // the visitor went on
      view.dispatch({ changes: { from: from + i, insert: c }, selection: { anchor: from + i + 1 } });
    }
    await wait(motion.on ? 1500 : 0);
    if (turn === mine) run();
  }

  const change = (byVisitor) => { if (byVisitor) { press(kinds, null); pending(['Changed', 'Run it to see what it does now.']); } };
  const load = (name, button) => {
    kind = name;
    press(kinds, button);
    edit.value = KINDS[name].code;
    run();
  };

  const toggle = () => { if (running) pending(['Stopped', 'Run it again whenever you like.']); else run(); };

  draw([]);
  blank();
  go.addEventListener('click', toggle);
  $('#submit').addEventListener('click', submit);
  show.addEventListener('click', fix);
  for (const b of kinds) b.addEventListener('click', () => { if (edit) load(b.dataset.kind, b); });
  if (!isMac) for (const k of $$('[data-mod]')) k.textContent = k.textContent.replace('⌘⇧E', 'Alt+Shift+E').replace('⌘', 'Ctrl ');

  // The editor and the interpreter are fetched when the visitor comes near.
  new IntersectionObserver(async ([entry], observer) => {
    if (!entry.isIntersecting) return;
    observer.disconnect();
    begin();
    worker.up.catch(() => {});
    try { edit = await editor($('#code'), CODE, { onRun: toggle, onSubmit: submit, onChange: change }); } catch { tell('The editor did not load', 'Reload the page to try again.', 'bad'); return; }
    asked?.();
  }, { rootMargin: '700px 0px' }).observe(section);
}
