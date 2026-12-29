import { svgUrl } from './dom.js';
import { SHARED_PAGE_CSS } from './hostStyles.js';

// Lucide "chevron-down" (ISC License).
const CHEVRON = svgUrl('<path d="m6 9 6 6 6-6"/>');

/** Keeps AtCoder usable next to the panel. Bootstrap sizes its columns by the window, which is wider than what is left. */
const REFLOW_CSS = `
html.cfse-split-open :is(#main-div, .container, #main-container) {
  width: auto !important;
  min-width: 0 !important;
  max-width: 100% !important;
  box-sizing: border-box !important;
}
html.cfse-split-open #main-container {
  padding: 60px 24px 20px !important;
}
html.cfse-split-open .navbar-fixed-top {
  right: var(--cfse-panel-width, 48vw) !important;
}
html.cfse-split-open .navbar-fixed-top > .container-fluid {
  container: cfse-bar / inline-size;
  display: flex;
  align-items: center;
}
html.cfse-split-open .navbar-fixed-top > .container-fluid::before,
html.cfse-split-open .navbar-fixed-top > .container-fluid::after {
  display: none;
}
html.cfse-split-open :is(.navbar-header, .navbar-right) {
  flex: none;
}
html.cfse-split-open #navbar-collapse {
  display: flex !important;
  flex: 1;
  min-width: 0;
}
html.cfse-split-open #navbar-collapse::before,
html.cfse-split-open #navbar-collapse::after {
  display: none;
}
html.cfse-split-open #navbar-collapse > .navbar-nav:first-child {
  flex: 1;
  min-width: 0;
}
html.cfse-split-open #navbar-collapse > .navbar-nav:first-child > li {
  float: none;
}
html.cfse-split-open #navbar-collapse > .navbar-right {
  display: flex;
  margin-right: -10px;
  white-space: nowrap;
}
html.cfse-split-open .contest-title {
  display: block;
  overflow: hidden;
  width: auto !important;
  text-overflow: ellipsis;
  white-space: nowrap;
}
html.cfse-split-open #fixed-server-timer {
  right: calc(var(--cfse-panel-width, 48vw) + 10px) !important;
}
/* A narrow page has no room for the contest name, nor for the clock beside a wide "Page Top". */
@container cfse-bar (width < 420px) {
  html.cfse-split-open #navbar-collapse > .navbar-nav:first-child { display: none; }
  html.cfse-split-open #navbar-collapse { justify-content: flex-end; }
  html.cfse-split-open #navbar-collapse > .navbar-right > li > a { padding-right: 6px; padding-left: 6px; font-size: 13px; }
}
html.cfse-split-open #scroll-page-top {
  box-sizing: border-box;
  width: 32px;
  height: 32px;
  overflow: hidden;
  color: transparent;
  line-height: 20px;
  text-align: center;
  white-space: nowrap;
}
html.cfse-split-open #scroll-page-top .glyphicon {
  width: 20px;
  color: #fff;
}
html.cfse-split-open #task-statement {
  max-width: 100% !important;
  overflow: auto hidden; /* for a formula too long to break */
  overflow-wrap: break-word;
  zoom: var(--cfse-statement-zoom, 1);
}
html.cfse-split-open #task-statement img {
  max-width: 100% !important;
  height: auto !important;
}
html.cfse-split-open #task-statement pre {
  overflow-x: auto;
  max-width: 100%;
}
html.cfse-split-open #task-statement :is(.katex-display, table) {
  max-width: 100%;
  overflow: auto hidden;
}
html.cfse-split-open .form-code-submit [class*="col-sm-"] {
  float: none;
  width: 100%;
  text-align: left;
}
html.cfse-split-open .form-code-submit .select2-container {
  max-width: 100% !important;
}
html.cfse-split-open .form-code-submit .editor-buttons p {
  display: inline-block;
  margin: 0 6px 0 0;
}

/* Focus mode: only the statement is left */
html.cfse-split-open.cfse-focus :is(.navbar-fixed-top, #contest-nav-tabs, .footer, .a2a_kit, #fixed-server-timer, #scroll-page-top, .form-code-submit, #main-container ~ hr, #main-container > hr) {
  display: none !important;
}
html.cfse-split-open.cfse-focus #main-container {
  padding-top: 16px !important;
}
`;

