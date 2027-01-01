import { CodeEditor } from '../editor/codeEditor.js';
import { getActiveSnippetItems } from '../editor/snippets.js';
import { FEATURES } from '../features/index.js';
import { Features } from '../features/registry.js';
import { DEFAULT_SETTINGS, installCmd, LANGUAGES, LANGUAGE_ORDER, expandTemplatePlaceholders } from '../state/defaults.js';
import { COMPUTER, HAS_RUNNER, NO_RUNNER, ON_MAC, TERMINAL, freeAltGr, hasMainKey, keyLabel } from '../state/platform.js';
import {
  getDefaultTemplateForLang,
  loadCachedCompilers,
  loadDraft,
  loadProblemMeta,
  loadSettings,
  loadSnippetPacks,
  loadTemplates,
  loadValue,
  onSettingsChanged,
  saveCachedCompilers,
  saveDraft,
  saveSettings,
  saveSnippetPacks,
  saveTemplates,
  saveValue,
  slugifyFilename,
} from '../state/storage.js';
import { BASECOAT_CSS } from '../vendor/basecoat.js';
import { Appearance } from './appearance.js';
import { mountBasecoat } from './basecoat.js';
import { celebrate } from './celebrate.js';
import { copyFrom, formatDuration, formatLimit, html, icon, iconButton, raw, replay } from './dom.js';
import { Library } from './library.js';
import { ProblemPage, reveal } from './page.js';
import { CommandPalette } from './palette.js';
import { PANEL_CSS } from './panelStyles.js';
import { makeResizer } from './resizer.js';
import { SettingsDialog } from './settingsDialog.js';
import { Stopwatch } from './stopwatch.js';
import { Submission } from './submission.js';
import { TestsPane } from './testsPane.js';
import { panelThemeCss, themeById, themeFor } from './theme.js';
import { installTooltips } from './tooltip.js';

const BARS = html`<span class="cfse-bars" aria-hidden="true"><i></i><i></i><i></i></span>`;
const DRAFT_DELAY_MS = 320;
const LINT_DELAY_MS = 200;
const LINT_AGAIN_MS = 1000;
const SAVED_VISIBLE_MS = 1500;
/** What the systems bring along: macOS, Windows, then Linux. */
const SYSTEM_FONTS = '"SF Mono", Menlo, Monaco, "Cascadia Code", "Cascadia Mono", Consolas, "Ubuntu Sans Mono", "Ubuntu Mono", "DejaVu Sans Mono", "Liberation Mono", monospace';
const FONTS = {
  auto: `"JetBrains Mono", "Fira Code", ${SYSTEM_FONTS}`,
  fira: `"Fira Code", "JetBrains Mono", ${SYSTEM_FONTS}`,
  jetbrains: `"JetBrains Mono", "Fira Code", ${SYSTEM_FONTS}`,
  sfmono: SYSTEM_FONTS,
  menlo: `Menlo, ${SYSTEM_FONTS}`,
  cascadia: `"Cascadia Code", ${SYSTEM_FONTS}`,
  consolas: `Consolas, ${SYSTEM_FONTS}`,
  ubuntu: `"Ubuntu Sans Mono", "Ubuntu Mono", ${SYSTEM_FONTS}`,
  dejavu: `"DejaVu Sans Mono", ${SYSTEM_FONTS}`,
};
/** Settings that other tabs and the popup can change while this page is open. */
const SHARED_SETTINGS = ['theme', 'restylePage', 'darkTheme', 'lightTheme', 'statementZoom', 'variableHints', 'hideSidebar'];
/** Those that are about the judge's own page, and light or dark, which follows the site around the panel elsewhere. */
const PAGE_SETTINGS = ['theme', 'restylePage', 'statementZoom', 'hideSidebar'];
/** What scrolls in the panel. Taking it off the page puts these back to the top. */
const SCROLLING = '.cm-scroller, .cfse-tests-body, .cfse-list, .cfse-well';
/** Tests and code need this many pixels to sit side by side. A narrower panel stacks them, whatever the setting says. */
const SIDE_BY_SIDE_MIN_PX = 560;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/** What the compiler inside the extension knows. */
const BUILTIN_LANGUAGES = ['cpp', 'c'];

/** Why tests cannot run, and the way out. */
function runnerTrouble(error, connectedBefore, language) {
  if (/context invalidated/i.test(error)) return { text: 'The extension was updated. Reload this page to go on.' };
  if (/token mismatch/i.test(error)) return { text: 'Tests cannot run until you reload the extension at chrome://extensions.' };
  if (!HAS_RUNNER) return { text: NO_RUNNER, expected: true };
  if (language) return { text: `${language} runs in a small free program on this ${COMPUTER}. Set it up once in ${TERMINAL}, then press Retry. C++ and C run without it.`, command: installCmd() };
  if (!connectedBefore) return { text: `Tests run in a small free program on this ${COMPUTER}. Set it up once in ${TERMINAL}, then press Retry:`, command: installCmd() };
  return { text: `Tests cannot run: the local runner is off. Start it once in ${TERMINAL}:`, command: installCmd() };
}

