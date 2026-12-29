import { svgUrl } from './dom.js';

const tint = (color, percent) => `color-mix(in srgb, var(--${color}) ${percent}%, transparent)`;
/** A verdict colour used for text on a tint of itself, moved towards the text colour to stay readable. */
const onTint = (color) => `color-mix(in srgb, var(--${color}) 78%, var(--foreground))`;
const CHEVRON = svgUrl('<path d="m6 9 6 6 6-6"/>', '#8b91a1');

/**
 * Layout of the panel. The components (buttons, dialogs, menus, tabs, fields…) come from Basecoat;
 * these rules only arrange them and style what a code runner needs on top. Colours come from the theme.
 */
export const PANEL_CSS = `
:host {
  --radius: 9px;
  --gap: 8px;
  --font-sans: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, Roboto, sans-serif;
  --font-ui: var(--font-sans);
  --check-icon: ${svgUrl('<path d="M20 6 9 17l-5-5"/>')};
  --chevron-down-icon: ${CHEVRON};
  --chevron-down-icon-50: ${CHEVRON};
}
.cfse-app {
  display: contents;
  color: var(--foreground);
  font: 12.5px/1.5 var(--font-ui);
  -webkit-font-smoothing: antialiased;
  text-align: left;
  pointer-events: auto;
}
.cfse-app svg { width: 15px; height: 15px; flex: none; }
.cfse-app [hidden] { display: none !important; }
.cfse-app :is(input, textarea, select, button) { font-family: inherit; letter-spacing: inherit; }
.cfse-app * { scrollbar-width: thin; scrollbar-color: ${tint('muted-foreground', 32)} transparent; }
.cfse-app ::selection { background: ${tint('primary', 32)}; }
.btn { cursor: pointer; }
.btn[data-variant="ghost"] { color: var(--muted-foreground); }
.btn[data-variant="ghost"]:is(:hover, [aria-expanded="true"], [aria-pressed="true"]) { background: var(--accent); color: var(--foreground); }
.btn[data-variant="ghost"][data-danger]:hover { background: ${tint('destructive', 14)}; color: var(--destructive); }
.btn .kbd { height: 17px; min-width: 0; padding: 0; background: none; color: inherit; font-size: 11px; opacity: .85; }
code { padding: 1px 5px; border-radius: 5px; background: var(--muted); font-family: var(--font-mono); font-size: .92em; }
a:not(.btn) { color: var(--primary-text); text-underline-offset: 3px; }

/* ---------------------------------------------------------------- Panel */
.cfse-root {
  position: fixed;
  inset: 0 0 0 auto;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  width: var(--cfse-width);
  padding: 0 var(--gap) var(--gap);
  background: var(--background);
  transition: translate .36s var(--ease-out-4), visibility .36s;
}
.cfse-root.closed { visibility: hidden; translate: calc(100% + 30px) 0; }
/* Next to the untouched site the panel is a sheet of its own instead of sharing the page's canvas. */
.cfse-app.floating .cfse-root {
  inset: var(--gap) var(--gap) var(--gap) auto;
  width: calc(var(--cfse-width) - 14px);
  border-radius: 15px;
  box-shadow: 0 0 0 1px rgb(15 20 35 / .14), 0 3px 8px rgb(15 20 35 / .12), 0 18px 46px rgb(15 20 35 / .24);
}
.cfse-reopen {
  position: fixed;
  top: 42%;
  right: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 9px;
  padding: 13px 8px;
  border: 1px solid var(--input);
  border-right: 0;
  border-radius: 12px 0 0 12px;
  background: var(--card);
  color: var(--foreground);
  font-size: 12px;
  font-weight: 600;
  box-shadow: 0 8px 26px rgb(0 0 0 / .26);
  cursor: pointer;
  transition: translate .3s var(--ease-out-4), padding .2s, visibility .3s;
}
.cfse-reopen span:last-child { writing-mode: vertical-rl; }
.cfse-reopen:hover { padding-right: 13px; }
.cfse-reopen:not(.visible) { visibility: hidden; translate: 110% 0; }

/* The three bars of the Codeforces logo. They move while something is running. */
.cfse-bars { display: flex; align-items: flex-end; gap: 2px; width: 17px; height: 15px; flex: none; }
.cfse-bars i { flex: 1; height: 100%; border-radius: 1.5px; background: #1c88e5; transform-origin: bottom; }
.cfse-bars i:first-child { height: 68%; background: #f4c20d; }
.cfse-bars i:last-child { height: 84%; background: #db4437; }
.cfse-app[data-busy] .cfse-bars i { animation: cfse-bars .62s ease-in-out infinite alternate; }
.cfse-app[data-busy] .cfse-bars i:nth-child(2) { animation-delay: -.24s; }
.cfse-app[data-busy] .cfse-bars i:nth-child(3) { animation-delay: -.46s; }
@keyframes cfse-bars { from { transform: scaleY(.4); } to { transform: scaleY(1.06); } }

/* Drag handles sit in the gaps between the panes */
.cfse-resize { position: relative; z-index: 30; flex: none; outline: none; touch-action: none; }
.cfse-resize::after {
  content: "";
  position: absolute;
  inset: 0;
  margin: auto;
  width: 3px;
  height: 34px;
  border-radius: 3px;
  background: var(--faint);
  opacity: .45;
  transition: opacity .15s, height .25s var(--ease-out-4), width .25s var(--ease-out-4), background .15s;
}
.cfse-resize:is(:hover, :focus-visible, .dragging)::after { height: 64px; background: var(--primary-text); opacity: 1; }
.cfse-resize-panel { position: absolute; top: 0; bottom: 0; left: -4px; width: 10px; cursor: col-resize; }
.cfse-app.floating .cfse-resize-panel { left: -9px; }
.cfse-resize-tests { width: var(--gap); cursor: col-resize; }
[data-layout="bottom"] .cfse-resize-tests { width: auto; height: var(--gap); cursor: row-resize; }
[data-layout="bottom"] .cfse-resize-tests::after { width: 34px; height: 3px; }
[data-layout="bottom"] .cfse-resize-tests:is(:hover, :focus-visible, .dragging)::after { width: 64px; }

/* ---------------------------------------------------------------- Header */
.cfse-header { container: cfse-header / inline-size; position: relative; z-index: 40; flex: none; }
.cfse-bar { display: flex; align-items: center; gap: 3px; height: 48px; padding: 0 1px 0 4px; }
.cfse-problem { display: flex; align-items: baseline; gap: 8px; flex: 1; min-width: 0; margin: 0 6px 0 5px; font-size: 13.5px; }
.cfse-problem b { font-weight: 650; }
.cfse-problem span { overflow: hidden; color: var(--muted-foreground); text-overflow: ellipsis; white-space: nowrap; }
.cfse-timer { font-variant-numeric: tabular-nums; }
.cfse-timer.running { color: var(--primary-text) !important; }
.cfse-timer.running svg { animation: cfse-breathe 2s ease-in-out infinite; }
@keyframes cfse-breathe { 50% { opacity: .45; } }
.cfse-glyph { display: flex; width: 19px; height: 14px; overflow: hidden; border-radius: 4px; box-shadow: 0 0 0 1.5px currentColor; }
.cfse-glyph i { flex: 1; }
.cfse-main { display: flex; gap: 6px; margin-left: 5px; }
.cfse-main .btn { padding-inline: 11px; }
#cfse-run svg { color: var(--success); fill: currentColor; }
#cfse-run.stop svg { color: var(--destructive); }
@container cfse-header (width < 760px) { .cfse-main .kbd, .cfse-search .kbd { display: none; } .cfse-search { padding-inline: 7px; } }
@container cfse-header (width < 560px) { .cfse-problem span, .cfse-timer { display: none; } }
@container cfse-header (width < 470px) { .cfse-practice { display: none; } }
@container cfse-header (width < 420px) { #cfse-run span { display: none; } .cfse-search { display: none; } .cfse-main .btn { padding-inline: 9px; } }

.cfse-banner {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: none;
  margin-bottom: var(--gap);
  padding: 8px 8px 8px 12px;
  border: 1px solid ${tint('warning', 34)};
  border-radius: 11px;
  background: ${tint('warning', 10)};
  font-size: 12px;
}
.cfse-banner.nudge { animation: cfse-nudge .4s ease-in-out; }
@keyframes cfse-nudge { 20%, 60% { translate: -5px 0; } 40%, 80% { translate: 5px 0; } }
.cfse-banner > svg { color: var(--warning); }
.cfse-banner p { flex: 1; min-width: 0; margin: 0; }
.cfse-banner code { display: inline-block; max-width: 100%; overflow: hidden; background: ${tint('foreground', 8)}; text-overflow: ellipsis; vertical-align: bottom; white-space: nowrap; }

/* ---------------------------------------------------------------- Panes */
.cfse-workspace { display: flex; flex: 1; min-height: 0; }
[data-layout="bottom"] .cfse-workspace { flex-direction: column-reverse; }
.cfse-pane { box-sizing: border-box; border: 1px solid var(--border); border-radius: 12px; background: var(--card); }
.cfse-code { display: flex; flex: 1; flex-direction: column; min-width: 0; min-height: 0; }

.cfse-code-head { container: cfse-code / inline-size; position: relative; z-index: 20; flex: none; border-bottom: 1px solid var(--border); }
.cfse-code-head > div { display: flex; align-items: center; gap: 2px; height: 38px; padding: 0 5px; }
.cfse-code-head select.select { width: auto; border-color: transparent; background-color: transparent; font-weight: 600; }
.cfse-code-head select.select:hover { background-color: var(--accent); }
.cfse-spacer { flex: 1; }
.cfse-saved { display: flex; align-items: center; gap: 5px; margin-right: 6px; overflow: hidden; color: var(--faint); font-size: 11.5px; white-space: nowrap; opacity: 0; transition: opacity .25s; }
.cfse-saved.show { opacity: 1; }
.cfse-saved svg { width: 13px; height: 13px; }
@container cfse-code (width < 430px) { .cfse-saved, .cfse-templates-label { display: none; } }
.cfse-editor { flex: 1; min-height: 0; overflow: clip; }

.cfse-status { container: cfse-status / inline-size; display: flex; align-items: center; flex: none; height: 27px; padding: 0 5px; border-top: 1px solid var(--border); color: var(--muted-foreground); font-size: 11.5px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.cfse-status button { display: inline-flex; align-items: center; gap: 5px; flex: none; height: 20px; padding: 0 7px; border: 0; border-radius: 6px; background: none; color: inherit; font-size: inherit; cursor: pointer; }
#cfse-host { gap: 9px; padding-left: 9px; }
.cfse-status button:hover { background: var(--accent); color: var(--foreground); }
.cfse-status svg { width: 13px; height: 13px; }
.cfse-status [data-count="0"] { opacity: .6; }
.cfse-status .error:not([data-count="0"]) svg { color: var(--destructive); }
.cfse-status .warning:not([data-count="0"]) svg { color: var(--warning); }
#cfse-problem { flex: 1; min-width: 0; overflow: hidden; padding: 0 8px; text-overflow: ellipsis; }
#cfse-problem[data-severity="error"] { color: var(--destructive); }
#cfse-problem[data-severity="warning"] { color: var(--warning); }
@container cfse-status (width < 370px) { #cfse-indent { display: none; } }
@container cfse-status (width < 300px) { #cfse-caret { display: none; } }
@container cfse-status (width < 500px) { #cfse-problem:not(:empty) ~ button { display: none; } }
.cfse-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--faint); }
.cfse-dot.ok { background: var(--success); box-shadow: 0 0 0 3px ${tint('success', 20)}; }
.cfse-dot.err { background: var(--destructive); box-shadow: 0 0 0 3px ${tint('destructive', 20)}; }

/* ---------------------------------------------------------------- Tests */
.cfse-tests {
  container: cfse-tests / inline-size;
  display: grid;
  grid-template: "title actions" 38px "status status" auto "body body" minmax(0, 1fr) "foot foot" auto / minmax(0, 1fr) auto;
  flex: none;
  width: min(var(--cfse-side-w), 50%);
  overflow: hidden;
}
/* The menu is wider than the pane, so it may reach over the code while it is open. */
.cfse-tests:has([aria-haspopup][aria-expanded="true"]) { position: relative; z-index: 35; overflow: visible; }
@container cfse-tests (width < 560px) { [data-layout="bottom"] #cfse-reset-tests span { display: none; } }
.cfse-tests-title { grid-area: title; display: flex; align-items: center; gap: 8px; min-width: 0; padding-left: 13px; }
.cfse-tests-title h2 { margin: 0; font-size: 13px; font-weight: 600; }
.cfse-score { font-variant-numeric: tabular-nums; }
.cfse-score:empty { display: none; }
.cfse-score[data-verdict="AC"] { background: ${tint('success', 16)}; color: ${onTint('success')}; }
.cfse-score[data-verdict]:not([data-verdict="AC"], [data-verdict=""]) { background: ${tint('destructive', 15)}; color: ${onTint('destructive')}; }
.cfse-tests-actions { grid-area: actions; display: flex; align-items: center; gap: 1px; padding-right: 5px; }
.cfse-tests-status { grid-area: status; min-width: 0; padding: 0 13px 9px; }
.cfse-strip { display: flex; flex-wrap: wrap; gap: 3px; }
.cfse-strip button { flex: 1; min-width: 4px; height: 12px; padding: 4px 0; border: 0; background: none; cursor: pointer; }
.cfse-strip button::before { content: ""; display: block; height: 100%; border-radius: 4px; background: var(--tone, var(--accent)); transition: background .3s, transform .2s; }
.cfse-strip button:hover::before { transform: scaleY(1.7); }
.cfse-strip [data-verdict="RUNNING"]::before { background: linear-gradient(90deg, var(--accent) 25%, var(--primary) 50%, var(--accent) 75%) 0 0 / 300% 100%; animation: cfse-shimmer 1.1s linear infinite; }
@keyframes cfse-shimmer { from { background-position: 100% 0; } to { background-position: -50% 0; } }
.cfse-tests-text { overflow: hidden; margin-top: 3px; color: var(--muted-foreground); font-size: 11.5px; text-overflow: ellipsis; white-space: nowrap; }
.cfse-tests-text[data-verdict]:not([data-verdict=""]) { color: var(--tone); }
.cfse-tests-body { grid-area: body; overflow: hidden auto; min-height: 0; border-top: 1px solid var(--border); overscroll-behavior: contain; }
.cfse-tests-foot { grid-area: foot; display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 5px; border-top: 1px solid var(--border); font-variant-numeric: tabular-nums; }
.cfse-tests-foot .btn { font-weight: 450; }

[data-verdict="AC"] { --tone: var(--success); }
[data-verdict="WA"], [data-verdict="CE"] { --tone: var(--destructive); }
[data-verdict="TLE"] { --tone: var(--warning); }
[data-verdict="MLE"], [data-verdict="OLE"] { --tone: var(--orange); }
[data-verdict="RE"] { --tone: var(--purple); }
[data-verdict="RAN"], [data-verdict="WARN"] { --tone: var(--info); }

.cfse-test { border-bottom: 1px solid var(--border); }
.cfse-test-head { display: flex; align-items: center; padding-right: 5px; transition: background .12s; }
.cfse-test-head:hover { background: ${tint('foreground', 3.5)}; }
.cfse-test-toggle { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; height: 36px; padding: 0 6px 0 11px; border: 0; background: none; color: inherit; font-size: 12.5px; font-weight: 500; line-height: 18px; text-align: left; cursor: pointer; }
.cfse-test-toggle:focus-visible, .cfse-strip button:focus-visible { outline: 2px solid ${tint('ring', 60)}; outline-offset: -2px; border-radius: 9px; }
.cfse-test-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cfse-test-meta { margin-left: auto; color: var(--tone, var(--muted-foreground)); font-size: 11.5px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.cfse-test[data-verdict="AC"] .cfse-test-meta { color: var(--muted-foreground); }
.cfse-test-head .btn { opacity: .5; }
.cfse-test-head:is(:hover, :focus-within) .btn { opacity: 1; }
.cfse-mark { display: grid; place-items: center; width: 16px; height: 16px; flex: none; color: var(--tone, var(--faint)); }
.cfse-mark svg { width: 16px; height: 16px; }
.cfse-mark.landed svg { animation: cfse-land .5s var(--ease-spring-3); }
@keyframes cfse-land { from { transform: scale(.2); opacity: 0; } }
.cfse-spin { animation: cfse-spin .8s linear infinite; }
@keyframes cfse-spin { to { rotate: 1turn; } }

.cfse-add { display: flex; align-items: center; gap: 8px; width: 100%; height: 36px; padding: 0 11px; border: 0; background: none; color: var(--muted-foreground); font-size: 12.5px; cursor: pointer; transition: background .12s, color .12s; }
.cfse-add:hover { background: ${tint('foreground', 3.5)}; color: var(--foreground); }
.cfse-add svg { width: 16px; height: 16px; color: var(--faint); }
.cfse-list:has(~ .cfse-empty:not([hidden])) .cfse-add { display: none; }

.cfse-test-body { display: grid; grid-template-rows: 0fr; visibility: hidden; transition: grid-template-rows .24s var(--ease-out-3), visibility .24s; }
.cfse-test.open .cfse-test-body { grid-template-rows: 1fr; visibility: visible; }
.cfse-test-body > div { overflow: hidden; min-height: 0; }
.cfse-ios { display: grid; grid-template-columns: minmax(0, 1fr); gap: 9px; padding: 1px 11px 12px; }
.cfse-reason { display: flex; gap: 6px; margin: 0; color: var(--tone); font-size: 12px; line-height: 1.45; overflow-wrap: anywhere; }
.cfse-io { min-width: 0; }
.cfse-io > header { display: flex; align-items: center; gap: 1px; height: 23px; color: var(--muted-foreground); font-size: 11.5px; font-weight: 500; white-space: nowrap; }
.cfse-io > header > span { flex: 1; }
.cfse-io > header small { margin-left: 4px; color: var(--faint); font-size: 11px; font-weight: 400; }
.cfse-io > header .btn { opacity: 0; transition: opacity .12s; }
.cfse-io:is(:hover, :focus-within) > header .btn, .cfse-io > header .btn.done { opacity: 1; }
.btn.done, .btn.done:hover { color: var(--success) !important; }
.cfse-well {
  box-sizing: border-box;
  display: block;
  width: 100%;
  max-height: 280px;
  margin: 0;
  padding: 7px 10px;
  overflow: auto;
  border: 1px solid transparent;
  border-radius: 8px;
  background: var(--well);
  color: var(--foreground);
  font: 12px/1.55 var(--font-mono) !important;
  white-space: pre;
  tab-size: 4;
}
textarea.cfse-well { min-height: 34px; outline: none; resize: none; field-sizing: content; transition: border-color .15s, box-shadow .15s; }
textarea.cfse-well:hover { border-color: var(--border); }
textarea.cfse-well:focus { border-color: var(--ring); box-shadow: 0 0 0 3px ${tint('ring', 20)}; }
textarea.cfse-well::placeholder { color: var(--faint); }
.cfse-well.bad { color: var(--destructive); }
.cfse-well.log { color: var(--warning); white-space: pre-wrap; }

.cfse-empty { display: grid; justify-items: center; gap: 4px; padding: 30px 18px; color: var(--muted-foreground); text-align: center; }
.cfse-empty > svg { width: 22px; height: 22px; margin-bottom: 4px; color: var(--faint); }
.cfse-empty b { color: var(--foreground); font-weight: 600; }
.cfse-empty p { margin: 0; max-width: 38ch; text-wrap: balance; }
.cfse-empty .btn { margin-top: 9px; }

/* Interactive problems: a console in place of the tests */
.cfse-tests.console :is(.cfse-strip, .cfse-score, .cfse-add, .cfse-tests-foot) { display: none; }
.cfse-tests.console .cfse-tests-body { display: flex; flex-direction: column; }
.cfse-tests.console .cfse-tests-body > * { flex: none; }
.cfse-tests-body > .cfse-console:not([hidden]) { display: flex; flex: 1 0 auto; flex-direction: column; gap: 8px; min-height: 150px; height: 0; padding: 6px 11px 11px; }
.cfse-console .cfse-io > header .btn { opacity: 1; }
.cfse-console .cfse-io > header .btn:disabled { opacity: .5; }
[data-layout="side"] .cfse-tests.console .cfse-tests-text { white-space: normal; }
.cfse-console .cfse-io { display: flex; flex: 1; flex-direction: column; min-height: 0; }
.cfse-console-screen { flex: 1; min-height: 0; max-height: none; white-space: pre-wrap; overflow-wrap: anywhere; }
.cfse-console-screen:empty::before { content: attr(data-empty); color: var(--muted-foreground); font-family: var(--font-ui); }
.cfse-console-screen [data-from="in"] { color: var(--primary-text); font-weight: 600; }
.cfse-console-screen [data-from="err"] { color: var(--warning); }
.cfse-console form { display: flex; flex: none; align-items: flex-end; gap: 6px; margin: 0; }
.cfse-console form textarea { flex: 1; width: auto; min-width: 0; max-height: 120px; }
.cfse-console form textarea:read-only { opacity: .6; }

/* Everything passed: point at the next step */
#cfse-submit.ready { animation: cfse-ready 1.5s ease-out 2; }
@keyframes cfse-ready { from { box-shadow: 0 0 0 0 color-mix(in srgb, var(--primary) 70%, transparent); } to { box-shadow: 0 0 0 11px transparent; } }
@keyframes cfse-rise { from { opacity: 0; translate: 0 8px; } }

/* Compiler messages */
.cfse-diags { display: grid; gap: 1px; margin: 0 -5px; }
.cfse-diags button { display: grid; grid-template-columns: auto 1fr; gap: 9px; padding: 5px 6px; border: 0; border-radius: 7px; background: none; color: inherit; font-size: 12px; line-height: 1.45; text-align: left; overflow-wrap: anywhere; cursor: pointer; }
.cfse-diags button:hover { background: var(--accent); }
.cfse-diags b { color: var(--info); font: 600 11.5px/1.5 var(--font-mono); }
.cfse-diags .error b { color: var(--destructive); }
.cfse-diags .warning b { color: var(--warning); }
.cfse-ios details summary { width: fit-content; margin: 2px 0 5px; color: var(--muted-foreground); font-size: 11.5px; cursor: pointer; }
.cfse-ios details summary:hover { color: var(--foreground); }

/* Diff */
.diff-wrap { overflow: auto; max-height: 280px; border-radius: 8px; background: var(--well); font: 12px/1.55 var(--font-mono); }
.diff-table { width: 100%; border-collapse: collapse; }
.diff-table th { position: sticky; top: 0; padding: 5px 9px 3px; background: var(--well); color: var(--muted-foreground); font: 500 11px/1.5 var(--font-ui); text-align: left; }
.diff-table td { padding: 1px 9px; vertical-align: top; white-space: pre-wrap; overflow-wrap: anywhere; }
.diff-table tr:last-child td { padding-bottom: 6px; }
.diff-table .diff-ln { width: 1%; padding-right: 2px; color: var(--faint); text-align: right; user-select: none; }
.diff-neq .diff-exp { background: ${tint('success', 13)}; color: ${onTint('success')}; }
.diff-neq .diff-act { background: ${tint('destructive', 14)}; color: ${onTint('destructive')}; }
.diff-all-match .diff-cell { color: var(--success); }
.diff-mark { border-radius: 3px; background: ${tint('destructive', 27)}; color: var(--foreground); }
.diff-exp .diff-mark { background: ${tint('success', 27)}; }
.diff-neq .diff-empty { color: var(--muted-foreground); }
.diff-more { padding: 4px 10px 7px; color: var(--faint); font: 11.5px var(--font-ui); }

/* Codeforces verdict */
.cfse-sub { position: relative; display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 1px 9px; margin: 10px; padding: 9px 6px 9px 11px; overflow: hidden; border-radius: 10px; background: color-mix(in srgb, var(--tone, var(--info)) 13%, transparent); animation: cfse-rise .35s var(--ease-out-4); }
.cfse-sub .cfse-mark { grid-row: 1 / 3; width: 20px; height: 20px; color: var(--tone, var(--info)); }
.cfse-sub .cfse-mark svg { width: 20px; height: 20px; }
.cfse-sub b { overflow: hidden; font-weight: 600; text-overflow: ellipsis; }
.cfse-sub small { grid-column: 2; overflow: hidden; color: var(--muted-foreground); font-size: 11.5px; font-variant-numeric: tabular-nums; text-overflow: ellipsis; }
.cfse-sub > div { display: flex; grid-area: 1 / 3 / 3; }
.cfse-sub[data-state="running"]::after { content: ""; position: absolute; inset: auto 0 0; height: 2px; background: linear-gradient(90deg, transparent, var(--info), transparent) 0 0 / 40% 100% no-repeat; animation: cfse-sweep 1.3s ease-in-out infinite; }
@keyframes cfse-sweep { from { background-position: -70% 0; } to { background-position: 170% 0; } }

/* Tests below the editor: heads become tabs, the open one fills the row underneath */
[data-layout="bottom"] .cfse-tests { grid-template: "title status foot actions" 38px "body body body body" minmax(0, 1fr) / auto minmax(0, 1fr) auto auto; width: auto; height: var(--cfse-bottom-h); }
[data-layout="bottom"] .cfse-tests-status { display: flex; align-items: center; gap: 12px; padding: 0 14px; }
[data-layout="bottom"] .cfse-strip { flex: 0 1 190px; }
[data-layout="bottom"] .cfse-strip button { min-width: 6px; }
[data-layout="bottom"] .cfse-tests-text { margin: 0; }
[data-layout="bottom"] .cfse-tests-foot { padding: 0; border: 0; }
[data-layout="bottom"] .cfse-list { display: flex; flex-wrap: wrap; gap: 0 2px; padding: 5px 7px 0; }
[data-layout="bottom"] .cfse-test { display: contents; }
[data-layout="bottom"] .cfse-test-head { border-radius: 8px; padding: 0; }
[data-layout="bottom"] .cfse-test-toggle { height: 29px; padding: 0 10px 0 8px; color: var(--muted-foreground); }
[data-layout="bottom"] .cfse-test.active .cfse-test-head { background: var(--accent); }
[data-layout="bottom"] .cfse-test.active .cfse-test-toggle { padding-right: 4px; color: var(--foreground); }
[data-layout="bottom"] .cfse-test:not(.active) .cfse-test-head .btn, [data-layout="bottom"] .cfse-test:not(.active) .cfse-test-body { display: none; }
[data-layout="bottom"] .cfse-test-meta { margin-left: 2px; }
[data-layout="bottom"] .cfse-add { width: auto; height: 29px; padding: 0 10px 0 8px; border-radius: 8px; }
[data-layout="bottom"] .cfse-test-body { order: 1; flex: 1 0 100%; grid-template-rows: 1fr; visibility: visible; }
[data-layout="bottom"] .cfse-ios { grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr)); gap: 10px 12px; padding: 6px 5px 12px; }
[data-layout="bottom"] .cfse-reason { grid-column: 1 / -1; }
[data-layout="bottom"] .cfse-sub { max-width: 460px; margin: 10px 10px 4px; }

/* Tests pane folded away */
.minimized .cfse-tests { grid-template: "actions" auto "status" minmax(0, 1fr) / 1fr; width: 40px; }
.minimized :is(.cfse-tests-title, .cfse-tests-text, .cfse-tests-body, .cfse-tests-foot, .cfse-unfolded) { display: none; }
.minimized .cfse-tests-actions { justify-content: center; padding: 5px 0; }
.minimized .cfse-tests-status { padding: 4px 12px; }
.minimized .cfse-strip { flex-direction: column; gap: 5px; }
.minimized .cfse-strip button { flex: none; width: 14px; height: 14px; padding: 2px; }
.minimized .cfse-strip button::before { border-radius: 50%; }
[data-layout="bottom"] .minimized .cfse-tests { grid-template: "title status actions" 38px / auto minmax(0, 1fr) auto; width: auto; height: 40px; }
[data-layout="bottom"] .minimized .cfse-tests-title { display: flex; }
[data-layout="bottom"] .minimized .cfse-tests-text { display: block; }
[data-layout="bottom"] .minimized .cfse-tests-status { padding: 0 14px; }
[data-layout="bottom"] .minimized .cfse-strip { flex: none; flex-direction: row; }

/* ---------------------------------------------------------------- Find bar */
.cfse-find { display: flex; align-items: flex-start; gap: 4px; padding: 6px; background: var(--card); font: 12.5px/1.5 var(--font-ui); }
.cfse-find [data-find="expand"] svg { transition: rotate .15s; }
.cfse-find [data-find="expand"][aria-expanded="true"] svg { rotate: 90deg; }
.cfse-find-rows { display: grid; flex: 1; gap: 5px; min-width: 0; }
.cfse-find-row { display: flex; align-items: center; gap: 2px; }
.cfse-find-box { display: flex; align-items: center; gap: 2px; flex: 0 1 380px; min-width: 0; height: 26px; margin-right: 4px; padding: 0 3px 0 8px; border: 1px solid var(--input); border-radius: 8px; background: var(--well); transition: border-color .15s, box-shadow .15s; }
.cfse-find-box:focus-within { border-color: var(--ring); box-shadow: 0 0 0 3px ${tint('ring', 20)}; }
.cfse-find-box > svg { width: 13px; height: 13px; margin-right: 4px; color: var(--faint); }
.cfse-find-box input { flex: 1; min-width: 40px; border: 0; background: none; color: inherit; font: 12px var(--font-mono); outline: none; }
.cfse-find-box input::placeholder { color: var(--faint); font-family: var(--font-ui); }
.cfse-find-box output { padding: 0 5px; color: var(--muted-foreground); font-size: 11.5px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.cfse-find-box output.none { color: var(--destructive); }
.cfse-find-flag { display: grid; place-items: center; width: 21px; height: 20px; padding: 0; border: 0; border-radius: 5px; background: none; color: var(--faint); cursor: pointer; }
.cfse-find-flag svg { width: 14px; height: 14px; }
.cfse-find-flag span { font: 600 11px/1 var(--font-mono); }
.cfse-find-flag:hover { background: var(--accent); color: var(--foreground); }
.cfse-find-flag[aria-pressed="true"] { background: ${tint('primary', 24)}; color: var(--primary-text); }

/* ---------------------------------------------------------------- Menus, selects, tooltip, toasts */
[data-popover] { border: 1px solid var(--input); box-shadow: 0 12px 34px rgb(0 0 0 / .3); }
.dropdown-menu > [data-popover] { gap: 0; min-width: 224px; max-width: 330px; max-height: min(420px, 60vh); padding: 4px; }
.dropdown-menu [role="separator"] { height: 1px; margin: 4px -4px; border: 0; background: var(--border); }
.dropdown-menu [role^="menuitem"] { cursor: pointer; }
.dropdown-menu [role^="menuitem"] > small { margin-left: auto; padding-left: 14px; color: var(--faint); font-size: 11px; }
@supports (appearance: base-select) {
  select.select, select.select::picker(select) { appearance: base-select; }
  select.select { align-items: center; cursor: pointer; }
  select.select::picker-icon { display: none; }
  select.select::picker(select) {
    margin-block: 4px;
    padding: 4px;
    border: 1px solid var(--input);
    border-radius: 10px;
    background: var(--popover);
    color: var(--foreground);
    box-shadow: 0 12px 34px rgb(0 0 0 / .3);
    max-height: 340px;
    opacity: 0;
    translate: 0 -5px;
    transition: opacity .12s, translate .12s, display .12s allow-discrete, overlay .12s allow-discrete;
  }
  select.select:open::picker(select) { opacity: 1; translate: 0 0; }
  @starting-style { select.select:open::picker(select) { opacity: 0; translate: 0 -5px; } }
  select.select option { min-height: 0; padding: 5px 9px; border-radius: 6px; font-size: 12px; font-weight: 450; cursor: pointer; }
  select.select option:is(:hover, :focus-visible) { background: var(--accent); outline: none; }
  select.select option::checkmark { order: 1; margin-left: auto; padding-left: 14px; color: var(--primary-text); }
}
.cfse-tip {
  position: fixed;
  inset: auto;
  display: none;
  align-items: center;
  gap: 7px;
  max-width: 280px;
  margin: 0;
  padding: 4px 9px;
  border: 0;
  border-radius: 7px;
  background: var(--foreground);
  color: var(--background);
  font: 500 11.5px/1.45 var(--font-ui);
  box-shadow: 0 4px 14px rgb(0 0 0 / .25);
  pointer-events: none;
}
.cfse-tip:popover-open { display: flex; animation: cfse-fade .1s; }
.cfse-tip .kbd { height: auto; min-width: 0; padding: 0; background: none; color: inherit; font-size: 11.5px; opacity: .65; }
@keyframes cfse-fade { from { opacity: 0; } }
.toaster { position: absolute; inset: auto 16px 16px auto; width: min(380px, calc(100% - 32px)); }
.toast { border-color: var(--input); background: var(--popover); box-shadow: 0 12px 34px rgb(0 0 0 / .3); }
.toast[data-category="success"] > .toast-content > svg { color: var(--success); }
.toast[data-category="warning"] > .toast-content > svg { color: var(--warning); }

/* ---------------------------------------------------------------- Appearance */
.cfse-appearance > [data-popover] { gap: 14px; width: 356px; max-height: calc(100vh - 90px); padding: 13px; }
.cfse-appearance h3 { margin: 0 0 8px; color: var(--muted-foreground); font-size: 11.5px; font-weight: 500; }
.cfse-looks { display: grid; grid-template-columns: 1fr 1fr; gap: 9px; }
.cfse-look { display: grid; align-content: start; gap: 7px; padding: 0; border: 0; background: none; color: var(--muted-foreground); font-size: 12px; font-weight: 500; line-height: 1.3; text-align: left; cursor: pointer; }
.cfse-look:hover, .cfse-look[aria-pressed="true"] { color: var(--foreground); }
.cfse-look > span:last-child { display: flex; align-items: center; justify-content: space-between; padding: 0 2px; }
.cfse-look svg { width: 13px; height: 13px; color: var(--primary-text); visibility: hidden; }
.cfse-look[aria-pressed="true"] svg { visibility: visible; }
.cfse-mini { display: flex; height: 68px; overflow: hidden; border-radius: 9px; box-shadow: 0 0 0 1px var(--input); transition: box-shadow .15s, transform .25s var(--ease-out-4); }
.cfse-look:hover .cfse-mini { transform: translateY(-2px); }
.cfse-look[aria-pressed="true"] .cfse-mini { box-shadow: 0 0 0 2px var(--primary-text); }
.cfse-mini > * { display: flex; flex-direction: column; gap: 5px; padding: 9px 8px; }
.cfse-mini i { height: 4px; border-radius: 3px; }
.cfse-mini-page { width: 40%; box-sizing: border-box; }
.cfse-mini-editor { flex: 1; margin: 5px 5px 5px 2px; padding: 8px !important; border-radius: 6px; }
.cfse-swatches { display: grid; grid-template-columns: 1fr 1fr; gap: 3px; margin: 0 -5px; }
.cfse-swatch { display: flex; align-items: center; gap: 8px; min-width: 0; padding: 4px 6px; border: 0; border-radius: 8px; background: none; color: inherit; font-size: 12px; text-align: left; cursor: pointer; }
.cfse-swatch:hover { background: var(--accent); }
.cfse-swatch[aria-pressed="true"] { background: ${tint('primary', 18)}; }
.cfse-swatch > span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cfse-paint { display: flex; align-items: center; justify-content: center; gap: 2.5px; width: 34px; height: 20px; flex: none; border-radius: 6px; box-shadow: inset 0 0 0 1px ${tint('foreground', 16)}; }
.cfse-paint i { width: 5px; height: 5px; border-radius: 50%; }
.cfse-line { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.cfse-line + .cfse-line { margin-top: 8px; }
.cfse-line output { min-width: 42px; text-align: center; font-variant-numeric: tabular-nums; }

/* ---------------------------------------------------------------- Dialogs */
.tabs [role="tab"][aria-selected="false"] { color: var(--muted-foreground); }
.dialog::backdrop, .command-dialog::backdrop { background: rgb(6 8 15 / .5); backdrop-filter: blur(3px); }
.dialog > div { max-width: none; border: 1px solid var(--input); box-shadow: 0 30px 90px rgb(0 0 0 / .45); }
.cfse-sheet > div { gap: 0; padding: 0; overflow: hidden; border-radius: 15px; }
.cfse-sheet > div > header { display: flex; flex-direction: row; align-items: center; gap: 12px; flex: none; min-height: 48px; padding: 0 48px 0 18px; border-bottom: 1px solid var(--border); }
.cfse-sheet h2 { margin: 0; font-size: 14.5px; font-weight: 650; }
.cfse-close { position: absolute; top: 10px; right: 10px; z-index: 2; }
#cfse-settings > div { width: min(760px, 94vw); height: min(640px, 88vh); }
#cfse-library > div { width: min(1000px, 94vw); height: min(700px, 90vh); }
#cfse-details > div { width: min(860px, 94vw); height: min(680px, 90vh); }

.cfse-settings-tabs { flex: 1; gap: 0; min-height: 0; }
.cfse-settings-tabs > [role="tablist"] { box-sizing: border-box; justify-content: flex-start; width: 172px; height: auto; padding: 10px; border-right: 1px solid var(--border); border-radius: 0; background: none; align-self: stretch; }
.cfse-settings-tabs > [role="tablist"] > [role="tab"] { justify-content: flex-start; flex: none; gap: 9px; width: 100%; height: 31px; padding: 0 10px; border: 0; border-radius: 8px; font-size: 12.5px; box-shadow: none; cursor: pointer; }
.cfse-settings-tabs > [role="tablist"] > [role="tab"]:hover { background: var(--muted); }
.cfse-settings-tabs > [role="tablist"] > [role="tab"][aria-selected="true"] { background: var(--accent); color: var(--foreground); }
.cfse-settings-tabs > [role="tabpanel"] { overflow: auto; padding: 4px 20px 22px; }
.cfse-rows > .field { min-height: 32px; padding: 10px 0; }
.cfse-rows > .field + .field { border-top: 1px solid var(--border); }
.cfse-rows .field > section { flex: 1; min-width: 0; gap: 1px; }
.cfse-rows .field label { font-size: 12.5px; font-weight: 500; }
.cfse-rows .field p { margin: 0; font-size: 12px; line-height: 1.45; text-wrap: pretty; }
.cfse-rows .field > :is(select, .input:not([type="checkbox"])) { flex: 0 0 auto; width: 220px; }
.cfse-rows .field > .input[type="number"] { width: 88px; }
.cfse-rows .field > .cfse-pair { display: flex; gap: 6px; flex: none; }
.cfse-pair .input[type="number"] { width: 88px; }
.cfse-pair select.select { width: 226px; overflow: hidden; white-space: nowrap; }
.cfse-rows h3 { margin: 18px 0 2px; font-size: 12.5px; font-weight: 650; }
.cfse-rows h3:first-child { margin-top: 12px; }
.cfse-rows > .cfse-appearance-body { padding: 12px 0 14px; }
.cfse-rows .cfse-looks { grid-template-columns: repeat(4, 1fr); }
.cfse-rows .cfse-swatches { grid-template-columns: repeat(3, 1fr); }
.cfse-rows .cfse-line > :first-child { font-weight: 500; }
.cfse-appearance-body { display: grid; gap: 14px; }
.cfse-keys { display: grid; grid-template-columns: 1fr 1fr; gap: 0 28px; margin: 6px 0 0; }
.cfse-keys > div { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 31px; border-bottom: 1px solid var(--border); }
.cfse-keys > div > :last-child { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 4px; padding: 5px 0; }
.cfse-keys .kbd { height: 20px; padding: 0 6px; border-radius: 5px; font-size: 11.5px; }

/* Library: list on the left, editor on the right */
.cfse-library-tabs { display: grid !important; grid-template: "title nav" 48px "shelf shelf" minmax(0, 1fr) / auto 1fr; flex: 1; gap: 0; min-height: 0; }
.cfse-library-tabs > h2 { align-self: center; padding: 0 14px 0 18px; }
.cfse-library-tabs > [role="tablist"] { align-self: center; }
.cfse-library-tabs > [role="tabpanel"] { grid-area: shelf; min-height: 0; border-top: 1px solid var(--border); }
.cfse-split { display: grid; grid-template-columns: 232px minmax(0, 1fr); height: 100%; }
.cfse-side { display: flex; flex-direction: column; gap: 6px; min-height: 0; padding: 10px; border-right: 1px solid var(--border); }
.cfse-side-list { display: grid; align-content: start; gap: 1px; flex: 1; min-height: 0; overflow: auto; margin: 0 -4px; padding: 0 4px; }
.cfse-entry { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 0 8px; padding: 6px 9px; border: 0; border-radius: 8px; background: none; color: inherit; font-size: 12.5px; text-align: left; cursor: pointer; }
.cfse-entry:hover { background: var(--muted); }
.cfse-entry[aria-current="true"] { background: var(--accent); }
.cfse-entry b { overflow: hidden; font-weight: 500; text-overflow: ellipsis; white-space: nowrap; }
.cfse-entry small { grid-column: 1; overflow: hidden; color: var(--muted-foreground); font-size: 11.5px; text-overflow: ellipsis; white-space: nowrap; }
.cfse-entry svg { grid-area: 1 / 2 / 3; width: 13px; height: 13px; color: var(--warning); fill: currentColor; }
.cfse-side footer { display: flex; gap: 4px; }
.cfse-side footer .btn { flex: 1; }
.cfse-note { margin: 0; color: var(--muted-foreground); font-size: 11.5px; line-height: 1.5; overflow-wrap: anywhere; }
.cfse-work { display: flex; flex-direction: column; gap: 9px; min-width: 0; min-height: 0; padding: 10px 12px 12px; }
.cfse-work > header, .cfse-work > footer { display: flex; align-items: center; gap: 6px; flex: none; }
.cfse-work > header .input { flex: 1; min-width: 0; }
.cfse-work > header select.select { flex: none; width: 150px; }
.cfse-field-editor { flex: 1; min-height: 0; overflow: clip; border: 1px solid var(--border); border-radius: 10px; background: var(--card); }
.cfse-field-editor .cm-editor { border-radius: 9px; }
.cfse-tokens { display: flex; flex-wrap: wrap; gap: 4px; }
.cfse-tokens button { padding: 1px 7px; border: 0; border-radius: 5px; background: var(--muted); color: var(--muted-foreground); font: 11px/1.7 var(--font-mono); cursor: pointer; }
.cfse-tokens button:hover { background: var(--accent); color: var(--foreground); }
.cfse-snips { display: grid; align-content: start; gap: 1px; flex: 1; min-height: 0; overflow: auto; margin: 0 -4px; }
.cfse-snip { border-radius: 8px; }
.cfse-snip[open] { background: var(--muted); }
.cfse-snip summary { display: flex; align-items: center; gap: 9px; padding: 6px 9px; border-radius: 8px; list-style: none; cursor: pointer; }
.cfse-snip summary:hover { background: var(--muted); }
.cfse-snip summary span { overflow: hidden; color: var(--muted-foreground); text-overflow: ellipsis; white-space: nowrap; }
.cfse-snip summary .btn { margin-left: auto; opacity: 0; }
.cfse-snip:is([open], :hover, :focus-within) summary .btn { opacity: 1; }
.cfse-snip code { flex: none; background: ${tint('primary', 18)}; color: var(--primary-text); font-size: 11.5px; }
.cfse-snip pre { width: auto; margin: 0 9px 9px; }

/* What features add: a row under the header, chips over the tests, the practice popover, sheets */
.cfse-bars-row > div:not(:empty) { margin-bottom: var(--gap); }
.cfse-chips { display: flex; flex-wrap: wrap; gap: 5px; padding: 9px 10px 0; }
.cfse-chips:empty { display: none; }
.cfse-chip { display: inline-flex; overflow: hidden; border-radius: 7px; background: ${tint('primary', 16)}; color: ${onTint('primary-text')}; font-size: 11.5px; font-weight: 500; }
.cfse-chip button { display: inline-flex; align-items: center; gap: 5px; height: 23px; padding: 0 8px; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; }
.cfse-chip button + button { padding: 0 6px 0 2px; }
.cfse-chip button:hover { background: ${tint('primary', 16)}; }
.cfse-chip svg { width: 13px; height: 13px; }
.cfse-practice > [data-popover] { gap: 0; width: 372px; max-height: calc(100vh - 90px); padding: 0; overflow: auto; }
.cfse-practice section { padding: 13px 14px; }
.cfse-practice section:empty { display: none; }
.cfse-practice section + section { border-top: 1px solid var(--border); }
.cfse-practice h3 { display: flex; align-items: center; gap: 7px; margin: 0 0 8px; font-size: 12.5px; font-weight: 600; }
.cfse-practice h3 svg { color: var(--muted-foreground); }
.cfse-sheet-body { display: flex; flex: 1; flex-direction: column; min-height: 0; overflow: auto; }

/* Submission details */
.cfse-details-body { display: flex; flex: 1; flex-direction: column; min-height: 0; }
.cfse-details-tabs { position: relative; flex: 1; min-height: 0; gap: 0; }
.cfse-details-tabs .cfse-field-editor { height: 100%; }
.cfse-copy-source { position: absolute; top: 7px; right: 14px; }
.cfse-details-tabs > [role="tablist"] { margin: 8px 14px 0; }
.cfse-details-tabs > [role="tabpanel"] { min-height: 0; overflow: auto; padding: 12px 18px 18px; }
.cfse-verdict { border-radius: 999px; background: color-mix(in srgb, var(--tone, var(--muted-foreground)) 16%, transparent); color: color-mix(in srgb, var(--tone, var(--muted-foreground)) 78%, var(--foreground)); }
.cfse-judge { border: 1px solid var(--border); border-radius: 11px; }
.cfse-judge + .cfse-judge { margin-top: 9px; }
:is(.cfse-judge summary, .cfse-judge-row) { display: flex; align-items: center; gap: 9px; min-height: 38px; padding: 0 7px 0 12px; list-style: none; cursor: pointer; }
.cfse-judge b { font-weight: 500; }
.cfse-judge small { color: var(--muted-foreground); font-size: 11.5px; }
.cfse-judge summary .btn { margin-left: auto; }
.cfse-judge .cfse-ios { padding: 0 12px 12px; }
.cfse-judge-row { min-height: 32px; cursor: default; }
.cfse-judge-row + .cfse-judge-row { margin-top: 5px; }
.cfse-judge-row small { margin-left: auto; padding-right: 6px; }

/* Command palette */
.command-dialog > .command { top: 14vh; width: min(580px, 92vw); max-height: min(520px, 72vh); translate: -50% 0; border: 1px solid var(--input); box-shadow: 0 30px 90px rgb(0 0 0 / .5); }
.command > header { flex: none; height: 38px; }
.command > header input { font-size: 14px; }
.command [role="menu"] { max-height: none; flex: 1; scrollbar-width: thin; }
/* Fades the row that is cut off below. At the end of the list it covers only its own space. */
.command [role="menu"]::after { content: ""; position: sticky; bottom: -4px; display: block; flex: none; height: 22px; background: linear-gradient(transparent, var(--popover)); pointer-events: none; }
.command [role="menuitem"] { min-height: 32px; font-size: 12.5px; cursor: pointer; }
.command [role="menuitem"].active { background: var(--accent); }
.command [role="menuitem"] > span:first-of-type { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.command [role="menuitem"] > small { overflow: hidden; color: var(--faint); font-size: 11.5px; text-overflow: ellipsis; white-space: nowrap; }
.command [data-shortcut] { letter-spacing: .04em; font-size: 11.5px; }

.cfse-confetti { position: fixed; inset: 0; width: 100vw; height: 100vh; pointer-events: none; }

@media (prefers-reduced-motion: reduce) {
  .cfse-app *, .cfse-app *::before, .cfse-app *::after { transition: none !important; animation-duration: .01ms !important; animation-iteration-count: 1 !important; }
  .cfse-spin, .cfse-app[data-busy] .cfse-bars i { animation-duration: 1.6s !important; animation-iteration-count: infinite !important; }
}
`;
