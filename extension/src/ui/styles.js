import { SCALES_DARK, SCALES_LIGHT, EASINGS } from './tokens.js';
import { EDITOR_CSS } from './editorStyles.js';

/** Fully encapsulated Shadow DOM stylesheet for the side editor panel. */
const CHROME_CSS = `
:host {
  ${SCALES_DARK}
  ${EASINGS}
  --bg: var(--slate-1);
  --bg-surface: var(--slate-2);
  --bg-raised: var(--slate-3);
  --bg-input: var(--slate-1);
  --bg-hover: var(--slate-a4);
  --border: var(--slate-5);
  --border-strong: var(--slate-6);
  --text: var(--slate-12);
  --text-dim: var(--slate-11);
  --text-muted: var(--slate-10);
  --accent: var(--indigo-9);
  --accent-hover: var(--indigo-10);
  --accent-text: var(--indigo-11);
  --accent-soft: var(--indigo-a3);
  --green: var(--green-11);
  --green-soft: var(--green-a3);
  --red: var(--red-11);
  --red-soft: var(--red-a3);
  --amber: var(--amber-11);
  --amber-soft: var(--amber-a3);
  --orange: var(--orange-11);
  --orange-soft: var(--orange-a3);
  --shadow-pop: 0 0 0 1px var(--slate-a3), 0 12px 32px rgba(0, 0, 0, 0.5);
  --font-ui: -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif;
  --font-mono: "JetBrains Mono", "Fira Code", "SF Mono", Menlo, Monaco, Consolas, monospace;
  --cfed-ligatures: contextual;
  --cfed-features: "liga" 1, "calt" 1;
  --cfse-font-size: 14px;
}
:host([data-theme="light"]) {
  ${SCALES_LIGHT}
  --bg: var(--slate-2);
  --bg-surface: #fff;
  --bg-raised: var(--slate-2);
  --bg-input: var(--slate-1);
  --shadow-pop: 0 0 0 1px var(--slate-a3), 0 12px 32px rgba(28, 32, 36, 0.16);
}

*, *::before, *::after {
  box-sizing: border-box;
}
button, input, select, textarea {
  font-family: inherit;
  color: inherit;
}
:focus-visible {
  outline: 2px solid var(--indigo-8);
  outline-offset: 1px;
}
* {
  scrollbar-width: thin;
  scrollbar-color: var(--slate-6) transparent;
}

@keyframes cfse-spin {
  to { transform: rotate(360deg); }
}
@keyframes cfse-fade {
  from { opacity: 0; }
}
@keyframes cfse-pop {
  from { opacity: 0; transform: translateY(-4px) scale(0.98); }
}
@keyframes cfse-rise {
  from { opacity: 0; transform: translateY(12px) scale(0.98); }
}
@keyframes cfse-reveal {
  from { opacity: 0; transform: translateY(-4px); }
}

/* The page rule on #cfse-shadow-host ("all: initial") outranks :host, so
   inherited text styles have to be set on elements inside the shadow tree. */
.cfse-root,
.cfse-reopen-tab {
  font-family: var(--font-ui);
  font-size: 13px;
  line-height: 1.4;
  color: var(--text);
  -webkit-font-smoothing: antialiased;
}

.cfse-root {
  pointer-events: auto;
  position: fixed;
  top: 0;
  right: 0;
  height: 100vh;
  width: var(--cfse-width, 48vw);
  padding: 0 8px 8px;
  background: var(--bg);
  border-left: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  container: cfse-panel / inline-size;
  transition: transform 0.28s var(--ease-out-4), visibility 0s;
}
.cfse-root.collapsed {
  transform: translateX(100%);
  visibility: hidden;
  pointer-events: none;
  transition: transform 0.2s var(--ease-out-3), visibility 0s 0.2s;
}

/* Collapsed right-edge reopen tab */
.cfse-reopen-tab {
  pointer-events: auto;
  position: fixed;
  right: 0;
  top: 50%;
  translate: 0 -50%;
  display: none;
  align-items: center;
  gap: 8px;
  padding: 12px 8px;
  background: var(--bg-raised);
  border: 1px solid var(--border-strong);
  border-right: none;
  border-radius: 10px 0 0 10px;
  cursor: pointer;
  font-size: 12px;
  font-weight: 500;
  writing-mode: vertical-rl;
  transition: padding-right 0.16s var(--ease-out-3);
}
.cfse-reopen-tab.visible {
  display: flex;
  animation: cfse-fade 0.2s 0.12s backwards;
}
.cfse-reopen-tab:hover {
  padding-right: 13px;
}

/* Left drag handle */
.cfse-resize-x {
  position: absolute;
  left: 0;
  top: 0;
  width: 7px;
  height: 100%;
  cursor: col-resize;
  z-index: 40;
}
.cfse-resize-x::after {
  content: "";
  position: absolute;
  left: 0;
  top: 0;
  width: 2px;
  height: 100%;
  transition: background 0.12s;
}
.cfse-resize-x:hover::after,
.cfse-resize-x.dragging::after {
  background: var(--accent);
}

/* Header */
.cfse-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  height: 48px;
  min-height: 48px;
  padding: 0 0 0 8px;
}
.cfse-header-left,
.cfse-header-right {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.cfse-header-right {
  flex-shrink: 0;
  gap: 6px;
}
.cfse-icon-group {
  display: flex;
  margin-right: 4px;
}

/* Three bars, after the Codeforces mark */
.cfse-bars {
  display: inline-flex;
  align-items: flex-end;
  gap: 2px;
  height: 15px;
  flex-shrink: 0;
}
.cfse-bars i {
  width: 4px;
  border-radius: 1.5px;
}
.cfse-bars i:nth-child(1) { height: 9px; background: #f7c843; }
.cfse-bars i:nth-child(2) { height: 15px; background: #2f8fce; }
.cfse-bars i:nth-child(3) { height: 11px; background: #c8232c; }
.cfse-reopen-tab .cfse-bars {
  writing-mode: horizontal-tb;
}

.cfse-prob-badge {
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cfse-limits,
.cfse-metric {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--text-dim);
  white-space: nowrap;
}
.cfse-host-dot {
  position: relative;
  width: 20px;
  height: 20px;
  flex-shrink: 0;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: none;
  cursor: pointer;
}
.cfse-host-dot::before {
  content: "";
  position: absolute;
  inset: 6.5px;
  border-radius: 50%;
  background: var(--amber-9);
}
.cfse-host-dot:hover { background: var(--bg-hover); }
.cfse-host-dot.ok::before { background: var(--green-9); }
.cfse-host-dot.err::before { background: var(--red-9); }

/* Controls */
.cfse-select {
  appearance: none;
  height: 28px;
  padding: 0 24px 0 9px;
  background:
    linear-gradient(45deg, transparent 50%, var(--text-dim) 50%) calc(100% - 13px) 12px / 4px 4px no-repeat,
    linear-gradient(-45deg, transparent 50%, var(--text-dim) 50%) calc(100% - 9px) 12px / 4px 4px no-repeat,
    var(--bg-input);
  border: 1px solid var(--border-strong);
  border-radius: 7px;
  font-size: 12.5px;
  cursor: pointer;
  text-overflow: ellipsis;
  max-width: 100%;
}
.cfse-select option {
  background: var(--bg-raised);
}
.cfse-select:hover {
  border-color: var(--slate-7);
}
.cfse-toolbar .cfse-select {
  field-sizing: content;
  border-color: transparent;
  background-color: transparent;
  font-weight: 500;
}
.cfse-toolbar .cfse-select:hover {
  background-color: var(--bg-hover);
}

.cfse-btn {
  height: 28px;
  padding: 0 10px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  flex-shrink: 0;
  background: var(--slate-a3);
  border: 1px solid transparent;
  border-radius: 7px;
  color: var(--text);
  font-size: 12.5px;
  font-weight: 500;
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.12s, color 0.12s, transform 0.12s var(--ease-out-3);
}
.cfse-btn svg {
  width: 15px;
  height: 15px;
  flex-shrink: 0;
}
.cfse-btn:hover:not(:disabled) {
  background: var(--slate-a5);
}
.cfse-btn:active:not(:disabled) {
  transform: scale(0.97);
}
.cfse-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.cfse-btn-icon {
  width: 28px;
  padding: 0;
}
.cfse-btn-ghost {
  background: transparent;
  color: var(--text-dim);
}
.cfse-btn-ghost:hover:not(:disabled) {
  background: var(--bg-hover);
  color: var(--text);
}
.cfse-btn-run svg {
  width: 13px;
  height: 13px;
  color: var(--green);
}
.cfse-btn-stop {
  background: var(--red-soft);
  color: var(--red);
}
.cfse-btn-stop:hover:not(:disabled) {
  background: var(--red-a5);
}
.cfse-btn-stop svg {
  width: 11px;
  height: 11px;
}
.cfse-btn-submit {
  background: var(--accent);
  color: #fff;
}
.cfse-btn-submit:hover:not(:disabled) {
  background: var(--accent-hover);
}
.cfse-header .cfse-btn-run,
.cfse-header .cfse-btn-stop {
  min-width: 82px;
}
.cfse-btn-sm {
  height: 25px;
  padding: 0 8px;
  font-size: 12px;
  border-radius: 6px;
}
.cfse-btn-sm svg {
  width: 13px;
  height: 13px;
}
.cfse-btn-sm.cfse-btn-icon {
  width: 25px;
  padding: 0;
}
.cfse-btn-danger:hover:not(:disabled) {
  background: var(--red-soft);
  color: var(--red);
}
.cfse-kbd {
  font-size: 11px;
  opacity: 0.65;
}

/* Runner offline banner */
.cfse-banner {
  display: none;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 8px;
  padding: 8px 8px 8px 12px;
  background: var(--amber-soft);
  border-radius: 10px;
  font-size: 12px;
}
.cfse-banner.visible {
  display: flex;
  animation: cfse-reveal 0.2s var(--ease-out-3);
}
.cfse-banner code {
  font-family: var(--font-mono);
  font-size: 11px;
  word-break: break-all;
}

/* Workspace: tests pane + editor pane, as two cards */
.cfse-workspace {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.cfse-editor-pane,
.cfse-bottom {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--bg-surface);
  border: 1px solid var(--border);
  border-radius: 10px;
}
.cfse-editor-pane {
  flex: 1 1 0;
  min-width: 0;
  min-height: 120px;
}
.cfse-toolbar,
.cfse-status-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  height: 38px;
  min-height: 38px;
  padding: 0 5px;
  border-bottom: 1px solid var(--border);
}
.cfse-toolbar-left,
.cfse-toolbar-right,
.cfse-status-left,
.cfse-status-right {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}
.cfse-status-bar {
  padding-left: 10px;
}
.cfse-status-left {
  gap: 8px;
}
.cfse-pane-title {
  font-size: 12.5px;
  font-weight: 600;
}
.cfse-save-indicator {
  padding: 0 4px;
  font-size: 12px;
  color: var(--text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cfse-editor-wrap {
  flex: 1 1 auto;
  min-height: 0;
  position: relative;
  overflow: hidden;
}

/* The gap between the cards is the splitter */
.cfse-resize-y {
  position: relative;
  flex: 0 0 8px;
  cursor: row-resize;
  z-index: 15;
}
.cfse-resize-y::after {
  content: "";
  position: absolute;
  inset: 0;
  margin: auto;
  width: 32px;
  height: 3px;
  border-radius: 2px;
  background: var(--slate-6);
  transition: background 0.12s;
}
.cfse-resize-y:hover::after,
.cfse-resize-y.dragging::after {
  background: var(--accent);
}

.cfse-bottom {
  flex-shrink: 0;
  height: var(--cfse-bottom-h, 270px);
  min-height: 110px;
  max-height: 70vh;
}
.cfse-bottom.minimized {
  height: 40px !important;
  min-height: 40px !important;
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
}
.cfse-root.layout-side .cfse-resize-y {
  order: 2;
  cursor: col-resize;
}
.cfse-root.layout-side .cfse-resize-y::after {
  width: 3px;
  height: 32px;
}
.cfse-root.layout-side .cfse-editor-pane {
  order: 3;
  min-width: 200px;
}
.cfse-root.layout-side .cfse-bottom.minimized {
  width: 38px !important;
  min-width: 38px !important;
  height: auto !important;
}
.cfse-root.layout-side .cfse-bottom.minimized :is(.cfse-test-tabs, .cfse-test-body, .cfse-cph-footer, .cfse-status-left, #cfse-cf-status) {
  display: none !important;
}
.cfse-root.layout-side .cfse-bottom.minimized .cfse-status-bar {
  padding: 0;
  justify-content: center;
  border: 0;
}
/* The pane is narrow here, so the Codeforces verdict wraps to its own line */
.cfse-root.layout-side .cfse-status-bar {
  height: auto;
  flex-wrap: wrap;
  gap: 0 8px;
}
.cfse-root.layout-side .cfse-status-left {
  flex: 1;
  height: 37px;
}
.cfse-root.layout-side .cfse-status-right {
  display: contents;
}
.cfse-root.layout-side #cfse-cf-status:not(:empty) {
  order: 3;
  flex: 0 0 100%;
  padding: 0 0 7px;
}
.cfse-root.layout-side .cfse-test-tabs {
  display: none;
}

/* Verdicts */
.cfse-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  min-width: 0;
  padding: 2px 8px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  background: var(--slate-a3);
  color: var(--text-dim);
}
.cfse-pill > span:last-child {
  overflow: hidden;
  text-overflow: ellipsis;
}
.cfse-pill.idle {
  padding: 0;
  background: none;
  font-weight: 500;
}
.cfse-pill.running { background: var(--accent-soft); color: var(--accent-text); }
.cfse-pill.ac { background: var(--green-soft); color: var(--green); }
.cfse-pill:is(.wa, .ce) { background: var(--red-soft); color: var(--red); }
.cfse-pill:is(.tle, .mle, .ole) { background: var(--amber-soft); color: var(--amber); }
.cfse-pill.re { background: var(--orange-soft); color: var(--orange); }
.cfse-pill.landed {
  animation: cfse-land 0.45s var(--ease-spring-2);
}
@keyframes cfse-land {
  from { transform: scale(0.8); }
}
.cfse-verdict {
  font-size: 12px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  color: var(--text-dim);
}
.cfse-verdict.ac { color: var(--green); }
.cfse-verdict:is(.wa, .ce) { color: var(--red); }
.cfse-verdict:is(.tle, .mle, .ole) { color: var(--amber); }
.cfse-verdict.re { color: var(--orange); }

.cfse-spinner,
.cfse-tab-dot.running {
  width: 10px;
  height: 10px;
  border: 1.5px solid var(--accent-text);
  border-right-color: transparent;
  border-radius: 50%;
  background: transparent;
  animation: cfse-spin 0.7s linear infinite;
  flex-shrink: 0;
}
.cfse-cf-wrap {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  max-width: 100%;
}

/* Bottom layout tabs */
.cfse-test-tabs {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 5px;
  overflow-x: auto;
  flex-shrink: 0;
}
.cfse-tab {
  height: 26px;
  padding: 0 9px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border-radius: 6px;
  border: 0;
  background: transparent;
  color: var(--text-dim);
  font-size: 12.5px;
  cursor: pointer;
  white-space: nowrap;
}
.cfse-tab:hover {
  background: var(--slate-a3);
}
.cfse-tab.active {
  background: var(--slate-a4);
  color: var(--text);
}
.cfse-tab-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--slate-7);
  flex-shrink: 0;
}
.cfse-tab-dot.ac { background: var(--green-9); }
.cfse-tab-dot:is(.wa, .ce) { background: var(--red-9); }
.cfse-tab-dot:is(.tle, .mle, .ole) { background: var(--amber-9); }
.cfse-tab-dot.re { background: var(--orange-9); }
.cfse-tab-dot.ran { background: var(--indigo-9); }
.cfse-tab-spacer {
  flex: 1;
}

/* Test cases */
.cfse-test-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.cfse-root.layout-side .cfse-test-body {
  padding: 0;
  gap: 0;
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
  gap: 10px;
}
.cfse-io-grid.stacked {
  grid-template-columns: 1fr;
}
.cfse-cph-card {
  flex-shrink: 0;
  border-bottom: 1px solid var(--border);
}
.cfse-cph-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  height: 38px;
  padding: 0 6px 0 8px;
  cursor: pointer;
  user-select: none;
}
.cfse-cph-card-head:hover {
  background: var(--slate-a2);
}
.cfse-cph-card-title {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-weight: 500;
  white-space: nowrap;
}
.cfse-cph-chev {
  display: inline-flex;
  color: var(--text-muted);
  transition: transform 0.16s var(--ease-out-3);
}
.cfse-cph-chev svg {
  width: 14px;
  height: 14px;
}
.cfse-cph-card.open .cfse-cph-chev {
  transform: rotate(90deg);
}
.cfse-cph-card-actions {
  display: flex;
  gap: 2px;
  opacity: 0.6;
  transition: opacity 0.12s;
}
.cfse-cph-card-head:hover .cfse-cph-card-actions,
.cfse-cph-card-actions:focus-within {
  opacity: 1;
}
.cfse-cph-card-body {
  padding: 2px 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.cfse-cph-card.just-opened .cfse-cph-card-body {
  animation: cfse-reveal 0.18s var(--ease-out-3);
}
.cfse-cph-card-body .cfse-textarea,
.cfse-cph-card-body .cfse-pre {
  min-height: 36px;
  max-height: 460px;
  flex: 0 0 auto;
}
.cfse-cph-card-body .diff-wrap {
  max-height: 460px;
}
.cfse-cph-footer {
  display: none;
  align-items: center;
  gap: 4px;
  padding: 5px;
  border-top: 1px solid var(--border);
  flex-shrink: 0;
}
.cfse-root.layout-side .cfse-cph-footer {
  display: flex;
}
.cfse-cph-new-btn {
  flex: 1;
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
  min-height: 25px;
}
.cfse-label {
  font-size: 12px;
  color: var(--text-dim);
}
.cfse-textarea,
.cfse-pre {
  width: 100%;
  min-height: 62px;
  max-height: 280px;
  field-sizing: content;
  margin: 0;
  padding: 7px 10px;
  background: var(--bg-input);
  border: 1px solid var(--border);
  border-radius: 7px;
  color: var(--text);
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.55;
  resize: none;
  white-space: pre;
  overflow: auto;
  tab-size: 4;
}
.cfse-textarea:focus,
.cfse-input:focus {
  outline: none;
  border-color: var(--indigo-8);
}
.cfse-textarea::placeholder,
.cfse-input::placeholder {
  color: var(--text-muted);
}
.cfse-pre {
  white-space: pre-wrap;
  word-break: break-word;
}
.cfse-pre.err {
  background: var(--red-a2);
  border-color: var(--red-a5);
}
.cfse-pre.stderr {
  color: var(--text-dim);
}

/* Diff */
.diff-wrap {
  border: 1px solid var(--border);
  border-radius: 7px;
  overflow: auto;
  background: var(--bg-input);
  max-height: 180px;
}
.diff-table {
  width: 100%;
  border-collapse: collapse;
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.55;
}
.diff-table th {
  position: sticky;
  top: 0;
  padding: 5px 8px;
  background: var(--bg-raised);
  color: var(--text-dim);
  font-family: var(--font-ui);
  font-size: 11.5px;
  font-weight: 500;
  text-align: left;
}
.diff-table td {
  padding: 1px 8px;
  vertical-align: top;
  white-space: pre-wrap;
  word-break: break-word;
}
.diff-table .diff-ln {
  width: 28px;
  padding-right: 4px;
  color: var(--text-muted);
  text-align: right;
  user-select: none;
}
.diff-all-match {
  border-color: var(--green-a6);
}
.diff-all-match .diff-eq td {
  background: var(--green-a2);
}
.diff-neq .diff-exp { background: var(--green-a3); }
.diff-neq .diff-act { background: var(--red-a3); }
.diff-mark {
  padding: 0 1px;
  border-radius: 3px;
  background: var(--red-a6);
  color: inherit;
}
.diff-exp .diff-mark { background: var(--green-a6); }
.diff-mark-gap {
  display: inline-block;
  width: 6px;
}
.diff-empty,
.diff-more {
  color: var(--text-muted);
}
.diff-more {
  padding: 4px 8px;
  font-size: 12px;
}

/* Diagnostics */
.cfse-diag-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.cfse-diag-item {
  display: flex;
  align-items: baseline;
  gap: 8px;
  width: 100%;
  padding: 6px 10px;
  background: var(--red-a2);
  border: 0;
  border-radius: 7px;
  font-size: 12px;
  text-align: left;
  overflow-wrap: anywhere;
  cursor: pointer;
}
.cfse-diag-item.warning { background: var(--amber-a2); }
.cfse-diag-item.info { background: var(--slate-a2); }
.cfse-diag-item:hover { background: var(--slate-a4); }
.cfse-diag-loc {
  font-family: var(--font-mono);
  color: var(--red);
  white-space: nowrap;
}
.warning .cfse-diag-loc { color: var(--amber); }
.info .cfse-diag-loc { color: var(--accent-text); }

.cfse-empty {
  padding: 24px 16px;
  text-align: center;
  color: var(--text-dim);
  font-size: 12.5px;
}

/* Dialogs */
.cfse-modal-backdrop {
  position: absolute;
  inset: 0;
  background: rgba(0, 0, 0, 0.5);
  display: none;
  align-items: center;
  justify-content: center;
  padding: 16px;
  z-index: 60;
}
.cfse-modal-backdrop.open {
  display: flex;
  animation: cfse-fade 0.15s;
}
.cfse-modal {
  width: 100%;
  max-width: 720px;
  max-height: 90vh;
  background: var(--bg-surface);
  border-radius: 14px;
  box-shadow: var(--shadow-pop);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.cfse-modal-backdrop.open .cfse-modal {
  animation: cfse-rise 0.24s var(--ease-out-4);
}
.cfse-modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 12px 12px 20px;
}
.cfse-modal-title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}
.cfse-modal-body {
  padding: 16px 20px 20px;
  overflow: auto;
  flex: 1 1 auto;
  border-top: 1px solid var(--border);
}
.cfse-modal-tabs {
  display: flex;
  gap: 18px;
  padding: 0 20px;
}
.cfse-modal-tab {
  padding: 4px 0 9px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--text-dim);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}
.cfse-modal-tab:hover {
  color: var(--text);
}
.cfse-modal-tab.active {
  color: var(--text);
  border-bottom-color: var(--accent);
}

.cfse-tpl-layout {
  display: grid;
  grid-template-columns: 200px minmax(0, 1fr);
  gap: 20px;
  min-height: 340px;
}
.cfse-tpl-sidebar,
.cfse-tpl-editor {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}
.cfse-tpl-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  overflow: auto;
  max-height: 280px;
}
.cfse-tpl-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  width: 100%;
  padding: 7px 10px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  text-align: left;
  cursor: pointer;
}
.cfse-tpl-item:hover {
  background: var(--slate-a3);
}
.cfse-tpl-item.active {
  background: var(--accent-soft);
}
.cfse-tpl-name {
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cfse-tpl-meta {
  font-size: 12px;
  color: var(--text-dim);
}
.cfse-tpl-star {
  display: inline-flex;
  color: var(--amber);
}
.cfse-tpl-star svg {
  width: 13px;
  height: 13px;
}
.cfse-tpl-code {
  min-height: 220px;
  flex: 1;
}
.cfse-input {
  height: 30px;
  width: 100%;
  min-width: 0;
  padding: 0 10px;
  background: var(--bg-input);
  border: 1px solid var(--border-strong);
  border-radius: 7px;
  font-size: 13px;
}
.cfse-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.cfse-hint {
  font-size: 12px;
  color: var(--text-dim);
  line-height: 1.5;
}
.cfse-root :is(.cfse-hint, .cfse-setting-label, .cfse-empty) code,
.cfse-code-chip {
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--slate-a3);
  font-family: var(--font-mono);
  font-size: 11px;
  word-break: break-all;
}
.cfse-snip-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 2px;
  border-bottom: 1px solid var(--border);
}
.cfse-snip-prefixes {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.cfse-snip-prefix {
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--accent-soft);
  color: var(--accent-text);
  font-family: var(--font-mono);
  font-size: 12px;
}
.cfse-snip-preview {
  margin: 0;
  max-height: 54px;
  overflow: hidden;
  color: var(--text-dim);
  font-family: var(--font-mono);
  font-size: 11px;
  white-space: pre;
}

/* Settings */
.cfse-settings-grid {
  display: flex;
  flex-direction: column;
  gap: 28px;
}
.cfse-settings-section {
  display: flex;
  flex-direction: column;
}
.cfse-settings-title {
  margin: 0 0 4px;
  font-size: 14px;
  font-weight: 600;
}
.cfse-setting-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-height: 44px;
  padding: 7px 0;
  border-bottom: 1px solid var(--slate-a3);
}
.cfse-setting-row:last-child {
  border-bottom: 0;
}
.cfse-setting-label {
  min-width: 0;
}
.cfse-setting-sub {
  display: block;
  font-size: 12px;
  color: var(--text-dim);
}
.cfse-setting-ctrl {
  width: 230px;
  max-width: 52%;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
}
.cfse-toggle {
  appearance: none;
  position: relative;
  width: 34px;
  height: 20px;
  margin: 0;
  flex-shrink: 0;
  background: var(--slate-7);
  border-radius: 999px;
  cursor: pointer;
  transition: background 0.16s;
}
.cfse-toggle::after {
  content: "";
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #fff;
  transition: transform 0.3s var(--ease-spring-2);
}
.cfse-toggle:checked {
  background: var(--accent);
}
.cfse-toggle:checked::after {
  transform: translateX(14px);
}

/* Submission viewer */
.cfse-sub-list {
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.cfse-sub-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cfse-sub-caption {
  font-size: 12.5px;
  font-weight: 500;
}
.cfse-sub-card.bad .cfse-sub-caption { color: var(--red); }
.cfse-sub-card.ok .cfse-sub-caption { color: var(--green); }
.cfse-sub-source {
  max-height: 360px;
  white-space: pre;
}

/* Toast */
.cfse-toast {
  position: absolute;
  bottom: 24px;
  left: 50%;
  max-width: calc(100% - 32px);
  padding: 8px 14px;
  background: var(--slate-12);
  border-radius: 9px;
  color: var(--slate-1);
  font-size: 12.5px;
  font-weight: 500;
  opacity: 0;
  transform: translate(-50%, 12px);
  pointer-events: none;
  transition: opacity 0.16s, transform 0.4s var(--ease-spring-2);
  z-index: 90;
}
.cfse-toast.show {
  opacity: 1;
  transform: translate(-50%, 0);
}

/* Shed detail as the panel narrows */
@container cfse-panel (max-width: 720px) {
  .cfse-kbd,
  .cfse-limits,
  .cfse-toolbar .cfse-btn span { display: none; }
  .cfse-toolbar .cfse-btn { width: 28px; padding: 0; }
}
@container cfse-panel (max-width: 520px) {
  .cfse-header .cfse-btn:is(.cfse-btn-run, .cfse-btn-stop) { min-width: 0; }
  .cfse-prob-title,
  .cfse-save-indicator { display: none; }
  .cfse-tpl-layout { grid-template-columns: minmax(0, 1fr); }
}

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
  }
  .cfse-spinner,
  .cfse-tab-dot.running {
    animation-duration: 1.4s !important;
  }
}
`;

export const PANEL_CSS = CHROME_CSS + EDITOR_CSS;