function shell({ site, problem, settings, covered }) {
  const name = problem.name || problem.title.replace(/^(?:[A-Z]\d*|Ex)\.\s*/, '');
  return html`
    <button type="button" class="cfse-reopen" id="cfse-reopen" data-action="open" data-tip="Open the editor" data-key="⌘⇧E">${BARS}<span>Editor</span></button>
    <aside class="cfse-root" id="cfse-root" aria-label="${covered ? 'Side editor' : `${site.name} side editor`}">
      <div class="cfse-resize cfse-resize-panel" id="cfse-resize-panel" role="separator" aria-orientation="vertical" aria-label="Width of the editor" tabindex="0" data-tip="Drag to resize. Double-click to reset."></div>
      <header class="cfse-header"><div class="cfse-bar">
        ${BARS}
        <div class="cfse-problem"><b>${problem.shownAs || problem.label || `${problem.contestId}${problem.index}`}</b><span title="${name}">${name}</span></div>
        <button type="button" class="btn cfse-timer" id="cfse-timer" data-variant="ghost" data-action="timer">${icon('timer')}<span>0:00</span></button>
        ${iconButton('reset', 'Reset the stopwatch', 'id="cfse-timer-reset" data-action="resetTimer" hidden')}
        <button type="button" class="btn cfse-search" data-variant="ghost" data-action="palette" data-tip="Find any action, theme or snippet" data-key="⌘K" aria-label="Command palette">${icon(ON_MAC ? 'command' : 'search')}</button>
        <div class="popover cfse-practice" id="cfse-practice-menu">
          <button type="button" class="btn" data-variant="ghost" data-size="icon" aria-expanded="false" aria-controls="cfse-practice" aria-label="Practice" data-tip="Rating, editorial and notes">${icon('lightbulb')}</button>
          <div data-popover aria-hidden="true" data-align="end" id="cfse-practice"></div>
        </div>
        <div class="popover cfse-appearance">
          <button type="button" class="btn" data-variant="ghost" data-size="icon" aria-expanded="false" aria-controls="cfse-appearance" aria-label="Appearance" data-tip="Light, dark and themes">${icon('palette')}</button>
          <div data-popover aria-hidden="true" data-align="end" id="cfse-appearance" class="cfse-appearance-body"></div>
        </div>
        <button type="button" class="btn" data-variant="ghost" data-size="icon" data-action="settings" data-tip="Settings" aria-label="Settings">${icon('settings')}</button>
        <button type="button" class="btn" data-variant="ghost" data-size="icon" data-action="close" data-tip="Hide the editor" data-key="⌘⇧E" aria-label="Hide the editor">${icon('collapse')}</button>
        <div class="cfse-main">
          <button type="button" class="btn" id="cfse-run" data-variant="secondary" data-action="run">${icon('play')}<span>Run</span><kbd class="kbd">${keyLabel("⌘'")}</kbd></button>
          <button type="button" class="btn" id="cfse-submit" data-variant="primary" data-action="submit">Submit<kbd class="kbd">${keyLabel('⌘↵')}</kbd></button>
        </div>
      </div></header>
      <div class="cfse-bars-row" id="cfse-bars"></div>
      <div class="cfse-banner" id="cfse-banner" role="alert" hidden>
        ${icon('warning')}<p></p>
        <button type="button" class="btn" data-variant="outline" data-size="sm" data-action="copyInstall">${icon('copy')}Copy</button>
        <button type="button" class="btn" data-variant="outline" data-size="sm" data-action="retryHost">Retry</button>
      </div>
      <div class="cfse-workspace" id="cfse-workspace">
        <section class="cfse-pane cfse-tests" id="cfse-tests" aria-label="Tests">
          <div class="cfse-tests-title"><h2 id="cfse-tests-heading">Tests</h2><span class="badge cfse-score" data-variant="secondary"></span></div>
          <div class="cfse-tests-actions">
            <div class="dropdown-menu cfse-unfolded" id="cfse-tests-menu">
              <button type="button" class="btn" data-variant="ghost" data-size="icon-sm" aria-expanded="false" aria-haspopup="menu" aria-label="More for tests" data-tip="Stress test, checker, debug mode…">${icon('more')}</button>
              <div data-popover aria-hidden="true"><div role="menu" aria-label="More for tests"></div></div>
            </div>
            <span class="cfse-unfolded" id="cfse-layout"></span>
            <span id="cfse-fold"></span>
          </div>
          <div class="cfse-tests-status"><div class="cfse-strip"></div><div class="cfse-tests-text" role="status">${keyLabel("⌘'")} runs your code on these tests</div></div>
          <div class="cfse-tests-body">
            <div class="cfse-chips" id="cfse-chips"></div>
            <div id="cfse-submission"></div>
            <div class="cfse-list"><button type="button" class="cfse-add" data-action="addTest">${icon('plus')}Add a test</button></div>
            <div class="cfse-console" id="cfse-console" hidden></div>
            <div class="cfse-empty">${icon('flask')}<b>No tests yet</b><p>Add an input and see what your program prints.</p><button type="button" class="btn" data-variant="outline" data-action="addTest">${icon('plus')}Add a test</button></div>
          </div>
          <div class="cfse-tests-foot">
            <button type="button" class="btn" id="cfse-limits" data-variant="ghost" data-size="sm" data-action="limits" data-tip="Limits used when running here"></button>
            <button type="button" class="btn" id="cfse-reset-tests" data-variant="ghost" data-size="sm" data-action="resetTests" aria-label="Reset to samples" data-tip="Reset to samples. Drops your tests and changes." hidden>${icon('reset')}<span>Reset to samples</span></button>
          </div>
        </section>
        <div class="cfse-resize cfse-resize-tests" id="cfse-resize-tests" role="separator" aria-label="Size of the tests pane" tabindex="0" data-tip="Drag to resize. Double-click to reset."></div>
        <section class="cfse-pane cfse-code" aria-label="Code">
          <div class="cfse-code-head"><div>
            <select class="select" id="cfse-language" data-size="sm" aria-label="Language">${LANGUAGE_ORDER.map((id) => html`<option value="${id}" ${id === settings.language ? 'selected' : ''}>${LANGUAGES[id].label}</option>`)}</select>
            <div class="dropdown-menu" id="cfse-templates">
              <button type="button" class="btn" data-variant="ghost" data-size="sm" aria-expanded="false" aria-haspopup="menu" aria-label="Templates">${icon('template')}<span class="cfse-templates-label">Templates</span></button>
              <div data-popover aria-hidden="true"><div role="menu" aria-label="Templates"></div></div>
            </div>
            <span class="cfse-spacer"></span>
            <span class="cfse-saved" id="cfse-saved" role="status"></span>
            ${iconButton('library', 'Library: templates, snippets, headers', 'data-action="library"')}
            ${iconButton('search', 'Find and replace', 'data-action="find"', '⌘F')}
            ${iconButton('eraser', 'Start over from your template', 'data-action="resetCode"')}
            <div class="dropdown-menu" id="cfse-code-menu">
              <button type="button" class="btn" data-variant="ghost" data-size="icon-sm" aria-expanded="false" aria-haspopup="menu" aria-label="More for your code" data-tip="History, VS Code…">${icon('more')}</button>
              <div data-popover aria-hidden="true" data-align="end"><div role="menu" aria-label="More for your code"></div></div>
            </div>
          </div></div>
          <div class="cfse-editor" id="cfse-editor"></div>
          <footer class="cfse-status">
            <button type="button" data-action="runner" id="cfse-host"><i class="cfse-dot"></i><span></span></button>
            <button type="button" class="error" data-action="nextProblem" data-count="0" data-tip="Errors. Click to go to the next problem." data-key="F8">${icon('circleX')}<span>0</span></button>
            <button type="button" class="warning" data-action="nextProblem" data-count="0" data-tip="Warnings. Click to go to the next problem." data-key="F8">${icon('warning')}<span>0</span></button>
            <span id="cfse-problem"></span>
            <button type="button" id="cfse-caret" data-action="goToLine" data-tip="Go to line" data-key="⌃G"></button>
            <button type="button" id="cfse-indent" data-action="indent" data-tip="Switch between 2 and 4 spaces"></button>
          </footer>
        </section>
      </div>
      <ol class="toaster" data-align="end"></ol>
    </aside>
    <dialog class="dialog cfse-sheet" id="cfse-settings" aria-label="Settings"></dialog>
    <dialog class="dialog cfse-sheet" id="cfse-library" aria-label="Library"></dialog>
    <dialog class="dialog cfse-sheet" id="cfse-details" aria-label="Submission"><div>
      <header><h2></h2><span class="badge cfse-verdict" data-variant="secondary"></span><span class="cfse-spacer"></span>${!covered && html`<a class="btn" data-variant="outline" data-size="sm" target="_blank" rel="noopener noreferrer">Open on ${site.name}${icon('external')}</a>`}</header>
      <div class="cfse-details-body"></div>
      <button type="button" class="btn cfse-close" data-variant="ghost" data-size="icon-sm" data-close aria-label="Close">${icon('close')}</button>
    </div></dialog>
    <dialog class="command-dialog" id="cfse-palette" aria-label="Command palette"></dialog>`;
}