/** The matched look: AtCoder in the editor's theme. Colours come from pageThemeCss(). */
const RESTYLE_CSS = `
html.cfse-restyle {
  background: var(--cfse-background) !important;
}
html.cfse-restyle body {
  background: transparent !important;
  color: var(--cfse-foreground) !important;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif !important;
  -webkit-font-smoothing: antialiased;
}
html.cfse-restyle ::selection {
  background: color-mix(in srgb, var(--cfse-primary) 38%, transparent) !important;
}
html.cfse-restyle :is(#main-div, #main-container) {
  background: none !important;
  box-shadow: none !important;
}
html.cfse-restyle :is(#main-container, .footer) a:not(.btn, [class*="user-"]) {
  color: var(--cfse-primary-text) !important;
}
html.cfse-restyle hr {
  border-color: var(--cfse-border) !important;
}

/* Bar and tabs */
html.cfse-restyle .navbar-fixed-top {
  border-color: var(--cfse-border) !important;
  background: var(--cfse-card) !important;
}
html.cfse-restyle .navbar-fixed-top .navbar-nav > li > a {
  background: none !important;
  color: var(--cfse-muted-foreground) !important;
}
html.cfse-restyle .navbar-fixed-top .navbar-nav > li > a:hover {
  color: var(--cfse-foreground) !important;
}
html.cfse-restyle .navbar-fixed-top .contest-title {
  color: var(--cfse-foreground) !important;
  font-weight: 600;
}
/* The logo is white, for the site's black bar. */
html.cfse-restyle[data-cfse-theme="light"] .navbar-brand {
  filter: invert(1) hue-rotate(180deg);
}
html.cfse-restyle #contest-nav-tabs {
  background: var(--cfse-background) !important;
}
html.cfse-restyle #contest-nav-tabs small,
html.cfse-restyle #main-container #contest-nav-tabs small a {
  color: var(--cfse-muted-foreground) !important;
}
html.cfse-restyle #contest-nav-tabs .nav-tabs {
  border-color: var(--cfse-border) !important;
}
html.cfse-restyle #main-container .nav-tabs > li > a {
  margin: 0 !important;
  padding: 7px 9px !important;
  border: 0 !important;
  border-bottom: 2px solid transparent !important;
  border-radius: 6px 6px 0 0;
  background: none !important;
  color: var(--cfse-muted-foreground) !important;
  font-size: 13px;
}
html.cfse-restyle #main-container .nav-tabs > li > a:hover {
  background: var(--cfse-muted) !important;
  color: var(--cfse-foreground) !important;
}
html.cfse-restyle #main-container .nav-tabs > li.active > a {
  border-bottom-color: var(--cfse-primary) !important;
  color: var(--cfse-foreground) !important;
  font-weight: 600;
}
html.cfse-restyle .dropdown-menu {
  border-color: var(--cfse-border) !important;
  background: var(--cfse-popover) !important;
}
html.cfse-restyle .dropdown-menu > li > a {
  color: var(--cfse-foreground) !important;
}
html.cfse-restyle .dropdown-menu > li > a:hover {
  background: var(--cfse-accent) !important;
}

/* Title and limits */
html.cfse-restyle #main-container .h2 {
  color: var(--cfse-foreground) !important;
  font-family: inherit !important;
  font-size: 25px !important;
  letter-spacing: -0.02em;
  line-height: 1.3 !important;
}
html.cfse-restyle #main-container :is(.gray, .grey, .dark-grey, .black) {
  color: var(--cfse-muted-foreground) !important;
}
html.cfse-restyle #main-container p {
  color: inherit;
}
html.cfse-restyle #scroll-page-top {
  background: var(--cfse-accent) !important;
  opacity: 1;
}
html.cfse-restyle #scroll-page-top .glyphicon {
  color: var(--cfse-foreground);
}
html.cfse-restyle #main-container .btn {
  border-radius: 7px;
}
html.cfse-restyle .btn-default {
  border-color: var(--cfse-border) !important;
  background: var(--cfse-muted) !important;
  color: var(--cfse-muted-foreground) !important;
  text-shadow: none !important;
}
html.cfse-restyle .btn-default:hover {
  background: var(--cfse-accent) !important;
  color: var(--cfse-foreground) !important;
}
html.cfse-restyle .btn-primary {
  border-color: transparent !important;
  background: var(--cfse-primary) !important;
  color: var(--cfse-primary-foreground) !important;
}

/* Statement card */
html.cfse-restyle #task-statement {
  margin: 14px 0 20px !important;
  padding: 24px 26px !important;
  border: 1px solid var(--cfse-border) !important;
  border-radius: 14px;
  background: var(--cfse-card) !important;
  color: var(--cfse-foreground) !important;
  font-size: 15px !important;
  line-height: 1.7 !important;
}
html.cfse-restyle #task-statement :is(h2, h3) {
  margin: 24px 0 8px !important;
  color: var(--cfse-foreground) !important;
  font-family: inherit !important;
  font-size: 17px !important;
  font-weight: 650 !important;
  line-height: 1.5 !important;
}
html.cfse-restyle #task-statement hr {
  margin: 18px 0 !important;
}
html.cfse-restyle #task-statement pre {
  padding: 10px 14px !important;
  border: 0 !important;
  border-radius: 8px;
  background: var(--cfse-well) !important;
  color: var(--cfse-foreground) !important;
  font-family: "JetBrains Mono", "SF Mono", Menlo, "Cascadia Mono", Consolas, "Ubuntu Mono", "DejaVu Sans Mono", monospace !important;
  font-size: 13px !important;
  line-height: 1.65 !important;
}
html.cfse-restyle #task-statement pre :is(span, li, ol):not(.katex, .katex *) {
  background: none !important;
  color: inherit !important;
}
html.cfse-restyle #task-statement :not(pre) > code {
  padding: 1px 5px;
  border-radius: 5px;
  background: var(--cfse-muted) !important;
  color: inherit !important;
  font-family: "JetBrains Mono", "SF Mono", Menlo, "Cascadia Mono", Consolas, "Ubuntu Mono", "DejaVu Sans Mono", monospace !important;
  font-size: 0.9em !important;
}
html.cfse-restyle #main-container .btn-pre {
  border: 0;
  border-radius: 6px;
  background: var(--cfse-muted) !important;
  color: var(--cfse-muted-foreground) !important;
}
html.cfse-restyle #main-container .btn-pre:hover {
  background: var(--cfse-accent) !important;
  color: var(--cfse-foreground) !important;
}
html.cfse-restyle #task-statement :is(blockquote, details, .panel) {
  border-color: var(--cfse-border) !important;
  background: none !important;
}
html.cfse-restyle #task-statement summary {
  list-style: none;
}
html.cfse-restyle #task-statement summary::before {
  content: "";
  display: inline-block;
  width: 14px;
  height: 14px;
  margin-right: 6px;
  vertical-align: -2px;
  background: currentColor;
  mask: ${CHEVRON} center / contain no-repeat;
  rotate: -90deg;
}
html.cfse-restyle #task-statement details[open] > summary::before {
  rotate: none;
}
html.cfse-restyle #main-container :is(.table, .table-bordered) :is(th, td) {
  border-color: var(--cfse-border) !important;
}
html.cfse-restyle #main-container .table-striped > tbody > tr:nth-of-type(odd) {
  background: color-mix(in srgb, var(--cfse-foreground) 4%, transparent) !important;
}
/* Diagrams are drawn for white paper, so give them some in dark themes. */
html.cfse-restyle[data-cfse-theme="dark"] #task-statement img {
  padding: 10px;
  border-radius: 10px;
  background: #fff;
}

/* The site's own form, notices and footer */
html.cfse-restyle #main-container :is(.form-control, .select2-selection) {
  border-color: var(--cfse-input) !important;
  background-color: var(--cfse-well) !important;
  color: var(--cfse-foreground) !important;
}
html.cfse-restyle #main-container .select2-selection__rendered {
  color: inherit !important;
}
/* The site's own editor keeps its theme, so a light one is turned around in dark mode. */
html.cfse-restyle[data-cfse-theme="dark"] #editor:not(.ace_dark) {
  filter: invert(0.91) hue-rotate(180deg);
}
html.cfse-restyle .select2-dropdown {
  border-color: var(--cfse-border) !important;
  background: var(--cfse-popover) !important;
}
html.cfse-restyle #main-container .alert {
  border: 1px solid var(--cfse-border) !important;
  background: var(--cfse-muted) !important;
  color: var(--cfse-foreground) !important;
}
html.cfse-restyle .modal-content {
  background: var(--cfse-popover) !important;
}
html.cfse-restyle .footer,
html.cfse-restyle .footer a:not(.btn) {
  color: var(--cfse-faint) !important;
  font-weight: 400;
}
html.cfse-restyle #fixed-server-timer {
  height: auto;
  padding: 7px 0 !important;
  border: 1px solid var(--cfse-border);
  border-radius: 10px;
  bottom: 10px;
  background: var(--cfse-popover) !important;
  color: var(--cfse-muted-foreground);
  font-size: 12.5px;
}
`;

export const ATCODER_PAGE_CSS = SHARED_PAGE_CSS + REFLOW_CSS + RESTYLE_CSS;
