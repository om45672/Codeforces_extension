import { CM } from '../vendor/codemirror.js';
import { ON_MAC } from '../state/platform.js';
import { ICONS } from '../ui/icons.js';
import { getCompletionContext, getLocalSuggestions, mergeSuggestions } from './autocomplete.js';
import { toSnippetTemplate } from './snippets.js';
import { EDITOR_THEME, HIGHLIGHT, languageSupport, renderCode } from './editorTheme.js';
import { createFindPanel, openReplace } from './findPanel.js';
import { indentation } from './indent.js';
import { ownInput } from './ownInput.js';

const { EditorState, EditorSelection, EditorView, Decoration } = CM;

const SURROUNDING_LINES = 4;
const MAX_OCCURRENCES = 500;
const KIND_LETTER = { fn: 'f', ty: 'T', snip: 'S', macro: 'M', kw: 'K', var: 'x', word: 'w' };
const SEVERITY_LABEL = { error: 'Error', warning: 'Warning', info: 'Info', hint: 'Unused' };

/** Colours (), [] and {} by nesting depth, in the theme's three bracket colours. */
const bracketColors = CM.ViewPlugin.fromClass(class {
  constructor(view) {
    this.build(view);
  }

  update(u) {
    if (u.docChanged || u.viewportChanged || CM.syntaxTree(u.state) !== this.tree) this.build(u.view);
  }

  build(view) {
    this.tree = CM.syntaxTree(view.state);
    const { from: top, to: bottom } = view.viewport;
    const marks = new CM.RangeSetBuilder();
    let depth = 0;
    this.tree.iterate({
      to: bottom,
      enter(node) {
        if (node.to - node.from !== 1 || !'()[]{}'.includes(node.name)) return;
        const opens = '([{'.includes(node.name);
        if (!opens) depth = Math.max(0, depth - 1);
        if (node.from >= top) marks.add(node.from, node.to, Decoration.mark({ class: `br-${depth % 3}` }));
        if (opens) depth += 1;
      },
    });
    this.decorations = marks.finish();
  }
}, { decorations: (plugin) => plugin.decorations });

/** Turns the numbers of lines with errors red. */
class ErrorLine extends CM.GutterMarker {
  elementClass = 'cm-errorLine';
}
const setErrorLines = CM.StateEffect.define();
const errorLines = CM.StateField.define({
  create: () => new CM.RangeSetBuilder().finish(),
  update: (marks, tr) => tr.effects.find((e) => e.is(setErrorLines))?.value ?? marks.map(tr.changes),
  provide: (field) => CM.gutterLineClass.from(field),
});
const errorLine = new ErrorLine();

// ---- Commands CodeMirror does not have, or does differently ----

/** Selects whole lines; pressing it again takes one more. */
function selectLines(view) {
  const { doc, selection } = view.state;
  const ranges = selection.ranges.map((r) => EditorSelection.range(doc.lineAt(r.from).from, Math.min(doc.length, doc.lineAt(r.to).to + 1)));
  view.dispatch({ selection: EditorSelection.create(ranges, selection.mainIndex), userEvent: 'select' });
  return true;
}

/** Puts a cursor at every use of the selected text; identifiers only match as whole words. */
function selectAllOccurrences(view) {
  const { state } = view;
  const { main } = state.selection;
  const { from, to } = main.empty ? state.wordAt(main.head) || main : main;
  const text = state.sliceDoc(from, to);
  if (!text || text.includes('\n')) return false;
  const isWord = /^\w+$/.test(text);
  const touchesWord = (a, b) => /\w/.test(state.sliceDoc(Math.max(0, a - 1), a)) || /\w/.test(state.sliceDoc(b, b + 1));
  const ranges = [];
  let mainIndex = 0;
  const cursor = new CM.SearchCursor(state.doc, text);
  while (!cursor.next().done && ranges.length < MAX_OCCURRENCES) {
    const hit = cursor.value;
    if (isWord && touchesWord(hit.from, hit.to)) continue;
    if (hit.from === from) mainIndex = ranges.length;
    ranges.push(EditorSelection.range(hit.from, hit.to));
  }
  if (!ranges.length) return false;
  view.dispatch({ selection: EditorSelection.create(ranges, mainIndex), userEvent: 'select' });
  return true;
}