export class SideEditorPanel {
  /**
   * `doc` is the judge's page of the problem. On another site it is not the page the panel is on: then `page` stands in for
   * ProblemPage (see ocd/page.js), the panel is `hosted`, and whatever changes the judge's own page is off. `covered` hides
   * which judge that is, and everything that leads to it.
   */
  constructor({ site, problem, settings, templates, tests, snippetPacks = [], doc = document, page = null, covered = false }) {
    this.site = site;
    this.problem = problem;
    this.doc = doc;
    this.hosted = Boolean(page);
    this.covered = covered;
    this.settings = settings;
    this.templates = templates;
    this.snippetPacks = snippetPacks;
    this.compilers = problem.sidebarCompilers || [];
    this.toolchains = null;
    /** Whether the local runner answers, and whether the extension has its own compiler. See `runsOn`. */
    this.hostReady = false;
    this.builtin = false;
    this.isOpen = this.hosted || Boolean(settings.autoOpen);
    this.minimized = false;
    this.focusMode = false;
    this.busy = new Set();
    this.lintSeq = 0;
    this.checkerMissing = false;

    this.mount();
    this.page = page || new ProblemPage(site);
    this.tests = new TestsPane(this, this.$('tests'), tests);
    this.submission = new Submission(this, this.$('submission'), this.$('details'));
    this.settingsDialog = new SettingsDialog(this, this.$('settings'));
    this.library = new Library(this, this.$('library'));
    this.palette = new CommandPalette(this, this.$('palette'));
    this.appearance = new Appearance(this, [this.$('appearance'), this.$('appearance-settings')]);
    this.stopwatch = new Stopwatch(problem.key, () => this.renderTimer());
    this.features = new Features(this, FEATURES);
    this.features.mount();
    this.startComponents = mountBasecoat(this.root);
    this.startComponents();
    installTooltips(this.root, this.app);

    this.createEditor();
    this.applyLayout();
    this.paint();
    this.renderTemplatesMenu();
    this.renderLimits();
    this.setHost(null);
    this.bindEvents();
    this.start();
  }

  $(id) {
    return this.root.getElementById(`cfse-${id}`);
  }

  mount() {
    document.getElementById('cfse-shadow-host')?.remove();
    this.host = document.createElement('div');
    this.host.id = 'cfse-shadow-host';
    // Closed: a script of the page must not reach the editor and the Run button, as what runs is a program on the user's computer.
    this.root = this.host.attachShadow({ mode: 'closed' });
    this.root.innerHTML = html`<style>${raw(BASECOAT_CSS)}</style><style id="cfse-theme"></style><style>${raw(PANEL_CSS)}</style><div class="cfse-app" id="cfse-app">${shell(this)}</div>`;
    this.app = this.$('app');
    this.toaster = this.root.querySelector('.toaster');
    document.documentElement.append(this.host);
  }

  createEditor() {
    const { settings } = this;
    this.editor = new CodeEditor({
      parent: this.$('editor'),
      language: settings.language,
      tabSize: settings.tabSize,
      wordWrap: settings.wordWrap,
      minimap: settings.minimap,
      autoSuggest: settings.autoSuggest !== false,
      onChange: () => this.onCodeChange(),
      checksWhileTyping: () => this.checksWhileTyping() && !this.checkerMissing,
      onRun: () => this.toggleRun(),
      onSubmit: () => this.submission.submit(),
      onSave: () => this.saveNow(),
      onZoom: (delta) => this.zoomCode(delta),
      onGoToLine: () => this.palette.open(':'),
      onStatus: (status) => this.renderStatus(status),
      onCompleteRequest: ({ code, line, character, language }) => (this.hostReady && this.settings.clangdEnabled
        ? this.send({ type: 'cfse:complete', code, line, character, language, cppStd: this.settings.cppStd || 'c++23' })
        : null),
    });
    this.syncSnippets();
  }

  async start() {
    await this.loadCode();
    /** Whether the local runner was ever connected here. */
    this.runnerUsed = await loadValue('runnerUsed', false);
    this.pingHost();
    this.features.emit('start');
    this.stopwatch.load(this.settings.autoTimer);
    const { timeLimitMs, memoryLimitMb } = await loadProblemMeta(this.problem.key);
    this.problem.timeLimitMsOverride = timeLimitMs || 0;
    this.problem.memoryLimitMbOverride = memoryLimitMb || 0;
    this.renderLimits();
    if (this.compilers.length) {
      saveCachedCompilers(this.site.id, this.compilers);
      return;
    }
    this.compilers = await loadCachedCompilers(this.site.id);
    if (this.compilers.length) return;
    this.compilers = await this.site.fetchCompilers(this.problem);
    saveCachedCompilers(this.site.id, this.compilers);
  }

  // ---- Several problems on one page ----

  /** Whether another problem has the page. Then only what this one started itself goes on: its run and its submission. */
  get away() {
    return !this.host.isConnected;
  }

  /** Takes the panel off the page as it is. Only the OCD site does that, see ocd/solve.js. */
  leave() {
    if (this.away) return;
    if (this.draftTimer) this.saveDraftNow();
    for (const dialog of this.root.querySelectorAll('dialog[open]')) dialog.close();
    this.closeMenus();
    if (this.tests.console.on && this.tests.runId) this.tests.cancel(); // nobody is left to type its input
    this.stopwatch.leave();
    this.scrolled = [...this.root.querySelectorAll(SCROLLING)].map((el) => [el, el.scrollTop, el.scrollLeft]);
    this.page.leave();
    this.host.remove();
  }

  /** Takes over what was changed beside another problem, or in another tab. Before `back()`. */
  async catchUp() {
    const [settings, templates, snippetPacks] = await Promise.all([loadSettings(), loadTemplates(), loadSnippetPacks()]);
    const differ = (a, b) => JSON.stringify(a) !== JSON.stringify(b);
    const { language = this.settings.language, ...patch } = Object.fromEntries(Object.entries(settings).filter(([key, value]) => !PAGE_SETTINGS.includes(key) && differ(value, this.settings[key])));
    const otherTemplates = differ(templates, this.templates);
    Object.assign(this, { templates, snippetPacks });
    this.syncSnippets();
    this.renderTemplatesMenu();
    if (Object.keys(patch).length) this.takeOver(patch);
    // Code that was written here in another language than the last one used elsewhere stays in front
    if (language !== this.settings.language && (await loadDraft(this.problem.key, this.settings.language)) === null) await this.switchLanguage(language);
    else if (otherTemplates && (await loadDraft(this.problem.key, language)) === null) await this.loadCode();
  }

