/**
 * Code editor surface. The highlight, squiggle and textarea layers must share
 * identical text geometry, so change fonts/padding for all of them together.
 */
export const EDITOR_CSS = `
:host {
  --tok-kw: var(--purple-11);
  --tok-prep: var(--crimson-11);
  --tok-ty: var(--cyan-11);
  --tok-fn: var(--indigo-11);
  --tok-str: var(--green-11);
  --tok-num: var(--amber-11);
  --tok-com: var(--slate-10);
  --tok-op: var(--slate-11);
  --tok-punc: var(--slate-11);
  --tok-br-0: var(--amber-11);
  --tok-br-1: var(--purple-11);
  --tok-br-2: var(--cyan-11);
  --ed-active-line: var(--slate-a2);
  --ed-selection: var(--indigo-a5);
  --ed-caret: var(--accent-text);
  --ed-gutter-bg: var(--bg-surface);
  --ed-gutter-fg: var(--slate-8);
  --ed-gutter-active: var(--slate-12);
  --ed-bracket-bg: var(--indigo-a4);
  --ed-bracket-border: var(--indigo-a7);
}

.cfed-shell {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  position: relative;
  background: var(--bg-surface);
  --cfed-tab-size: 4;
}

.cfed-findbar {
  position: absolute;
  top: 8px;
  right: 12px;
  z-index: 30;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 5px 7px;
  background: var(--bg-surface);
  border: 1px solid var(--border-strong);
  border-radius: 7px;
  box-shadow: var(--shadow-pop);
}
.cfed-findbar[hidden] {
  display: none;
}
.cfed-gotobar {
  position: absolute;
  top: 8px;
  right: 12px;
  z-index: 32;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  background: var(--bg-surface);
  border: 1px solid var(--border-strong);
  border-radius: 7px;
  box-shadow: var(--shadow-pop);
}
.cfed-gotobar[hidden] {
  display: none;
}
.cfed-goto-label {
  font-size: 11px;
  color: var(--text-dim);
  white-space: nowrap;
}
.cfed-find-input {
  width: 120px;
  height: 24px;
  padding: 0 6px;
  background: var(--bg-input);
  border: 1px solid var(--border-strong);
  border-radius: 4px;
  color: var(--text);
  font-family: var(--font-mono);
  font-size: 11.5px;
  outline: none;
}
.cfed-replace-input {
  width: 96px;
}
.cfed-find-input:focus {
  border-color: var(--accent);
}
.cfed-find-count {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-muted);
  min-width: 34px;
  text-align: center;
}
.cfed-find-btn {
  height: 24px;
  padding: 0 6px;
  background: transparent;
  border: 1px solid transparent;
  border-radius: 6px;
  color: var(--text);
  font-size: 11px;
  cursor: pointer;
}
.cfed-find-btn:hover {
  background: var(--bg-hover);
}

.cfed-main {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  overflow: hidden;
  position: relative;
}

.cfed-gutter {
  width: 48px;
  min-width: 48px;
  padding: 12px 0;
  background: var(--ed-gutter-bg);
  overflow: hidden;
  user-select: none;
  font-family: var(--font-mono);
  font-size: calc(var(--cfse-font-size, 13.5px) * 0.88);
  text-align: right;
  color: var(--ed-gutter-fg);
}

.cfed-ln {
  padding-right: 9px;
  position: relative;
}
.cfed-ln.active {
  color: var(--ed-gutter-active);
  font-weight: 600;
}
.cfed-ln.err {
  color: var(--red);
  font-weight: 700;
}
.cfed-ln.err::before {
  content: "";
  position: absolute;
  left: 6px;
  top: 50%;
  transform: translateY(-50%);
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--red);
}
.cfed-ln.warn {
  color: var(--amber);
}
.cfed-ln.warn::before {
  content: "";
  position: absolute;
  left: 6px;
  top: 50%;
  transform: translateY(-50%);
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--amber);
}
.cfed-ln.unused::before {
  content: "";
  position: absolute;
  left: 6px;
  top: 50%;
  transform: translateY(-50%);
  width: 5px;
  height: 5px;
  border-radius: 50%;
  border: 1px dotted var(--text-muted);
  background: transparent;
}

.cfed-viewport {
  flex: 1 1 auto;
  min-width: 0;
  position: relative;
  overflow: hidden;
  background: var(--bg-surface);
}

.cfed-active-line {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  background: var(--ed-active-line);
  pointer-events: none;
  z-index: 1;
  will-change: transform;
  transition: transform 70ms cubic-bezier(0.22, 1, 0.36, 1);
}
.cfed-active-line.instant,
.cfed-reduced-motion .cfed-active-line {
  transition: none;
}

.cfed-caret {
  position: absolute;
  top: 0;
  left: 0;
  width: 2px;
  border-radius: 1px;
  background: var(--ed-caret);
  pointer-events: none;
  z-index: 4;
  opacity: 0;
  will-change: transform, opacity;
  transition: transform 75ms cubic-bezier(0.22, 1, 0.36, 1);
}
.cfed-caret.visible {
  opacity: 1;
  animation: cfed-smooth-blink 1.05s cubic-bezier(0.45, 0, 0.55, 1) 0.4s infinite;
}
.cfed-caret.visible.moving {
  opacity: 1;
  animation: none;
}
.cfed-caret.instant {
  transition: none;
}
.cfed-reduced-motion .cfed-caret {
  display: none !important;
}
@keyframes cfed-smooth-blink {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.14; }
}

.cfed-diag-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 1;
  overflow: hidden;
}
.cfed-diag-band {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
}
.cfed-diag-band.error {
  background: var(--red-a2);
}
.cfed-diag-band.warning {
  background: var(--amber-a2);
}

/* Pixel-identical text geometry between highlight <pre>, occurrences <pre>, squiggles <pre>, and input <textarea> */
.cfed-highlight,
.cfed-occurrences,
.cfed-squiggles,
.cfed-textarea {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  padding: 12px 14px;
  border: 0;
  outline: none;
  box-sizing: border-box;
  font-family: var(--font-mono);
  font-size: var(--cfse-font-size, 13.5px);
  line-height: 1.62;
  letter-spacing: 0px;
  font-weight: 400;
  font-variant-ligatures: var(--cfed-ligatures, contextual);
  font-feature-settings: var(--cfed-features, "liga" 1, "calt" 1);
  tab-size: var(--cfed-tab-size, 4);
  -moz-tab-size: var(--cfed-tab-size, 4);
  white-space: pre;
  overflow-wrap: normal;
  word-break: normal;
  overflow: auto;
}

.cfed-wrap .cfed-highlight,
.cfed-wrap .cfed-occurrences,
.cfed-wrap .cfed-squiggles,
.cfed-wrap .cfed-textarea {
  white-space: pre-wrap;
  overflow-wrap: break-word;
}

.cfed-highlight,
.cfed-occurrences,
.cfed-squiggles {
  pointer-events: none;
  color: var(--text);
  background: transparent;
  z-index: 2;
  scrollbar-width: none;
}
.cfed-highlight::-webkit-scrollbar,
.cfed-occurrences::-webkit-scrollbar,
.cfed-squiggles::-webkit-scrollbar {
  display: none;
}
.cfed-highlight code,
.cfed-occurrences code,
.cfed-squiggles code {
  font: inherit;
  color: inherit;
  display: block;
}

.cfed-occurrences {
  z-index: 1;
  color: transparent;
  -webkit-text-fill-color: transparent;
}
.occ-match {
  background: var(--indigo-a5);
  outline: 1px solid var(--indigo-a7);
  border-radius: 2px;
}
.occ-active {
  background: var(--amber-a5);
  outline: 1px solid var(--amber-a8);
}

.cfed-multi-pill {
  position: absolute;
  top: 8px;
  right: 12px;
  z-index: 35;
  padding: 3px 9px;
  border-radius: 999px;
  background: var(--bg-surface);
  border: 1px solid var(--accent);
  color: var(--text);
  font-family: var(--font-mono);
  font-size: 10.5px;
  font-weight: 600;
  box-shadow: var(--shadow-pop);
  pointer-events: none;
}
.cfed-multi-pill[hidden] {
  display: none;
}

.cfed-squiggles {
  color: transparent;
  -webkit-text-fill-color: transparent;
}
.sq-error {
  text-decoration: underline wavy var(--red-9);
  text-underline-offset: 3px;
  text-decoration-thickness: 1.5px;
}
.sq-warning {
  text-decoration: underline wavy var(--amber-9);
  text-underline-offset: 3px;
  text-decoration-thickness: 1.4px;
}
.sq-unused {
  text-decoration: underline dotted var(--slate-11);
  text-underline-offset: 3px;
  text-decoration-thickness: 1.4px;
}
.sq-info {
  text-decoration: underline dotted var(--accent-text);
  text-underline-offset: 3px;
}

.cfed-diag-tooltip {
  position: absolute;
  z-index: 50;
  max-width: 340px;
  max-height: 120px;
  overflow-y: auto;
  word-break: break-word;
  padding: 5px 8px;
  background: var(--bg-surface);
  border: 1px solid var(--border-strong);
  border-radius: 7px;
  box-shadow: var(--shadow-pop);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 1.42;
  color: var(--text);
  pointer-events: none;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.cfed-diag-tooltip[hidden] {
  display: none;
}
.cfed-tip-row {
  display: flex;
  align-items: baseline;
  gap: 6px;
}
.cfed-tip-tag {
  font-size: 9.5px;
  font-weight: 700;
  text-transform: uppercase;
  padding: 0 4px;
  border-radius: 3px;
  flex-shrink: 0;
}
.cfed-tip-row.error .cfed-tip-tag { background: var(--red-soft); color: var(--red); }
.cfed-tip-row.warning .cfed-tip-tag { background: var(--amber-soft); color: var(--amber); }
.cfed-tip-row.unused .cfed-tip-tag { background: var(--bg-hover); color: var(--text-dim); }
.cfed-tip-row.info .cfed-tip-tag { background: var(--accent-soft); color: var(--accent); }
.cfed-tip-code {
  color: var(--text-muted);
}

.cfed-textarea {
  color: transparent;
  background: transparent;
  caret-color: transparent;
  resize: none;
  z-index: 3;
  -webkit-text-fill-color: transparent;
}
.cfed-reduced-motion .cfed-textarea {
  caret-color: var(--ed-caret);
}
.cfed-textarea::selection {
  background: var(--ed-selection);
  color: transparent;
  -webkit-text-fill-color: transparent;
}

.tok-kw { color: var(--tok-kw); }
.tok-prep { color: var(--tok-prep); }
.tok-ty { color: var(--tok-ty); }
.tok-fn { color: var(--tok-fn); }
.tok-str { color: var(--tok-str); }
.tok-num { color: var(--tok-num); }
.tok-com { color: var(--tok-com); font-style: italic; }
.tok-op { color: var(--tok-op); }
.tok-punc { color: var(--tok-punc); }
.tok-br-0 { color: var(--tok-br-0); }
.tok-br-1 { color: var(--tok-br-1); }
.tok-br-2 { color: var(--tok-br-2); }
.tok-bracket-match {
  background: var(--ed-bracket-bg);
  outline: 1px solid var(--ed-bracket-border);
  border-radius: 2px;
  color: var(--text);
}

/* Autocomplete popup */
.cfed-mirror {
  position: absolute;
  top: 0;
  left: 0;
  visibility: hidden;
  pointer-events: none;
  box-sizing: border-box;
  border: 0;
  z-index: -1;
}

.cfed-ac-popup {
  position: absolute;
  z-index: 45;
  min-width: 210px;
  max-height: 220px;
  overflow-y: auto;
  padding: 4px;
  background: var(--bg-surface);
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  box-shadow: var(--shadow-pop);
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.cfed-ac-popup[hidden] {
  display: none;
}

.cfed-ac-item {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 4px 7px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--text);
  font-family: var(--font-mono);
  font-size: 11.5px;
  text-align: left;
  cursor: pointer;
}
.cfed-ac-item:hover,
.cfed-ac-item.active {
  background: var(--accent-soft);
}

.cfed-ac-badge {
  width: 16px;
  height: 16px;
  border-radius: 4px;
  font-size: 9.5px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  background: var(--bg-hover);
  color: var(--text-dim);
}
.cfed-ac-badge.fn { background: var(--slate-a3); color: var(--tok-fn); }
.cfed-ac-badge.ty { background: var(--slate-a3); color: var(--tok-ty); }
.cfed-ac-badge.snip { background: var(--slate-a3); color: var(--green); }
.cfed-ac-badge.kw { background: var(--slate-a3); color: var(--tok-kw); }
.cfed-ac-badge.var { background: var(--slate-a3); color: var(--tok-num); }
.cfed-ac-badge.macro { background: var(--slate-a3); color: var(--tok-prep); }

.cfed-ac-label {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cfed-ac-detail {
  font-size: 10px;
  color: var(--text-muted);
  white-space: nowrap;
  max-width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
  flex-shrink: 0;
}

.cfed-findbar,
.cfed-gotobar,
.cfed-ac-popup {
  animation: cfse-pop 0.14s var(--ease-out-3);
}
`;
