import { highlightCode, findMatchingBracket, buildSquiggleHtml, buildOccurrenceHtml } from './highlighter.js';
import { getCompletionContext, getLocalSuggestions, mergeSuggestions } from './autocomplete.js';
import { expandSnippetBody } from './snippets.js';

const CLOSE_PAIRS = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'" };
const CLOSING_CHARS = new Set([')', ']', '}', '"', "'"]);
const EDITOR_PAD_TOP = 12;
const EDITOR_PAD_LEFT = 14;
const SURROUNDING_LINES = 4;

export class CodeEditor {
  constructor({
    parent,
    initialCode = '',
    language = 'cpp',
    theme = 'dark',
    tabSize = 4,
    wordWrap = false,
    autoSuggest = true,
    onChange,
    onRun,
    onSubmit,
    onSave,
    onZoom,
    onCompleteRequest,
  }) {
    this.parent = parent;
    this.language = language;
    this.theme = theme;
    this.tabSize = Number(tabSize) === 2 ? 2 : 4;
    this.wordWrap = Boolean(wordWrap);
    this.autoSuggest = autoSuggest !== false;
    this.onChange = onChange;
    this.onRun = onRun;
    this.onSubmit = onSubmit;
    this.onSave = onSave;
    this.onZoom = onZoom;
    this.onCompleteRequest = onCompleteRequest;

    this.acOpen = false;
    this.acItems = [];
    this.acIndex = 0;
    this.acCtx = null;
    this.acTimer = null;
    this.acSeq = 0;
    this.customSnippets = [];
    this.multiEdit = null;

    this.diagnostics = []; // [{ line, col, severity, message }]
    this.diagByLine = new Map();
    this.history = [];
    this.historyIdx = -1;
    this.lastSnapshotAt = 0;
    this.suppressHistory = false;
    this.findOpen = false;
    this.findMatches = [];
    this.findIndex = 0;
    this.lastMatchPair = null;
    this.renderQueued = false;
    this.isFocused = false;
    this._blinkIdleTimer = null;
    this._mqlReduced = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
    this.reducedMotion = Boolean(this._mqlReduced?.matches);
    this._onReducedMotionChange = (ev) => {
      this.reducedMotion = Boolean(ev.matches);
      this.applyMotionPreference();
    };
    this._mqlReduced?.addEventListener?.('change', this._onReducedMotionChange);

    this.buildDom();
    this.applyMotionPreference();
    this.applyOptions();
    this.setValue(initialCode, { cursorOffset: 0, recordHistory: false });
    this.pushHistorySnapshot(true);
    this.bindEvents();
  }

  buildDom() {
    this.parent.innerHTML = `
      <div class="cfed-shell">
        <div class="cfed-findbar" hidden>
          <input class="cfed-find-input" id="cfed-find-q" type="text" placeholder="Find…" spellcheck="false" />
          <span class="cfed-find-count" id="cfed-find-count">0/0</span>
          <button class="cfed-find-btn" id="cfed-find-prev" title="Previous (Shift+Enter)">↑</button>
          <button class="cfed-find-btn" id="cfed-find-next" title="Next (Enter)">↓</button>
          <input class="cfed-find-input cfed-replace-input" id="cfed-find-r" type="text" placeholder="Replace…" spellcheck="false" />
          <button class="cfed-find-btn" id="cfed-replace-one" title="Replace current">Rep</button>
          <button class="cfed-find-btn" id="cfed-replace-all" title="Replace all">All</button>
          <button class="cfed-find-btn" id="cfed-find-close" title="Close (Esc)">×</button>
        </div>
        <div class="cfed-main">
          <div class="cfed-gutter" id="cfed-gutter" aria-hidden="true"></div>
          <div class="cfed-viewport" id="cfed-viewport">
            <div class="cfed-active-line" id="cfed-active-line"></div>
            <div class="cfed-diag-layer" id="cfed-diag-layer"></div>
            <pre class="cfed-highlight" id="cfed-highlight" aria-hidden="true"><code id="cfed-code"></code></pre>
            <pre class="cfed-occurrences" id="cfed-occurrences" aria-hidden="true"><code id="cfed-occ-code"></code></pre>
            <pre class="cfed-squiggles" id="cfed-squiggles" aria-hidden="true"><code id="cfed-sq-code"></code></pre>
            <textarea
              class="cfed-textarea"
              id="cfed-textarea"
              spellcheck="false"
              autocomplete="off"
              autocorrect="off"
              autocapitalize="off"
              aria-label="Code editor"
            ></textarea>
            <div class="cfed-caret" id="cfed-caret" aria-hidden="true"></div>
            <div class="cfed-multi-pill" id="cfed-multi-pill" hidden></div>
            <div class="cfed-ac-popup" id="cfed-ac-popup" hidden role="listbox"></div>
            <div class="cfed-gotobar" id="cfed-gotobar" hidden>
              <span class="cfed-goto-label">Go to line:</span>
              <input class="cfed-find-input" id="cfed-goto-input" type="number" min="1" placeholder="line #" style="width:76px;" />
              <button class="cfed-find-btn" id="cfed-goto-close" title="Close (Esc)">×</button>
            </div>
            <div class="cfed-diag-tooltip" id="cfed-diag-tooltip" hidden></div>
            <div class="cfed-mirror" id="cfed-mirror" aria-hidden="true"></div>
          </div>
        </div>
      </div>
    `;

    const q = (id) => this.parent.querySelector(id);
    this.el = {
      shell: q('.cfed-shell'),
      findBar: q('.cfed-findbar'),
      findInput: q('#cfed-find-q'),
      findCount: q('#cfed-find-count'),
      findPrev: q('#cfed-find-prev'),
      findNext: q('#cfed-find-next'),
      replaceInput: q('#cfed-find-r'),
      replaceOne: q('#cfed-replace-one'),
      replaceAll: q('#cfed-replace-all'),
      findClose: q('#cfed-find-close'),
      gutter: q('#cfed-gutter'),
      viewport: q('#cfed-viewport'),
      activeLine: q('#cfed-active-line'),
      diagLayer: q('#cfed-diag-layer'),
      highlight: q('#cfed-highlight'),
      code: q('#cfed-code'),
      occurrences: q('#cfed-occurrences'),
      occCode: q('#cfed-occ-code'),
      multiPill: q('#cfed-multi-pill'),
      squiggles: q('#cfed-squiggles'),
      sqCode: q('#cfed-sq-code'),
      diagTooltip: q('#cfed-diag-tooltip'),
      gotoBar: q('#cfed-gotobar'),
      gotoInput: q('#cfed-goto-input'),
      gotoClose: q('#cfed-goto-close'),
      textarea: q('#cfed-textarea'),
      caret: q('#cfed-caret'),
      acPopup: q('#cfed-ac-popup'),
      mirror: q('#cfed-mirror'),
    };
  }

  applyMotionPreference() {
    if (!this.el?.shell) return;
    this.el.shell.classList.toggle('cfed-reduced-motion', this.reducedMotion);
    if (!this.reducedMotion) this.updateCaret(true);
  }

  applyOptions() {
    this.el.shell.classList.toggle('cfed-wrap', this.wordWrap);
    this.el.shell.style.setProperty('--cfed-tab-size', String(this.tabSize));
    this.el.textarea.style.tabSize = String(this.tabSize);
    this.el.highlight.style.tabSize = String(this.tabSize);
    this.el.occurrences.style.tabSize = String(this.tabSize);
    this.el.squiggles.style.tabSize = String(this.tabSize);
    this.scheduleRender();
  }