  back() {
    document.documentElement.append(this.host);
    this.page.back();
    this.previewed = null;
    this.applyDimensions();
    this.paint();
    for (const [el, top, left] of this.scrolled) Object.assign(el, { scrollTop: top, scrollLeft: left });
    this.stopwatch.back();
    if (this.isOpen) this.editor.focus();
    if (!chrome.runtime?.id) {
      this.onDisconnected();
      return;
    }
    this.pingHost();
    this.lintSoon();
  }

  // ---- Events ----

  bindEvents() {
    const actions = this.actions();
    this.app.addEventListener('click', (e) => {
      const name = e.target.closest('[data-action]')?.dataset.action;
      if (name) actions[name](e.target.closest('[data-action]'), e);
      const dialog = e.target.closest('dialog');
      if (dialog && (e.target === dialog || e.target.closest('[data-close]'))) dialog.close();
    });
    this.$('language').addEventListener('change', (e) => this.switchLanguage(e.target.value));
    this.$('templates').addEventListener('click', (e) => {
      const { template, menu } = e.target.closest('[role="menuitem"]')?.dataset || {};
      if (template) this.applyTemplate(this.templates.find((t) => t.id === template));
      if (menu === 'save') this.library.saveCurrentCode();
      if (menu === 'open') this.library.open('templates');
    });

    window.addEventListener('keydown', freeAltGr, true); // before anybody else hears of the key
    this.root.addEventListener('keydown', (e) => this.onKey(e, true));
    // The site never sees keys typed in the panel; the panel hears a few shortcuts pressed on the site.
    for (const type of ['keydown', 'keypress', 'keyup']) this.host.addEventListener(type, (e) => e.stopPropagation());
    document.addEventListener('keydown', (e) => {
      if (!e.isTrusted) return; // made up by a script of the page
      if (this.isOpen && !this.away && !e.target.closest?.('input, textarea, select, [contenteditable]')) this.onKey(e, false);
    });

    for (const dialog of this.root.querySelectorAll('dialog')) dialog.addEventListener('close', () => this.root.querySelector('.cfse-root').append(this.toaster));
    window.addEventListener('pagehide', () => { if (this.draftTimer) this.saveDraftNow(); });
    window.addEventListener('resize', () => { if (!this.away) this.applyDimensions(); });
    // Whatever needed Chrome's storage stops here, instead of going on with nothing where the user's things should be.
    window.addEventListener('unhandledrejection', (e) => {
      if (this.away || chrome.runtime?.id || !/context invalidated/i.test(e.reason?.message)) return;
      e.preventDefault();
      this.onDisconnected();
    });
    onSettingsChanged((next) => {
      if (this.away) return;
      const changed = SHARED_SETTINGS.filter((key) => next[key] !== this.settings[key] && !(this.hosted && PAGE_SETTINGS.includes(key)));
      if (!changed.length) return;
      Object.assign(this.settings, Object.fromEntries(changed.map((key) => [key, next[key]])));
      this.paint();
      this.appearance.render();
    });

    chrome.runtime.onMessage.addListener((msg) => {
      if (msg?.type === 'cfse:toggle-panel' && !this.away) this.toggleOpen();
      if (msg?.type === 'cfse:native-event') {
        this.tests.onEvent(msg.event);
        this.features.emit('onNativeEvent', msg.event);
      }
      this.features.emit('onMessage', msg);
      if (msg?.type === 'cfse:submit-event' && this.submission.isMine(msg.key)) this.submission.onEvent(msg.event);
    });

    makeResizer(this.$('resize-panel'), {
      axis: () => ({ coordinate: 'clientX', direction: -1 }),
      read: () => this.panelWidth(),
      write: (px) => { this.settings.panelWidthPct = Math.round((px / window.innerWidth) * 1000) / 10; this.applyDimensions(); },
      save: () => saveSettings({ panelWidthPct: this.settings.panelWidthPct }),
      reset: () => this.update({ panelWidthPct: DEFAULT_SETTINGS.panelWidthPct }),
    });
    const testsSize = () => (this.isSide() ? 'sidePaneWidthPx' : 'bottomHeightPx');
    makeResizer(this.$('resize-tests'), {
      axis: () => (this.isSide() ? { coordinate: 'clientX', direction: 1 } : { coordinate: 'clientY', direction: -1 }),
      read: () => this.$('tests').getBoundingClientRect()[this.isSide() ? 'width' : 'height'],
      write: (px) => { this.setMinimized(false); this.settings[testsSize()] = Math.round(px); this.applyDimensions(); },
      save: () => saveSettings({ [testsSize()]: this.settings[testsSize()] }),
      reset: () => this.update({ [testsSize()]: DEFAULT_SETTINGS[testsSize()] }),
    });
  }

  onKey(e, inside) {
    if (e.key === 'Escape' && !e.defaultPrevented && this.closeMenus()) e.preventDefault();
    if (e.defaultPrevented) return;
    const inDialog = Boolean(this.root.querySelector('dialog[open]'));
    let run = inDialog ? null : this.features.first('onKey', e, { inside });
    if (!run && (e.altKey || !(e.metaKey || e.ctrlKey))) return;
    if (run) { /* a feature takes it */ }
    else if (hasMainKey(e) && e.key.toLowerCase() === 'k' && !e.shiftKey) run = () => (inDialog ? this.$('palette').close() : this.palette.open());
    else if (!inDialog && (e.key === "'" || e.code === 'Quote')) run = () => this.toggleRun();
    else if (!inDialog && inside && e.key === 'Enter' && !e.shiftKey) run = () => this.submission.submit();
    else if (!inDialog && inside && e.key.toLowerCase() === 's') run = () => this.saveNow();
    if (!run) return;
    e.preventDefault();
    run();
  }

  /** Closes an open menu or popover, wherever the focus is, and says whether there was one. */
  closeMenus() {
    const open = this.root.querySelector(':is(.popover, .dropdown-menu) > [aria-expanded="true"]');
    if (open) this.root.dispatchEvent(new CustomEvent('basecoat:popover', { detail: { source: this.app } }));
    return Boolean(open);
  }

