import { SCALES_DARK, SCALES_LIGHT } from './tokens.js';

/** Keeps the problem statement reflowed on the left while the panel is open. */
const REFLOW_CSS = `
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
 * Optional Codeforces page theme ("Match Codeforces page to editor").
 * Active only while the split view is open, so closing the panel always
 * returns the untouched site.
 */
const RESTYLE_CSS = `
html.cfse-restyle {
  ${SCALES_DARK}
  color-scheme: dark;
  background: var(--slate-1) !important;
}
html.cfse-restyle[data-cfse-theme="light"] {
  ${SCALES_LIGHT}
  color-scheme: light;
  background: var(--slate-2) !important;
}
html.cfse-restyle body {
  background: transparent !important;
  color: var(--slate-12) !important;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important;
}
html.cfse-restyle #body {
  padding: 0 24px !important;
}
html.cfse-restyle #body a:not([class*="user-"]) {
  color: var(--indigo-11) !important;
}

/* Site header and navigation */
html.cfse-restyle #header {
  padding: 10px 0 6px !important;
  color: var(--slate-9) !important;
}
html.cfse-restyle #header img[alt="Codeforces"] {
  height: 44px !important;
}
html.cfse-restyle:not([data-cfse-theme="light"]) #header img[alt="Codeforces"],
html.cfse-restyle:not([data-cfse-theme="light"]) .problem-statement img.tex-formula {
  filter: invert(1) hue-rotate(180deg);
}
html.cfse-restyle .menu-box {
  height: auto !important;
  padding: 0 !important;
  background: transparent !important;
  border: 0 !important;
  border-bottom: 1px solid var(--slate-5) !important;
  border-radius: 0 !important;
  box-shadow: none !important;
}
html.cfse-restyle .menu-list-container {
  scrollbar-width: none;
}
html.cfse-restyle .menu-box form,
html.cfse-restyle .menu-list-container > br {
  display: none !important;
}
html.cfse-restyle .menu-box .menu-list {
  display: flex !important;
  float: none !important;
  gap: 18px;
  margin: 0 !important;
  padding: 0 !important;
}
html.cfse-restyle .menu-box .menu-list li {
  float: none !important;
  margin: 0 !important;
  padding: 9px 0 !important;
  background: none !important;
  border: 0 !important;
  border-bottom: 2px solid transparent !important;
}
html.cfse-restyle .menu-box .menu-list li.current {
  border-bottom-color: var(--indigo-9) !important;
}
html.cfse-restyle .menu-box .menu-list li.backLava,
html.cfse-restyle .second-level-menu-list li.backLava {
  display: none !important;
}
html.cfse-restyle #body .menu-list li a {
  padding: 0 !important;
  color: var(--slate-11) !important;
  font-size: 13px !important;
  font-weight: 500 !important;
  letter-spacing: 0 !important;
  text-decoration: none !important;
  text-transform: none !important;
}
html.cfse-restyle #body .menu-list li.current a,
html.cfse-restyle #body .menu-list li a:hover {
  color: var(--slate-12) !important;
}
html.cfse-restyle .second-level-menu-list {
  display: flex !important;
  flex-wrap: wrap;
  gap: 2px;
  height: auto !important;
  margin: 0 0 20px -10px !important;
  padding: 0 !important;
  background: none !important;
  border: 0 !important;
}
html.cfse-restyle .second-level-menu-list li {
  float: none !important;
  height: auto !important;
  margin: 0 !important;
  padding: 0 !important;
  background: none !important;
  border: 0 !important;
}
html.cfse-restyle #body .second-level-menu-list li a {
  display: block !important;
  padding: 5px 10px !important;
  border-radius: 6px;
  color: var(--slate-11) !important;
  font-size: 13px !important;
  font-weight: 400 !important;
  line-height: 18px !important;
  text-decoration: none !important;
}
html.cfse-restyle #body .second-level-menu-list li a:hover {
  background: var(--slate-a3) !important;
}
html.cfse-restyle #body .second-level-menu-list li.current a {
  background: var(--slate-a4) !important;
  color: var(--slate-12) !important;
}

