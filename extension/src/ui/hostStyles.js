import { svgUrl } from './dom.js';

// Lucide "clock" and "memory-stick" (ISC License).
const CLOCK = svgUrl('<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>');
const MEMORY = svgUrl('<path d="M12 12v-2"/><path d="M12 18v-2"/><path d="M16 12v-2"/><path d="M16 18v-2"/><path d="M2 11h1.5"/><path d="M20 18v-2"/><path d="M20.5 11H22"/><path d="M4 18v-2"/><path d="M8 12v-2"/><path d="M8 18v-2"/><rect x="2" y="6" width="20" height="10" rx="2"/>');

/** Every element MathJax can produce, across its output modes. */
const MATH = ':is(.MathJax, .MathJax_Display, .MathJax_SVG, .MathJax_SVG_Display, .MathJax_CHTML, .MathJax_Preview, mjx-container)';

/**
 * Turns black ink white but leaves strong colours alone (each pixel gains 1 - max(r, g, b)), so the
 * logo keeps its yellow, blue and red. Inverting, the usual trick, would turn them brown and pink.
 */
export const PAGE_FILTERS = `<svg id="cfse-filters" aria-hidden="true" width="0" height="0" style="position:absolute;pointer-events:none"><filter id="cfse-lift-dark" color-interpolation-filters="sRGB" x="0" y="0" width="100%" height="100%">
<feColorMatrix in="SourceGraphic" result="r" values="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 0 0 0 1 0"/>
<feColorMatrix in="SourceGraphic" result="g" values="0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 0 0 1 0"/>
<feColorMatrix in="SourceGraphic" result="b" values="0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 0 1 0"/>
<feBlend in="r" in2="g" mode="lighten" result="rg"/>
<feBlend in="rg" in2="b" mode="lighten"/>
<feColorMatrix result="lift" values="-1 0 0 0 1 0 -1 0 0 1 0 0 -1 0 1 0 0 0 1 0"/>
<feComposite in="SourceGraphic" in2="lift" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="sum"/>
<feComposite in="sum" in2="SourceAlpha" operator="in"/>
</filter></svg>`;

/** Makes room for the panel, on every judge and in every appearance. */
const ROOM_CSS = `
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
`;

