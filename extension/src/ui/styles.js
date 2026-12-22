/**
 * Minimal stylesheet injected onto the Codeforces host page solely to keep the
 * problem statement cleanly reflowed on the left when split mode is active.
 */
export const HOST_PAGE_CSS = `
html.cfse-split-open {
  overflow-x: hidden !important;
}
html.cfse-split-open body {
  margin-right: var(--cfse-panel-width, 48vw) !important;
  width: auto !important;
  min-width: 0 !important;
  max-width: none !important;
  box-sizing: border-box !important;
}
html.cfse-split-open #body,
html.cfse-split-open #header,
html.cfse-split-open #footer,
html.cfse-split-open .second-level-menu,
html.cfse-split-open .menu-box,
html.cfse-split-open #pageContent {
  min-width: 0 !important;
  max-width: 100% !important;
  box-sizing: border-box !important;
}
html.cfse-split-open #body {
  margin: 0 auto !important;
  padding: 0 12px !important;
}
html.cfse-split-open.cfse-hide-sidebar #sidebar {
  display: none !important;
}
html.cfse-split-open.cfse-hide-sidebar #pageContent.content-with-sidebar {
  margin-right: 0 !important;
  width: 100% !important;
}
html.cfse-split-open .problem-statement {
  max-width: 100% !important;
  overflow-wrap: break-word !important;
}
html.cfse-split-open .problem-statement img {
  max-width: 100% !important;
  height: auto !important;
}
html.cfse-split-open .problem-statement .sample-tests pre,
html.cfse-split-open .problem-statement pre {
  overflow-x: auto !important;
  max-width: 100% !important;
}
html.cfse-split-open .menu-list-container {
  overflow-x: auto !important;
}
html.cfse-split-open .menu-list {
  white-space: nowrap !important;
}
html.cfse-resizing,
html.cfse-resizing * {
  user-select: none !important;
  cursor: col-resize !important;
}
html.cfse-resizing-row,
html.cfse-resizing-row * {
  user-select: none !important;
  cursor: row-resize !important;
}
#cfse-shadow-host {
  all: initial;
  position: fixed !important;
  top: 0 !important;
  right: 0 !important;
  height: 100vh !important;
  z-index: 2147483000 !important;
  pointer-events: none !important;
}
`;

/**
 * Fully encapsulated Shadow DOM stylesheet for the side editor panel.
 */