const insertLine = (above) => (view) => {
  const { state } = view;
  if (state.readOnly) return false;
  const change = state.changeByRange((range) => {
    const line = state.doc.lineAt(above ? range.from : range.to);
    const indent = /^\s*/.exec(line.text)[0];
    const at = above ? line.from : line.to;
    return {
      changes: { from: at, insert: above ? `${indent}\n` : `\n${indent}` },
      range: EditorSelection.cursor(at + indent.length + (above ? 0 : 1)),
    };
  });
  view.dispatch(state.update(change, { scrollIntoView: true, userEvent: 'input' }));
  return true;
};

function toggleBlockComment(view) {
  const command = view.state.selection.main.empty ? CM.toggleBlockCommentByLine : CM.toggleBlockComment;
  return command(view) || CM.toggleComment(view);
}

/** Without the selecting that CodeMirror has on Shift+Alt with ← and →, because outside of macOS these lead to the next problem. */
const DEFAULT_KEYS = ON_MAC ? CM.defaultKeymap : CM.defaultKeymap.map((b) => (/^Alt-Arrow(Left|Right)$/.test(b.key) ? { ...b, shift: undefined } : b));

/** ⌥⇧A types "Å" on a Mac, so this one has to be matched by its physical key. */
const blockCommentKey = EditorView.domEventHandlers({
  keydown: (e, view) => e.code === 'KeyA' && e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey && toggleBlockComment(view),
});

/** Indents the selected lines, or moves the caret to the next tab stop. */
function insertTab(view) {
  const { state } = view;
  if (state.readOnly) return false;
  if (state.selection.ranges.some((r) => !r.empty)) return CM.indentMore(view);
  const size = state.tabSize;
  view.dispatch(state.update(state.changeByRange((r) => {
    const column = r.head - state.doc.lineAt(r.head).from;
    const insert = ' '.repeat(size - (column % size));
    return { changes: { from: r.head, insert }, range: EditorSelection.cursor(r.head + insert.length) };
  }), { scrollIntoView: true, userEvent: 'input' }));
  return true;
}

/** First useful line of a compiler message, without the noisiest template names. */
function compactMessage(raw) {
  const lines = String(raw || '').replace(/\r/g, '').split('\n');
  const line = lines.find((l) => l.trim() && !/^\s*(?:\/|note:|in file included|\d+\s*\|)/i.test(l)) || lines[0] || '';
  const text = line.trim().replace(/std::(?:__cxx11::)?basic_string<char[^>]*>/g, 'string').replace(/std::__[a-z0-9_]+::/g, 'std::');
  return text.length > 140 ? `${text.slice(0, 137)}…` : text;
}

/**
 * The code editor: CodeMirror 6 set up to behave like VS Code, behind the small API the panel uses.
 * The same class also serves as a plain code field (templates, headers, submitted source).
 */
export class CodeEditor {
  constructor({ parent, initialCode = '', ...options }) {
    this.options = { language: 'cpp', tabSize: 4, wordWrap: false, autoSuggest: true, minimap: false, readOnly: false, placeholder: '', ...options };
    this.snippets = [];
    this.silent = false;
    this.slots = Object.fromEntries(['language', 'tabSize', 'wordWrap', 'minimap'].map((name) => [name, new CM.Compartment()]));
    this.view = new EditorView({ parent, root: parent.getRootNode(), state: this.createState(String(initialCode ?? '')) });
  }

  // ---- Setup ----

  slotContent(name) {
    const value = this.options[name];
    if (name === 'language') return [languageSupport(value), indentation(value)];
    if (name === 'tabSize') return [EditorState.tabSize.of(value), CM.indentUnit.of(' '.repeat(value))];
    if (name === 'wordWrap') return value ? EditorView.lineWrapping : [];
    return value ? CM.showMinimap.of({ create: () => ({ dom: document.createElement('div') }), displayText: 'blocks', showOverlay: 'always' }) : [];
  }

  configure(name, value) {
    if (this.options[name] === value) return;
    this.options[name] = value;
    this.view.dispatch({ effects: this.slots[name].reconfigure(this.slotContent(name)) });
  }