  /** What the buttons with `data-action` do. */
  actions() {
    return {
      open: () => this.toggleOpen(true),
      close: () => this.toggleOpen(false),
      run: () => this.toggleRun(),
      submit: () => this.submission.submit(),
      timer: () => this.stopwatch.toggle(),
      resetTimer: () => this.stopwatch.reset(),
      palette: () => this.palette.open(),
      settings: () => this.settingsDialog.open(),
      runner: () => this.settingsDialog.open('runner'),
      limits: () => this.settingsDialog.open('runner'),
      copyInstall: (button) => copyFrom(button, installCmd()),
      retryHost: () => this.pingHost(true),
      addTest: () => this.tests.add(),
      resetTests: () => this.tests.resetToSamples(),
      layout: () => this.update({ testsPosition: this.isSide() ? 'bottom' : 'side' }),
      fold: () => this.setMinimized(!this.minimized),
      library: () => this.library.open('templates'),
      find: () => this.editor.run('find'),
      resetCode: () => this.resetCode(),
      nextProblem: () => this.editor.nextProblem(),
      goToLine: () => this.palette.open(':'),
      indent: () => this.update({ tabSize: this.settings.tabSize === 2 ? 4 : 2 }),
      tour: () => this.features.get('tour').begin(),
    };
  }

  /** What the ⌘K palette offers. */
  commands() {
    const { settings, stopwatch, tests } = this;
    const toggle = (key, label) => ({ title: `${settings[key] ? 'Turn off' : 'Turn on'} ${label}`, icon: 'sliders', words: 'setting', run: () => this.update({ [key]: !settings[key] }) });
    return [
      tests.runId ? { title: 'Stop running', icon: 'stop', key: "⌘'", run: () => tests.cancel() } : { title: tests.console.on ? 'Run' : 'Run all tests', icon: 'play', key: "⌘'", run: () => tests.run() },
      { title: `Submit to ${this.site.name}`, icon: 'send', key: '⌘↵', run: () => this.submission.submit() },
      ...(tests.console.on ? [] : [{ title: 'Add a test', icon: 'flask', run: () => tests.add() }]),
      { title: 'Find and replace', icon: 'search', key: '⌘F', run: () => this.editor.run('replace') },
      { title: 'Go to line', icon: 'hash', key: '⌃G', run: () => this.palette.open(':') },
      { title: 'Edit every occurrence of a word', icon: 'pencil', key: '⌘⇧L', run: () => this.editor.run('occurrences') },
      { title: 'Fold all code', icon: 'fold', run: () => this.editor.run('foldAll') },
      { title: 'Unfold all code', icon: 'unfold', run: () => this.editor.run('unfoldAll') },
      { title: 'Start over from your template', icon: 'eraser', words: 'reset clear code', run: () => this.resetCode() },
      { title: 'Save my current code as a template', icon: 'filePlus', run: () => this.library.saveCurrentCode() },
      { title: 'Library: templates, snippets, headers', icon: 'library', words: 'debug.h vscode', run: () => this.library.open() },
      ...(this.hosted ? [] : [
        { title: this.focusMode ? `Show the whole ${this.site.name} page` : 'Show only the problem on the page', icon: 'focus', words: 'focus mode zen', run: () => this.setFocusMode(!this.focusMode) },
        { title: 'Bigger problem text', icon: 'zoomIn', words: 'statement zoom', run: () => this.appearance.zoomStatement(1) },
        { title: 'Smaller problem text', icon: 'zoomOut', words: 'statement zoom', run: () => this.appearance.zoomStatement(-1) },
      ]),
      { title: stopwatch.running ? 'Pause the stopwatch' : 'Start the stopwatch', icon: 'timer', words: 'timer clock', run: () => stopwatch.toggle() },
      { title: this.isSide() ? 'Put the tests below the editor' : 'Put the tests beside the editor', icon: this.isSide() ? 'layoutBottom' : 'layoutSide', words: 'layout', run: () => this.actions().layout() },
      toggle('minimap', 'the minimap'),
      toggle('wordWrap', 'line wrapping'),
      { title: 'Settings', icon: 'settings', words: 'preferences options', run: () => this.settingsDialog.open() },
      { title: 'Keyboard shortcuts', icon: 'keyboard', words: 'keys help', run: () => this.settingsDialog.open('keys') },
      ...(this.covered ? [] : [{ title: 'My submissions', icon: 'history', words: 'open codeforces atcoder', run: () => window.open(this.problem.mySubmissionsUrl, '_blank', 'noopener') }]),
      { title: 'Hide the editor', icon: 'collapse', key: '⌘⇧E', run: () => this.toggleOpen(false) },
      ...this.features.collect('commands'),
    ];
  }

  // ---- Settings and looks ----

  /** Changes settings, saves them and applies whatever they affect. */
  update(patch, origin = null) {
    // A panel too narrow for two panes grows when the tests move beside the editor.
    if (patch.testsPosition === 'side') patch = { ...patch, panelWidthPct: this.widthForSideBySide() };
    const change = () => {
      saveSettings(patch);
      this.takeOver(patch);
    };
    if (origin) reveal(origin, change, this.root);
    else change();
  }

  takeOver(patch) {
    Object.assign(this.settings, patch);
    const has = (...keys) => keys.some((key) => key in patch);
    if (has('tabSize')) this.editor.setTabSize(patch.tabSize);
    if (has('wordWrap')) this.editor.setWordWrap(patch.wordWrap);
    if (has('minimap')) this.editor.setMinimap(patch.minimap);
    if (has('autoSuggest')) this.editor.setAutoSuggest(patch.autoSuggest);
    if (has('liveDiagnostics') && !patch.liveDiagnostics) this.editor.clearDiagnostics();
    if (has('liveDiagnostics', 'cppStd')) this.lintSoon(50);
    if (has('testsPosition')) {
      this.minimized = false;
      this.applyLayout();
    }
    this.applyDimensions();
    this.paint();
    this.appearance.render();
    this.showHost();
    this.renderStatus(this.editor.status());
    this.features.emit('onSettings', patch);
    this.features.refresh();
  }

  /** Colours the panel and the page. `overrides` stand in for settings, for previews. */
  paint(overrides = {}) {
    const settings = { ...this.settings, ...overrides };
    const theme = themeFor(settings);
    this.$('theme').textContent = panelThemeCss(theme);
    this.app.classList.toggle('dark', theme.type === 'dark');
    this.app.classList.toggle('floating', this.hosted || settings.restylePage === false);
    this.$('root').classList.toggle('closed', !this.isOpen);
    this.$('reopen').classList.toggle('visible', !this.isOpen);
    this.page.apply({ open: this.isOpen, settings, theme, focus: this.focusMode });
  }

  previewTheme(id) {
    if (id === this.previewed) return;
    this.previewed = id;
    const theme = id && themeById(id);
    this.paint(theme ? { theme: theme.type, [`${theme.type}Theme`]: theme.id } : {});
  }

  setFocusMode(on) {
    this.focusMode = on;
    this.paint();
    this.appearance.render();
    if (on) this.toast({ title: 'Only the problem is shown', action: { label: 'Show everything', run: () => this.setFocusMode(false) } });
  }

  // ---- Layout ----