/* Statement */
html.cfse-restyle .problem-statement {
  margin: 0 !important;
  color: var(--slate-12) !important;
  font-family: inherit !important;
  font-size: 15px !important;
  line-height: 1.65 !important;
}
html.cfse-restyle .problem-statement .header {
  margin: 0 0 20px !important;
  padding: 0 !important;
  color: var(--slate-11) !important;
  font-size: 13px !important;
  line-height: 1.6 !important;
  text-align: left !important;
}
html.cfse-restyle .problem-statement .header .title {
  margin: 0 0 6px !important;
  color: var(--slate-12) !important;
  font-family: inherit !important;
  font-size: 24px !important;
  font-weight: 650 !important;
  letter-spacing: -0.015em;
  line-height: 1.25 !important;
}
html.cfse-restyle .problem-statement .header > :is(.time-limit, .memory-limit, .input-file, .output-file) {
  display: inline-block !important;
  margin: 0 16px 0 0 !important;
  padding: 0 !important;
}
html.cfse-restyle .problem-statement .header .property-title {
  color: var(--slate-10) !important;
}
html.cfse-restyle .problem-statement .header > :is(.input-standard, .output-standard) {
  display: none !important;
}
html.cfse-restyle .problem-statement .section-title {
  margin: 24px 0 6px !important;
  color: var(--slate-12) !important;
  font-family: inherit !important;
  font-size: 16px !important;
  font-weight: 650 !important;
}
html.cfse-restyle .problem-statement p {
  margin: 0 0 12px !important;
}
html.cfse-restyle .problem-statement ul {
  margin: 0 0 12px !important;
  padding-left: 22px !important;
  list-style: disc !important;
}
html.cfse-restyle .problem-statement .tex-font-style-tt {
  font-family: "JetBrains Mono", "SF Mono", Menlo, monospace !important;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--slate-a3);
  font-size: 0.92em !important;
}
html.cfse-restyle:not([data-cfse-theme="light"]) .problem-statement img:not(.tex-formula) {
  padding: 8px;
  border-radius: 8px;
  background: #fff;
}

/* Samples */
html.cfse-restyle .problem-statement .sample-test {
  overflow: hidden;
  margin: 0 0 16px !important;
  border: 1px solid var(--slate-5);
  border-radius: 10px;
  background: var(--slate-2);
}
html.cfse-restyle[data-cfse-theme="light"] .problem-statement .sample-test {
  background: var(--slate-1);
}
html.cfse-restyle .problem-statement .sample-test :is(.input, .output) {
  margin: 0 !important;
  border: 0 !important;
}
html.cfse-restyle .problem-statement .sample-test .output {
  border-top: 1px solid var(--slate-5) !important;
}
html.cfse-restyle .problem-statement .sample-test .title {
  padding: 8px 12px 0 !important;
  border: 0 !important;
  background: none !important;
  color: var(--slate-11) !important;
  font-family: inherit !important;
  font-size: 12px !important;
  font-weight: 500 !important;
  text-transform: none !important;
}
html.cfse-restyle .problem-statement .sample-test pre {
  margin: 0 !important;
  padding: 4px 12px 10px !important;
  background: none !important;
  color: var(--slate-12) !important;
  font-family: "JetBrains Mono", "SF Mono", Menlo, monospace !important;
  font-size: 13px !important;
  line-height: 1.6 !important;
}
html.cfse-restyle .test-example-line {
  margin: 0 -12px;
  padding: 0 12px;
}
html.cfse-restyle .test-example-line-odd {
  background-color: transparent !important;
}
html.cfse-restyle .test-example-line-even {
  background-color: var(--slate-a2) !important;
}
html.cfse-restyle .input-output-copier {
  margin: -2px -6px 0 0 !important;
  padding: 2px 6px !important;
  border: 0 !important;
  border-radius: 5px;
  color: var(--slate-11) !important;
  font-size: 12px !important;
  line-height: 18px !important;
}
html.cfse-restyle .input-output-copier:hover {
  background: var(--slate-a4) !important;
  color: var(--slate-12) !important;
}

/* Sidebar boxes, tables and popups that would otherwise stay white */
html.cfse-restyle :is(#sidebar, #pageContent) .roundbox,
html.cfse-restyle :is(#sidebar, #pageContent) :is(.rtable, .datatable, .datatable > div),
html.cfse-restyle :is(#sidebar, #pageContent) :is(th, td),
html.cfse-restyle :is(#facebox .content, .ac_results, .diff-popup) {
  background: var(--slate-2) !important;
  border-color: var(--slate-5) !important;
  color: var(--slate-12) !important;
}
html.cfse-restyle #sidebar .caption {
  border-color: var(--slate-5) !important;
  background: none !important;
  color: var(--slate-12) !important;
}
html.cfse-restyle #body :is(input:not([type="submit"]):not([type="button"]), textarea, select) {
  background-color: var(--slate-1) !important;
  color: var(--slate-12) !important;
}
html.cfse-restyle #footer {
  color: var(--slate-10) !important;
  font-size: 12px !important;
}
`;

export const HOST_PAGE_CSS = REFLOW_CSS + RESTYLE_CSS;