  createState(doc, caret = 0) {
    const { readOnly, placeholder } = this.options;
    return EditorState.create({
      doc,
      selection: { anchor: caret },
      extensions: [
        ownInput(),
        CM.Prec.highest([CM.keymap.of(this.shortcuts()), blockCommentKey]),
        Object.entries(this.slots).map(([name, slot]) => slot.of(this.slotContent(name))),
        CM.lineNumbers(),
        CM.foldGutter({ markerDOM: foldMarker }),
        CM.codeFolding({ placeholderText: '⋯' }),
        CM.history(),
        CM.drawSelection(),
        CM.dropCursor(),
        CM.rectangularSelection(),
        CM.crosshairCursor(),
        EditorState.allowMultipleSelections.of(true),
        EditorView.clickAddsSelectionRange.of((e) => e.altKey || (ON_MAC ? e.metaKey : e.ctrlKey)),
        CM.indentOnInput(),
        CM.closeBrackets(),
        CM.bracketMatching(),
        CM.syntaxHighlighting(HIGHLIGHT),
        CM.Prec.highest(bracketColors), // above the highlighter, so its spans are innermost and win
        CM.indentationMarkers({
          colors: { light: 'var(--border)', dark: 'var(--border)', activeLight: 'var(--faint)', activeDark: 'var(--faint)' },
        }),
        CM.highlightActiveLine(),
        CM.highlightActiveLineGutter(),
        CM.highlightSelectionMatches({ highlightWordAroundCursor: true, wholeWords: true }),
        CM.search({ createPanel: createFindPanel }),
        CM.linter(null, { tooltipFilter: () => null }), // the tooltip below replaces the built-in one
        errorLines,
        this.problemTip(),
        CM.autocompletion({
          override: [(context) => this.complete(context)],
          activateOnTypingDelay: 0,
          interactionDelay: 0,
          icons: false,
          addToOptions: [{ render: kindBadge, position: 20 }],
        }),
        CM.keymap.of([
          { key: 'Tab', run: insertTab, shift: CM.indentLess },
          ...CM.closeBracketsKeymap, ...DEFAULT_KEYS, ...CM.searchKeymap, ...CM.historyKeymap, ...CM.foldKeymap,
        ]),
        EditorState.transactionExtender.of((tr) => this.keepLinesAroundCaret(tr)),
        EditorView.contentAttributes.of({ 'aria-label': 'Code', spellcheck: 'false', autocorrect: 'off', autocapitalize: 'off' }),
        EditorState.readOnly.of(readOnly),
        placeholder ? CM.placeholder(placeholder) : [],
        EDITOR_THEME,
        EditorView.updateListener.of((u) => this.onUpdate(u)),
      ],
    });
  }

  /** Whenever the caret is scrolled into view, a few lines above and below it come along. */
  keepLinesAroundCaret(tr) {
    if (!tr.scrollIntoView || !this.view) return null;
    const yMargin = Math.min(SURROUNDING_LINES * this.view.defaultLineHeight, this.view.scrollDOM.clientHeight / 4);
    return { effects: EditorView.scrollIntoView(tr.newSelection.main.head, { yMargin }) };
  }

  shortcuts() {
    const call = (name, ...args) => () => {
      if (!this.options[name]) return false;
      this.options[name](...args);
      return true;
    };
    const bindings = [
      { key: "Mod-'", run: call('onRun') },
      { key: 'Mod-Enter', run: call('onSubmit') },
      { key: 'Mod-s', run: call('onSave') },
      { key: 'Mod-=', run: call('onZoom', 1) },
      { key: 'Mod-+', run: call('onZoom', 1) },
      { key: 'Mod--', run: call('onZoom', -1) },
      { key: 'Shift-Mod-Enter', run: insertLine(true) },
      { key: 'Alt-Mod-Enter', run: insertLine(false) },
      { key: 'Shift-Mod-k', run: CM.deleteLine },
      { key: 'Shift-Mod-l', run: selectAllOccurrences },
      { key: 'Mod-l', run: selectLines },
      { key: 'Mod-d', run: CM.selectNextOccurrence, preventDefault: true },
      { key: 'Mod-]', run: CM.indentMore },
      { key: 'Mod-[', run: CM.indentLess },
      { key: 'Shift-Mod-\\', run: CM.cursorMatchingBracket },
      { key: 'Mod-/', run: CM.toggleComment },
      { key: 'Mod-f', run: CM.openSearchPanel },
      { key: 'Alt-Mod-f', run: openReplace },
      { key: 'Mod-z', run: CM.undo, preventDefault: true },
      { key: 'Shift-Mod-z', run: CM.redo, preventDefault: true },
      { key: 'Mod-y', run: CM.redo, preventDefault: true },
    ];
    return [
      ...bindings,
      // ⌃ works wherever ⌘ does. Elsewhere Mod is Ctrl already, and replacing is Ctrl+H, as in VS Code.
      ...(ON_MAC ? bindings.map((b) => ({ ...b, key: b.key.replace('Mod-', 'Ctrl-') })) : [{ key: 'Ctrl-h', run: openReplace }]),
      { key: 'Ctrl-g', run: call('onGoToLine') },
      { key: 'Ctrl-Space', run: (view) => this.askForSuggestions(view) },
      { key: 'Alt-Escape', run: (view) => this.askForSuggestions(view) },
      { key: 'F8', run: CM.nextDiagnostic },
      { key: 'Tab', run: (view) => CM.acceptCompletion(view) || this.acceptPending(view) },
      ...CM.completionKeymap.map((b) => (b.run === CM.startCompletion ? { ...b, run: (view) => this.askForSuggestions(view) } : b)),
    ];
  }