  panelWidth() {
    return (window.innerWidth * this.settings.panelWidthPct) / 100;
  }

  isSide() {
    return this.settings.testsPosition !== 'bottom' && this.panelWidth() >= SIDE_BY_SIDE_MIN_PX;
  }

  widthForSideBySide() {
    const enough = Math.max(56, ((SIDE_BY_SIDE_MIN_PX + 40) / window.innerWidth) * 100);
    return this.settings.panelWidthPct >= enough ? this.settings.panelWidthPct : Math.max(62, Math.ceil(enough));
  }

  applyLayout() {
    const side = this.isSide();
    this.side = side;
    this.app.dataset.layout = side ? 'side' : 'bottom';
    this.$('resize-tests').setAttribute('aria-orientation', side ? 'vertical' : 'horizontal');
    this.$('layout').innerHTML = side
      ? iconButton('layoutBottom', 'Put the tests below the editor', 'data-action="layout"')
      : iconButton('layoutSide', 'Put the tests beside the editor', 'data-action="layout"');
    // Beside the code the menu opens to the right, over the code. Below it, its button is at the right edge.
    this.$('tests-menu').querySelector('[data-popover]').dataset.align = side ? 'start' : 'end';
    this.renderFold();
    this.applyDimensions();
  }

  renderFold() {
    this.$('workspace').classList.toggle('minimized', this.minimized);
    const [folded, unfolded] = this.isSide() ? ['chevronRight', 'chevronLeft'] : ['chevronUp', 'chevronDown'];
    this.$('fold').innerHTML = this.minimized ? iconButton(folded, 'Show the tests', 'data-action="fold"') : iconButton(unfolded, 'Fold the tests away', 'data-action="fold"');
  }

  setMinimized(on) {
    if (this.minimized === on) return;
    this.minimized = on;
    this.renderFold();
  }

  applyDimensions() {
    const { settings } = this;
    const set = (name, value) => this.host.style.setProperty(name, value);
    settings.panelWidthPct = clamp(Number(settings.panelWidthPct) || DEFAULT_SETTINGS.panelWidthPct, 28, settings.testsPosition === 'bottom' ? 76 : 82);
    if (this.isSide() !== this.side) {
      this.applyLayout();
      return;
    }
    settings.sidePaneWidthPx = clamp(Number(settings.sidePaneWidthPx) || DEFAULT_SETTINGS.sidePaneWidthPx, 200, 520);
    settings.bottomHeightPx = clamp(Number(settings.bottomHeightPx) || DEFAULT_SETTINGS.bottomHeightPx, 120, Math.round(window.innerHeight * 0.72));
    settings.fontSize = clamp(Number(settings.fontSize) || DEFAULT_SETTINGS.fontSize, 10.5, 20);
    set('--cfse-width', `${settings.panelWidthPct}vw`);
    set('--cfse-side-w', `${settings.sidePaneWidthPx}px`);
    set('--cfse-bottom-h', `${settings.bottomHeightPx}px`);
    set('--cfse-font-size', `${settings.fontSize}px`);
    set('--cfse-ligatures', settings.fontLigatures !== false ? 'contextual' : 'none');
    set('--font-mono', FONTS[settings.fontFamily] || FONTS.auto);
    this.page.setPanelWidth(`${settings.panelWidthPct}vw`);
    this.editor.refresh();
  }

  toggleOpen(open = !this.isOpen) {
    this.isOpen = open;
    this.paint();
    if (open) setTimeout(() => this.editor.focus(), 60);
    this.features.emit('onToggle', open);
  }

  zoomCode(delta) {
    this.update({ fontSize: clamp(Math.round((this.settings.fontSize + delta) * 2) / 2, 10.5, 20) });
    this.saved(`${this.settings.fontSize} px`);
  }

  // ---- Code ----

  async loadCode() {
    const { language } = this.settings;
    const template = getDefaultTemplateForLang(this.templates, language);
    const fresh = template ? expandTemplatePlaceholders(template.code, this.problem) : { code: '', cursorOffset: 0 };
    const draft = await loadDraft(this.problem.key, language);
    const untouched = draft === null || draft === fresh.code;
    this.editor.setValue(draft ?? fresh.code, { cursorOffset: untouched ? fresh.cursorOffset : 0 });
    if (untouched && this.isOpen) this.editor.focus();
    this.lintSoon(200);
  }

  onCodeChange() {
    clearTimeout(this.draftTimer);
    this.draftTimer = setTimeout(async () => {
      if (await this.saveDraftNow()) this.saved('Saved');
      this.warmUp();
    }, DRAFT_DELAY_MS);
    this.lintSoon();
    this.features?.emit('onCodeChange');
  }

  /** Resolves to whether the code is stored now. */
  async saveDraftNow() {
    clearTimeout(this.draftTimer);
    this.draftTimer = null;
    if (!chrome.runtime?.id) {
      this.onDisconnected();
      return false;
    }
    await saveDraft(this.problem.key, this.settings.language, this.editor.getValue());
    return true;
  }

  /** The extension was reloaded or updated: a page that was open keeps its panel, but can store nothing any more. */
  onDisconnected() {
    if (this.disconnected) return;
    this.disconnected = true;
    this.setHost(false, 'Extension context invalidated');
    this.toast({
      title: 'The extension was updated',
      description: 'New changes on this page are not saved. Copy your code, then reload.',
      category: 'warning',
      duration: 24 * 60 * 60 * 1000,
      action: {
        label: 'Copy and reload',
        run: async () => {
          try {
            await navigator.clipboard.writeText(this.editor.getValue());
            location.reload();
          } catch {
            this.toast({ title: 'The code could not be copied', description: 'Copy it by hand before you reload the page.', category: 'error' });
          }
        },
      },
    });
  }

  saveToDisk(code) {
    const fileName = slugifyFilename(this.problem, LANGUAGES[this.settings.language].ext);
    return this.send({ type: 'cfse:native-save-solution', directory: this.settings.solutionsDir, fileName, code }).then((res) => ({ ...res, fileName }));
  }

  async saveNow() {
    if (!(await this.saveDraftNow())) return;
    if (!this.settings.autoSaveToDisk) {
      this.saved('Saved');
      return;
    }
    const res = await this.saveToDisk(this.editor.getValue());
    if (res.ok) this.saved(`Saved to ${res.fileName}`);
    else this.toast({ title: 'Saved in the browser, but not to disk', description: res.error, category: 'warning' });
  }

  /** A short note next to the editor's buttons. */
  saved(text) {
    const el = this.$('saved');
    el.innerHTML = html`${icon('check')}${text}`;
    el.classList.add('show');
    clearTimeout(this.savedTimer);
    this.savedTimer = setTimeout(() => el.classList.remove('show'), SAVED_VISIBLE_MS);
  }