  bindEvents() {
    const ta = this.el.textarea;

    ta.addEventListener('input', (e) => {
      if (this.multiEdit) {
        this.handleMultiEditInput();
        return;
      }
      this.pushHistorySnapshot(false);
      this.scheduleRender();
      this.onChange?.(ta.value);
      if (this.findOpen) this.updateFindMatches(false);
      this.maybeTriggerAutocomplete(false, e?.data || '');
    });

    ta.addEventListener('scroll', () => {
      this.syncScroll();
      if (this.acOpen) this.closeAutocomplete();
      this.hideDiagTooltip();
    });
    ta.addEventListener('focus', () => {
      this.isFocused = true;
      this.updateCaret(true);
      this.bumpCaretBlink();
    });
    ta.addEventListener('mousemove', (e) => this.handleHoverDiagnostic(e));
    ta.addEventListener('mouseleave', () => this.hideDiagTooltip());
    ta.addEventListener('blur', () => {
      this.isFocused = false;
      this.updateCaret(true);
      setTimeout(() => this.closeAutocomplete(), 120);
      this.exitMultiEdit();
      this.hideDiagTooltip();
    });
    ta.addEventListener('click', () => {
      if (this.multiEdit && !this.isCaretInActiveOccurrence()) {
        this.exitMultiEdit();
      }
      this.scheduleRender();
      this.updateCaret(false);
      this.bumpCaretBlink();
      if (this.acOpen) this.closeAutocomplete();
    });
    ta.addEventListener('keyup', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) {
        this.ensureCaretSurroundingLines(e.key === 'PageUp' || e.key === 'PageDown');
        this.scheduleRender();
        this.updateCaret(false);
        this.bumpCaretBlink();
      }
    });
    ta.addEventListener('select', () => {
      this.scheduleRender();
      this.updateCaret(false);
    });
    ta.addEventListener('keydown', (e) => this.handleKeyDown(e));

    // Find bar events
    this.el.findInput.addEventListener('input', () => this.updateFindMatches(true));
    this.el.findInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.jumpFindMatch(e.shiftKey ? -1 : 1);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.closeFind();
      }
    });
    this.el.replaceInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.replaceCurrent();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.closeFind();
      }
    });
    this.el.findPrev.addEventListener('click', () => this.jumpFindMatch(-1));
    this.el.findNext.addEventListener('click', () => this.jumpFindMatch(1));
    this.el.replaceOne.addEventListener('click', () => this.replaceCurrent());
    this.el.replaceAll.addEventListener('click', () => this.replaceAll());
    this.el.findClose.addEventListener('click', () => this.closeFind());

    // Go to line events
    this.el.gotoInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const ln = Number(this.el.gotoInput.value);
        this.closeGotoLine();
        if (Number.isFinite(ln) && ln >= 1) this.goToLine(ln);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.closeGotoLine();
      }
    });
    this.el.gotoClose.addEventListener('click', () => this.closeGotoLine());

    this.resizeObs = new ResizeObserver(() => this.syncScroll());
    this.resizeObs.observe(ta);
  }

  handleKeyDown(e) {
    const mod = e.metaKey || e.ctrlKey;
    const ta = this.el.textarea;

    // Autocomplete popup navigation takes priority when open
    if (this.acOpen) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        this.acIndex = (this.acIndex + 1) % this.acItems.length;
        this.renderAutocompletePopup();
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        this.acIndex = (this.acIndex - 1 + this.acItems.length) % this.acItems.length;
        this.renderAutocompletePopup();
        return;
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && !mod && !e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        this.acceptAutocomplete(this.acIndex);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.closeAutocomplete();
        return;
      }
    }

    // Multi-occurrence edit exit keys
    if (this.multiEdit && !mod && !e.altKey) {
      if (e.key === 'Escape' || e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        this.exitMultiEdit();
        return;
      }
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'Tab') {
        this.exitMultiEdit();
      }
    }

    // Live smooth caret & surrounding-lines tracking while holding navigation keys
    if (!mod && !e.altKey && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) {
      const isPage = e.key === 'PageUp' || e.key === 'PageDown';
      requestAnimationFrame(() => {
        if (!this.el?.textarea) return;
        this.ensureCaretSurroundingLines(isPage);
        this.updateCaret(false);
        this.bumpCaretBlink();
      });
    }

    // Manual trigger for autocomplete: Ctrl+Space or Alt+Escape
    if ((e.ctrlKey && e.key === ' ') || (e.altKey && e.key === 'Escape')) {
      e.preventDefault();
      e.stopPropagation();
      this.maybeTriggerAutocomplete(true, '');
      return;
    }

    if (mod && (e.key === "'" || e.code === 'Quote') && !e.altKey) {
      e.preventDefault();
      e.stopPropagation();
      this.onRun?.();
      return;
    }
    if (mod && e.key === 'Enter' && e.shiftKey && !e.altKey) {
      e.preventDefault();
      e.stopPropagation();
      this.insertBlankLine(true);
      return;
    }
    if (mod && e.key === 'Enter' && e.altKey && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      this.insertBlankLine(false);
      return;
    }
    if (mod && e.key === 'Enter' && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      this.onSubmit?.();
      return;
    }
    if (e.altKey && e.shiftKey && !mod && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      this.duplicateLines(e.key === 'ArrowDown' ? 'down' : 'up');
      return;
    }
    if (e.altKey && !e.shiftKey && !mod && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      this.moveLines(e.key === 'ArrowDown' ? 'down' : 'up');
      return;
    }
    if (mod && e.shiftKey && !e.altKey && (e.code === 'KeyK' || e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      this.deleteLines();
      return;
    }
    if (mod && e.shiftKey && !e.altKey && (e.code === 'KeyL' || e.key === 'l' || e.key === 'L')) {
      e.preventDefault();
      e.stopPropagation();
      this.startMultiEditAllOccurrences();
      return;
    }
    if (mod && !e.shiftKey && !e.altKey && (e.code === 'KeyL' || e.key === 'l' || e.key === 'L')) {
      e.preventDefault();
      this.selectCurrentLine();
      return;
    }
    if (mod && !e.shiftKey && !e.altKey && (e.code === 'KeyD' || e.key === 'd' || e.key === 'D')) {
      e.preventDefault();
      this.selectWordOrNext();
      return;
    }
    if (mod && !e.shiftKey && !e.altKey && (e.code === 'BracketRight' || e.key === ']')) {
      e.preventDefault();
      this.handleTab(false, true);
      return;
    }
    if (mod && !e.shiftKey && !e.altKey && (e.code === 'BracketLeft' || e.key === '[')) {
      e.preventDefault();
      this.handleTab(true, true);
      return;
    }
    if (mod && e.shiftKey && !e.altKey && (e.code === 'Backslash' || e.key === '\\' || e.key === '|')) {
      e.preventDefault();
      this.jumpToMatchingBracket();
      return;
    }
    if (e.altKey && e.shiftKey && !mod && (e.code === 'KeyA' || e.key === 'a' || e.key === 'A')) {
      e.preventDefault();
      this.toggleBlockComment();
      return;
    }
    if (mod && !e.altKey && (e.code === 'KeyG' || e.key === 'g' || e.key === 'G')) {
      if (this.findOpen) {
        e.preventDefault();
        this.jumpFindMatch(e.shiftKey ? -1 : 1);
        return;
      }
    }
    if (e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && (e.code === 'KeyG' || e.key === 'g' || e.key === 'G')) {
      e.preventDefault();
      e.stopPropagation();
      this.openGotoLine();
      return;
    }
    if (mod && !e.shiftKey && !e.altKey && (e.code === 'KeyX' || e.key === 'x' || e.key === 'X')) {
      if (ta.selectionStart === ta.selectionEnd) {
        e.preventDefault();
        void this.cutCurrentLine();
        return;
      }
    }
    if (mod && !e.shiftKey && !e.altKey && (e.code === 'KeyC' || e.key === 'c' || e.key === 'C')) {
      if (ta.selectionStart === ta.selectionEnd) {
        e.preventDefault();
        void this.copyCurrentLine();
        return;
      }
    }
    if (mod && (e.key === 's' || e.key === 'S')) {
      e.preventDefault();
      this.onSave?.();
      return;
    }
    if (mod && e.key === '/') {
      e.preventDefault();
      this.toggleComment();
      return;
    }
    if (mod && (e.key === 'f' || e.key === 'F')) {
      e.preventDefault();
      this.openFind();
      return;
    }
    if (mod && (e.key === '=' || e.key === '+')) {
      e.preventDefault();
      this.onZoom?.(1);
      return;
    }
    if (mod && e.key === '-') {
      e.preventDefault();
      this.onZoom?.(-1);
      return;
    }
    if (mod && (e.key === 'z' || e.key === 'Z') && !e.altKey) {
      e.preventDefault();
      if (e.shiftKey) this.redo();
      else this.undo();
      return;
    }
    if (mod && (e.key === 'y' || e.key === 'Y') && !e.altKey) {
      e.preventDefault();
      this.redo();
      return;
    }

    if (e.key === 'Tab' && !mod && !e.altKey) {
      e.preventDefault();
      this.handleTab(e.shiftKey, false);
      return;
    }

    if (e.key === 'Enter' && !mod && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      this.handleEnter();
      return;
    }

    if (e.key === 'Backspace' && !mod && !e.altKey) {
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      if (start === end && start > 0) {
        const val = ta.value;
        const prev = val[start - 1];
        const next = val[start];
        if (CLOSE_PAIRS[prev] && CLOSE_PAIRS[prev] === next) {
          e.preventDefault();
          this.applyEdit(start - 1, start + 1, '', start - 1, start - 1);
          return;
        }
        // Smart outdent backspace: remove up to one full tab stop of spaces in one keystroke
        const lineStart = val.lastIndexOf('\n', start - 1) + 1;
        const before = val.slice(lineStart, start);
        if (before.length > 0 && /^[ ]+$/.test(before)) {
          const rem = before.length % this.tabSize || this.tabSize;
          const delLen = Math.min(rem, before.length);
          e.preventDefault();
          this.applyEdit(start - delLen, start, '', start - delLen, start - delLen);
          return;
        }
      }
    }

    // Auto-close brackets and quotes (and skip-over existing closing char)
    if (!mod && !e.altKey && (CLOSE_PAIRS[e.key] || CLOSING_CHARS.has(e.key))) {
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const val = ta.value;

      if (start === end && CLOSING_CHARS.has(e.key) && val[start] === e.key) {
        e.preventDefault();
        ta.setSelectionRange(start + 1, start + 1);
        this.scheduleRender();
        return;
      }

      if (CLOSE_PAIRS[e.key]) {
        const closeCh = CLOSE_PAIRS[e.key];
        // Wrap selection cleanly
        if (start !== end) {
          e.preventDefault();
          const selected = val.slice(start, end);
          this.applyEdit(start, end, e.key + selected + closeCh, start + 1, end + 1);
          return;
        }
        // For quotes, avoid pairing immediately after an identifier character (e.g. don't)
        if ((e.key === "'" || e.key === '"') && start > 0 && /[A-Za-z0-9_]/.test(val[start - 1])) {
          return;
        }
        e.preventDefault();
        this.applyEdit(start, end, e.key + closeCh, start + 1, start + 1);
        return;
      }
    }

    // Smart outdent when typing `}` on a whitespace-only line in C/C++/Java
    if (e.key === '}' && !mod && !e.altKey && this.language !== 'python') {
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      if (start === end) {
        const val = ta.value;
        const lineStart = val.lastIndexOf('\n', start - 1) + 1;
        const before = val.slice(lineStart, start);
        const unit = ' '.repeat(this.tabSize);
        if (/^[ ]+$/.test(before) && before.length >= this.tabSize && val[start] !== '}') {
          e.preventDefault();
          this.applyEdit(start - unit.length, start, '}', start - unit.length + 1, start - unit.length + 1);
        }
      }
    }
  }

  indentUnitStr() {
    return ' '.repeat(this.tabSize);
  }

  getLineRange(val, start, end) {
    const lineStart = val.lastIndexOf('\n', start - 1) + 1;
    let effectiveEnd = end;
    if (end > start && end > lineStart && val[end - 1] === '\n') {
      effectiveEnd = end - 1;
    }
    let lineEnd = val.indexOf('\n', effectiveEnd);
    if (lineEnd === -1) lineEnd = val.length;
    return { lineStart, lineEnd };
  }

  duplicateLines(direction) {
    const ta = this.el.textarea;
    const val = ta.value;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const { lineStart, lineEnd } = this.getLineRange(val, start, end);
    const block = val.slice(lineStart, lineEnd);

    if (direction === 'down') {
      const shift = block.length + 1;
      this.applyEdit(lineEnd, lineEnd, '\n' + block, start + shift, end + shift);
    } else {
      this.applyEdit(lineStart, lineStart, block + '\n', start, end);
    }
  }

  moveLines(direction) {
    const ta = this.el.textarea;
    const val = ta.value;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const { lineStart, lineEnd } = this.getLineRange(val, start, end);
    const block = val.slice(lineStart, lineEnd);

    if (direction === 'up') {
      if (lineStart === 0) return;
      const prevStart = val.lastIndexOf('\n', lineStart - 2) + 1;
      const prevLine = val.slice(prevStart, lineStart - 1);
      const replacement = `${block}\n${prevLine}`;
      const shift = -(prevLine.length + 1);
      this.applyEdit(prevStart, lineEnd, replacement, start + shift, end + shift);
    } else {
      if (lineEnd >= val.length) return;
      const nextLineStart = lineEnd + 1;
      let nextLineEnd = val.indexOf('\n', nextLineStart);
      if (nextLineEnd === -1) nextLineEnd = val.length;
      const nextLine = val.slice(nextLineStart, nextLineEnd);
      const replacement = `${nextLine}\n${block}`;
      const shift = nextLine.length + 1;
      this.applyEdit(lineStart, nextLineEnd, replacement, start + shift, end + shift);
    }
  }

  deleteLines() {
    const ta = this.el.textarea;
    const val = ta.value;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const { lineStart, lineEnd } = this.getLineRange(val, start, end);
    const col = start - lineStart;

    let delStart = lineStart;
    let delEnd = lineEnd;
    if (lineEnd < val.length) {
      delEnd = lineEnd + 1;
    } else if (lineStart > 0) {
      delStart = lineStart - 1;
    }

    const nextVal = val.slice(0, delStart) + val.slice(delEnd);
    const newLineStart = delStart === lineStart ? lineStart : Math.max(0, nextVal.lastIndexOf('\n', Math.max(0, delStart - 1)) + 1);
    let newLineEnd = nextVal.indexOf('\n', newLineStart);
    if (newLineEnd === -1) newLineEnd = nextVal.length;
    const caret = Math.min(newLineEnd, newLineStart + col);
    this.applyEdit(delStart, delEnd, '', caret, caret);
  }

  insertBlankLine(above) {
    const ta = this.el.textarea;
    const val = ta.value;
    const pos = above ? ta.selectionStart : ta.selectionEnd;
    const { lineStart, lineEnd } = this.getLineRange(val, pos, pos);
    const lineText = val.slice(lineStart, lineEnd);
    const indent = (lineText.match(/^[ \t]*/) || [''])[0];

    if (above) {
      const insert = `${indent}\n`;
      const caret = lineStart + indent.length;
      this.applyEdit(lineStart, lineStart, insert, caret, caret);
    } else {
      const insert = `\n${indent}`;
      const caret = lineEnd + insert.length;
      this.applyEdit(lineEnd, lineEnd, insert, caret, caret);
    }
  }

  selectCurrentLine() {
    const ta = this.el.textarea;
    const val = ta.value;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const { lineStart, lineEnd } = this.getLineRange(val, start, end);
    const fullEnd = lineEnd < val.length ? lineEnd + 1 : lineEnd;

    // If the line(s) are already fully selected, extend by one more line
    if (start === lineStart && (end === fullEnd || end === lineEnd) && fullEnd < val.length) {
      let nextEnd = val.indexOf('\n', fullEnd);
      if (nextEnd === -1) nextEnd = val.length;
      else nextEnd = nextEnd + 1;
      ta.setSelectionRange(lineStart, nextEnd);
    } else {
      ta.setSelectionRange(lineStart, fullEnd);
    }
    this.scheduleRender();
  }

  selectWordOrNext() {
    const ta = this.el.textarea;
    const val = ta.value;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;

    if (start === end) {
      let ws = start;
      let we = end;
      while (ws > 0 && /[A-Za-z0-9_]/.test(val[ws - 1])) ws--;
      while (we < val.length && /[A-Za-z0-9_]/.test(val[we])) we++;
      if (ws < we) {
        ta.setSelectionRange(ws, we);
        this.scheduleRender();
      }
      return;
    }

    const query = val.slice(start, end);
    if (!query) return;
    let nextIdx = val.indexOf(query, end);
    if (nextIdx === -1) nextIdx = val.indexOf(query, 0);
    if (nextIdx !== -1) {
      ta.setSelectionRange(nextIdx, nextIdx + query.length);
      this.scrollPositionIntoView(nextIdx);
      this.scheduleRender();
    }
  }

  startMultiEditAllOccurrences() {
    const ta = this.el.textarea;
    const val = ta.value;
    let start = ta.selectionStart;
    let end = ta.selectionEnd;

    if (start === end) {
      let ws = start;
      let we = end;
      while (ws > 0 && /[A-Za-z0-9_]/.test(val[ws - 1])) ws--;
      while (we < val.length && /[A-Za-z0-9_]/.test(val[we])) we++;
      if (ws === we) return;
      start = ws;
      end = we;
    }

    const query = val.slice(start, end);
    if (!query || query.includes('\n')) return;

    const wholeWord = /^[A-Za-z0-9_]+$/.test(query);
    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = wholeWord ? new RegExp(`\\b${escaped}\\b`, 'g') : new RegExp(escaped, 'g');

    const ranges = [];
    let m;
    while ((m = re.exec(val)) !== null) {
      ranges.push({ start: m.index, end: m.index + m[0].length });
      if (ranges.length >= 500) break;
    }
    if (ranges.length === 0) return;

    let activeIdx = ranges.findIndex((r) => r.start === start && r.end === end);
    if (activeIdx === -1) {
      activeIdx = Math.max(0, ranges.findIndex((r) => start >= r.start && start <= r.end));
    }

    this.closeAutocomplete();
    this.pushHistorySnapshot(true);

    const active = ranges[activeIdx];
    this.multiEdit = {
      ranges,
      activeIdx,
      prevVal: val,
    };

    ta.setSelectionRange(active.start, active.end);
    this.updateMultiPill();
    this.scheduleRender();
  }

  isCaretInActiveOccurrence() {
    if (!this.multiEdit) return false;
    const ta = this.el.textarea;
    const active = this.multiEdit.ranges[this.multiEdit.activeIdx];
    if (!active) return false;
    return ta.selectionStart >= active.start && ta.selectionEnd <= active.end;
  }

  handleMultiEditInput() {
    const me = this.multiEdit;
    const ta = this.el.textarea;
    if (!me) return;

    const active = me.ranges[me.activeIdx];
    const prevVal = me.prevVal;
    const newVal = ta.value;

    const beforeActive = prevVal.slice(0, active.start);
    const afterActive = prevVal.slice(active.end);

    if (
      !newVal.startsWith(beforeActive) ||
      !newVal.endsWith(afterActive) ||
      newVal.length < beforeActive.length + afterActive.length
    ) {
      this.exitMultiEdit();
      this.pushHistorySnapshot(false);
      this.scheduleRender();
      this.onChange?.(newVal);
      return;
    }

    const newToken = newVal.slice(beforeActive.length, newVal.length - afterActive.length);
    if (newToken.includes('\n')) {
      this.exitMultiEdit();
      this.pushHistorySnapshot(false);
      this.scheduleRender();
      this.onChange?.(newVal);
      return;
    }

    const caretOffsetInToken = ta.selectionStart - active.start;
    const selEndOffsetInToken = ta.selectionEnd - active.start;

    // Rebuild the entire document with every occurrence replaced by newToken
    const rebuiltParts = [];
    const nextRanges = [];
    let readCursor = 0;
    let writeCursor = 0;

    for (let i = 0; i < me.ranges.length; i++) {
      const r = me.ranges[i];
      const gap = prevVal.slice(readCursor, r.start);
      rebuiltParts.push(gap, newToken);
      writeCursor += gap.length;
      nextRanges.push({ start: writeCursor, end: writeCursor + newToken.length });
      writeCursor += newToken.length;
      readCursor = r.end;
    }
    rebuiltParts.push(prevVal.slice(readCursor));
    const finalVal = rebuiltParts.join('');

    me.ranges = nextRanges;
    me.prevVal = finalVal;

    const nextActive = nextRanges[me.activeIdx];
    const nextCaretStart = Math.max(nextActive.start, Math.min(nextActive.end, nextActive.start + caretOffsetInToken));
    const nextCaretEnd = Math.max(nextCaretStart, Math.min(nextActive.end, nextActive.start + selEndOffsetInToken));

    ta.value = finalVal;
    ta.setSelectionRange(nextCaretStart, nextCaretEnd);
    this.pushHistorySnapshot(false);
    this.updateMultiPill();
    this.scheduleRender();
    this.onChange?.(finalVal);
  }

  updateMultiPill() {
    const pill = this.el?.multiPill;
    if (!pill) return;
    if (!this.multiEdit) {
      pill.hidden = true;
      return;
    }
    const count = this.multiEdit.ranges.length;
    pill.textContent = `${count} match${count === 1 ? '' : 'es'} · type to replace all · Esc`;
    pill.hidden = false;
  }

  exitMultiEdit() {
    if (!this.multiEdit) return;
    this.multiEdit = null;
    this.updateMultiPill();
    this.pushHistorySnapshot(true);
    this.scheduleRender();
  }

  async copyCurrentLine() {
    const ta = this.el.textarea;
    const val = ta.value;
    const { lineStart, lineEnd } = this.getLineRange(val, ta.selectionStart, ta.selectionEnd);
    const text = val.slice(lineStart, lineEnd < val.length ? lineEnd + 1 : lineEnd);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // ignore clipboard errors
    }
  }

  async cutCurrentLine() {
    await this.copyCurrentLine();
    this.deleteLines();
  }

  jumpToMatchingBracket() {
    const ta = this.el.textarea;
    const pair = findMatchingBracket(ta.value, ta.selectionStart, this.language);
    if (!pair) return;
    const pos = ta.selectionStart;
    const target = (pos === pair[0] || pos - 1 === pair[0]) ? pair[1] : pair[0];
    ta.setSelectionRange(target, target);
    this.scrollPositionIntoView(target);
    this.scheduleRender();
  }

  toggleBlockComment() {
    if (this.language === 'python') {
      this.toggleComment();
      return;
    }
    const ta = this.el.textarea;
    const val = ta.value;
    let start = ta.selectionStart;
    let end = ta.selectionEnd;
    if (start === end) {
      const r = this.getLineRange(val, start, end);
      start = r.lineStart;
      end = r.lineEnd;
    }
    const selected = val.slice(start, end);
    if (selected.startsWith('/*') && selected.endsWith('*/') && selected.length >= 4) {
      const inner = selected.slice(2, -2);
      const trimmed = inner.startsWith(' ') && inner.endsWith(' ') && inner.length >= 2
        ? inner.slice(1, -1)
        : inner;
      this.applyEdit(start, end, trimmed, start, start + trimmed.length);
    } else {
      const wrapped = `/* ${selected} */`;
      this.applyEdit(start, end, wrapped, start, start + wrapped.length);
    }
  }

  openGotoLine() {
    const lines = this.el.textarea.value.split('\n').length;
    this.el.gotoBar.hidden = false;
    this.el.gotoInput.max = String(lines);
    this.el.gotoInput.value = '';
    this.el.gotoInput.placeholder = `1–${lines}`;
    this.el.gotoInput.focus();
  }

  closeGotoLine() {
    this.el.gotoBar.hidden = true;
    this.el.textarea.focus();
  }

  handleTab(dedent, forceWholeLine = false) {
    const ta = this.el.textarea;
    const val = ta.value;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const unit = this.indentUnitStr();

    if (!dedent && !forceWholeLine && start === end) {
      this.applyEdit(start, end, unit, start + unit.length, start + unit.length);
      return;
    }

    const lineStart = val.lastIndexOf('\n', start - 1) + 1;
    let lineEnd = val.indexOf('\n', end);
    if (lineEnd === -1) lineEnd = val.length;
    if (end > lineStart && val[end - 1] === '\n') {
      lineEnd = end - 1;
    }

    const block = val.slice(lineStart, lineEnd);
    const lines = block.split('\n');
    let firstDelta = 0;
    let totalDelta = 0;

    const updated = lines.map((line, idx) => {
      if (!dedent) {
        if (idx === 0) firstDelta = unit.length;
        totalDelta += unit.length;
        return unit + line;
      }
      const match = line.match(/^( +|\t)/);
      if (!match) return line;
      const removeLen = match[1] === '\t' ? 1 : Math.min(this.tabSize, match[1].length);
      if (idx === 0) firstDelta = -removeLen;
      totalDelta -= removeLen;
      return line.slice(removeLen);
    }).join('\n');

    const nextStart = Math.max(lineStart, start + firstDelta);
    const nextEnd = Math.max(nextStart, end + totalDelta);
    this.applyEdit(lineStart, lineEnd, updated, nextStart, nextEnd);
  }

  handleEnter() {
    const ta = this.el.textarea;
    const val = ta.value;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const lineStart = val.lastIndexOf('\n', start - 1) + 1;
    const before = val.slice(lineStart, start);
    const indent = (before.match(/^[ \t]*/) || [''])[0];
    const prevNonSpace = before.trimEnd().slice(-1);
    const nextChar = val[end] || '';
    const unit = this.indentUnitStr();

    const opensBlock = this.language === 'python'
      ? prevNonSpace === ':'
      : prevNonSpace === '{';

    if (this.language !== 'python' && prevNonSpace === '{' && nextChar === '}') {
      const insert = `\n${indent}${unit}\n${indent}`;
      const caret = start + 1 + indent.length + unit.length;
      this.applyEdit(start, end, insert, caret, caret);
      return;
    }

    const extra = opensBlock ? unit : '';
    const insert = `\n${indent}${extra}`;
    const caret = start + insert.length;
    this.applyEdit(start, end, insert, caret, caret);
  }

  toggleComment() {
    const ta = this.el.textarea;
    const val = ta.value;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const prefix = this.language === 'python' ? '#' : '//';
    const reRemove = new RegExp(`^([ \\t]*)${prefix.replace('/', '\\/')} ?`);

    const lineStart = val.lastIndexOf('\n', start - 1) + 1;
    let lineEnd = val.indexOf('\n', end);
    if (lineEnd === -1) lineEnd = val.length;
    if (end > lineStart && val[end - 1] === '\n') lineEnd = end - 1;

    const lines = val.slice(lineStart, lineEnd).split('\n');
    const nonEmpty = lines.filter((l) => l.trim().length > 0);
    const allCommented = nonEmpty.length > 0 && nonEmpty.every((l) => reRemove.test(l));

    let firstDelta = 0;
    let totalDelta = 0;
    const updated = lines.map((line, idx) => {
      if (allCommented) {
        const m = line.match(reRemove);
        if (!m) return line;
        const delta = -(line.length - (m[1].length + line.slice(m[0].length).length));
        if (idx === 0) firstDelta = delta;
        totalDelta += delta;
        return m[1] + line.slice(m[0].length);
      }
      if (!line.trim()) return line;
      const m = line.match(/^([ \t]*)/);
      const lead = m ? m[1] : '';
      const delta = prefix.length + 1;
      if (idx === 0) firstDelta = delta;
      totalDelta += delta;
      return `${lead}${prefix} ${line.slice(lead.length)}`;
    }).join('\n');

    const nextStart = Math.max(lineStart, start + firstDelta);
    const nextEnd = Math.max(nextStart, end + totalDelta);
    this.applyEdit(lineStart, lineEnd, updated, nextStart, nextEnd);
  }

  applyEdit(from, to, insert, selStart, selEnd) {
    this.pushHistorySnapshot(true);
    const ta = this.el.textarea;
    ta.value = ta.value.slice(0, from) + insert + ta.value.slice(to);
    ta.setSelectionRange(selStart, selEnd);
    this.pushHistorySnapshot(true);
    this.scheduleRender();
    this.onChange?.(ta.value);
    if (this.findOpen) this.updateFindMatches(false);
  }

  pushHistorySnapshot(force) {
    if (this.suppressHistory) return;
    const now = Date.now();
    const ta = this.el.textarea;
    const snap = { value: ta.value, start: ta.selectionStart, end: ta.selectionEnd };
    const current = this.history[this.historyIdx];
    if (current && current.value === snap.value) {
      current.start = snap.start;
      current.end = snap.end;
      return;
    }
    if (!force && current && now - this.lastSnapshotAt < 380) {
      this.history[this.historyIdx] = snap;
      return;
    }
    this.history = this.history.slice(0, this.historyIdx + 1);
    this.history.push(snap);
    if (this.history.length > 150) {
      this.history.shift();
    }
    this.historyIdx = this.history.length - 1;
    this.lastSnapshotAt = now;
  }

  undo() {
    this.exitMultiEdit();
    if (this.historyIdx <= 0) return;
    this.historyIdx--;
    const snap = this.history[this.historyIdx];
    this.suppressHistory = true;
    this.el.textarea.value = snap.value;
    this.el.textarea.setSelectionRange(snap.start, snap.end);
    this.suppressHistory = false;
    this.scheduleRender();
    this.onChange?.(snap.value);
  }

  redo() {
    this.exitMultiEdit();
    if (this.historyIdx >= this.history.length - 1) return;
    this.historyIdx++;
    const snap = this.history[this.historyIdx];
    this.suppressHistory = true;
    this.el.textarea.value = snap.value;
    this.el.textarea.setSelectionRange(snap.start, snap.end);
    this.suppressHistory = false;
    this.scheduleRender();
    this.onChange?.(snap.value);
  }

  // -------------------- Find & Replace --------------------

  openFind() {
    this.findOpen = true;
    this.el.findBar.hidden = false;
    const ta = this.el.textarea;
    if (ta.selectionStart !== ta.selectionEnd) {
      const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
      if (!sel.includes('\n')) this.el.findInput.value = sel;
    }
    this.el.findInput.focus();
    this.el.findInput.select();
    this.updateFindMatches(true);
  }

  closeFind() {
    this.findOpen = false;
    this.el.findBar.hidden = true;
    this.el.textarea.focus();
  }

  updateFindMatches(jumpToFirst) {
    const q = this.el.findInput.value;
    const val = this.el.textarea.value;
    this.findMatches = [];
    if (!q) {
      this.el.findCount.textContent = '0/0';
      return;
    }
    const lowerVal = val.toLowerCase();
    const lowerQ = q.toLowerCase();
    let idx = 0;
    while (idx <= lowerVal.length - lowerQ.length) {
      const found = lowerVal.indexOf(lowerQ, idx);
      if (found === -1) break;
      this.findMatches.push(found);
      idx = found + Math.max(1, lowerQ.length);
      if (this.findMatches.length >= 2000) break;
    }
    if (this.findMatches.length === 0) {
      this.el.findCount.textContent = '0/0';
      return;
    }
    if (jumpToFirst) {
      this.findIndex = 0;
      this.selectFindMatch();
    } else {
      this.findIndex = Math.min(this.findIndex, this.findMatches.length - 1);
      this.el.findCount.textContent = `${this.findIndex + 1}/${this.findMatches.length}`;
    }
  }

  jumpFindMatch(delta) {
    if (this.findMatches.length === 0) return;
    this.findIndex = (this.findIndex + delta + this.findMatches.length) % this.findMatches.length;
    this.selectFindMatch();
  }

  selectFindMatch() {
    const qLen = this.el.findInput.value.length;
    const pos = this.findMatches[this.findIndex];
    if (pos === undefined) return;
    this.el.findCount.textContent = `${this.findIndex + 1}/${this.findMatches.length}`;
    const ta = this.el.textarea;
    ta.setSelectionRange(pos, pos + qLen);
    this.scrollPositionIntoView(pos);
    this.scheduleRender();
  }

  replaceCurrent() {
    const q = this.el.findInput.value;
    if (!q || this.findMatches.length === 0) return;
    const pos = this.findMatches[this.findIndex];
    const rep = this.el.replaceInput.value;
    this.applyEdit(pos, pos + q.length, rep, pos, pos + rep.length);
    this.updateFindMatches(false);
    if (this.findMatches.length > 0) this.selectFindMatch();
  }

  replaceAll() {
    const q = this.el.findInput.value;
    if (!q || this.findMatches.length === 0) return;
    const rep = this.el.replaceInput.value;
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    const nextVal = this.el.textarea.value.replace(re, rep);
    this.pushHistorySnapshot(true);
    this.el.textarea.value = nextVal;
    this.pushHistorySnapshot(true);
    this.scheduleRender();
    this.onChange?.(nextVal);
    this.updateFindMatches(false);
  }

  scrollPositionIntoView(charPos, smooth = true) {
    const ta = this.el.textarea;
    const lineIdx = ta.value.slice(0, charPos).split('\n').length - 1;
    const lh = this.getLineHeight();
    const targetTop = Math.max(0, lineIdx * lh - ta.clientHeight / 3);
    if (smooth && !this.reducedMotion && typeof ta.scrollTo === 'function') {
      ta.scrollTo({ top: targetTop, behavior: 'smooth' });
    } else {
      ta.scrollTop = targetTop;
    }
    this.syncScroll();
  }

  ensureCaretSurroundingLines(smoothJump = false) {
    const ta = this.el.textarea;
    const lineIdx = ta.value.slice(0, ta.selectionStart).split('\n').length - 1;
    const lh = this.getLineHeight();
    const caretTop = EDITOR_PAD_TOP + lineIdx * lh;
    const caretBottom = caretTop + lh;
    const margin = SURROUNDING_LINES * lh;
    const viewTop = ta.scrollTop;
    const viewBottom = viewTop + ta.clientHeight;

    let targetTop = null;
    if (caretTop - margin < viewTop) {
      targetTop = Math.max(0, caretTop - margin);
    } else if (caretBottom + margin > viewBottom) {
      targetTop = Math.max(0, caretBottom + margin - ta.clientHeight);
    }
    if (targetTop !== null) {
      if (smoothJump && !this.reducedMotion && typeof ta.scrollTo === 'function') {
        ta.scrollTo({ top: targetTop, behavior: 'smooth' });
      } else {
        ta.scrollTop = targetTop;
      }
      this.syncScroll();
    }
  }

  computeFastCaretXY(pos) {
    const ta = this.el.textarea;
    const val = ta.value;
    const clamped = Math.max(0, Math.min(val.length, pos));
    let lineIdx = 0;
    let lineStart = 0;
    for (let i = 0; i < clamped; i++) {
      if (val.charCodeAt(i) === 10) {
        lineIdx++;
        lineStart = i + 1;
      }
    }
    let visualCol = 0;
    for (let i = lineStart; i < clamped; i++) {
      if (val.charCodeAt(i) === 9) {
        visualCol += this.tabSize - (visualCol % this.tabSize);
      } else {
        visualCol++;
      }
    }
    const charW = this.getCharWidth();
    const lh = this.getLineHeight();
    return {
      x: EDITOR_PAD_LEFT + visualCol * charW - ta.scrollLeft,
      y: EDITOR_PAD_TOP + lineIdx * lh - ta.scrollTop,
      lh,
    };
  }

  updateCaret(instant = false) {
    const caretEl = this.el?.caret;
    const ta = this.el?.textarea;
    if (!caretEl || !ta) return;

    if (this.reducedMotion || !this.isFocused || ta.selectionStart !== ta.selectionEnd) {
      caretEl.classList.remove('visible');
      return;
    }

    const pos = ta.selectionStart;
    let coords;
    if (this.wordWrap) {
      const m = this.getCaretCoords();
      coords = { x: m.left, y: m.top, lh: m.lh };
    } else {
      coords = this.computeFastCaretXY(pos);
    }

    const caretH = Math.max(12, Math.round(coords.lh * 0.88));
    const yOffset = coords.y + Math.round((coords.lh - caretH) / 2);

    if (instant) {
      caretEl.classList.add('instant');
    } else {
      caretEl.classList.remove('instant');
    }

    caretEl.style.height = `${caretH}px`;
    caretEl.style.transform = `translate3d(${coords.x}px, ${yOffset}px, 0)`;
    caretEl.classList.add('visible');

    if (instant) {
      // Force transition bypass only for this frame (used during scroll/focus)
      void caretEl.offsetWidth;
      caretEl.classList.remove('instant');
    }
  }

  bumpCaretBlink() {
    const caretEl = this.el?.caret;
    if (!caretEl || this.reducedMotion) return;
    caretEl.classList.add('moving');
    if (this._blinkIdleTimer) clearTimeout(this._blinkIdleTimer);
    this._blinkIdleTimer = setTimeout(() => {
      this._blinkIdleTimer = null;
      this.el?.caret?.classList.remove('moving');
    }, 420);
  }

  // -------------------- Rendering --------------------

  getLineHeight() {
    const computed = getComputedStyle(this.el.textarea);
    const lh = parseFloat(computed.lineHeight);
    return Number.isFinite(lh) && lh > 0 ? lh : 21;
  }

  scheduleRender() {
    if (this.renderQueued) return;
    this.renderQueued = true;
    requestAnimationFrame(() => {
      this.renderQueued = false;
      this.render();
    });
  }

  render() {
    const ta = this.el.textarea;
    const code = ta.value;
    const caret = ta.selectionStart;

    const matchPair = findMatchingBracket(code, caret, this.language);
    this.lastMatchPair = matchPair;

    // Append trailing newline so <pre> height matches <textarea> when ending on an empty line
    this.el.code.innerHTML = highlightCode(code, this.language, matchPair) + '\n';
    this.el.occCode.innerHTML = this.multiEdit
      ? buildOccurrenceHtml(code, this.multiEdit.ranges, this.multiEdit.activeIdx)
      : '';
    this.el.sqCode.innerHTML = buildSquiggleHtml(code, this.diagnostics);

    const lineCount = code.split('\n').length;
    const activeLineNum = code.slice(0, caret).split('\n').length;
    const lh = this.getLineHeight();

    // Update active line band
    this.el.activeLine.style.height = `${lh}px`;
    this.el.activeLine.style.transform = `translate3d(0, ${EDITOR_PAD_TOP + (activeLineNum - 1) * lh - ta.scrollTop}px, 0)`;

    // Render subtle error/warning background bands (not for unused variables so it stays calm like VS Code)
    const diagBands = [];
    for (const [lineNum, items] of this.diagByLine.entries()) {
      const hasErr = items.some((d) => d.severity === 'error');
      const hasWarn = items.some((d) => d.severity === 'warning');
      if (!hasErr && !hasWarn) continue;
      const cls = hasErr ? 'cfed-diag-band error' : 'cfed-diag-band warning';
      const y = EDITOR_PAD_TOP + (lineNum - 1) * lh - ta.scrollTop;
      diagBands.push(`<div class="${cls}" style="height:${lh}px;transform:translate3d(0, ${y}px, 0);"></div>`);
    }
    this.el.diagLayer.innerHTML = diagBands.join('');

    // Render line numbers gutter
    const gutterParts = [];
    for (let ln = 1; ln <= lineCount; ln++) {
      const items = this.diagByLine.get(ln);
      const hasErr = items?.some((d) => d.severity === 'error');
      const hasWarn = !hasErr && items?.some((d) => d.severity === 'warning');
      const hasUnused = !hasErr && !hasWarn && items?.some((d) => d.severity === 'unused');
      const cls = [
        'cfed-ln',
        ln === activeLineNum ? 'active' : '',
        hasErr ? 'err' : hasWarn ? 'warn' : hasUnused ? 'unused' : '',
      ].filter(Boolean).join(' ');
      const title = items ? items.map((d) => d.message).join('\n').replace(/"/g, '&quot;') : '';
      gutterParts.push(`<div class="${cls}" style="height:${lh}px;line-height:${lh}px;"${title ? ` title="${title}"` : ''}>${ln}</div>`);
    }
    this.el.gutter.innerHTML = gutterParts.join('');
    this.syncScroll(false);
    this.updateCaret(false);
    this.bumpCaretBlink();
  }

  syncScroll(isScrolling = true) {
    const ta = this.el.textarea;
    this.el.highlight.scrollTop = ta.scrollTop;
    this.el.highlight.scrollLeft = ta.scrollLeft;
    this.el.occurrences.scrollTop = ta.scrollTop;
    this.el.occurrences.scrollLeft = ta.scrollLeft;
    this.el.squiggles.scrollTop = ta.scrollTop;
    this.el.squiggles.scrollLeft = ta.scrollLeft;
    this.el.gutter.scrollTop = ta.scrollTop;

    const lh = this.getLineHeight();
    const activeLineNum = ta.value.slice(0, ta.selectionStart).split('\n').length;
    if (isScrolling) this.el.activeLine.classList.add('instant');
    this.el.activeLine.style.transform = `translate3d(0, ${EDITOR_PAD_TOP + (activeLineNum - 1) * lh - ta.scrollTop}px, 0)`;
    if (isScrolling) {
      this.updateCaret(true);
      void this.el.activeLine.offsetWidth;
      this.el.activeLine.classList.remove('instant');
    }

    const bands = this.el.diagLayer.children;
    let idx = 0;
    for (const [, items] of this.diagByLine.entries()) {
      const hasErr = items.some((d) => d.severity === 'error');
      const hasWarn = items.some((d) => d.severity === 'warning');
      if (!hasErr && !hasWarn) continue;
      if (bands[idx]) {
        const lineNum = items[0].line;
        bands[idx].style.transform = `translate3d(0, ${EDITOR_PAD_TOP + (lineNum - 1) * lh - ta.scrollTop}px, 0)`;
      }
      idx++;
    }
  }

  getCharWidth() {
    if (!this._measureCtx) {
      this._measureCtx = document.createElement('canvas').getContext('2d');
    }
    const cs = getComputedStyle(this.el.textarea);
    const key = `${cs.fontSize}|${cs.fontFamily}|${cs.fontWeight}|${cs.fontVariantLigatures}`;
    if (this._charWKey !== key) {
      this._measureCtx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      this._charW = (this._measureCtx.measureText('0000000000').width / 10) || 8;
      this._charWKey = key;
    }
    return this._charW;
  }

  handleHoverDiagnostic(e) {
    if (this.diagnostics.length === 0 || this.acOpen) {
      this.hideDiagTooltip();
      return;
    }
    const ta = this.el.textarea;
    const rect = ta.getBoundingClientRect();
    const x = e.clientX - rect.left + ta.scrollLeft - 14;
    const y = e.clientY - rect.top + ta.scrollTop - 12;
    if (y < 0 || x < 0) {
      this.hideDiagTooltip();
      return;
    }
    const lh = this.getLineHeight();
    const lineNum = Math.floor(y / lh) + 1;
    const items = this.diagByLine.get(lineNum);
    if (!items || items.length === 0) {
      this.hideDiagTooltip();
      return;
    }

    const col = Math.floor(x / this.getCharWidth()) + 1;
    const exactHits = items.filter((d) => {
      const sc = Number(d.col) || 1;
      const ec = Number(d.endCol) || sc + 1;
      return col >= sc - 1 && col <= ec + 1;
    });
    const lineLevelFallback = items.filter((d) => d.severity !== 'unused');
    const shown = exactHits.length > 0 ? exactHits : lineLevelFallback;
    if (shown.length === 0) {
      this.hideDiagTooltip();
      return;
    }

    const tipKey = `${lineNum}:${shown.map((d) => `${d.severity}:${d.col}:${d.endCol}:${d.code}`).join('|')}`;
    if (this._dismissedTipKey === tipKey) {
      return;
    }

    const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const compactMsg = (raw) => {
      const lines = String(raw || '').replace(/\r/g, '').split('\n');
      let msg = lines.find((l) => l.trim() && !/^\s*(?:\/|note:|in file included|\d+\s*\|)/i.test(l)) || lines[0] || '';
      msg = msg
        .trim()
        .replace(/std::__cxx11::basic_string<char[^>]*>/g, 'string')
        .replace(/std::basic_string<char[^>]*>/g, 'string')
        .replace(/std::__[a-z0-9_]+::/g, 'std::');
      if (msg.length > 140) msg = msg.slice(0, 137) + '…';
      return msg;
    };
    const tip = this.el.diagTooltip;
    const isSameTip = this._activeTipKey === tipKey && !tip.hidden;
    this._activeTipKey = tipKey;

    if (!isSameTip) {
      tip.innerHTML = shown.slice(0, 3).map((d) => {
        const sev = d.severity === 'error' ? 'error' : d.severity === 'unused' ? 'unused' : d.severity === 'warning' ? 'warning' : 'info';
        const label = sev === 'error' ? 'Error' : sev === 'unused' ? 'Unused' : sev === 'warning' ? 'Warning' : 'Info';
        const codeHtml = d.code ? ` <span class="cfed-tip-code">[${esc(d.code)}]</span>` : '';
        return `<div class="cfed-tip-row ${sev}"><span class="cfed-tip-tag">${label}</span><span>${esc(compactMsg(d.message))}${codeHtml}</span></div>`;
      }).join('');
      tip.hidden = false;

      if (this._diagHideTimer) {
        clearTimeout(this._diagHideTimer);
        this._diagHideTimer = null;
      }

      this._diagHideTimer = setTimeout(() => {
        this._diagHideTimer = null;
        if (this._activeTipKey === tipKey) {
          this._dismissedTipKey = tipKey;
          this._activeTipKey = null;
          if (this.el?.diagTooltip) this.el.diagTooltip.hidden = true;
        }
      }, 1000);
    }

    const vpW = this.el.viewport.clientWidth || 400;
    const vpH = this.el.viewport.clientHeight || 300;
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const tipW = Math.min(340, tip.offsetWidth || 240);
    const tipH = Math.min(120, tip.offsetHeight || 36);
    const left = Math.max(8, Math.min(px + 10, vpW - tipW - 8));
    const top = py - tipH - 10 > 4 ? py - tipH - 10 : Math.min(vpH - tipH - 6, py + 18);
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  }

  hideDiagTooltip() {
    if (this._diagHideTimer) {
      clearTimeout(this._diagHideTimer);
      this._diagHideTimer = null;
    }
    this._activeTipKey = null;
    this._dismissedTipKey = null;
    if (this.el?.diagTooltip) this.el.diagTooltip.hidden = true;
  }

  // -------------------- Public API --------------------

  getValue() {
    return this.el.textarea.value;
  }

  setValue(code, { cursorOffset = null, recordHistory = false } = {}) {
    this.exitMultiEdit();
    const next = String(code ?? '');
    if (recordHistory) this.pushHistorySnapshot(true);
    this.el.textarea.value = next;
    const pos = cursorOffset !== null
      ? Math.max(0, Math.min(next.length, cursorOffset))
      : 0;
    this.el.textarea.setSelectionRange(pos, pos);
    if (recordHistory) {
      this.pushHistorySnapshot(true);
    } else {
      this.history = [{ value: next, start: pos, end: pos }];
      this.historyIdx = 0;
    }
    this.clearDiagnostics();
    this.scheduleRender();
    if (cursorOffset !== null && pos > 0) {
      requestAnimationFrame(() => {
        if (this.el?.textarea) this.scrollPositionIntoView(pos);
      });
    }
  }

  insertAtCursor(snippet) {
    const ta = this.el.textarea;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const text = String(snippet ?? '');
    this.applyEdit(start, end, text, start + text.length, start + text.length);
    ta.focus();
  }

  setLanguage(language) {
    this.language = language;
    this.scheduleRender();
  }

  setTheme(theme) {
    this.theme = theme;
    this.scheduleRender();
  }

  setTabSize(tabSize) {
    this.tabSize = Number(tabSize) === 2 ? 2 : 4;
    this.applyOptions();
  }

  setWordWrap(enabled) {
    this.wordWrap = Boolean(enabled);
    this.applyOptions();
  }

  setAutoSuggest(enabled) {
    this.autoSuggest = enabled !== false;
    if (!this.autoSuggest) this.closeAutocomplete();
  }

  setSnippets(items) {
    this.customSnippets = Array.isArray(items) ? items : [];
  }

  // -------------------- Autocomplete Popup --------------------

  maybeTriggerAutocomplete(force, typedData) {
    if (!force && !this.autoSuggest) {
      this.closeAutocomplete();
      return;
    }
    const ta = this.el.textarea;
    if (ta.selectionStart !== ta.selectionEnd) {
      this.closeAutocomplete();
      return;
    }

    const code = ta.value;
    const caret = ta.selectionStart;
    const ctx = getCompletionContext(code, caret);

    const typedWordChar = /^[A-Za-z0-9_]$/.test(typedData);
    const typedTrigger = typedData === '.' || typedData === '>' || typedData === ':';

    if (!force) {
      if (ctx.isMember && (typedTrigger || ctx.prefix.length >= 1)) {
        // show member suggestions right after `.`, `->`, `::`
      } else if (typedWordChar && ctx.prefix.length >= 2) {
        // show identifier/snippet suggestions after 2+ chars
      } else {
        this.closeAutocomplete();
        return;
      }
    }

    // 1. Instant local suggestions (0ms): user VS Code snippets + macros + local words + clean STL
    const { items: localItems } = getLocalSuggestions(code, caret, this.language, this.customSnippets);
    this.acCtx = ctx;
    this.acItems = localItems;
    this.acIndex = 0;

    if (localItems.length > 0) {
      this.acOpen = true;
      this.renderAutocompletePopup();
    } else if (!force) {
      this.closeAutocomplete();
    }

    // 2. Debounced clangd LSP upgrade (C++ / C)
    if (this.acTimer) clearTimeout(this.acTimer);
    if (this.onCompleteRequest && (this.language === 'cpp' || this.language === 'c')) {
      const seq = ++this.acSeq;
      const beforeLines = code.slice(0, caret).split('\n');
      const line = beforeLines.length - 1;
      const character = beforeLines[beforeLines.length - 1].length;
      const delay = ctx.isMember ? 50 : 120;

      this.acTimer = setTimeout(async () => {
        const res = await this.onCompleteRequest({ code, line, character, language: this.language });
        if (seq !== this.acSeq) return;
        if (!res?.ok || !Array.isArray(res.items) || res.items.length === 0) return;

        // Re-check caret context hasn't jumped wildly
        const nowCtx = getCompletionContext(this.el.textarea.value, this.el.textarea.selectionStart);
        const merged = mergeSuggestions(res.items, localItems, nowCtx.prefix);
        if (merged.length === 0) return;
        this.acCtx = nowCtx;
        this.acItems = merged;
        this.acIndex = 0;
        this.acOpen = true;
        this.renderAutocompletePopup();
      }, delay);
    }
  }

  getCaretCoords() {
    const ta = this.el.textarea;
    const mirror = this.el.mirror;
    const caret = ta.selectionStart;
    const cs = getComputedStyle(ta);

    mirror.style.width = `${ta.clientWidth}px`;
    mirror.style.fontFamily = cs.fontFamily;
    mirror.style.fontSize = cs.fontSize;
    mirror.style.lineHeight = cs.lineHeight;
    mirror.style.padding = cs.padding;
    mirror.style.tabSize = cs.tabSize;
    mirror.style.whiteSpace = this.wordWrap ? 'pre-wrap' : 'pre';
    mirror.style.overflowWrap = this.wordWrap ? 'break-word' : 'normal';

    const before = ta.value.slice(0, caret);
    mirror.textContent = before;
    const marker = document.createElement('span');
    marker.textContent = '|';
    mirror.appendChild(marker);

    const left = marker.offsetLeft - ta.scrollLeft;
    const top = marker.offsetTop - ta.scrollTop;
    const lh = this.getLineHeight();
    return { left, top, lh };
  }

  renderAutocompletePopup() {
    const popup = this.el.acPopup;
    if (!this.acOpen || this.acItems.length === 0) {
      popup.hidden = true;
      return;
    }

    const esc = (s) => String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    const rows = this.acItems.map((item, idx) => {
      const active = idx === this.acIndex ? ' active' : '';
      const badgeCls = item.kind || 'sym';
      const badgeTxt = item.kind === 'fn' ? 'f' : item.kind === 'ty' ? 'T' : item.kind === 'snip' ? 'S' : item.kind === 'macro' ? 'M' : item.kind === 'kw' ? 'K' : item.kind === 'var' ? 'v' : item.kind === 'word' ? 'w' : '•';
      return (
        `<button type="button" class="cfed-ac-item${active}" data-ac-idx="${idx}" role="option" aria-selected="${idx === this.acIndex}">` +
        `<span class="cfed-ac-badge ${badgeCls}">${badgeTxt}</span>` +
        `<span class="cfed-ac-label">${esc(item.label)}</span>` +
        `<span class="cfed-ac-detail">${esc(item.detail || '')}</span>` +
        `</button>`
      );
    }).join('');

    popup.innerHTML = rows;
    popup.hidden = false;

    popup.querySelectorAll('[data-ac-idx]').forEach((btn) => {
      btn.addEventListener('mousedown', (e) => {
        e.preventDefault(); // keep focus in textarea
        const idx = Number(btn.getAttribute('data-ac-idx'));
        this.acceptAutocomplete(idx);
      });
    });

    // Position right under the caret (flip upward if near bottom)
    const { left, top, lh } = this.getCaretCoords();
    const vpW = this.el.viewport.clientWidth || 400;
    const vpH = this.el.viewport.clientHeight || 300;
    const popW = Math.min(320, vpW - 16);
    const popH = Math.min(popup.scrollHeight || 180, 220);

    const clampedLeft = Math.max(8, Math.min(left, vpW - popW - 8));
    const belowTop = top + lh + 2;
    const placedTop = (belowTop + popH > vpH - 8 && top - popH - 2 > 4)
      ? top - popH - 2
      : Math.max(4, Math.min(belowTop, vpH - popH - 6));

    popup.style.left = `${clampedLeft}px`;
    popup.style.top = `${placedTop}px`;
    popup.style.maxWidth = `${popW}px`;

    const activeEl = popup.querySelector('.cfed-ac-item.active');
    if (activeEl) activeEl.scrollIntoView({ block: 'nearest' });
  }

  acceptAutocomplete(index) {
    const item = this.acItems[index];
    if (!item) {
      this.closeAutocomplete();
      return;
    }
    const ta = this.el.textarea;
    const ctx = getCompletionContext(ta.value, ta.selectionStart);
    let insertText = item.insertText ?? item.label;
    let caretPos;

    if (item.source === 'vscode' && typeof item.snippetBody === 'string') {
      const lineStart = ta.value.lastIndexOf('\n', ctx.start - 1) + 1;
      const lineIndent = (ta.value.slice(lineStart, ctx.start).match(/^[ \t]*/) || [''])[0];
      const expanded = expandSnippetBody(item.snippetBody, lineIndent);
      insertText = expanded.text;
      caretPos = ctx.start + expanded.cursorOffset;
    } else {
      caretPos = ctx.start + insertText.length - (item.cursorBack || 0);
    }

    this.closeAutocomplete();
    this.applyEdit(ctx.start, ctx.end, insertText, caretPos, caretPos);
    ta.focus();
  }

  closeAutocomplete() {
    this.acSeq++;
    if (this.acTimer) {
      clearTimeout(this.acTimer);
      this.acTimer = null;
    }
    this.acOpen = false;
    this.acItems = [];
    this.acIndex = 0;
    if (this.el?.acPopup) this.el.acPopup.hidden = true;
  }

  setDiagnostics(items) {
    this.diagnostics = Array.isArray(items) ? items : [];
    this.diagByLine = new Map();
    for (const d of this.diagnostics) {
      const ln = Math.max(1, Number(d.line) || 1);
      if (!this.diagByLine.has(ln)) this.diagByLine.set(ln, []);
      this.diagByLine.get(ln).push(d);
    }
    this.scheduleRender();
  }

  clearDiagnostics() {
    this.diagnostics = [];
    this.diagByLine = new Map();
    this.scheduleRender();
  }

  goToLine(lineNum) {
    const ta = this.el.textarea;
    const lines = ta.value.split('\n');
    const target = Math.max(1, Math.min(lines.length, Number(lineNum) || 1));
    let pos = 0;
    for (let i = 0; i < target - 1; i++) pos += lines[i].length + 1;
    ta.focus();
    ta.setSelectionRange(pos, pos);
    this.scrollPositionIntoView(pos);
    this.scheduleRender();
  }

  focus() {
    this.el.textarea.focus();
  }

  destroy() {
    this.resizeObs?.disconnect();
    this._mqlReduced?.removeEventListener?.('change', this._onReducedMotionChange);
    if (this._blinkIdleTimer) clearTimeout(this._blinkIdleTimer);
    if (this._diagHideTimer) clearTimeout(this._diagHideTimer);
    if (this.acTimer) clearTimeout(this.acTimer);
  }
}