  onUpdate(u) {
    if (u.docChanged && !this.silent) {
      if (!this.options.checksWhileTyping?.()) this.forgetChangedLines(u);
      this.options.onChange?.(this.getValue());
    }
    if (u.docChanged || u.selectionSet || u.transactions.some((tr) => tr.effects.length)) this.options.onStatus?.(this.status());
  }

  // ---- Completions ----

  /** The user wants the list, even where nothing is typed yet. */
  askForSuggestions(view) {
    this.askedAt = getCompletionContext(view.state.doc.toString(), view.state.selection.main.head).start;
    return CM.startCompletion(view);
  }

  complete(context) {
    const { language, autoSuggest } = this.options;
    const code = context.state.doc.toString();
    const ctx = getCompletionContext(code, context.pos);
    // `explicit` alone is not enough: it is also set when clangd's answers reopen the list, and CodeMirror
    // keeps it while typing goes on. After a `;` that would offer every snippet, and Enter would insert one.
    const asked = context.explicit && ctx.start === this.askedAt;
    if (!asked && !autoSuggest) return null;
    if (!asked && !ctx.isMember && ctx.prefix.length < 2) return null;
    const { items: local } = getLocalSuggestions(code, context.pos, language, this.snippets);
    const word = `${ctx.start}:${code.slice(code.lastIndexOf('\n', ctx.start - 1) + 1, ctx.start)}`;
    const remote = this.remote?.word === word ? this.remote : null;
    if (remote?.prefix !== ctx.prefix) this.requestRemote(context, ctx, word, code);
    const items = remote ? mergeSuggestions(remote.items, local, ctx.prefix) : local;
    return items.length ? { from: ctx.start, filter: false, options: items.map((item) => this.toOption(item)) } : null;
  }

  /** Tab pressed before the list caught up with the last keystroke: take what it would show first. */
  acceptPending(view) {
    if (CM.completionStatus(view.state) !== 'pending') return false;
    const pos = view.state.selection.main.head;
    const result = this.complete({ state: view.state, pos, explicit: false });
    if (!result) return false;
    result.options[0].apply(view, result.options[0], result.from, pos);
    return true;
  }

  /** Asks clangd in the background, then reopens the list with its answers merged in. */
  requestRemote(context, ctx, word, code) {
    const { language, onCompleteRequest } = this.options;
    clearTimeout(this.remoteTimer);
    if (!onCompleteRequest || (language !== 'cpp' && language !== 'c')) return;
    const line = context.state.doc.lineAt(context.pos);
    this.remoteTimer = setTimeout(async () => {
      const res = await onCompleteRequest({ code, line: line.number - 1, character: context.pos - line.from, language });
      if (!res?.ok || !res.items?.length || !this.view.hasFocus) return;
      const { main } = this.view.state.selection;
      const now = getCompletionContext(this.getValue(), main.head);
      if (!main.empty || now.start !== ctx.start) return;
      this.remote = { word, prefix: now.prefix, items: res.items };
      CM.startCompletion(this.view);
    }, ctx.isMember ? 50 : 120);
  }