  async switchLanguage(language) {
    if (!(await this.saveDraftNow())) {
      this.$('language').value = this.settings.language;
      return;
    }
    this.$('language').value = language;
    this.update({ language });
    this.editor.setLanguage(language);
    this.editor.clearDiagnostics();
    this.syncSnippets();
    this.renderTemplatesMenu();
    await this.loadCode();
  }

  async applyTemplate(template) {
    if (template.language !== this.settings.language) await this.switchLanguage(template.language);
    const { code, cursorOffset } = expandTemplatePlaceholders(template.code, this.problem);
    this.editor.setValue(code, { cursorOffset, recordHistory: true });
    this.afterReplace(`Now using ${template.name}`);
  }

  resetCode() {
    const template = getDefaultTemplateForLang(this.templates, this.settings.language);
    if (template) {
      this.applyTemplate(template);
      return;
    }
    this.editor.setValue('', { recordHistory: true });
    this.afterReplace('Editor cleared');
  }

  afterReplace(title) {
    this.saveDraftNow();
    this.lintSoon(150);
    this.editor.focus();
    this.toast({ title, undo: () => this.editor.run('undo') });
  }

  /** What runs code in a language: 'runner', 'builtin' (the compiler inside the extension), or null when nothing here can. */
  runsOn(language = this.settings.language) {
    if (this.hostReady && this.toolchains?.[language]?.available !== false) return 'runner';
    if (this.builtin && BUILTIN_LANGUAGES.includes(language)) return 'builtin';
    return this.hostReady ? 'runner' : null; // the runner says what is missing
  }

  checksWhileTyping() {
    return this.runsOn() && this.settings.liveDiagnostics !== false && ['cpp', 'c'].includes(this.settings.language);
  }

  /**
   * Has the built-in compiler get ready, so that nobody waits for that after pressing Run. Only for those who write code:
   * it takes some 200 MB, too much for everybody who opens a problem. Asking again costs nothing.
   */
  warmUp() {
    if (this.away || this.runsOn() !== 'builtin') return;
    void this.daemon('/warm-up', { settings: this.settings }, { builtin: true });
  }

  lintSoon(delay = LINT_DELAY_MS) {
    this.tests?.onCodeChange(); // this is called after every change, also those that are not typed
    clearTimeout(this.lintTimer);
    this.lintSeq += 1; // an answer about the code before this change comes too late
    if (this.away || !this.checksWhileTyping()) return;
    this.lintTimer = setTimeout(async () => {
      const seq = this.lintSeq;
      const { language, cppStd, compileFlags, defineLocal } = this.settings;
      const res = await this.send({ type: 'cfse:lint', builtin: this.runsOn() === 'builtin', code: this.editor.getValue(), language, cppStd: cppStd || 'c++23', settings: { compileFlags, defineLocal } });
      if (seq !== this.lintSeq) return;
      this.checkerMissing = res?.available === false;
      // Another tab was checked in between, or the computer was too busy.
      if (res?.outdated) this.lintSoon(LINT_AGAIN_MS);
      else if (res?.ok && res.available !== false && Array.isArray(res.diagnostics)) this.editor.setDiagnostics(res.diagnostics);
    }, delay);
  }

  // ---- Running and submitting ----

  toggleRun() {
    if (this.tests.runId) this.tests.cancel();
    else this.tests.run();
  }

  setRunning(on) {
    this.setBusy('run', on);
    this.$('submit').classList.remove('ready');
    this.$('run').classList.toggle('stop', on);
    this.$('run').innerHTML = on ? html`${icon('stop')}<span>Stop</span>` : html`${icon('play')}<span>Run</span><kbd class="kbd">${keyLabel("⌘'")}</kbd>`;
  }

  setBusy(what, on) {
    if (on) this.busy.add(what);
    else this.busy.delete(what);
    this.app.toggleAttribute('data-busy', this.busy.size > 0);
  }

  suggestSubmit() {
    replay(this.$('submit'), 'ready');
  }

  celebrate() {
    const { primary, success, warning, purple, info } = themeFor(this.settings).vars;
    if (this.settings.confetti !== false && !this.away) celebrate(this.app, [primary, success, warning, purple, info]);
  }

  // ---- Status ----

  renderStatus({ line, column, cursors, selected, errors, warnings, problem }) {
    const status = this.root.querySelector('.cfse-status');
    for (const [name, count] of [['error', errors], ['warning', warnings]]) {
      const el = status.querySelector(`.${name}`);
      el.dataset.count = count;
      el.lastElementChild.textContent = count;
    }
    const message = this.$('problem');
    message.textContent = problem?.message || '';
    message.title = problem?.message || '';
    message.dataset.severity = problem?.severity || '';
    this.$('caret').textContent = cursors > 1 ? `${cursors} cursors` : selected ? `${selected} selected` : `Ln ${line}, Col ${column}`;
    this.$('indent').textContent = `Spaces: ${this.settings.tabSize}`;
  }

  renderRunner() {
    const { language, cppStd, cppCompiler, cCompiler } = this.settings;
    const tools = { cpp: this.toolchains?.cpp, c: this.toolchains?.c }[language];
    const chosen = { cpp: cppCompiler, c: cCompiler }[language] || tools?.default;
    const compiler = (tools?.options?.find((o) => o.path === chosen) || tools?.options?.[0])?.path?.split(/[\\/]/).pop().replace(/\.exe$/i, '');
    const label = language === 'cpp' ? (cppStd || 'c++23').toUpperCase() : LANGUAGES[language].label;
    const on = this.runsOn();
    this.$('host').lastElementChild.textContent = on === 'builtin' ? `${label}, built-in` : on && compiler ? `${label}, ${compiler}` : label;
  }

  renderLimits() {
    const { timeLimitMs, timeLimitMsOverride, memoryLimitMb, memoryLimitMbOverride } = this.problem;
    this.$('limits').innerHTML = html`${icon('clock')}${formatLimit(timeLimitMsOverride || timeLimitMs)}, ${memoryLimitMbOverride || memoryLimitMb} MB`;
  }

  renderTimer() {
    const { running, ms } = this.stopwatch;
    const el = this.$('timer');
    el.lastElementChild.textContent = formatDuration(ms);
    el.classList.toggle('running', running);
    el.dataset.tip = running ? 'Pause the stopwatch' : 'Start the stopwatch';
    this.$('timer-reset').hidden = running || ms < 1000;
  }

  renderTemplatesMenu() {
    const { language } = this.settings;
    const own = this.templates.filter((t) => t.language === language);
    this.$('templates').querySelector('[role="menu"]').innerHTML = html`
      ${own.length > 0 && html`<div role="group"><span role="heading">Start again with</span>${own.map((t) => html`<div role="menuitem" data-template="${t.id}">${icon(t.isDefault ? 'star' : 'fileCode')}${t.name}${t.isDefault && html`<small>default</small>`}</div>`)}</div><hr role="separator" />`}
      <div role="menuitem" data-menu="save">${icon('filePlus')}Save my current code</div>
      <div role="menuitem" data-menu="open">${icon('library')}Manage templates</div>`;
  }