/** What the extension draws over a page, its panel included. Touches nothing of the page itself. */
export const OVERLAY_CSS = `
/* Hovering a variable lights up every place it is used and shows its limits. The marks are drawn over
   the page, as MathJax clips what is inside a formula. */
#cfse-var-layer {
  position: absolute;
  top: 0;
  left: 0;
  z-index: 2147482000;
  width: 0;
  height: 0;
}
#cfse-var-layer .cfse-var {
  position: absolute;
  box-sizing: content-box;
  margin: -1px -2px;
  padding: 1px 2px;
  border-radius: 3px;
  background: rgba(245, 190, 60, 0.34);
  pointer-events: none;
}
@keyframes cfse-var-in { from { opacity: 0; } }
#cfse-var-card {
  position: absolute;
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: max-content;
  max-width: 420px;
  padding: 7px 11px;
  border-radius: 8px;
  background: #1c1f2b;
  color: #f3f4f8;
  font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.12), 0 8px 24px rgba(0, 0, 0, 0.35);
  user-select: text;
  animation: cfse-var-in 0.12s;
}
#cfse-var-card :is(.MathJax, .MathJax *, .tex-span, .tex-span *):not([style*="color"]) {
  color: inherit !important;
}

/* Circular reveal when the appearance changes */
html.cfse-reveal::view-transition-old(root),
html.cfse-reveal::view-transition-new(root) {
  animation: none;
  mix-blend-mode: normal;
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

export const SHARED_PAGE_CSS = ROOM_CSS + OVERLAY_CSS;

/** Keeps Codeforces usable next to the panel. Applies in every appearance. */
const REFLOW_CSS = `
html.cfse-split-open :is(#body, #header, #footer, .second-level-menu, .menu-box, #pageContent) {
  min-width: 0 !important;
  max-width: 100% !important;
  box-sizing: border-box !important;
}
html.cfse-split-open #body {
  margin: 0 auto !important;
  padding: 0 16px !important;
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
  zoom: var(--cfse-statement-zoom, 1);
}
html.cfse-split-open .problem-statement img {
  box-sizing: border-box !important;
  max-width: 100% !important;
  height: auto !important;
}
html.cfse-split-open .problem-statement pre {
  overflow-x: auto !important;
  max-width: 100% !important;
}
html.cfse-split-open .problem-statement :is(.MathJax_Display, .MJXc-display) {
  max-width: 100%;
  overflow: auto hidden;
}
/* Both menus stay on one line and scroll sideways, fading out where there is more. */
@property --cfse-fade-start { syntax: "<length>"; inherits: false; initial-value: 0px; }
@property --cfse-fade-end { syntax: "<length>"; inherits: false; initial-value: 0px; }
@keyframes cfse-menu-fade {
  0% { --cfse-fade-start: 0px; --cfse-fade-end: 40px; }
  10% { --cfse-fade-start: 40px; }
  90% { --cfse-fade-end: 40px; }
  100% { --cfse-fade-start: 40px; --cfse-fade-end: 0px; }
}
html.cfse-split-open :is(.menu-list-container, .second-level-menu) {
  height: auto !important;
  overflow: auto hidden !important;
  scrollbar-width: none;
  mask-image: linear-gradient(to right, transparent, #000 var(--cfse-fade-start), #000 calc(100% - var(--cfse-fade-end)), transparent);
  animation: cfse-menu-fade linear both;
  animation-timeline: scroll(self inline);
}
html.cfse-split-open :is(.menu-list, .second-level-menu-list) {
  display: flex !important;
  float: none !important;
  width: max-content !important;
}
html.cfse-split-open :is(.menu-list, .second-level-menu-list) > li {
  flex: none !important;
  white-space: nowrap !important;
}
html.cfse-split-open .menu-box form,
html.cfse-split-open .menu-list-container > br {
  display: none !important;
}

/* Focus mode: only the statement is left */
html.cfse-split-open.cfse-focus :is(#header, .menu-box, .second-level-menu, #sidebar, #footer, .button-up, #body > br) {
  display: none !important;
}
html.cfse-split-open.cfse-focus #pageContent {
  margin-right: 0 !important;
  width: 100% !important;
  padding-top: 16px !important;
}
`;

/**
 * The matched look: Codeforces in the editor's theme. Colours come from pageThemeCss().
 * Active only while the panel is open, so closing it always gives back the untouched site.
 */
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
html.cfse-restyle #body {
  padding: 0 20px !important;
}
html.cfse-restyle #body > br {
  display: none !important;
}
html.cfse-restyle #body a:not([class*="user-"], .rated-user) {
  color: var(--cfse-primary-text) !important;
  text-decoration: none !important;
}
html.cfse-restyle #body a:not([class*="user-"], .rated-user):hover {
  text-decoration: underline !important;
  text-underline-offset: 3px;
}

/*
 * Maths. The site pins it to black, so it has to be told to follow the text around it.
 * Parts coloured on purpose (\\color) have an inline colour: they keep it, and so do their children.
 * #cfse-never matches nothing; it only lifts these rules above anything the site declares by class.
 */
html.cfse-restyle :is(${MATH}, .tex-span, #cfse-never),
html.cfse-restyle :is(${MATH}, .tex-span, #cfse-never) :not([style*="color" i]) {
  color: inherit !important;
}
html.cfse-restyle ${MATH} svg {
  fill: currentColor !important;
  stroke: currentColor !important;
}

/* Header and menus */
html.cfse-restyle #header {
  display: flex !important;
  align-items: center;
  justify-content: space-between;
  padding: 14px 0 6px !important;
}
html.cfse-restyle #header > br {
  display: none !important;
}
html.cfse-restyle #header img[alt="Codeforces" i] {
  width: auto !important;
  height: 34px !important;
}
html.cfse-restyle[data-cfse-theme="dark"] :is(#header img[alt="Codeforces" i], .problem-statement img.tex-formula) {
  filter: url(#cfse-lift-dark);
}
html.cfse-restyle .lang-chooser {
  float: none !important;
  color: var(--cfse-faint) !important;
  font-size: 12px !important;
  line-height: 1.6 !important;
}
html.cfse-restyle #body .lang-chooser a:not([class*="user-"], .rated-user) {
  color: var(--cfse-muted-foreground) !important;
}
html.cfse-restyle .menu-box {
  height: auto !important;
  padding: 0 !important;
  background: none !important;
  border: 0 !important;
  border-radius: 0 !important;
  box-shadow: none !important;
}
html.cfse-restyle :is(.menu-list, .second-level-menu-list) {
  gap: 2px;
  height: auto !important;
  margin: 0 !important;
  padding: 0 !important;
  background: none !important;
  border: 0 !important;
}
html.cfse-restyle :is(.menu-list, .second-level-menu-list) > li {
  float: none !important;
  height: auto !important;
  margin: 0 !important;
  padding: 0 !important;
  background: none !important;
  border: 0 !important;
}
html.cfse-restyle :is(.menu-list, .second-level-menu-list) > li.backLava {
  display: none !important;
}
html.cfse-restyle #body :is(.menu-list, .second-level-menu-list) > li > a {
  display: block !important;
  padding: 5px 9px !important;
  border: 0 !important;
  border-radius: 7px;
  background: none !important;
  color: var(--cfse-muted-foreground) !important;
  font-size: 13px !important;
  font-weight: 500 !important;
  letter-spacing: 0 !important;
  line-height: 18px !important;
  text-decoration: none !important;
  text-transform: none !important;
  transition: background 0.12s, color 0.12s;
}
html.cfse-restyle #body :is(.menu-list, .second-level-menu-list) > li > a:hover {
  background: var(--cfse-muted) !important;
  color: var(--cfse-foreground) !important;
}
html.cfse-restyle #body .menu-list > li:is(.current, .selectedLava) > a {
  color: var(--cfse-foreground) !important;
  font-weight: 600 !important;
}
html.cfse-restyle #body .second-level-menu-list > li:is(.current, .selectedLava) > a {
  background: var(--cfse-accent) !important;
  color: var(--cfse-foreground) !important;
}
html.cfse-restyle .menu-list {
  margin-left: -9px !important;
}
html.cfse-restyle .second-level-menu {
  margin: 8px 0 12px !important;
}

/* Statement card */
html.cfse-restyle #pageContent {
  container: cfse-page / inline-size;
}
html.cfse-restyle .problem-statement {
  margin: 0 0 20px !important;
  padding: clamp(14px, 4.6cqi, 30px) !important;
  border: 1px solid var(--cfse-border) !important;
  border-radius: 14px;
  background: var(--cfse-card) !important;
  color: var(--cfse-foreground) !important;
  font-family: inherit !important;
  font-size: 15px !important;
  line-height: 1.7 !important;
  text-align: left !important;
}
html.cfse-restyle .problem-statement .header {
  margin: 0 0 22px !important;
  padding: 0 !important;
  color: var(--cfse-muted-foreground) !important;
  text-align: left !important;
}
html.cfse-restyle .problem-statement .header .title {
  margin: 0 0 12px !important;
  color: var(--cfse-foreground) !important;
  font-family: inherit !important;
  font-size: clamp(20px, 5cqi, 27px) !important;
  font-weight: 700 !important;
  letter-spacing: -0.02em;
  line-height: 1.2 !important;
  text-wrap: balance;
}
html.cfse-restyle .problem-statement .header > :is(.time-limit, .memory-limit, .input-file, .output-file) {
  display: inline-flex !important;
  align-items: center;
  gap: 6px;
  margin: 0 6px 6px 0 !important;
  padding: 3px 10px 3px 8px !important;
  border-radius: 999px;
  background: var(--cfse-muted) !important;
  color: var(--cfse-muted-foreground) !important;
  font-size: 12.5px !important;
  font-weight: 500;
  line-height: 18px !important;
}
html.cfse-restyle .problem-statement .header > :is(.time-limit, .memory-limit)::before {
  content: "";
  width: 14px;
  height: 14px;
  background: currentColor;
  mask: var(--cfse-icon) center / contain no-repeat;
}
html.cfse-restyle .problem-statement .header > .time-limit { --cfse-icon: ${CLOCK}; }
html.cfse-restyle .problem-statement .header > .memory-limit { --cfse-icon: ${MEMORY}; }
html.cfse-restyle .problem-statement .header > :is(.time-limit, .memory-limit) .property-title {
  position: absolute !important;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}
html.cfse-restyle .problem-statement .header > :is(.input-standard, .output-standard) {
  display: none !important;
}
html.cfse-restyle .problem-statement .section-title {
  margin: 28px 0 8px !important;
  color: var(--cfse-foreground) !important;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif !important;
  font-size: 17px !important;
  font-weight: 650 !important;
  letter-spacing: -0.01em;
  line-height: 1.35 !important;
}
html.cfse-restyle .problem-statement p {
  margin: 0 0 13px !important;
  text-wrap: pretty;
}
html.cfse-restyle .problem-statement :is(ul, ol) {
  margin: 0 0 13px !important;
  padding-left: 22px !important;
}
html.cfse-restyle .problem-statement ul {
  list-style: disc !important;
}
html.cfse-restyle .problem-statement li {
  margin: 0 0 5px !important;
}
html.cfse-restyle .problem-statement li::marker {
  color: var(--cfse-faint);
}
html.cfse-restyle .problem-statement :is(.input-specification, .output-specification, .sample-tests, .note) {
  margin: 0 !important;
}
html.cfse-restyle .problem-statement :is(.tex-font-style-tt, code, tt) {
  padding: 1px 5px;
  border-radius: 5px;
  background: var(--cfse-muted) !important;
  color: inherit !important;
  font-family: "JetBrains Mono", "SF Mono", Menlo, "Cascadia Mono", Consolas, "Ubuntu Mono", "DejaVu Sans Mono", monospace !important;
  font-size: 0.9em !important;
}
html.cfse-restyle .problem-statement pre {
  border: 0 !important;
  border-radius: 8px;
  background: var(--cfse-well) !important;
  color: var(--cfse-foreground) !important;
  font-family: "JetBrains Mono", "SF Mono", Menlo, "Cascadia Mono", Consolas, "Ubuntu Mono", "DejaVu Sans Mono", monospace !important;
  font-size: 13px !important;
  line-height: 1.65 !important;
}
html.cfse-restyle .problem-statement > div > pre {
  margin: 0 0 13px !important;
  padding: 10px 14px !important;
}
html.cfse-restyle .problem-statement img:not(.tex-formula) {
  border-radius: 10px;
}
/* Diagrams are drawn for white paper, so give them some in dark themes. */
html.cfse-restyle[data-cfse-theme="dark"] .problem-statement img:not(.tex-formula) {
  padding: 10px;
  background: #fff;
}
html.cfse-restyle .problem-statement center {
  margin: 0 0 16px;
}

/* Samples: side by side when both fit on one row, stacked when they do not */
html.cfse-restyle .problem-statement .sample-test {
  display: flex !important;
  flex-wrap: wrap;
  gap: 1px;
  overflow: hidden;
  margin: 0 0 14px !important;
  border: 1px solid var(--cfse-border);
  border-radius: 10px;
  background: var(--cfse-border) !important;
}
html.cfse-restyle .problem-statement .sample-test :is(.input, .output) {
  box-sizing: border-box;
  flex: 1 1 auto;
  min-width: min(100%, 190px);
  max-width: 100%;
  margin: 0 !important;
  border: 0 !important;
  background: var(--cfse-well) !important;
}
html.cfse-restyle .problem-statement .sample-test .title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 7px 8px 3px 14px !important;
  border: 0 !important;
  background: none !important;
  color: var(--cfse-muted-foreground) !important;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif !important;
  font-size: 12px !important;
  font-weight: 600 !important;
  line-height: 20px !important;
  text-transform: capitalize !important;
}
html.cfse-restyle .problem-statement .sample-test pre {
  margin: 0 !important;
  padding: 2px 14px 12px !important;
  border-radius: 0;
  background: none !important;
}
html.cfse-restyle .test-example-line {
  margin: 0 -14px;
  padding: 0 14px;
  color: inherit !important;
}
html.cfse-restyle .test-example-line-odd {
  background-color: transparent !important;
}
html.cfse-restyle .test-example-line-even {
  background-color: color-mix(in srgb, var(--cfse-foreground) 5%, transparent) !important;
}
html.cfse-restyle .input-output-copier {
  float: none !important;
  margin: 0 !important;
  padding: 1px 8px !important;
  border: 0 !important;
  border-radius: 6px;
  color: var(--cfse-muted-foreground) !important;
  font-size: 12px !important;
  font-weight: 500 !important;
  line-height: 20px !important;
}
html.cfse-restyle .input-output-copier:hover {
  background: var(--cfse-accent) !important;
  color: var(--cfse-foreground) !important;
}

/* Tables, sidebar boxes, notices and form controls */
html.cfse-restyle .problem-statement table {
  border-collapse: collapse !important;
}
html.cfse-restyle .problem-statement :is(th, td) {
  border-color: var(--cfse-border) !important;
  color: inherit !important;
}
html.cfse-restyle #sidebar .roundbox:not(.roundbox .roundbox) {
  overflow: hidden;
  margin-bottom: 14px !important;
  border: 1px solid var(--cfse-border) !important;
  border-radius: 12px !important;
  box-shadow: none !important;
}
html.cfse-restyle :is(#sidebar, #pageContent) :is(.roundbox, .rtable, .datatable, .datatable > div),
html.cfse-restyle #sidebar :is(th, td),
html.cfse-restyle :is(#facebox .content, .ac_results, .diff-popup) {
  border-color: var(--cfse-border) !important;
  background: var(--cfse-card) !important;
  color: var(--cfse-foreground) !important;
}
html.cfse-restyle #sidebar .roundbox .roundbox {
  border: 0 !important;
  background: none !important;
}
html.cfse-restyle #sidebar .caption {
  border-color: var(--cfse-border) !important;
  background: none !important;
  color: var(--cfse-foreground) !important;
  font-weight: 600 !important;
}
html.cfse-restyle .tag-box {
  border: 0 !important;
  border-radius: 6px !important;
  background: var(--cfse-muted) !important;
  color: var(--cfse-muted-foreground) !important;
}
html.cfse-restyle #pageContent .alert {
  border: 1px solid var(--cfse-border) !important;
  border-radius: 10px;
  background: var(--cfse-muted) !important;
  color: var(--cfse-foreground) !important;
  text-shadow: none !important;
}
html.cfse-restyle #body :is(input:not([type="submit"], [type="button"], [type="image"]), textarea, select) {
  border: 1px solid var(--cfse-input) !important;
  border-radius: 6px;
  background-color: var(--cfse-well) !important;
  color: var(--cfse-foreground) !important;
}
html.cfse-restyle #body :is(input[type="submit"], input[type="button"], button) {
  padding: 4px 12px;
  border: 0 !important;
  border-radius: 6px;
  background: var(--cfse-primary) !important;
  color: var(--cfse-primary-foreground) !important;
}
html.cfse-restyle #footer {
  clear: both;
  padding: 8px 0 24px !important;
  color: var(--cfse-faint) !important;
  font-size: 12px !important;
}
`;

export const CODEFORCES_PAGE_CSS = SHARED_PAGE_CSS + REFLOW_CSS + RESTYLE_CSS;