  toOption(item) {
    const option = { label: item.label, detail: item.detail || undefined, kind: item.kind || 'sym' };
    if (item.source === 'vscode') {
      option.apply = CM.snippet(toSnippetTemplate(item.snippetBody));
      option.info = () => {
        const pre = document.createElement('pre');
        pre.className = 'cm-snippetPreview';
        pre.append(renderCode(item.snippetBody.replace(/\$\{\d+:([^{}]*)\}|\$\{?\d+\}?/g, '$1'), this.options.language));
        return pre;
      };
      return option;
    }
    const text = item.insertText ?? item.label;
    option.apply = (view, completion, from, to) => view.dispatch({
      changes: { from, to, insert: text },
      selection: { anchor: from + text.length - (item.cursorBack || 0) },
      annotations: CM.pickedCompletion.of(completion),
      scrollIntoView: true,
      userEvent: 'input.complete',
    });
    return option;
  }

  // ---- Problems ----

  /** As in VS Code, the tooltip stays while the pointer is on the problem or on the tooltip, and closes on typing. */
  problemTip() {
    return CM.hoverTooltip((view, pos) => {
      const found = [];
      CM.forEachDiagnostic(view.state, (d, from, to) => { if (pos >= from && pos <= to) found.push({ d, from, to }); });
      if (!found.length) return null;
      return {
        pos: Math.min(...found.map((f) => f.from)),
        end: Math.max(...found.map((f) => f.to)),
        above: true,
        create: () => {
          const dom = document.createElement('div');
          dom.className = 'cm-problems';
          for (const { d } of found) {
            const row = document.createElement('div');
            row.className = d.severity;
            const label = document.createElement('b');
            label.textContent = SEVERITY_LABEL[d.severity];
            row.append(label, d.message);
            dom.append(row);
          }
          return { dom };
        },
      };
    }, { hoverTime: 300, hideOnChange: true });
  }

  setDiagnostics(items) {
    const { state } = this.view;
    const { doc } = state;
    const diagnostics = (Array.isArray(items) ? items : []).map((d) => {
      const unused = d.severity === 'unused';
      const line = doc.line(Math.max(1, Math.min(doc.lines, Number(d.line) || 1)));
      let from = Math.min(line.to, line.from + Math.max(0, (Number(d.col) || 1) - 1));
      let to = line.to;
      if (d.endCol) {
        const last = doc.line(Math.max(line.number, Math.min(doc.lines, Number(d.endLine) || line.number)));
        to = Math.min(last.to, last.from + Number(d.endCol) - 1);
      } else if (d.severity === 'error') {
        to = from + (/^[A-Za-z_]\w*|^\S+/.exec(line.text.slice(from - line.from))?.[0].length || 0);
      }
      if (to <= from) [from, to] = from < line.to ? [from, from + 1] : [Math.max(line.from, from - 1), from];
      const code = d.code && !unused ? ` [${d.code}]` : '';
      return {
        from,
        to,
        severity: unused ? 'hint' : ['error', 'warning'].includes(d.severity) ? d.severity : 'info',
        markClass: unused ? 'cm-unused' : undefined,
        message: `${compactMessage(d.message)}${code}`,
      };
    }).sort((a, b) => a.from - b.from);
    this.showDiagnostics(diagnostics);
  }

  /** Takes a list as CodeMirror has it, with positions in the text as it is now. */
  showDiagnostics(diagnostics) {
    const { state } = this.view;
    const { doc } = state;
    const marks = new CM.RangeSetBuilder();
    const lines = new Set(diagnostics.filter((d) => d.severity === 'error').map((d) => doc.lineAt(d.from).from));
    for (const at of lines) marks.add(at, at, errorLine);
    this.view.dispatch(CM.setDiagnostics(state, diagnostics), { effects: setErrorLines.of(marks.finish()) });
  }

  clearDiagnostics() {
    this.setDiagnostics([]);
  }

  /** Nobody checks the code again before the next run, so a problem goes when its line is changed. */
  forgetChangedLines({ state, changes }) {
    const changed = [];
    changes.iterChangedRanges((_from, _to, from, to) => changed.push([state.doc.lineAt(from).from, state.doc.lineAt(to).to]));
    const kept = [];
    let all = 0;
    CM.forEachDiagnostic(state, (d, from, to) => {
      all += 1;
      if (!changed.some(([start, end]) => from <= end && to >= start)) kept.push({ ...d, from, to });
    });
    if (kept.length < all) this.showDiagnostics(kept);
  }