  /** `ok` is null while the first answer is awaited. */
  setHost(ok, error = '') {
    this.hostReady = Boolean(ok);
    this.hostError = error;
    this.hostAsked = ok !== null;
    this.showHost();
  }

  /** Also after the language changed, as each can run somewhere else. */
  showHost() {
    const [ok, error] = [this.hostAsked ? this.hostReady : null, this.hostError || ''];
    const on = this.runsOn();
    const button = this.$('host');
    button.firstElementChild.className = `cfse-dot ${ok === null ? '' : on ? 'ok' : 'err'}`;
    button.dataset.tip = ok === null ? 'Getting ready to run code…'
      : on === 'builtin' ? 'Runs with the built-in compiler, inside your browser'
        : on ? 'Local runner connected' : HAS_RUNNER ? `Local runner offline. ${error.split('\n')[0]}` : NO_RUNNER;
    const banner = this.$('banner');
    const { text, command, expected } = runnerTrouble(error, this.runnerUsed, this.builtin && LANGUAGES[this.settings.language].label);
    banner.querySelector('p').innerHTML = html`${text} ${command && html`<code>${command}</code>`}`;
    banner.querySelector('[data-action="copyInstall"]').hidden = !command;
    // Writing and submitting works without the runner, so nobody hears about it before they want to run something
    banner.hidden = ok === null || Boolean(on) || Boolean(expected) || !(this.runnerUsed || this.runnerWanted);
    this.renderRunner();
  }

  async pingHost(refresh = false) {
    const res = await this.send({ type: 'cfse:native-ping', refresh });
    this.builtin = Boolean(res?.builtin);
    if (!res?.ok) {
      this.setHost(false, res?.error || '');
      return;
    }
    this.toolchains = res.toolchains;
    this.setHost(true);
    if (!this.runnerUsed) {
      this.runnerUsed = true;
      void saveValue('runnerUsed', true);
    }
    this.lintSoon(200);
    if (this.settings.syncTemplatesToDisk) this.syncTemplates();
    this.syncSnippetPacks();
  }

  // ---- Templates and snippets, mirrored to disk by the local runner ----

  async saveTemplates(templates) {
    this.templates = templates;
    this.renderTemplatesMenu();
    await saveTemplates(templates);
    if (this.settings.syncTemplatesToDisk && this.hostReady) await this.send({ type: 'cfse:native-save-templates', templates });
  }

  async saveSnippets(packs) {
    this.snippetPacks = packs;
    this.syncSnippets();
    await saveSnippetPacks(packs);
    if (this.hostReady) await this.send({ type: 'cfse:snippets-save', packs });
  }

  syncSnippets() {
    this.editor.setSnippets(getActiveSnippetItems(this.snippetPacks, this.settings.language));
  }

  activeSnippets() {
    return getActiveSnippetItems(this.snippetPacks, this.settings.language).map((s) => ({ name: s.detail, prefix: s.label, body: s.snippetBody }));
  }

  /** Whichever copy changed last wins. */
  async syncTemplates() {
    const res = await this.send({ type: 'cfse:native-load-templates' });
    if (!res?.ok) return;
    if (!res.exists) await this.send({ type: 'cfse:native-save-templates', templates: this.templates });
    else if (res.templates?.length && newest(res.templates) > newest(this.templates)) {
      this.templates = await saveTemplates(res.templates);
      this.renderTemplatesMenu();
    }
  }

  async syncSnippetPacks() {
    const res = await this.send({ type: 'cfse:snippets-load' });
    if (!res?.ok) return;
    if (res.exists && res.packs?.length && newest(res.packs) > newest(this.snippetPacks)) {
      this.snippetPacks = await saveSnippetPacks(res.packs);
      this.syncSnippets();
    } else if (!res.exists && this.snippetPacks.length) {
      await this.send({ type: 'cfse:snippets-save', packs: this.snippetPacks });
    }
  }

  // ---- Helpers ----

  /** Sends a message to the background worker. Never rejects. */
  async send(message) {
    try {
      return await chrome.runtime.sendMessage(message);
    } catch (err) {
      return { ok: false, error: err?.message || String(err) };
    }
  }

  /**
   * Asks the local runner. `body` makes it a POST. Resolves to its answer, `{ ok: false, error }` when that fails.
   * With `stream` the answer comes as events with the `runId` of the body, through the features' `onNativeEvent`.
   * With `builtin` the compiler inside the extension is asked instead. It knows what runs code: /run, /stress, /lint and /cancel.
   */
  daemon(path, body = null, { stream = false, builtin = false } = {}) {
    return this.send({ type: stream ? 'cfse:daemon-stream' : 'cfse:daemon', path, body, builtin });
  }

  /**
   * A dialog of its own for a feature. Fill and wire `sheet.body`; it opens with `sheet.open()`.
   * `width` and `height` are the most it takes. `actions` is markup at the right of the title.
   */
  sheet({ id, title, width = 860, height = 640, actions = '' }) {
    const dialog = document.createElement('dialog');
    dialog.className = 'dialog cfse-sheet';
    dialog.id = `cfse-${id}`;
    dialog.setAttribute('aria-label', title);
    dialog.innerHTML = html`<div style="width:min(${width}px, 94vw);height:min(${height}px, 90vh)">
      <header><h2>${title}</h2><span class="cfse-spacer"></span>${actions}</header>
      <div class="cfse-sheet-body"></div>
      <button type="button" class="btn cfse-close" data-variant="ghost" data-size="icon-sm" data-close aria-label="Close">${icon('close')}</button>
    </div>`;
    this.app.append(dialog);
    dialog.addEventListener('close', () => this.root.querySelector('.cfse-root').append(this.toaster));
    return { dialog, body: dialog.querySelector('.cfse-sheet-body'), open: () => { if (!dialog.open) dialog.showModal(); }, close: () => dialog.close() };
  }

  /** A toast that suggests what to do about a run. Only the first one per run is shown, the others return false. */
  offer(options) {
    if (this.offered) return false;
    this.offered = true;
    this.toast(options);
    return true;
  }

  /** `undo` or `action: { label, run }` adds a button. */
  toast({ title, description, category = 'info', undo, action = undo && { label: 'Undo', run: undo }, duration = action ? 7000 : 3200 }) {
    const dialog = this.root.querySelector('dialog[open] > div');
    (dialog || this.$('root')).append(this.toaster);
    const el = this.toaster.toast({ title, description, category, duration, action: action && { label: action.label } });
    el.querySelector('[data-toast-action]')?.addEventListener('click', () => action.run());
  }
}

const newest = (items) => Math.max(0, ...items.map((i) => Number(i.updatedAt) || 0));