export const PANEL_CSS = `
:host {
  --bg: #0e1116;
  --bg-chrome: #131720;
  --bg-surface: #171c26;
  --bg-input: #0b0e13;
  --bg-hover: #1e2533;
  --border: #232b3b;
  --border-strong: #313c52;
  --text: #e5eaf2;
  --text-dim: #9aa7bc;
  --text-muted: #64748b;
  --accent: #3b82f6;
  --accent-hover: #2563eb;
  --accent-soft: rgba(59, 130, 246, 0.14);
  --green: #10b981;
  --green-hover: #059669;
  --green-soft: rgba(16, 185, 129, 0.15);
  --red: #f43f5e;
  --red-soft: rgba(244, 63, 94, 0.15);
  --amber: #f59e0b;
  --amber-soft: rgba(245, 158, 11, 0.15);
  --orange: #fb923c;
  --orange-soft: rgba(251, 146, 60, 0.15);
  --shadow: -8px 0 32px rgba(0, 0, 0, 0.42);
  --font-ui: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif;
  --font-mono: "JetBrains Mono", "Fira Code", "SF Mono", Menlo, Monaco, Consolas, monospace;
  --cfed-ligatures: contextual;
  --cfed-features: "liga" 1, "calt" 1;
  --cfse-font-size: 14px;
  font-family: var(--font-ui);
  font-size: 13px;
  color: var(--text);
  box-sizing: border-box;
}

:host([data-theme="light"]) {
  --bg: #fcfcfd;
  --bg-chrome: #f4f6f9;
  --bg-surface: #ffffff;
  --bg-input: #ffffff;
  --bg-hover: #eaedf3;
  --border: #dde2ea;
  --border-strong: #c5cedb;
  --text: #0f172a;
  --text-dim: #475569;
  --text-muted: #64748b;
  --accent: #2563eb;
  --accent-hover: #1d4ed8;
  --accent-soft: rgba(37, 99, 235, 0.1);
  --green: #059669;
  --green-hover: #047857;
  --green-soft: rgba(5, 150, 105, 0.12);
  --red: #e11d48;
  --red-soft: rgba(225, 29, 72, 0.1);
  --amber: #d97706;
  --amber-soft: rgba(217, 119, 6, 0.12);
  --orange: #ea580c;
  --orange-soft: rgba(234, 88, 12, 0.12);
  --shadow: -6px 0 24px rgba(15, 23, 42, 0.14);
}

*, *::before, *::after {
  box-sizing: border-box;
}

button, input, select, textarea {
  font-family: inherit;
  color: inherit;
}

.cfse-root {
  pointer-events: auto;
  position: fixed;
  top: 0;
  right: 0;
  height: 100vh;
  width: var(--cfse-width, 48vw);
  background: var(--bg);
  color: var(--text);
  border-left: 1px solid var(--border);
  box-shadow: var(--shadow);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  transition: transform 0.18s cubic-bezier(0.22, 1, 0.36, 1);
}

.cfse-root.collapsed {
  transform: translateX(100%);
  pointer-events: none;
  box-shadow: none;
}

/* Collapsed right-edge reopen tab */
.cfse-reopen-tab {
  pointer-events: auto;
  position: fixed;
  right: 0;
  top: 50%;
  transform: translateY(-50%);
  display: none;
  align-items: center;
  gap: 6px;
  padding: 10px 8px 10px 10px;
  background: var(--bg-chrome);
  color: var(--text);
  border: 1px solid var(--border-strong);
  border-right: none;
  border-radius: 10px 0 0 10px;
  box-shadow: -4px 4px 16px rgba(0, 0, 0, 0.3);
  cursor: pointer;
  font-size: 12px;
  font-weight: 600;
  writing-mode: vertical-rl;
  text-orientation: mixed;
  letter-spacing: 0.02em;
  transition: padding-right 0.14s, background 0.14s;
}
.cfse-reopen-tab.visible {
  display: flex;
}
.cfse-reopen-tab:hover {
  background: var(--bg-hover);
  padding-right: 11px;
}
.cfse-reopen-tab svg {
  width: 14px;
  height: 14px;
  transform: rotate(90deg);
  color: var(--accent);
}

/* Left drag handle */
.cfse-resize-x {
  position: absolute;
  left: -3px;
  top: 0;
  width: 7px;
  height: 100%;
  cursor: col-resize;
  z-index: 40;
}
.cfse-resize-x::after {
  content: "";
  position: absolute;
  left: 3px;
  top: 0;
  width: 2px;
  height: 100%;
  background: transparent;
  transition: background 0.12s;
}
.cfse-resize-x:hover::after,
.cfse-resize-x.dragging::after {
  background: var(--accent);
}

/* Top Toolbar */
.cfse-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 10px;
  height: 44px;
  min-height: 44px;
  background: var(--bg-chrome);
  border-bottom: 1px solid var(--border);
  flex-wrap: nowrap;
  overflow: hidden;
}

.cfse-header-left,
.cfse-header-right {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.cfse-brand {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.cfse-logo {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  background: var(--accent-soft);
  color: var(--accent);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.cfse-logo svg {
  width: 14px;
  height: 14px;
}

.cfse-prob-badge {
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 700;
  color: var(--text);
  letter-spacing: -0.01em;
  white-space: nowrap;
}

.cfse-limits {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-muted);
  background: var(--bg-surface);
  border: 1px solid var(--border);
  padding: 2px 6px;
  border-radius: 5px;
  white-space: nowrap;
}

.cfse-host-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--amber);
  flex-shrink: 0;
  cursor: pointer;
  border: none;
  padding: 0;
  transition: transform 0.12s;
}
.cfse-host-dot:hover {
  transform: scale(1.25);
}
.cfse-host-dot.ok { background: var(--green); }
.cfse-host-dot.err { background: var(--red); }

/* Sub-toolbar (Language, Templates, Actions) */
.cfse-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 6px 10px;
  background: var(--bg-surface);
  border-bottom: 1px solid var(--border);
  flex-wrap: wrap;
}

.cfse-toolbar-left,
.cfse-toolbar-right {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: nowrap;
}

.cfse-select {
  height: 28px;
  padding: 0 22px 0 8px;
  background: var(--bg-input);
  border: 1px solid var(--border-strong);
  border-radius: 6px;
  color: var(--text);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  outline: none;
}
.cfse-select:focus {
  border-color: var(--accent);
}

.cfse-btn {
  height: 28px;
  padding: 0 9px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  background: var(--bg-input);
  border: 1px solid var(--border-strong);
  border-radius: 6px;
  color: var(--text);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.12s, border-color 0.12s, opacity 0.12s;
}
.cfse-btn svg {
  width: 13px;
  height: 13px;
  flex-shrink: 0;
}
.cfse-btn:hover:not(:disabled) {
  background: var(--bg-hover);
  border-color: var(--text-muted);
}
.cfse-btn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}

.cfse-btn-icon {
  width: 28px;
  padding: 0;
}

.cfse-btn-ghost {
  background: transparent;
  border-color: transparent;
  color: var(--text-dim);
}
.cfse-btn-ghost:hover:not(:disabled) {
  background: var(--bg-hover);
  border-color: transparent;
  color: var(--text);
}

.cfse-btn-run {
  background: var(--green);
  border-color: var(--green);
  color: #ffffff;
  font-weight: 600;
  padding: 0 11px;
}
.cfse-btn-run:hover:not(:disabled) {
  background: var(--green-hover);
  border-color: var(--green-hover);
}

.cfse-btn-stop {
  background: var(--red);
  border-color: var(--red);
  color: #ffffff;
  font-weight: 600;
  padding: 0 11px;
}
.cfse-btn-stop:hover:not(:disabled) {
  background: #e11d48;
  border-color: #e11d48;
}

.cfse-btn-submit {
  background: var(--accent);
  border-color: var(--accent);
  color: #ffffff;
  font-weight: 600;
  padding: 0 11px;
}
.cfse-btn-submit:hover:not(:disabled) {
  background: var(--accent-hover);
  border-color: var(--accent-hover);
}

.cfse-btn-sm {
  height: 24px;
  padding: 0 7px;
  font-size: 11px;
  border-radius: 5px;
}
.cfse-btn-sm svg {
  width: 12px;
  height: 12px;
}

.cfse-btn-danger {
  color: var(--red);
}
.cfse-btn-danger:hover:not(:disabled) {
  background: var(--red-soft);
  border-color: var(--red);
}

.cfse-kbd {
  font-family: var(--font-mono);
  font-size: 9.5px;
  opacity: 0.72;
  padding: 0 3px;
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.14);
}

/* Host missing warning banner */
.cfse-banner {
  display: none;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 10px;
  background: var(--amber-soft);
  border-bottom: 1px solid rgba(245, 158, 11, 0.35);
  font-size: 11.5px;
  color: var(--text);
}
.cfse-banner.visible {
  display: flex;
}
.cfse-banner code {
  font-family: var(--font-mono);
  font-size: 10.5px;
  background: rgba(0, 0, 0, 0.2);
  padding: 2px 5px;
  border-radius: 4px;
  word-break: break-all;
}
:host([data-theme="light"]) .cfse-banner code {
  background: rgba(0, 0, 0, 0.08);
}

/* Editor container */
.cfse-editor-wrap {
  flex: 1 1 auto;
  min-height: 120px;
  position: relative;
  overflow: hidden;
  background: var(--bg);
}
.cfse-editor-wrap .cm-editor {
  height: 100%;
  width: 100%;
  outline: none;
}
.cfse-editor-wrap .cm-scroller {
  overflow: auto;
}

.cfse-save-indicator {
  font-size: 11px;
  color: var(--text-muted);
  white-space: nowrap;
  padding: 0 4px;
}

/* Horizontal drag splitter */
.cfse-resize-y {
  height: 5px;
  min-height: 5px;
  cursor: row-resize;
  background: var(--border);
  position: relative;
  transition: background 0.12s;
  z-index: 15;
}
.cfse-resize-y:hover,
.cfse-resize-y.dragging {
  background: var(--accent);
}

/* Bottom Test & Verdict Pane */
.cfse-bottom {
  height: var(--cfse-bottom-h, 270px);
  min-height: 110px;
  max-height: 70vh;
  background: var(--bg-chrome);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.cfse-bottom.minimized {
  height: 36px !important;
  min-height: 36px !important;
}

/* Status bar (local verdict + CF live verdict) */
.cfse-status-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 10px;
  height: 36px;
  min-height: 36px;
  background: var(--bg-surface);
  border-bottom: 1px solid var(--border);
  overflow: hidden;
}

.cfse-status-left,
.cfse-status-right {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  overflow: hidden;
}

.cfse-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 600;
  white-space: nowrap;
  text-decoration: none;
  border: 1px solid transparent;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}
.cfse-pill.idle {
  background: var(--bg-hover);
  color: var(--text-dim);
}
.cfse-pill.running {
  background: var(--accent-soft);
  color: var(--accent);
  border-color: rgba(59, 130, 246, 0.35);
}
.cfse-pill.ac {
  background: var(--green-soft);
  color: var(--green);
  border-color: rgba(16, 185, 129, 0.35);
}
.cfse-pill.wa,
.cfse-pill.ce {
  background: var(--red-soft);
  color: var(--red);
  border-color: rgba(244, 63, 94, 0.35);
}
.cfse-pill.tle,
.cfse-pill.mle,
.cfse-pill.ole {
  background: var(--amber-soft);
  color: var(--amber);
  border-color: rgba(245, 158, 11, 0.35);
}
.cfse-pill.re {
  background: var(--orange-soft);
  color: var(--orange);
  border-color: rgba(251, 146, 60, 0.35);
}

.cfse-metric {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-muted);
  white-space: nowrap;
}

.cfse-spinner {
  width: 10px;
  height: 10px;
  border: 1.8px solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  animation: cfse-spin 0.7s linear infinite;
  flex-shrink: 0;
}
@keyframes cfse-spin {
  to { transform: rotate(360deg); }
}

/* Test tabs strip */
.cfse-test-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 5px 10px;
  border-bottom: 1px solid var(--border);
  background: var(--bg-chrome);
  overflow-x: auto;
  flex-shrink: 0;
}

.cfse-tab {
  height: 25px;
  padding: 0 9px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-dim);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
}
.cfse-tab:hover {
  background: var(--bg-hover);
  color: var(--text);
}
.cfse-tab.active {
  background: var(--bg-surface);
  color: var(--text);
  border-color: var(--border-strong);
}

.cfse-tab-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--text-muted);
  opacity: 0.45;
  flex-shrink: 0;
}
.cfse-tab-dot.ac { background: var(--green); opacity: 1; }
.cfse-tab-dot.wa,
.cfse-tab-dot.ce { background: var(--red); opacity: 1; }
.cfse-tab-dot.tle,
.cfse-tab-dot.mle,
.cfse-tab-dot.ole { background: var(--amber); opacity: 1; }
.cfse-tab-dot.re { background: var(--orange); opacity: 1; }
.cfse-tab-dot.ran { background: var(--accent); opacity: 1; }
.cfse-tab-dot.running {
  background: transparent;
  border: 1.5px solid var(--accent);
  border-right-color: transparent;
  width: 8px;
  height: 8px;
  opacity: 1;
  animation: cfse-spin 0.7s linear infinite;
}

.cfse-tab-spacer {
  flex: 1;
}

/* Test case body */
.cfse-test-body {
  flex: 1 1 auto;
  overflow: auto;
  padding: 9px 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.cfse-test-meta-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.cfse-io-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.cfse-io-grid.stacked {
  grid-template-columns: 1fr;
}

.cfse-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.cfse-field-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
}

.cfse-label {
  font-size: 10.5px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--text-muted);
}

.cfse-textarea,
.cfse-pre {
  width: 100%;
  min-height: 62px;
  max-height: 280px;
  field-sizing: content;
  padding: 7px 9px;
  background: var(--bg-input);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text);
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.48;
  resize: vertical;
  outline: none;
  margin: 0;
  white-space: pre;
  overflow: auto;
  tab-size: 4;
}
.cfse-textarea:focus {
  border-color: var(--accent);
}
.cfse-pre {
  resize: none;
  white-space: pre-wrap;
  word-break: break-word;
}
.cfse-pre.err {
  border-color: rgba(244, 63, 94, 0.45);
  color: var(--red);
}
.cfse-pre.stderr {
  border-color: rgba(251, 146, 60, 0.4);
  color: var(--orange);
}

/* Diff Table */
.diff-wrap {
  border: 1px solid var(--border);
  border-radius: 6px;
  overflow: auto;
  background: var(--bg-input);
  max-height: 180px;
}
.diff-table {
  width: 100%;
  border-collapse: collapse;
  font-family: var(--font-mono);
  font-size: 11.5px;
  line-height: 1.45;
}
.diff-table th {
  position: sticky;
  top: 0;
  background: var(--bg-surface);
  color: var(--text-muted);
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  text-align: left;
  padding: 4px 8px;
  border-bottom: 1px solid var(--border);
}
.diff-table td {
  padding: 2px 8px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.08);
  vertical-align: top;
  white-space: pre-wrap;
  word-break: break-word;
}
.diff-ln {
  width: 30px;
  color: var(--text-muted);
  text-align: right;
  user-select: none;
  border-right: 1px solid var(--border);
}
.diff-wrap.diff-all-match {
  border-color: rgba(16, 185, 129, 0.48);
  background: rgba(16, 185, 129, 0.06);
}
.diff-wrap.diff-all-match th {
  background: rgba(16, 185, 129, 0.14);
  color: var(--green);
  border-bottom-color: rgba(16, 185, 129, 0.3);
}
.diff-wrap.diff-all-match .diff-eq td {
  background: rgba(16, 185, 129, 0.1);
  color: #6ee7b7;
}
.diff-wrap.diff-all-match .diff-eq .diff-ln {
  color: rgba(16, 185, 129, 0.85);
  border-right-color: rgba(16, 185, 129, 0.25);
}
:host([data-theme="light"]) .diff-wrap.diff-all-match .diff-eq td {
  color: #047857;
}
.diff-neq .diff-exp { background: rgba(16, 185, 129, 0.09); }
.diff-neq .diff-act { background: rgba(244, 63, 94, 0.11); }
.diff-mark {
  background: rgba(244, 63, 94, 0.34);
  color: inherit;
  border-radius: 2px;
  padding: 0 1px;
}
.diff-exp .diff-mark {
  background: rgba(16, 185, 129, 0.32);
}
.diff-mark-gap {
  display: inline-block;
  width: 6px;
}
.diff-empty {
  color: var(--text-muted);
  opacity: 0.5;
}
.diff-more {
  padding: 4px 8px;
  font-size: 11px;
  color: var(--text-muted);
}

/* Diagnostics list */
.cfse-diag-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.cfse-diag-item {
  display: flex;
  align-items: baseline;
  gap: 7px;
  padding: 5px 8px;
  background: var(--bg-input);
  border: 1px solid var(--border);
  border-left: 3px solid var(--red);
  border-radius: 5px;
  font-family: var(--font-mono);
  font-size: 11.5px;
  cursor: pointer;
  text-align: left;
  width: 100%;
}
.cfse-diag-item.warning {
  border-left-color: var(--amber);
}
.cfse-diag-item.info {
  border-left-color: var(--accent);
}
.cfse-diag-item:hover {
  background: var(--bg-hover);
}
.cfse-diag-loc {
  color: var(--accent);
  font-weight: 600;
  white-space: nowrap;
}

.cfse-empty {
  padding: 18px 12px;
  text-align: center;
  color: var(--text-muted);
  font-size: 12px;
}

/* Modals (Templates & Settings) */
.cfse-modal-backdrop {
  position: absolute;
  inset: 0;
  background: rgba(5, 8, 14, 0.65);
  backdrop-filter: blur(2px);
  display: none;
  align-items: center;
  justify-content: center;
  padding: 14px;
  z-index: 60;
}
.cfse-modal-backdrop.open {
  display: flex;
}

.cfse-modal {
  width: 100%;
  max-width: 680px;
  max-height: 90vh;
  background: var(--bg-chrome);
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  box-shadow: 0 20px 56px rgba(0, 0, 0, 0.55);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.cfse-modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 11px 14px;
  background: var(--bg-surface);
  border-bottom: 1px solid var(--border);
}
.cfse-modal-title {
  font-size: 13.5px;
  font-weight: 700;
  margin: 0;
}

.cfse-modal-body {
  padding: 12px 14px;
  overflow: auto;
  flex: 1 1 auto;
}

.cfse-tpl-layout {
  display: grid;
  grid-template-columns: 205px 1fr;
  gap: 12px;
  min-height: 330px;
}
.cfse-tpl-sidebar {
  display: flex;
  flex-direction: column;
  gap: 6px;
  border-right: 1px solid var(--border);
  padding-right: 10px;
}
.cfse-tpl-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  overflow: auto;
  max-height: 280px;
}
.cfse-tpl-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 7px 8px;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  text-align: left;
  cursor: pointer;
  width: 100%;
}
.cfse-tpl-item:hover {
  background: var(--bg-hover);
}
.cfse-tpl-item.active {
  background: var(--accent-soft);
  border-color: rgba(59, 130, 246, 0.35);
}
.cfse-tpl-name {
  font-size: 12px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cfse-tpl-meta {
  font-size: 10px;
  color: var(--text-muted);
  text-transform: uppercase;
}
.cfse-tpl-star {
  color: var(--amber);
  display: inline-flex;
  flex-shrink: 0;
}
.cfse-tpl-star svg {
  width: 12px;
  height: 12px;
}

.cfse-tpl-editor {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}
.cfse-input {
  height: 30px;
  padding: 0 9px;
  background: var(--bg-input);
  border: 1px solid var(--border-strong);
  border-radius: 6px;
  color: var(--text);
  font-size: 12.5px;
  outline: none;
  width: 100%;
}
.cfse-input:focus {
  border-color: var(--accent);
}
.cfse-tpl-code {
  min-height: 220px;
  flex: 1;
  font-size: 12px;
}
.cfse-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.cfse-hint {
  font-size: 11px;
  color: var(--text-muted);
  line-height: 1.45;
}
.cfse-hint code {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-dim);
  background: var(--bg-surface);
  padding: 1px 4px;
  border-radius: 3px;
}

/* Settings form */
.cfse-settings-grid {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.cfse-settings-section {
  background: var(--bg-surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.cfse-settings-title {
  font-size: 11.5px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--text-dim);
  margin: 0;
}
.cfse-setting-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.cfse-setting-label {
  font-size: 12px;
  color: var(--text);
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.cfse-setting-sub {
  font-size: 10.5px;
  color: var(--text-muted);
}
.cfse-setting-ctrl {
  width: 220px;
  max-width: 52%;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
}
.cfse-toggle {
  appearance: none;
  width: 34px;
  height: 19px;
  background: var(--border-strong);
  border-radius: 999px;
  position: relative;
  cursor: pointer;
  transition: background 0.14s;
  flex-shrink: 0;
}
.cfse-toggle::after {
  content: "";
  position: absolute;
  top: 2.5px;
  left: 2.5px;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: #ffffff;
  transition: transform 0.14s;
}
.cfse-toggle:checked {
  background: var(--accent);
}
.cfse-toggle:checked::after {
  transform: translateX(15px);
}

/* Toast notification */
.cfse-toast {
  position: absolute;
  bottom: 14px;
  right: 14px;
  padding: 7px 12px;
  background: var(--bg-surface);
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
  color: var(--text);
  font-size: 12px;
  font-weight: 500;
  opacity: 0;
  transform: translateY(8px);
  pointer-events: none;
  transition: opacity 0.16s, transform 0.16s;
  z-index: 90;
}
.cfse-toast.show {
  opacity: 1;
  transform: translateY(0);
}

/* ==================== Workspace & Sideways CPH Layout ==================== */
.cfse-workspace {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.cfse-root.layout-side .cfse-workspace {
  flex-direction: row;
}
.cfse-root.layout-side .cfse-bottom {
  order: 1;
  width: var(--cfse-side-w, 268px);
  min-width: 190px;
  max-width: 56%;
  height: auto;
  min-height: 0;
  max-height: none;
  border-right: none;
}
.cfse-root.layout-side .cfse-bottom.minimized {
  width: 34px !important;
  min-width: 34px !important;
  height: auto !important;
  min-height: 0 !important;
}
.cfse-root.layout-side .cfse-bottom.minimized .cfse-test-tabs,
.cfse-root.layout-side .cfse-bottom.minimized .cfse-test-body,
.cfse-root.layout-side .cfse-bottom.minimized .cfse-cph-footer,
.cfse-root.layout-side .cfse-bottom.minimized .cfse-status-left,
.cfse-root.layout-side .cfse-bottom.minimized #cfse-cf-status {
  display: none !important;
}
.cfse-root.layout-side .cfse-bottom.minimized .cfse-status-bar {
  padding: 0;
  justify-content: center;
}
.cfse-root.layout-side .cfse-resize-y {
  order: 2;
  width: 5px;
  min-width: 5px;
  height: auto;
  min-height: 0;
  cursor: col-resize;
}
.cfse-root.layout-side .cfse-editor-wrap {
  order: 3;
  min-width: 200px;
}
.cfse-root.layout-side .cfse-status-bar {
  height: auto;
  min-height: 36px;
  padding: 6px 8px;
  flex-wrap: wrap;
  gap: 5px;
}
.cfse-root.layout-side .cfse-test-tabs {
  display: none;
}
.cfse-root.layout-side .cfse-test-body {
  padding: 8px;
  gap: 8px;
}

/* CPH Judge Accordion Cards */
.cfse-cph-card {
  border: 1px solid var(--border);
  border-radius: 7px;
  background: var(--bg-surface);
  overflow: hidden;
  flex-shrink: 0;
}
.cfse-cph-card.open {
  border-color: var(--border-strong);
}
.cfse-cph-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 6px 8px;
  cursor: pointer;
  background: var(--bg-surface);
  user-select: none;
}
.cfse-cph-card-head:hover {
  background: var(--bg-hover);
}
.cfse-cph-card-title {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 12px;
  font-weight: 700;
  color: var(--text);
}
.cfse-cph-chev {
  font-size: 10px;
  color: var(--text-muted);
  width: 10px;
  text-align: center;
  flex-shrink: 0;
}
.cfse-cph-card-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}
.cfse-cph-run-icon {
  width: 24px;
  height: 22px;
  border-radius: 4px;
  border: 1px solid rgba(16, 185, 129, 0.55);
  background: rgba(16, 185, 129, 0.16);
  color: var(--green);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  padding: 0;
}
.cfse-cph-run-icon:hover {
  background: var(--green);
  color: #ffffff;
}
.cfse-cph-run-icon svg {
  width: 11px;
  height: 11px;
}
.cfse-cph-del-icon {
  width: 24px;
  height: 22px;
  border-radius: 4px;
  border: 1px solid rgba(244, 63, 94, 0.45);
  background: rgba(244, 63, 94, 0.14);
  color: var(--red);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  padding: 0;
}
.cfse-cph-del-icon:hover {
  background: var(--red);
  color: #ffffff;
}
.cfse-cph-del-icon svg {
  width: 11px;
  height: 11px;
}
.cfse-cph-card-body {
  padding: 7px 8px 9px;
  border-top: 1px solid var(--border);
  background: var(--bg-chrome);
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.cfse-cph-card-body .cfse-textarea,
.cfse-cph-card-body .cfse-pre {
  min-height: 44px;
  max-height: 460px;
  font-size: 11.5px;
  line-height: 1.48;
  padding: 6px 8px;
  field-sizing: content;
  flex: 0 0 auto;
}
.cfse-cph-card-body .cfse-textarea {
  height: auto;
  overflow-y: auto;
  overflow-x: auto;
}
.cfse-cph-card-body .diff-wrap {
  max-height: 460px;
}

.cfse-cph-footer {
  display: none;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  border-top: 1px solid var(--border);
  background: var(--bg-surface);
  flex-shrink: 0;
}
.cfse-root.layout-side .cfse-cph-footer {
  display: flex;
}
.cfse-cph-footer-row {
  display: flex;
  align-items: center;
  gap: 5px;
}
.cfse-cph-new-btn {
  width: 100%;
  height: 29px;
  background: #4e8a33;
  border-color: #4e8a33;
  color: #ffffff;
  font-weight: 600;
}
.cfse-cph-new-btn:hover:not(:disabled) {
  background: #41752a;
  border-color: #41752a;
}
.cfse-cph-runall-btn {
  flex: 1;
  height: 29px;
  background: var(--accent);
  border-color: var(--accent);
  color: #ffffff;
  font-weight: 600;
}
.cfse-cph-runall-btn:hover:not(:disabled) {
  background: var(--accent-hover);
  border-color: var(--accent-hover);
}

/* ==================== Zero-Dependency Code Editor ==================== */
:host {
  --tok-kw: #c084fc;
  --tok-prep: #fb7185;
  --tok-ty: #38bdf8;
  --tok-fn: #60a5fa;
  --tok-str: #86efac;
  --tok-num: #fbbf24;
  --tok-com: #5c6b82;
  --tok-op: #94a3b8;
  --tok-punc: #cbd5e1;
  --tok-br-0: #e5c07b;
  --tok-br-1: #c678dd;
  --tok-br-2: #61afef;
  --ed-active-line: rgba(148, 163, 184, 0.075);
  --ed-selection: rgba(59, 130, 246, 0.3);
  --ed-caret: #60a5fa;
  --ed-gutter-bg: #0c0f14;
  --ed-gutter-fg: #516077;
  --ed-gutter-active: #dbe4f0;
  --ed-bracket-bg: rgba(96, 165, 250, 0.24);
  --ed-bracket-border: rgba(96, 165, 250, 0.65);
}

:host([data-theme="light"]) {
  --tok-kw: #7c3aed;
  --tok-prep: #be123c;
  --tok-ty: #0369a1;
  --tok-fn: #1d4ed8;
  --tok-str: #15803d;
  --tok-num: #b45309;
  --tok-com: #64748b;
  --tok-op: #475569;
  --tok-punc: #334155;
  --tok-br-0: #b45309;
  --tok-br-1: #7c3aed;
  --tok-br-2: #0284c7;
  --ed-active-line: rgba(15, 23, 42, 0.045);
  --ed-selection: rgba(37, 99, 235, 0.2);
  --ed-caret: #2563eb;
  --ed-gutter-bg: #f3f5f8;
  --ed-gutter-fg: #94a3b8;
  --ed-gutter-active: #1e293b;
  --ed-bracket-bg: rgba(37, 99, 235, 0.14);
  --ed-bracket-border: rgba(37, 99, 235, 0.55);
}

.cfed-shell {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  position: relative;
  background: var(--bg);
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
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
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
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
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
  background: var(--bg-hover);
  border: 1px solid var(--border);
  border-radius: 4px;
  color: var(--text);
  font-size: 11px;
  cursor: pointer;
}
.cfed-find-btn:hover {
  border-color: var(--accent);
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
  border-right: 1px solid var(--border);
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
  background: var(--bg);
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
  background: rgba(244, 63, 94, 0.08);
}
.cfed-diag-band.warning {
  background: rgba(245, 158, 11, 0.06);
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
  background: rgba(59, 130, 246, 0.28);
  outline: 1px solid rgba(96, 165, 250, 0.55);
  border-radius: 2px;
}
.occ-active {
  background: rgba(250, 204, 21, 0.28);
  outline: 1px solid rgba(250, 204, 21, 0.72);
}
:host([data-theme="light"]) .occ-match {
  background: rgba(37, 99, 235, 0.18);
  outline-color: rgba(37, 99, 235, 0.48);
}
:host([data-theme="light"]) .occ-active {
  background: rgba(234, 179, 8, 0.28);
  outline-color: rgba(202, 138, 4, 0.75);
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
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.35);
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
  text-decoration: underline wavy #f43f5e;
  text-underline-offset: 3px;
  text-decoration-thickness: 1.5px;
}
.sq-warning {
  text-decoration: underline wavy #f59e0b;
  text-underline-offset: 3px;
  text-decoration-thickness: 1.4px;
}
.sq-unused {
  text-decoration: underline dotted rgba(226, 232, 240, 0.78);
  text-underline-offset: 3px;
  text-decoration-thickness: 1.4px;
}
:host([data-theme="light"]) .sq-unused {
  text-decoration-color: rgba(71, 85, 105, 0.78);
}
.sq-info {
  text-decoration: underline dotted #38bdf8;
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
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.42);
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
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.45);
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
.cfed-ac-item.active {
  outline: 1px solid rgba(59, 130, 246, 0.35);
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
.cfed-ac-badge.fn { background: rgba(96, 165, 250, 0.2); color: var(--tok-fn); }
.cfed-ac-badge.ty { background: rgba(56, 189, 248, 0.2); color: var(--tok-ty); }
.cfed-ac-badge.snip { background: rgba(16, 185, 129, 0.2); color: var(--green); }
.cfed-ac-badge.kw { background: rgba(192, 132, 252, 0.2); color: var(--tok-kw); }
.cfed-ac-badge.var { background: rgba(251, 191, 36, 0.18); color: var(--tok-num); }
.cfed-ac-badge.macro { background: rgba(251, 113, 133, 0.18); color: var(--tok-prep); }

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

/* Modal tabs (Templates / Snippets / Headers) */
.cfse-modal-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 14px 0;
  background: var(--bg-surface);
  border-bottom: 1px solid var(--border);
}
.cfse-modal-tab {
  padding: 7px 11px;
  border: none;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--text-dim);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.cfse-modal-tab:hover {
  color: var(--text);
}
.cfse-modal-tab.active {
  color: var(--accent);
  border-bottom-color: var(--accent);
}
.cfse-code-chip {
  font-family: var(--font-mono);
  font-size: 10.5px;
  background: var(--bg-input);
  border: 1px solid var(--border);
  padding: 2px 6px;
  border-radius: 4px;
  color: var(--text-dim);
  word-break: break-all;
}
.cfse-snip-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--bg-input);
}
.cfse-snip-prefixes {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.cfse-snip-prefix {
  font-family: var(--font-mono);
  font-size: 10.5px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--green-soft);
  color: var(--green);
}
.cfse-snip-preview {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-muted);
  white-space: pre;
  overflow: hidden;
  text-overflow: ellipsis;
  max-height: 54px;
  margin: 0;
}

/* Submission verdict actions & viewer modal */
.cfse-cf-wrap {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
  min-width: 0;
}
.cfse-sub-card {
  border: 1px solid var(--border);
  border-radius: 7px;
  background: var(--bg-surface);
  padding: 9px 10px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.cfse-sub-card.bad {
  border-color: rgba(244, 63, 94, 0.45);
}
.cfse-sub-card.ok {
  border-color: rgba(16, 185, 129, 0.38);
}
.cfse-sub-caption {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-dim);
}
.cfse-sub-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cfse-sub-source {
  max-height: 360px;
  font-size: 11.5px;
  white-space: pre;
  overflow: auto;
}
`;