  /** What the status bar shows: caret, cursors, selection, problem counts and the problem on this line. */
  status() {
    const { state } = this.view;
    const { main, ranges } = state.selection;
    const line = state.doc.lineAt(main.head);
    const count = { error: 0, warning: 0, info: 0, hint: 0 };
    let problem = null;
    CM.forEachDiagnostic(state, (d, from, to) => {
      count[d.severity] += 1;
      if (d.severity !== 'hint' && from <= line.to && to >= line.from && (!problem || d.severity === 'error')) problem = d;
    });
    return {
      line: line.number,
      column: main.head - line.from + 1,
      lines: state.doc.lines,
      cursors: ranges.length,
      selected: ranges.reduce((sum, r) => sum + r.to - r.from, 0),
      errors: count.error,
      warnings: count.warning,
      problem: problem && { severity: problem.severity, message: problem.message },
    };
  }

  // ---- Public API ----

  getValue() {
    return this.view.state.doc.toString();
  }

  /** Replaces the whole text. `recordHistory` keeps it undoable; without it the history starts afresh. */
  setValue(code, { cursorOffset = null, recordHistory = false } = {}) {
    const next = String(code ?? '').replace(/\r\n?/g, '\n');
    const caret = Math.max(0, Math.min(next.length, cursorOffset ?? 0));
    this.silent = true;
    if (recordHistory) {
      this.view.dispatch({ changes: { from: 0, to: this.view.state.doc.length, insert: next }, selection: { anchor: caret }, userEvent: 'reset' });
      this.clearDiagnostics();
    } else {
      this.view.setState(this.createState(next, caret));
    }
    this.view.dispatch({ effects: EditorView.scrollIntoView(caret, { y: cursorOffset ? 'center' : 'start' }) });
    this.silent = false;
  }

  insertAtCursor(text) {
    this.view.dispatch(this.view.state.replaceSelection(String(text ?? '')), { scrollIntoView: true, userEvent: 'input' });
    this.focus();
  }

  insertSnippet(body) {
    const { from, to } = this.view.state.selection.main;
    CM.snippet(toSnippetTemplate(body))(this.view, null, from, to);
    this.focus();
  }

  setLanguage(language) {
    this.configure('language', language);
  }

  setTabSize(size) {
    this.configure('tabSize', Number(size) === 2 ? 2 : 4);
  }

  setWordWrap(on) {
    this.configure('wordWrap', Boolean(on));
  }

  setMinimap(on) {
    this.configure('minimap', Boolean(on));
    this.view.dispatch({}); // the minimap first draws itself on the update after the one that adds it
  }

  setAutoSuggest(on) {
    this.options.autoSuggest = on !== false;
  }

  setSnippets(items) {
    this.snippets = Array.isArray(items) ? items : [];
  }

  /** Moves the caret to a line and pulses it, so the eye can find it. */
  goToLine(number, column = 1) {
    const { doc } = this.view.state;
    const line = doc.line(Math.max(1, Math.min(doc.lines, Number(number) || 1)));
    const pos = Math.min(line.to, line.from + Math.max(0, column - 1));
    this.view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) });
    this.focus();
    this.view.dom.classList.remove('cm-flash');
    requestAnimationFrame(() => this.view.dom.classList.add('cm-flash'));
    clearTimeout(this.flashTimer);
    this.flashTimer = setTimeout(() => this.view.dom.classList.remove('cm-flash'), 950);
  }

  nextProblem() {
    CM.nextDiagnostic(this.view);
    this.focus();
  }

  run(command) {
    const commands = {
      find: CM.openSearchPanel, replace: openReplace, foldAll: CM.foldAll, unfoldAll: CM.unfoldAll, comment: CM.toggleComment,
      undo: CM.undo, redo: CM.redo, occurrences: selectAllOccurrences,
    };
    this.focus();
    commands[command](this.view);
  }

  focus() {
    this.view.focus();
  }

  /** Call after the font changes. */
  refresh() {
    this.view.requestMeasure();
  }

  destroy() {
    clearTimeout(this.remoteTimer);
    clearTimeout(this.flashTimer);
    this.view.destroy();
  }
}

function foldMarker(open) {
  const el = document.createElement('span');
  el.className = `cm-foldMarker${open ? '' : ' closed'}`;
  el.innerHTML = open ? ICONS.chevronDown : ICONS.chevronRight;
  return el;
}

function kindBadge(completion) {
  const el = document.createElement('span');
  el.className = `cm-kind cm-kind-${completion.kind}`;
  el.textContent = KIND_LETTER[completion.kind] || '•';
  return el;
}
