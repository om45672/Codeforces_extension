import { CodeEditor } from '../editor/codeEditor.js';
import { parseVscodeSnippets, getActiveSnippetItems } from '../editor/snippets.js';
import {
  LANGUAGES,
  LANGUAGE_ORDER,
  expandTemplatePlaceholders,
  pickBestCfProgramType,
} from '../state/defaults.js';
import {
  saveSettings,
  saveTemplates,
  loadDraft,
  saveDraft,
  saveCustomTests,
  saveSnippetPacks,
  loadCachedCfCompilers,
  saveCachedCfCompilers,
  getDefaultTemplateForLang,
  slugifyFilename,
} from '../state/storage.js';
import { fetchCfCompilers, startVerdictPolling, fetchSubmissionDetails } from '../cf/submitter.js';
import { renderDiffHtml, escapeHtml } from './diffView.js';
import { PANEL_CSS } from './styles.js';
import { HOST_PAGE_CSS } from './hostStyles.js';
import { ICONS } from './icons.js';

const INSTALL_CMD = 'bash /Users/apple/Code/C_Cpp_shit/Codeforces_extension/install.sh';
const VSCODE_SNIPPETS_DIR = '~/Library/Application Support/Code/User/snippets/';
const HEADERS_DIR_DISPLAY = '~/.cf-side-editor/headers';
const BARS = '<span class="cfse-bars" aria-hidden="true"><i></i><i></i><i></i></span>';

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function verdictClass(v) {
  switch (v) {
    case 'AC': return 'ac';
    case 'WA': return 'wa';
    case 'CE': return 'ce';
    case 'TLE': return 'tle';
    case 'MLE': return 'mle';
    case 'OLE': return 'ole';
    case 'RE': return 're';
    case 'RAN': return 'ran';
    case 'RUNNING': return 'running';
    default: return 'idle';
  }
}

export class SideEditorPanel {
  constructor({ problem, settings, templates, tests, snippetPacks = [] }) {
    this.problem = problem;
    this.settings = settings;
    this.templates = templates;
    this.snippetPacks = snippetPacks;
    this.tests = tests; // [{ id, name, input, expected, isSample }]
    this.testResults = new Map(); // testId -> result object
    this.activeTab = tests[0]?.id || 'log';
    this.openCards = new Set(tests[0] ? [tests[0].id] : ['log']);
    this.diffModes = new Map(); // testId -> boolean (true = show diff)
    this.compilerLog = { text: '', diagnostics: [], status: '', elapsedMs: 0, compiler: '' };
    this.localStatus = { cls: 'idle', text: 'Ready', metric: '' };
    this.cfStatus = null;
    this.isRunning = false;
    this.isSubmitting = false;
    this.pollAbort = null;
    this.toolchains = null;
    this.hostReady = false;
    this.hostError = '';
    this.cfCompilers = problem.sidebarCompilers || [];
    this.selectedTemplateId = templates.find((t) => t.language === settings.language)?.id || templates[0]?.id || null;
    this.tplFilterLang = 'all';
    this.hubTab = 'templates'; // 'templates' | 'snippets' | 'headers'
    this.selectedPackId = snippetPacks[0]?.id || null;
    this.snippetSearch = '';
    this.snippetEditMode = false;
    this.snippetDraftName = 'cpp.json';
    this.snippetDraftLang = 'cpp';
    this.snippetDraftJson = '';
    this.headersList = [];
    this.selectedHeaderName = 'debug.h';
    this.headerDraftContent = '';
    this.isOpen = Boolean(settings.autoOpen);
    this.bottomMinimized = false;
    this.draftSaveTimer = null;
    this.lintTimer = null;
    this.lintSeq = 0;
    this.toastTimer = null;
    this.currentRunId = null;

    this.mount();
  }

  mount() {
    // 1. Inject minimal host-page reflow stylesheet
    if (!document.getElementById('cfse-host-style')) {
      const style = document.createElement('style');
      style.id = 'cfse-host-style';
      style.textContent = HOST_PAGE_CSS;
      document.head.appendChild(style);
    }

    // 2. Create Shadow DOM host
    const existingHost = document.getElementById('cfse-shadow-host');
    if (existingHost) existingHost.remove();

    this.hostEl = document.createElement('div');
    this.hostEl.id = 'cfse-shadow-host';
    this.hostEl.setAttribute('data-theme', this.settings.theme || 'dark');
    this.shadow = this.hostEl.attachShadow({ mode: 'open' });

    const shadowStyle = document.createElement('style');
    shadowStyle.textContent = PANEL_CSS;
    this.shadow.appendChild(shadowStyle);

    // 3. Build skeleton markup
    const wrap = document.createElement('div');
    wrap.innerHTML = this.renderShell();
    while (wrap.firstChild) this.shadow.appendChild(wrap.firstChild);

    document.documentElement.appendChild(this.hostEl);

    this.cacheRefs();
    this.applyDimensions();
    this.applyOpenState();
    this.initEditor();
    this.bindEvents();
    this.renderTestTabs();
    this.renderActiveTestBody();
    this.renderStatusBar();
    this.loadInitialData();
  }

  renderShell() {
    const langOpts = LANGUAGE_ORDER.map(
      (id) => `<option value="${id}" ${this.settings.language === id ? 'selected' : ''}>${LANGUAGES[id].label}</option>`
    ).join('');
    const probShort = `${this.problem.contestId}${this.problem.index}`;
    const probName = this.problem.title.replace(/^[A-Z]\d*\.\s*/, '');
    const tlLabel = `${this.problem.timeLimitMs >= 1000 ? `${this.problem.timeLimitMs / 1000} s` : `${this.problem.timeLimitMs} ms`}`;
    const mlLabel = `${this.problem.memoryLimitMb} MB`;

    return `
      <button class="cfse-reopen-tab" id="cfse-reopen" title="Open Side Editor (Cmd+Shift+E)">
        ${BARS}
        <span>Editor</span>
      </button>

      <aside class="cfse-root ${this.isSideLayout() ? 'layout-side' : ''}" id="cfse-root" aria-label="Codeforces Side Editor">
        <div class="cfse-resize-x" id="cfse-resize-x" title="Drag to resize editor width"></div>

        <header class="cfse-header">
          <div class="cfse-header-left">
            ${BARS}
            <span class="cfse-prob-badge" title="${escapeHtml(this.problem.title)}">${escapeHtml(probShort)}<span class="cfse-prob-title"> ${escapeHtml(probName)}</span></span>
            <span class="cfse-limits">${escapeHtml(tlLabel)}, ${escapeHtml(mlLabel)}</span>
            <button class="cfse-host-dot" id="cfse-host-dot" title="Checking local Mac runner…" aria-label="Local runner status"></button>
          </div>
          <div class="cfse-header-right">
            <div class="cfse-icon-group">
              <button class="cfse-btn cfse-btn-ghost cfse-btn-icon" id="cfse-layout-btn" title="${this.isSideLayout() ? 'Move tests below the editor' : 'Move tests beside the editor'}">
                ${this.isSideLayout() ? ICONS.layoutBottom : ICONS.layoutSide}
              </button>
              <button class="cfse-btn cfse-btn-ghost cfse-btn-icon" id="cfse-theme-btn" title="Toggle dark/light theme">
                ${this.settings.theme === 'light' ? ICONS.moon : ICONS.sun}
              </button>
              <button class="cfse-btn cfse-btn-ghost cfse-btn-icon" id="cfse-settings-btn" title="Settings">
                ${ICONS.settings}
              </button>
              <button class="cfse-btn cfse-btn-ghost cfse-btn-icon" id="cfse-collapse-btn" title="Hide editor (Cmd+Shift+E)">
                ${ICONS.collapse}
              </button>
            </div>
            <button class="cfse-btn cfse-btn-run" id="cfse-run-btn" title="Run local tests (Cmd+')">
              ${ICONS.play}<span>Run</span><span class="cfse-kbd">⌘'</span>
            </button>
            <button class="cfse-btn cfse-btn-submit" id="cfse-submit-btn" title="Submit to Codeforces (Cmd+Enter)">
              <span>Submit</span><span class="cfse-kbd">⌘↵</span>
            </button>
          </div>
        </header>

        <div class="cfse-banner" id="cfse-host-banner">
          <div style="min-width:0;">
            <strong>Local runner offline.</strong>
            Run in Terminal: <code>${escapeHtml(INSTALL_CMD)}</code>, then reload extension.
          </div>
          <div class="cfse-row" style="flex-shrink:0;">
            <button class="cfse-btn cfse-btn-sm" id="cfse-copy-install">${ICONS.copy}<span>Copy</span></button>
            <button class="cfse-btn cfse-btn-sm" id="cfse-retry-host">${ICONS.reset}<span>Retry</span></button>
          </div>
        </div>

        <div class="cfse-workspace" id="cfse-workspace">
          <section class="cfse-editor-pane" aria-label="Code">
            <div class="cfse-toolbar">
              <div class="cfse-toolbar-left">
                <select class="cfse-select" id="cfse-lang-select" title="Language">
                  ${langOpts}
                </select>
                <button class="cfse-btn cfse-btn-ghost" id="cfse-templates-btn" title="Templates, snippets and headers">
                  ${ICONS.template}<span>Templates</span>
                </button>
                <span class="cfse-save-indicator" id="cfse-save-indicator"></span>
              </div>
              <div class="cfse-toolbar-right">
                <button class="cfse-btn cfse-btn-ghost cfse-btn-icon" id="cfse-save-tpl-btn" title="Save current code as a template">
                  ${ICONS.save}
                </button>
                <button class="cfse-btn cfse-btn-ghost cfse-btn-icon" id="cfse-reset-code-btn" title="Clear code and restore default template (⌘Z to undo)">
                  ${ICONS.reset}
                </button>
              </div>
            </div>
            <div class="cfse-editor-wrap" id="cfse-editor-mount"></div>
          </section>

          <div class="cfse-resize-y" id="cfse-resize-y" title="Drag to resize test results pane"></div>

          <section class="cfse-bottom" id="cfse-bottom">
            <div class="cfse-status-bar">
              <div class="cfse-status-left" id="cfse-local-status"></div>
              <div class="cfse-status-right">
                <div id="cfse-cf-status"></div>
                <button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon" id="cfse-bottom-toggle" title="Minimize/expand test pane">
                  ${this.isSideLayout() ? ICONS.chevronLeft : ICONS.chevronDown}
                </button>
              </div>
            </div>
            <div class="cfse-test-tabs" id="cfse-test-tabs"></div>
            <div class="cfse-test-body" id="cfse-test-body"></div>
            <div class="cfse-cph-footer" id="cfse-cph-footer">
              <button class="cfse-btn cfse-btn-ghost cfse-cph-new-btn" id="cfse-cph-new-test">
                ${ICONS.plus}<span>Add test</span>
              </button>
              <button class="cfse-btn cfse-btn-ghost cfse-btn-icon" id="cfse-cph-reset-tests" title="Reset to problem samples">
                ${ICONS.reset}
              </button>
            </div>
          </section>
        </div>

        <!-- Templates / Snippets / Headers Hub Modal -->
        <div class="cfse-modal-backdrop" id="cfse-tpl-modal">
          <div class="cfse-modal" role="dialog" aria-modal="true" aria-label="Library">
            <div class="cfse-modal-head">
              <h3 class="cfse-modal-title">Library</h3>
              <button class="cfse-btn cfse-btn-ghost cfse-btn-icon" data-close-modal="tpl">${ICONS.close}</button>
            </div>
            <div class="cfse-modal-tabs" id="cfse-hub-tabs">
              <button class="cfse-modal-tab active" data-hub-tab="templates">Templates</button>
              <button class="cfse-modal-tab" data-hub-tab="snippets">Snippets</button>
              <button class="cfse-modal-tab" data-hub-tab="headers">Headers</button>
            </div>
            <div class="cfse-modal-body" id="cfse-tpl-modal-body"></div>
          </div>
        </div>

        <!-- Settings Modal -->
        <div class="cfse-modal-backdrop" id="cfse-settings-modal">
          <div class="cfse-modal" role="dialog" aria-modal="true" aria-label="Settings">
            <div class="cfse-modal-head">
              <h3 class="cfse-modal-title">Settings</h3>
              <button class="cfse-btn cfse-btn-ghost cfse-btn-icon" data-close-modal="settings">${ICONS.close}</button>
            </div>
            <div class="cfse-modal-body" id="cfse-settings-modal-body"></div>
          </div>
        </div>

        <!-- Submission Details Modal -->
        <div class="cfse-modal-backdrop" id="cfse-sub-modal">
          <div class="cfse-modal" role="dialog" aria-modal="true" aria-label="Submission Details">
            <div class="cfse-modal-head">
              <h3 class="cfse-modal-title" id="cfse-sub-title">Submission Details</h3>
              <div class="cfse-row">
                <a class="cfse-btn cfse-btn-sm" id="cfse-sub-open-ext" href="#" target="_blank" rel="noopener noreferrer">${ICONS.external}<span>Open Tab</span></a>
                <button class="cfse-btn cfse-btn-ghost cfse-btn-icon" data-close-modal="sub">${ICONS.close}</button>
              </div>
            </div>
            <div class="cfse-modal-body" id="cfse-sub-modal-body"></div>
          </div>
        </div>

        <div class="cfse-toast" id="cfse-toast"></div>
      </aside>
    `;
  }

  cacheRefs() {
    const q = (id) => this.shadow.getElementById(id);
    this.el = {
      root: q('cfse-root'),
      reopen: q('cfse-reopen'),
      resizeX: q('cfse-resize-x'),
      resizeY: q('cfse-resize-y'),
      hostDot: q('cfse-host-dot'),
      hostBanner: q('cfse-host-banner'),
      copyInstall: q('cfse-copy-install'),
      retryHost: q('cfse-retry-host'),
      runBtn: q('cfse-run-btn'),
      submitBtn: q('cfse-submit-btn'),
      langSelect: q('cfse-lang-select'),
      templatesBtn: q('cfse-templates-btn'),
      saveTplBtn: q('cfse-save-tpl-btn'),
      resetCodeBtn: q('cfse-reset-code-btn'),
      layoutBtn: q('cfse-layout-btn'),
      saveIndicator: q('cfse-save-indicator'),
      themeBtn: q('cfse-theme-btn'),
      settingsBtn: q('cfse-settings-btn'),
      collapseBtn: q('cfse-collapse-btn'),
      workspace: q('cfse-workspace'),
      editorMount: q('cfse-editor-mount'),
      bottom: q('cfse-bottom'),
      bottomToggle: q('cfse-bottom-toggle'),
      cphNewTest: q('cfse-cph-new-test'),
      cphResetTests: q('cfse-cph-reset-tests'),
      localStatus: q('cfse-local-status'),
      cfStatus: q('cfse-cf-status'),
      testTabs: q('cfse-test-tabs'),
      testBody: q('cfse-test-body'),
      tplModal: q('cfse-tpl-modal'),
      hubTabs: q('cfse-hub-tabs'),
      tplBody: q('cfse-tpl-modal-body'),
      settingsModal: q('cfse-settings-modal'),
      settingsBody: q('cfse-settings-modal-body'),
      subModal: q('cfse-sub-modal'),
      subTitle: q('cfse-sub-title'),
      subOpenExt: q('cfse-sub-open-ext'),
      subBody: q('cfse-sub-modal-body'),
      toast: q('cfse-toast'),
    };
  }

  initEditor() {
    this.editor = new CodeEditor({
      parent: this.el.editorMount,
      initialCode: '',
      language: this.settings.language,
      theme: this.settings.theme,
      tabSize: this.settings.tabSize,
      wordWrap: this.settings.wordWrap,
      autoSuggest: this.settings.autoSuggest !== false,
      onChange: (code) => this.handleCodeChange(code),
      onRun: () => this.runTests(),
      onSubmit: () => this.submitSolution(),
      onSave: () => this.handleManualSave(),
      onZoom: (delta) => this.zoomFont(delta),
      onCompleteRequest: ({ code, line, character, language }) => {
        if (!this.hostReady || this.settings.clangdEnabled !== true) {
          return Promise.resolve({ ok: false, items: [] });
        }
        return this.sendBg({
          type: 'cfse:complete',
          code,
          line,
          character,
          language,
          cppStd: this.settings.cppStd || 'c++23',
        });
      },
    });
    this.syncEditorSnippets();
  }

  syncEditorSnippets() {
    if (!this.editor) return;
    this.editor.setSnippets(getActiveSnippetItems(this.snippetPacks, this.settings.language));
  }

  async resetToDefaultTemplate() {
    const lang = this.settings.language;
    const tpl = getDefaultTemplateForLang(this.templates, lang);
    if (tpl) {
      const expanded = expandTemplatePlaceholders(tpl.code, this.problem);
      this.editor.setValue(expanded.code, { cursorOffset: expanded.cursorOffset, recordHistory: true });
      await saveDraft(this.problem.key, lang, expanded.code);
      this.showToast(`Reset to "${tpl.name}" (⌘Z to undo)`);
    } else {
      this.editor.setValue('', { cursorOffset: 0, recordHistory: true });
      await saveDraft(this.problem.key, lang, '');
      this.showToast('Cleared editor (⌘Z to undo)');
    }
    this.scheduleLint(150);
    this.editor.focus();
  }

  async loadInitialData() {
    await this.loadCodeForLanguage(this.settings.language);
    this.pingHost(false);

    // Load cached CF compilers and refresh silently in background if needed
    const cached = await loadCachedCfCompilers();
    if (this.cfCompilers.length > 0) {
      await saveCachedCfCompilers(this.cfCompilers);
    } else if (cached.length > 0) {
      this.cfCompilers = cached;
    } else {
      fetchCfCompilers(this.problem.submitUrl).then((opts) => {
        if (opts.length > 0) {
          this.cfCompilers = opts;
          saveCachedCfCompilers(opts);
        }
      });
    }
  }

  async loadCodeForLanguage(language) {
    const draft = await loadDraft(this.problem.key, language);
    const defaultTpl = getDefaultTemplateForLang(this.templates, language);
    const expanded = defaultTpl ? expandTemplatePlaceholders(defaultTpl.code, this.problem) : null;

    if (draft !== null) {
      const isUntouchedTemplate = expanded && draft === expanded.code && expanded.cursorOffset !== null;
      const cursorOffset = isUntouchedTemplate ? expanded.cursorOffset : 0;
      this.editor.setValue(draft, { cursorOffset, recordHistory: false });
      this.el.saveIndicator.textContent = 'Draft loaded';
      setTimeout(() => {
        if (this.el.saveIndicator.textContent === 'Draft loaded') this.el.saveIndicator.textContent = '';
      }, 1800);
      if (isUntouchedTemplate && this.isOpen) {
        requestAnimationFrame(() => this.editor?.focus());
      }
      return;
    }

    if (expanded) {
      this.editor.setValue(expanded.code, { cursorOffset: expanded.cursorOffset, recordHistory: false });
      this.el.saveIndicator.textContent = defaultTpl.name;
      setTimeout(() => {
        if (this.el.saveIndicator.textContent === defaultTpl.name) this.el.saveIndicator.textContent = '';
      }, 2000);
      if (this.isOpen && expanded.cursorOffset !== null) {
        requestAnimationFrame(() => this.editor?.focus());
      }
    } else {
      this.editor.setValue('', { cursorOffset: 0, recordHistory: false });
    }
  }

  handleCodeChange(code) {
    this.el.saveIndicator.textContent = 'Saving…';
    if (this.draftSaveTimer) clearTimeout(this.draftSaveTimer);
    const lang = this.settings.language;
    this.draftSaveTimer = setTimeout(async () => {
      await saveDraft(this.problem.key, lang, code);
      this.el.saveIndicator.textContent = 'Saved';
      setTimeout(() => {
        if (this.el.saveIndicator.textContent === 'Saved') this.el.saveIndicator.textContent = '';
      }, 1200);
    }, 320);
    this.scheduleLint(350);
  }

  scheduleLint(delayMs = 350) {
    if (this.lintTimer) clearTimeout(this.lintTimer);
    if (!this.hostReady || this.settings.liveDiagnostics === false) return;
    const lang = this.settings.language;
    if (lang !== 'cpp' && lang !== 'c') {
      this.editor?.clearDiagnostics();
      return;
    }
    this.lintTimer = setTimeout(() => {
      void this.runLiveLint();
    }, delayMs);
  }

  async runLiveLint() {
    if (!this.hostReady || this.settings.liveDiagnostics === false || !this.editor) return;
    const lang = this.settings.language;
    if (lang !== 'cpp' && lang !== 'c') return;
    const code = this.editor.getValue();
    const seq = ++this.lintSeq;
    const res = await this.sendBg({
      type: 'cfse:lint',
      code,
      language: lang,
      cppStd: this.settings.cppStd || 'c++23',
    });
    if (seq !== this.lintSeq) return;
    if (res?.ok && Array.isArray(res.diagnostics)) {
      this.editor.setDiagnostics(res.diagnostics);
    }
  }

  async handleManualSave() {
    const code = this.editor.getValue();
    await saveDraft(this.problem.key, this.settings.language, code);
    if (this.settings.autoSaveToDisk || this.hostReady) {
      const ext = LANGUAGES[this.settings.language]?.ext || '.cpp';
      const fileName = slugifyFilename(this.problem, ext);
      if (this.settings.autoSaveToDisk) {
        const res = await this.sendBg({
          type: 'cfse:native-save-solution',
          directory: this.settings.solutionsDir,
          fileName,
          code,
        });
        if (res?.ok) {
          this.showToast(`Saved to ${fileName}`);
          return;
        }
      }
    }
    this.el.saveIndicator.textContent = 'Saved';
    this.showToast('Draft saved');
  }

  isSideLayout() {
    return (this.settings.testsPosition || 'side') === 'side';
  }

  applyLayoutMode() {
    const side = this.isSideLayout();
    this.el.root.classList.toggle('layout-side', side);
    if (this.el.layoutBtn) {
      this.el.layoutBtn.innerHTML = side ? ICONS.layoutBottom : ICONS.layoutSide;
      this.el.layoutBtn.title = side
        ? 'Move tests below the editor'
        : 'Move tests beside the editor';
    }
    this.updateBottomToggleGlyph();
    this.renderTestTabs();
    this.renderActiveTestBody();
  }

  updateBottomToggleGlyph() {
    if (!this.el.bottomToggle) return;
    const [open, closed] = this.isSideLayout()
      ? [ICONS.chevronLeft, ICONS.chevronRight]
      : [ICONS.chevronDown, ICONS.chevronUp];
    this.el.bottomToggle.innerHTML = this.bottomMinimized ? closed : open;
  }

  applyDimensions() {
    const side = this.isSideLayout();
    const maxPct = side ? 82 : 76;
    const pct = Math.max(28, Math.min(maxPct, Number(this.settings.panelWidthPct) || (side ? 60 : 48)));
    const widthVal = `${pct}vw`;
    this.hostEl.style.setProperty('--cfse-width', widthVal);
    document.documentElement.style.setProperty('--cfse-panel-width', widthVal);

    const bh = Math.max(120, Math.min(Math.round(window.innerHeight * 0.72), Number(this.settings.bottomHeightPx) || 270));
    this.hostEl.style.setProperty('--cfse-bottom-h', `${bh}px`);

    const sw = Math.max(200, Math.min(480, Number(this.settings.sidePaneWidthPx) || 268));
    this.hostEl.style.setProperty('--cfse-side-w', `${sw}px`);

    const fs = Math.max(10.5, Math.min(20, Number(this.settings.fontSize) || 14));
    this.hostEl.style.setProperty('--cfse-font-size', `${fs}px`);

    const fontMap = {
      auto: '"JetBrains Mono", "Fira Code", "SF Mono", Menlo, Monaco, Consolas, monospace',
      fira: '"Fira Code", "JetBrains Mono", "SF Mono", Menlo, monospace',
      jetbrains: '"JetBrains Mono", "Fira Code", "SF Mono", Menlo, monospace',
      sfmono: '"SF Mono", Menlo, Monaco, Consolas, monospace',
      menlo: 'Menlo, Monaco, Consolas, monospace',
    };
    const chosenFont = fontMap[this.settings.fontFamily || 'auto'] || fontMap.auto;
    this.hostEl.style.setProperty('--font-mono', chosenFont);

    const ligOn = this.settings.fontLigatures !== false;
    this.hostEl.style.setProperty('--cfed-ligatures', ligOn ? 'contextual' : 'none');
    this.hostEl.style.setProperty('--cfed-features', ligOn ? '"liga" 1, "calt" 1' : '"liga" 0, "calt" 0');

    this.applyTheme();
  }

  applyTheme() {
    const theme = this.settings.theme || 'dark';
    this.hostEl.setAttribute('data-theme', theme);
    document.documentElement.setAttribute('data-cfse-theme', theme);
  }

  applyOpenState() {
    const rootHtml = document.documentElement;
    if (this.isOpen) {
      rootHtml.classList.add('cfse-split-open');
      rootHtml.classList.toggle('cfse-hide-sidebar', Boolean(this.settings.hideSidebar));
      rootHtml.classList.toggle('cfse-restyle', this.settings.restylePage !== false);
      this.el.root.classList.remove('collapsed');
      this.el.reopen.classList.remove('visible');
    } else {
      rootHtml.classList.remove('cfse-split-open', 'cfse-hide-sidebar', 'cfse-restyle');
      this.el.root.classList.add('collapsed');
      this.el.reopen.classList.add('visible');
    }
  }

  toggleOpen(force) {
    this.isOpen = typeof force === 'boolean' ? force : !this.isOpen;
    this.applyOpenState();
    if (this.isOpen) {
      setTimeout(() => this.editor?.focus(), 60);
    }
  }

  async zoomFont(delta) {
    const next = Math.max(10.5, Math.min(20, Math.round((Number(this.settings.fontSize || 13.5) + delta) * 2) / 2));
    this.settings = await saveSettings({ fontSize: next });
    this.applyDimensions();
    this.showToast(`Font size ${next}px`);
  }

  sendBg(msg) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (res) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
          } else {
            resolve(res);
          }
        });
      } catch (err) {
        resolve({ ok: false, error: err?.message || String(err) });
      }
    });
  }

  async pingHost(refresh = false) {
    this.el.hostDot.className = 'cfse-host-dot';
    this.el.hostDot.title = 'Checking local Mac runner…';
    const res = await this.sendBg({ type: 'cfse:native-ping', refresh });
    if (res?.ok) {
      this.hostReady = true;
      this.hostError = '';
      this.toolchains = res.toolchains;
      this.el.hostDot.className = 'cfse-host-dot ok';
      const defaultCpp = res.toolchains?.cpp?.options?.[0]?.label || 'ready';
      this.el.hostDot.title = `Local runner connected (${defaultCpp}) · Node ${res.nodeVersion}`;
      this.el.hostBanner.classList.remove('visible');

      // Sync templates from disk if extension has only defaults? Let's keep extension as source of truth
      // and push a disk mirror once user saves, OR if user hits Settings.
      if (this.settings.syncTemplatesToDisk) {
        this.syncTemplatesFromDiskIfNewer();
      }
      this.syncSnippetsFromDiskIfNewer();
      this.scheduleLint(200);
    } else {
      this.hostReady = false;
      this.hostError = res?.error || 'Local runner not connected.';
      this.el.hostDot.className = 'cfse-host-dot err';
      this.el.hostDot.title = `Local runner offline: ${this.hostError}`;
      this.el.hostBanner.classList.add('visible');
    }
  }

  async syncTemplatesFromDiskIfNewer() {
    const res = await this.sendBg({ type: 'cfse:native-load-templates' });
    if (res?.ok && res.exists && Array.isArray(res.templates) && res.templates.length > 0) {
      // Only pull from disk when disk has newer updates than local storage
      const localMax = Math.max(0, ...this.templates.map((t) => Number(t.updatedAt) || 0));
      const diskMax = Math.max(0, ...res.templates.map((t) => Number(t.updatedAt) || 0));
      if (diskMax > localMax) {
        this.templates = await saveTemplates(res.templates);
      }
    } else if (res?.ok && !res.exists) {
      await this.sendBg({ type: 'cfse:native-save-templates', templates: this.templates });
    }
  }

  async persistTemplates(nextTemplates) {
    this.templates = await saveTemplates(nextTemplates);
    if (this.settings.syncTemplatesToDisk && this.hostReady) {
      await this.sendBg({ type: 'cfse:native-save-templates', templates: this.templates });
    }
  }

  async syncSnippetsFromDiskIfNewer() {
    const res = await this.sendBg({ type: 'cfse:snippets-load' });
    if (res?.ok && res.exists && Array.isArray(res.packs) && res.packs.length > 0) {
      const localMax = Math.max(0, ...this.snippetPacks.map((p) => Number(p.updatedAt) || 0));
      const diskMax = Math.max(0, ...res.packs.map((p) => Number(p.updatedAt) || 0));
      if (diskMax > localMax) {
        this.snippetPacks = await saveSnippetPacks(res.packs);
        this.syncEditorSnippets();
      }
    } else if (res?.ok && !res.exists && this.snippetPacks.length > 0) {
      await this.sendBg({ type: 'cfse:snippets-save', packs: this.snippetPacks });
    }
  }

  async persistSnippetPacks(nextPacks) {
    this.snippetPacks = await saveSnippetPacks(nextPacks);
    this.syncEditorSnippets();
    if (this.hostReady) {
      await this.sendBg({ type: 'cfse:snippets-save', packs: this.snippetPacks });
    }
  }

  bindEvents() {
    this.el.collapseBtn.addEventListener('click', () => this.toggleOpen(false));
    this.el.reopen.addEventListener('click', () => this.toggleOpen(true));
    this.el.hostDot.addEventListener('click', () => this.openSettingsModal());

    this.el.copyInstall.addEventListener('click', async () => {
      await navigator.clipboard.writeText(INSTALL_CMD).catch(() => {});
      this.showToast('Install command copied!');
    });
    this.el.retryHost.addEventListener('click', () => this.pingHost(true));

    this.el.runBtn.addEventListener('click', () => {
      if (this.isRunning) {
        this.cancelRun();
      } else {
        this.runTests();
      }
    });

    this.el.submitBtn.addEventListener('click', () => this.submitSolution());

    this.el.langSelect.addEventListener('change', async () => {
      const nextLang = this.el.langSelect.value;
      // Save current language draft immediately
      await saveDraft(this.problem.key, this.settings.language, this.editor.getValue());
      this.settings = await saveSettings({ language: nextLang });
      this.editor.setLanguage(nextLang);
      this.editor.clearDiagnostics();
      this.syncEditorSnippets();
      await this.loadCodeForLanguage(nextLang);
      this.scheduleLint(200);
    });

    this.el.themeBtn.addEventListener('click', async () => {
      const nextTheme = this.settings.theme === 'light' ? 'dark' : 'light';
      this.settings = await saveSettings({ theme: nextTheme });
      this.applyTheme();
      this.editor.setTheme(nextTheme);
      this.el.themeBtn.innerHTML = nextTheme === 'light' ? ICONS.moon : ICONS.sun;
    });

    this.el.templatesBtn.addEventListener('click', () => this.openHubModal('templates'));
    this.el.saveTplBtn.addEventListener('click', () => this.quickSaveCurrentAsTemplate());
    this.el.resetCodeBtn.addEventListener('click', () => this.resetToDefaultTemplate());
    this.el.layoutBtn.addEventListener('click', async () => {
      const nextPos = this.isSideLayout() ? 'bottom' : 'side';
      const patch = { testsPosition: nextPos };
      // Automatically widen slightly when switching to 3-column CPH view if currently narrow
      if (nextPos === 'side' && (Number(this.settings.panelWidthPct) || 48) < 56) {
        patch.panelWidthPct = 62;
      }
      this.bottomMinimized = false;
      this.el.bottom.classList.remove('minimized');
      this.settings = await saveSettings(patch);
      this.applyDimensions();
      this.applyLayoutMode();
      this.showToast(nextPos === 'side' ? 'Side results layout (CPH style)' : 'Bottom results layout');
    });
    this.el.settingsBtn.addEventListener('click', () => this.openSettingsModal());

    this.el.cphNewTest.addEventListener('click', () => this.addCustomTest());
    this.el.cphResetTests.addEventListener('click', () => this.resetTestsToSamples());

    this.el.hubTabs.querySelectorAll('[data-hub-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.hubTab = btn.getAttribute('data-hub-tab');
        this.renderHubActiveTab();
      });
    });

    this.el.bottomToggle.addEventListener('click', () => {
      this.bottomMinimized = !this.bottomMinimized;
      this.el.bottom.classList.toggle('minimized', this.bottomMinimized);
      this.updateBottomToggleGlyph();
    });

    // Modal close handlers
    this.shadow.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const which = btn.getAttribute('data-close-modal');
        if (which === 'tpl') this.el.tplModal.classList.remove('open');
        if (which === 'settings') this.el.settingsModal.classList.remove('open');
        if (which === 'sub') this.el.subModal.classList.remove('open');
      });
    });
    [this.el.tplModal, this.el.settingsModal, this.el.subModal].forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) backdrop.classList.remove('open');
      });
    });

    // Global shortcuts anywhere inside the side editor panel
    this.shadow.addEventListener('keydown', (e) => {
      if (e.defaultPrevented) return;
      const mod = e.metaKey || e.ctrlKey;
      if (e.key === 'Escape') {
        this.el.tplModal.classList.remove('open');
        this.el.settingsModal.classList.remove('open');
        this.el.subModal.classList.remove('open');
        return;
      }
      if (mod && (e.key === "'" || e.code === 'Quote') && !e.altKey) {
        e.preventDefault();
        if (this.isRunning) this.cancelRun();
        else this.runTests();
        return;
      }
      if (mod && e.key === 'Enter' && !e.altKey && !e.shiftKey) {
        // Don't accidentally trigger Submit while typing inside modal dialogs
        const inModal =
          this.el.tplModal.classList.contains('open') ||
          this.el.settingsModal.classList.contains('open') ||
          this.el.subModal.classList.contains('open');
        if (!inModal) {
          e.preventDefault();
          this.submitSolution();
        }
      }
    });

    // Horizontal width resize
    this.bindWidthResize();
    // Vertical bottom pane resize
    this.bindHeightResize();

    // Listen to background worker events (native runner stream + submit lifecycle + shortcut)
    chrome.runtime.onMessage.addListener((msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'cfse:toggle-panel') {
        this.toggleOpen();
      } else if (msg.type === 'cfse:native-event') {
        this.handleNativeEvent(msg.event);
      } else if (msg.type === 'cfse:submit-event') {
        this.handleSubmitEvent(msg.event);
      }
    });
  }

  bindWidthResize() {
    let dragging = false;
    this.el.resizeX.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      dragging = true;
      this.el.resizeX.classList.add('dragging');
      document.documentElement.classList.add('cfse-resizing');
    });

    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const vw = window.innerWidth || 1280;
      const rawPct = ((vw - e.clientX) / vw) * 100;
      const maxPct = this.isSideLayout() ? 82 : 76;
      const pct = Math.max(28, Math.min(maxPct, Math.round(rawPct * 10) / 10));
      this.settings.panelWidthPct = pct;
      this.hostEl.style.setProperty('--cfse-width', `${pct}vw`);
      document.documentElement.style.setProperty('--cfse-panel-width', `${pct}vw`);
    });

    window.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      this.el.resizeX.classList.remove('dragging');
      document.documentElement.classList.remove('cfse-resizing');
      saveSettings({ panelWidthPct: this.settings.panelWidthPct });
    });
  }

  bindHeightResize() {
    let dragging = false;
    let dragSide = false;
    let startX = 0;
    let startY = 0;
    let startW = 268;
    let startH = 270;

    this.el.resizeY.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      dragging = true;
      dragSide = this.isSideLayout();
      startX = e.clientX;
      startY = e.clientY;
      const rect = this.el.bottom.getBoundingClientRect();
      startW = rect.width;
      startH = rect.height;
      this.bottomMinimized = false;
      this.el.bottom.classList.remove('minimized');
      this.updateBottomToggleGlyph();
      this.el.resizeY.classList.add('dragging');
      document.documentElement.classList.add(dragSide ? 'cfse-resizing' : 'cfse-resizing-row');
    });

    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      if (dragSide) {
        const delta = e.clientX - startX;
        const maxW = Math.min(520, Math.round(this.el.root.getBoundingClientRect().width * 0.56));
        const nextW = Math.max(195, Math.min(Math.max(220, maxW), Math.round(startW + delta)));
        this.settings.sidePaneWidthPx = nextW;
        this.hostEl.style.setProperty('--cfse-side-w', `${nextW}px`);
      } else {
        const delta = startY - e.clientY;
        const maxH = Math.round(window.innerHeight * 0.72);
        const nextH = Math.max(120, Math.min(maxH, Math.round(startH + delta)));
        this.settings.bottomHeightPx = nextH;
        this.hostEl.style.setProperty('--cfse-bottom-h', `${nextH}px`);
      }
    });

    window.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      this.el.resizeY.classList.remove('dragging');
      document.documentElement.classList.remove('cfse-resizing', 'cfse-resizing-row');
      if (dragSide) saveSettings({ sidePaneWidthPx: this.settings.sidePaneWidthPx });
      else saveSettings({ bottomHeightPx: this.settings.bottomHeightPx });
    });
  }

  setRunningState(running) {
    this.isRunning = running;
    if (running) {
      this.el.runBtn.className = 'cfse-btn cfse-btn-stop';
      this.el.runBtn.innerHTML = `${ICONS.stop}<span>Stop</span>`;
      this.el.runBtn.title = 'Cancel running tests';
    } else {
      this.el.runBtn.className = 'cfse-btn cfse-btn-run';
      this.el.runBtn.innerHTML = `${ICONS.play}<span>Run</span><span class="cfse-kbd">⌘'</span>`;
      this.el.runBtn.title = "Run local tests (Cmd+')";
    }
  }

  async runTests(singleTestId = null) {
    if (this.isRunning) return;
    if (this.bottomMinimized) {
      this.bottomMinimized = false;
      this.el.bottom.classList.remove('minimized');
      this.updateBottomToggleGlyph();
    }

    const targetTests = singleTestId
      ? this.tests.filter((t) => t.id === singleTestId)
      : this.tests;

    if (targetTests.length === 0) {
      this.showToast('No test cases yet. Add one first.');
      return;
    }

    const code = this.editor.getValue();
    await saveDraft(this.problem.key, this.settings.language, code);

    // Optional disk auto-save
    if (this.settings.autoSaveToDisk && this.hostReady) {
      const ext = LANGUAGES[this.settings.language]?.ext || '.cpp';
      void this.sendBg({
        type: 'cfse:native-save-solution',
        directory: this.settings.solutionsDir,
        fileName: slugifyFilename(this.problem, ext),
        code,
      });
    }

    const runId = `run_${Date.now()}`;
    this.currentRunId = runId;
    this.editor.clearDiagnostics();
    this.compilerLog = { text: '', diagnostics: [], status: '', elapsedMs: 0, compiler: '' };
    if (!singleTestId) this.testResults.clear();
    for (const t of targetTests) {
      this.testResults.set(t.id, { verdict: 'RUNNING' });
    }

    this.setRunningState(true);
    this.localStatus = { cls: 'running', text: 'Compiling…', metric: '' };
    this.renderStatusBar();
    this.renderTestTabs();
    this.renderActiveTestBody();

    const timeLimitMs = Number(this.problem.timeLimitMsOverride) || this.problem.timeLimitMs || 2000;
    const memoryLimitMb = Number(this.problem.memoryLimitMbOverride) || this.problem.memoryLimitMb || 256;

    const startRes = await this.sendBg({
      type: 'cfse:native-run',
      payload: {
        runId,
        language: this.settings.language,
        code,
        tests: targetTests.map((t) => ({ id: t.id, input: t.input, expected: t.expected })),
        timeLimitMs,
        memoryLimitMb,
        compareMode: this.settings.compareMode || 'tokens',
        floatEps: Number(this.settings.floatEps) || 1e-6,
        settings: {
          cppCompiler: this.settings.cppCompiler,
          cppStd: this.settings.cppStd,
          cCompiler: this.settings.cCompiler,
          cStd: this.settings.cStd,
          pythonBin: this.settings.pythonBin,
          compileFlags: this.settings.compileFlags,
          defineLocal: this.settings.defineLocal,
        },
      },
    });

    if (!startRes?.ok) {
      this.setRunningState(false);
      this.hostReady = false;
      this.el.hostDot.className = 'cfse-host-dot err';
      this.el.hostBanner.classList.add('visible');
      this.localStatus = { cls: 'ce', text: 'Local runner offline', metric: '' };
      this.compilerLog = {
        text: `${startRes?.error || 'Could not reach native host.'}\n\nRun once in Terminal:\n${INSTALL_CMD}`,
        diagnostics: [],
        status: 'host_error',
        elapsedMs: 0,
        compiler: '',
      };
      this.activeTab = 'log';
      this.openCards.add('log');
      this.renderStatusBar();
      this.renderTestTabs();
      this.renderActiveTestBody();
    }
  }

  async cancelRun() {
    await this.sendBg({ type: 'cfse:native-cancel' });
    this.setRunningState(false);
    this.localStatus = { cls: 'idle', text: 'Cancelled', metric: '' };
    for (const [id, r] of this.testResults.entries()) {
      if (r.verdict === 'RUNNING') this.testResults.delete(id);
    }
    this.renderStatusBar();
    this.renderTestTabs();
    this.renderActiveTestBody();
  }

  handleNativeEvent(ev) {
    if (!ev || (ev.runId && ev.runId !== this.currentRunId)) return;

    if (ev.type === 'host_error') {
      this.setRunningState(false);
      this.hostReady = false;
      this.el.hostDot.className = 'cfse-host-dot err';
      this.el.hostBanner.classList.add('visible');
      this.localStatus = { cls: 'ce', text: 'Runner disconnected', metric: '' };
      this.compilerLog = { text: ev.error || 'Native host disconnected.', diagnostics: [], status: 'host_error' };
      this.activeTab = 'log';
      this.openCards.add('log');
      this.renderStatusBar();
      this.renderTestTabs();
      this.renderActiveTestBody();
      return;
    }

    if (ev.type === 'compile_start') {
      this.localStatus = { cls: 'running', text: `Compiling (${ev.compiler})…`, metric: '' };
      this.renderStatusBar();
      return;
    }

    if (ev.type === 'compile_error') {
      this.setRunningState(false);
      this.hostReady = true;
      this.el.hostDot.className = 'cfse-host-dot ok';
      this.compilerLog = {
        text: ev.output || 'Compilation failed.',
        diagnostics: ev.diagnostics || [],
        status: 'error',
        elapsedMs: ev.elapsedMs || 0,
        compiler: ev.compiler || '',
      };
      this.editor.setDiagnostics(ev.diagnostics || []);
      const errCount = (ev.diagnostics || []).filter((d) => d.severity === 'error').length;
      this.localStatus = {
        cls: 'ce',
        text: errCount > 0 ? `CE · ${errCount} error${errCount > 1 ? 's' : ''}` : 'Compilation Error',
        metric: ev.elapsedMs ? `${ev.elapsedMs} ms` : '',
      };
      for (const [id, r] of this.testResults.entries()) {
        if (r.verdict === 'RUNNING') this.testResults.delete(id);
      }
      this.activeTab = 'log';
      this.openCards.add('log');
      this.renderStatusBar();
      this.renderTestTabs();
      this.renderActiveTestBody();
      return;
    }

    if (ev.type === 'compile_done') {
      this.hostReady = true;
      this.el.hostDot.className = 'cfse-host-dot ok';
      this.compilerLog = {
        text: ev.warnings || '',
        diagnostics: ev.diagnostics || [],
        status: ev.warnings ? 'warning' : 'ok',
        elapsedMs: ev.elapsedMs || 0,
        compiler: ev.compiler || '',
      };
      if (ev.diagnostics?.length) {
        this.editor.setDiagnostics(ev.diagnostics);
      }
      this.localStatus = {
        cls: 'running',
        text: 'Running tests…',
        metric: ev.elapsedMs ? `compile ${ev.elapsedMs} ms` : '',
      };
      this.renderStatusBar();
      return;
    }

    if (ev.type === 'test_start') {
      this.testResults.set(ev.testId, { verdict: 'RUNNING' });
      this.localStatus = { cls: 'running', text: `Running test ${ev.index + 1}…`, metric: '' };
      this.renderStatusBar();
      this.renderTestTabs();
      if (this.isSideLayout() || this.activeTab === ev.testId) this.renderActiveTestBody();
      return;
    }

    if (ev.type === 'test_result') {
      this.testResults.set(ev.testId, ev);
      // Auto-open diff view when WA
      if (ev.verdict === 'WA') {
        this.diffModes.set(ev.testId, true);
      }
      this.renderTestTabs();
      if (this.isSideLayout() || this.activeTab === ev.testId) this.renderActiveTestBody();
      return;
    }

    if (ev.type === 'run_complete') {
      this.setRunningState(false);
      const memStr = formatBytes(ev.maxMemoryBytes);
      const metric = [`${ev.maxTimeMs ?? 0} ms`, memStr].filter(Boolean).join(' · ');
      const v = ev.overallVerdict;
      if (v === 'AC') {
        this.localStatus = { cls: 'ac', text: `AC · ${ev.passedCount}/${ev.totalCount} passed`, metric };
      } else if (v === 'NO_TESTS') {
        this.localStatus = { cls: 'idle', text: 'No tests', metric };
      } else {
        // Focus first failing test automatically so user immediately sees why it failed
        const firstFail = this.tests.find((t) => {
          const r = this.testResults.get(t.id);
          return r && r.verdict !== 'AC' && r.verdict !== 'RAN';
        });
        if (firstFail) {
          this.activeTab = firstFail.id;
          this.openCards.add(firstFail.id);
        }
        this.localStatus = {
          cls: verdictClass(v),
          text: `${v} · ${ev.passedCount}/${ev.totalCount} passed`,
          metric,
        };
      }
      this.renderStatusBar();
      this.renderTestTabs();
      this.renderActiveTestBody();
      return;
    }

    if (ev.type === 'run_cancelled') {
      this.setRunningState(false);
      this.localStatus = { cls: 'idle', text: 'Cancelled', metric: '' };
      this.renderStatusBar();
      this.renderTestTabs();
      this.renderActiveTestBody();
      return;
    }

    if (ev.type === 'run_error') {
      this.setRunningState(false);
      this.localStatus = { cls: 're', text: 'Runner error', metric: '' };
      this.compilerLog = { text: ev.error || 'Unknown error', diagnostics: [], status: 'error' };
      this.activeTab = 'log';
      this.openCards.add('log');
      this.renderStatusBar();
      this.renderTestTabs();
      this.renderActiveTestBody();
    }
  }

  async submitSolution() {
    if (this.isSubmitting) return;
    const code = this.editor.getValue();
    if (!code.trim()) {
      this.showToast('Editor is empty — write some code first');
      return;
    }

    await saveDraft(this.problem.key, this.settings.language, code);

    if (this.pollAbort) {
      this.pollAbort.abort();
      this.pollAbort = null;
    }

    this.isSubmitting = true;
    this.el.submitBtn.disabled = true;
    this.cfStatus = { cls: 'running', text: 'Submitting…', url: null };
    this.renderStatusBar();

    const lang = LANGUAGES[this.settings.language] || LANGUAGES.cpp;
    const savedProgramType = this.settings.programTypeByLang?.[this.settings.language] || '';
    const programTypeId = pickBestCfProgramType(this.cfCompilers, this.settings.language, savedProgramType);

    const res = await this.sendBg({
      type: 'cfse:submit',
      job: {
        submitUrl: this.problem.submitUrl,
        submissionBaseUrl: this.problem.submissionBaseUrl,
        contestId: this.problem.contestId,
        index: this.problem.index,
        code,
        programTypeId,
        matchPatterns: lang.cfMatchPatterns.map((r) => r.source),
        submitMode: this.settings.submitMode || 'background',
      },
    });

    if (!res?.ok) {
      this.isSubmitting = false;
      this.el.submitBtn.disabled = false;
      this.cfStatus = { cls: 'wa', text: res?.error || 'Submit failed', url: null };
      this.renderStatusBar();
    }
  }

  handleSubmitEvent(ev) {
    if (!ev) return;

    if (Array.isArray(ev.compilers) && ev.compilers.length > 0) {
      this.cfCompilers = ev.compilers;
      saveCachedCfCompilers(ev.compilers);
    }

    if (ev.status === 'opening' || ev.status === 'submitting') {
      this.cfStatus = { cls: 'running', text: ev.message || 'Submitting…', url: null };
      this.renderStatusBar();
      return;
    }

    this.isSubmitting = false;
    this.el.submitBtn.disabled = false;

    if (ev.status === 'prefilled') {
      this.cfStatus = { cls: 'idle', text: 'Pre-filled in submit tab', url: null };
      this.showToast('Submit tab opened with code pre-filled');
      this.renderStatusBar();
      return;
    }

    if (ev.status === 'login_required') {
      this.cfStatus = { cls: 'tle', text: 'Log in to Codeforces', url: null };
      this.showToast('Please log in to Codeforces in the opened tab');
      this.renderStatusBar();
      return;
    }

    if (ev.status === 'verification_required') {
      this.cfStatus = { cls: 'tle', text: 'Complete verification in tab', url: null };
      this.showToast('Code pre-filled — complete verification in the opened tab');
      this.renderStatusBar();
      return;
    }

    if (ev.status === 'error') {
      this.cfStatus = { cls: 'wa', text: ev.message || 'Submit failed', url: null };
      this.showToast(ev.message || 'Submit failed', 3600);
      this.renderStatusBar();
      return;
    }

    if (ev.status === 'submitted') {
      const subId = ev.submissionId || null;
      const subUrl = subId ? `${this.problem.submissionBaseUrl}/${subId}` : this.problem.mySubmissionsUrl;
      this.cfStatus = { cls: 'running', text: 'In queue…', url: subUrl };
      this.showToast('Submitted to Codeforces!');
      this.renderStatusBar();

      this.pollAbort = new AbortController();
      startVerdictPolling({
        problem: this.problem,
        submissionId: subId,
        signal: this.pollAbort.signal,
        onUpdate: (status) => {
          const metricParts = [];
          if (status.timeMs !== null) metricParts.push(`${status.timeMs} ms`);
          if (status.memoryBytes) metricParts.push(formatBytes(status.memoryBytes));
          this.cfStatus = {
            cls: status.cls,
            text: `CF: ${status.label}${metricParts.length ? ` · ${metricParts.join(' · ')}` : ''}`,
            url: status.url || subUrl,
            submissionId: status.submissionId || subId,
            terminal: Boolean(status.terminal),
          };
          this.renderStatusBar();
          if (status.terminal && status.cls === 'ac') {
            this.showToast('Accepted on Codeforces', 3200);
          } else if (status.terminal && status.cls !== 'ac' && status.cls !== 'idle' && this.settings.openSubmissionOnFail && (status.url || subUrl)) {
            this.sendBg({ type: 'cfse:open-url', url: status.url || subUrl });
          }
        },
      });
    }
  }

  renderStatusBar() {
    const ls = this.localStatus;
    const spinner = ls.cls === 'running' ? '<span class="cfse-spinner"></span>' : '';
    const metricHtml = ls.metric ? `<span class="cfse-metric">${escapeHtml(ls.metric)}</span>` : '';
    const landed = ls.cls !== this.lastStatusCls && !['idle', 'running'].includes(ls.cls) ? ' landed' : '';
    this.lastStatusCls = ls.cls;
    this.el.localStatus.innerHTML =
      `<span class="cfse-pill ${ls.cls}${landed}" title="${escapeHtml(ls.text)}">${spinner}<span>${escapeHtml(ls.text)}</span></span>${metricHtml}`;

    if (!this.cfStatus) {
      this.el.cfStatus.innerHTML = '';
      return;
    }
    const cf = this.cfStatus;
    const cfSpinner = cf.cls === 'running' ? '<span class="cfse-spinner"></span>' : '';
    if (cf.url) {
      this.el.cfStatus.innerHTML =
        `<div class="cfse-cf-wrap">` +
        `<span class="cfse-pill ${cf.cls}" title="${escapeHtml(cf.text)}">${cfSpinner}<span>${escapeHtml(cf.text)}</span></span>` +
        (cf.submissionId
          ? `<button class="cfse-btn cfse-btn-sm" id="cfse-sub-view-btn" title="View submitted code &amp; judge test details inside extension">View</button>`
          : '') +
        `<a class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon" href="${escapeHtml(cf.url)}" target="_blank" rel="noopener noreferrer" title="Open submission on Codeforces in new tab">${ICONS.external}</a>` +
        `</div>`;
      this.el.cfStatus.querySelector('#cfse-sub-view-btn')?.addEventListener('click', () => {
        void this.openSubmissionModal(cf.url, cf.submissionId);
      });
    } else {
      this.el.cfStatus.innerHTML =
        `<span class="cfse-pill ${cf.cls}" title="${escapeHtml(cf.text)}">${cfSpinner}<span>${escapeHtml(cf.text)}</span></span>`;
    }
  }

  async openSubmissionModal(url, submissionId = null) {
    this.el.subTitle.textContent = submissionId ? `Submission #${submissionId}` : 'Submission Details';
    this.el.subOpenExt.href = url || this.problem.mySubmissionsUrl;
    this.el.subModal.classList.add('open');
    this.el.subBody.innerHTML = `<div class="cfse-empty"><span class="cfse-spinner" style="display:inline-block;margin-right:6px;"></span>Loading submission from Codeforces…</div>`;

    try {
      const details = await fetchSubmissionDetails(url);
      const tests = details.tests || [];
      const activeSubTab = tests.length > 0 ? 'tests' : details.compilerMessage ? 'ce' : 'code';
      let currentTab = activeSubTab;

      const render = () => {
        const metaParts = [details.time, details.memory].filter(Boolean).join(' · ');
        const vLower = (details.verdict || '').toLowerCase();
        const vCls = vLower.includes('accepted') ? 'ac' : vLower.includes('wrong') ? 'wa' : vLower.includes('time') ? 'tle' : vLower.includes('compilation') ? 'ce' : vLower.includes('runtime') ? 're' : 'idle';

        let contentHtml = '';
        if (currentTab === 'tests') {
          contentHtml = tests.length === 0
            ? `<div class="cfse-empty">Codeforces hides individual test case details for this submission (for example during live contests or gyms). You can still view your submitted code or open the submission page in a new tab.</div>`
            : `<div class="cfse-sub-list">${tests.map((t, idx) => {
              const bad = t.verdict && t.verdict !== 'OK';
              const ok = t.verdict === 'OK';
              return `
                <div class="cfse-sub-card ${bad ? 'bad' : ok ? 'ok' : ''}">
                  <div class="cfse-row" style="justify-content:space-between;">
                    <span class="cfse-sub-caption">${escapeHtml(t.caption || `Test #${t.index}`)}</span>
                    ${t.input ? `<button class="cfse-btn cfse-btn-sm" data-sub-add-test="${idx}">${ICONS.plus}<span>Add to Tests</span></button>` : ''}
                  </div>
                  ${t.input ? `<div class="cfse-field"><span class="cfse-label">Input</span><pre class="cfse-pre">${escapeHtml(t.input)}</pre></div>` : ''}
                  ${t.answer && t.output ? `<div class="cfse-field"><span class="cfse-label">Diff (Expected vs Your Output)</span>${renderDiffHtml(t.answer, t.output)}</div>` : (
                    `${t.output ? `<div class="cfse-field"><span class="cfse-label">Your Output</span><pre class="cfse-pre">${escapeHtml(t.output)}</pre></div>` : ''}` +
                    `${t.answer ? `<div class="cfse-field"><span class="cfse-label">Expected</span><pre class="cfse-pre">${escapeHtml(t.answer)}</pre></div>` : ''}`
                  )}
                  ${t.checker ? `<div class="cfse-field"><span class="cfse-label">Checker</span><pre class="cfse-pre stderr">${escapeHtml(t.checker)}</pre></div>` : ''}
                </div>
              `;
            }).join('')}</div>`;
        } else if (currentTab === 'ce') {
          contentHtml = `<pre class="cfse-pre err" style="max-height:360px;">${escapeHtml(details.compilerMessage || 'No compiler message.')}</pre>`;
        } else {
          contentHtml = details.source
            ? `<div class="cfse-field"><div class="cfse-field-head"><span class="cfse-label">Submitted Source Code</span><button class="cfse-btn cfse-btn-sm" id="cfse-sub-copy-src">${ICONS.copy}<span>Copy</span></button></div><pre class="cfse-pre cfse-sub-source">${escapeHtml(details.source)}</pre></div>`
            : `<div class="cfse-empty">Source code is not visible here. Click <strong>Open Tab</strong> above to view it on Codeforces.</div>`;
        }

        this.el.subBody.innerHTML = `
          <div class="cfse-row" style="justify-content:space-between;margin-bottom:10px;">
            <div class="cfse-row">
              <span class="cfse-pill ${vCls}">${escapeHtml(details.verdict || this.cfStatus?.text || 'Submission')}</span>
              ${metaParts ? `<span class="cfse-metric">${escapeHtml(metaParts)}</span>` : ''}
            </div>
            <div class="cfse-row">
              <button class="cfse-btn cfse-btn-sm ${currentTab === 'tests' ? '' : 'cfse-btn-ghost'}" data-sub-tab="tests">Tests (${tests.length})</button>
              ${details.compilerMessage ? `<button class="cfse-btn cfse-btn-sm ${currentTab === 'ce' ? '' : 'cfse-btn-ghost'}" data-sub-tab="ce">Compile Error</button>` : ''}
              <button class="cfse-btn cfse-btn-sm ${currentTab === 'code' ? '' : 'cfse-btn-ghost'}" data-sub-tab="code">Code</button>
            </div>
          </div>
          ${contentHtml}
        `;

        this.el.subBody.querySelectorAll('[data-sub-tab]').forEach((btn) => {
          btn.addEventListener('click', () => {
            currentTab = btn.getAttribute('data-sub-tab');
            render();
          });
        });
        this.el.subBody.querySelector('#cfse-sub-copy-src')?.addEventListener('click', () => {
          this.copyText(details.source, 'Submitted code copied');
        });
        this.el.subBody.querySelectorAll('[data-sub-add-test]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const t = tests[Number(btn.getAttribute('data-sub-add-test'))];
            if (!t) return;
            const newTest = {
              id: `judge-${Date.now()}`,
              name: `Judge #${t.index}`,
              input: t.input,
              expected: t.answer || '',
              isSample: false,
            };
            this.tests.push(newTest);
            await saveCustomTests(this.problem.key, this.tests);
            this.activeTab = newTest.id;
            this.openCards.add(newTest.id);
            this.renderTestTabs();
            this.renderActiveTestBody();
            this.el.subModal.classList.remove('open');
            this.showToast(`Added Judge #${t.index} to testcases!`);
          });
        });
      };

      render();
    } catch (err) {
      this.el.subBody.innerHTML = `<div class="cfse-empty">Could not load submission details inline (${escapeHtml(err?.message || String(err))}).<br /><br /><a class="cfse-btn cfse-btn-submit cfse-btn-sm" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${ICONS.external}<span>Open on Codeforces</span></a></div>`;
    }
  }

  async addCustomTest() {
    const customCount = this.tests.filter((t) => !t.isSample).length + 1;
    const newTest = {
      id: `custom-${Date.now()}`,
      name: `Custom ${customCount}`,
      input: '',
      expected: '',
      isSample: false,
    };
    this.tests.push(newTest);
    await saveCustomTests(this.problem.key, this.tests);
    this.activeTab = newTest.id;
    this.openCards.add(newTest.id);
    this.renderTestTabs();
    this.renderActiveTestBody();
    const targetInput = this.el.testBody.querySelector(`[data-input-for="${CSS.escape(newTest.id)}"], #cfse-input-edit`);
    targetInput?.focus();
  }

  async resetTestsToSamples() {
    this.tests = this.problem.samples.map((s) => ({ ...s }));
    this.testResults.clear();
    this.diffModes.clear();
    await saveCustomTests(this.problem.key, this.tests);
    this.activeTab = this.tests[0]?.id || 'log';
    this.openCards = new Set(this.tests[0] ? [this.tests[0].id] : ['log']);
    this.renderTestTabs();
    this.renderActiveTestBody();
    this.showToast('Reset to problem samples');
  }

  renderTestTabs() {
    const parts = [];
    for (const t of this.tests) {
      const res = this.testResults.get(t.id);
      const dotCls = res ? verdictClass(res.verdict) : '';
      const active = this.activeTab === t.id ? 'active' : '';
      parts.push(
        `<button class="cfse-tab ${active}" data-tab-id="${escapeHtml(t.id)}">` +
        `<span class="cfse-tab-dot ${dotCls}"></span>` +
        `<span>${escapeHtml(t.name)}</span>` +
        `</button>`
      );
    }

    const logActive = this.activeTab === 'log' ? 'active' : '';
    const logDot = this.compilerLog.status === 'error' || this.compilerLog.status === 'host_error'
      ? 'ce'
      : this.compilerLog.status === 'warning'
        ? 'tle'
        : this.compilerLog.status === 'ok'
          ? 'ac'
          : '';
    parts.push(
      `<button class="cfse-tab ${logActive}" data-tab-id="log">` +
      `<span class="cfse-tab-dot ${logDot}"></span>` +
      `<span>Log</span>` +
      `</button>`
    );

    parts.push('<span class="cfse-tab-spacer"></span>');
    parts.push(`<button class="cfse-btn cfse-btn-ghost cfse-btn-sm" id="cfse-add-test" title="Add custom test case">${ICONS.plus}<span>Test</span></button>`);
    parts.push(`<button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon" id="cfse-reset-tests" title="Reset to problem sample tests">${ICONS.reset}</button>`);

    this.el.testTabs.innerHTML = parts.join('');

    this.el.testTabs.querySelectorAll('[data-tab-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeTab = btn.getAttribute('data-tab-id');
        this.renderTestTabs();
        this.renderActiveTestBody();
      });
    });

    this.el.testTabs.querySelector('#cfse-add-test')?.addEventListener('click', () => this.addCustomTest());
    this.el.testTabs.querySelector('#cfse-reset-tests')?.addEventListener('click', () => this.resetTestsToSamples());
  }

  renderCphSideCards() {
    const cards = [];

    for (let i = 0; i < this.tests.length; i++) {
      const t = this.tests[i];
      const res = this.testResults.get(t.id);
      const hasResult = Boolean(res && res.verdict !== 'RUNNING');
      const dotCls = res ? verdictClass(res.verdict) : '';
      const isOpen = this.openCards.has(t.id);
      const isWA = hasResult && res.verdict === 'WA';
      const showDiff = isWA ? (this.diffModes.get(t.id) ?? true) : (this.diffModes.get(t.id) ?? false);
      const label = t.name;

      let pillHtml = '';
      if (hasResult) {
        const ms = Number.isFinite(res.elapsedMs) ? ` ${res.elapsedMs} ms` : '';
        pillHtml = `<span class="cfse-verdict ${verdictClass(res.verdict)}">${escapeHtml(res.verdict)}${escapeHtml(ms)}</span>`;
      }

      let bodyHtml = '';
      if (isOpen) {
        let outHtml = '';
        if (hasResult) {
          const toggleBtn = t.expected
            ? `<button class="cfse-btn cfse-btn-ghost cfse-btn-sm" data-cph-diff="${escapeHtml(t.id)}">${showDiff ? 'Raw' : 'Diff'}</button>`
            : '';
          const actualBlock = showDiff && t.expected
            ? renderDiffHtml(t.expected, res.actual || '')
            : `<pre class="cfse-pre ${res.verdict === 'RE' || res.verdict === 'TLE' || res.verdict === 'MLE' ? 'err' : ''}">${escapeHtml(res.actual || '(empty)')}</pre>`;
          outHtml += `
            <div class="cfse-field">
              <div class="cfse-field-head">
                <span class="cfse-label">${showDiff && t.expected ? 'Diff' : 'Output'}</span>
                <div class="cfse-row">
                  ${toggleBtn}
                  <button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon" data-cph-copy-act="${escapeHtml(t.id)}" title="Copy">${ICONS.copy}</button>
                </div>
              </div>
              ${actualBlock}
            </div>
          `;
          if (res.stderr && res.stderr.trim()) {
            outHtml += `
              <div class="cfse-field">
                <div class="cfse-field-head">
                  <span class="cfse-label">stderr</span>
                  <button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon" data-cph-copy-err="${escapeHtml(t.id)}" title="Copy">${ICONS.copy}</button>
                </div>
                <pre class="cfse-pre stderr">${escapeHtml(res.stderr)}</pre>
              </div>
            `;
          }
        }

        bodyHtml = `
          <div class="cfse-cph-card-body">
            <div class="cfse-field">
              <div class="cfse-field-head">
                <span class="cfse-label">Input</span>
                <button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon" data-cph-copy-in="${escapeHtml(t.id)}" title="Copy">${ICONS.copy}</button>
              </div>
              <textarea class="cfse-textarea" data-input-for="${escapeHtml(t.id)}" spellcheck="false" placeholder="stdin…">${escapeHtml(t.input)}</textarea>
            </div>
            <div class="cfse-field">
              <div class="cfse-field-head">
                <span class="cfse-label">Expected output</span>
                <button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon" data-cph-copy-exp="${escapeHtml(t.id)}" title="Copy">${ICONS.copy}</button>
              </div>
              <textarea class="cfse-textarea" data-exp-for="${escapeHtml(t.id)}" spellcheck="false" placeholder="optional stdout…">${escapeHtml(t.expected)}</textarea>
            </div>
            ${outHtml}
          </div>
        `;
      }

      cards.push(`
        <div class="cfse-cph-card ${isOpen ? 'open' : ''} ${this.justOpened === t.id ? 'just-opened' : ''}">
          <div class="cfse-cph-card-head" data-cph-toggle="${escapeHtml(t.id)}">
            <div class="cfse-cph-card-title">
              <span class="cfse-cph-chev">${ICONS.chevronRight}</span>
              <span class="cfse-tab-dot ${dotCls}"></span>
              <span>${escapeHtml(label)}</span>
              ${pillHtml}
            </div>
            <div class="cfse-cph-card-actions">
              <button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon" data-cph-run="${escapeHtml(t.id)}" title="Run ${escapeHtml(label)}">${ICONS.play}</button>
              <button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon cfse-btn-danger" data-cph-del="${escapeHtml(t.id)}" title="Delete ${escapeHtml(label)}">${ICONS.trash}</button>
            </div>
          </div>
          ${bodyHtml}
        </div>
      `);
    }

    // Compiler / Log card (always accessible, auto-opened on CE/warnings)
    const log = this.compilerLog;
    const hasLog = Boolean(log.text || (log.diagnostics && log.diagnostics.length > 0));
    const logOpen = this.openCards.has('log') && (hasLog || this.tests.length === 0);
    const logDot = log.status === 'error' || log.status === 'host_error'
      ? 'ce'
      : log.status === 'warning'
        ? 'tle'
        : log.status === 'ok'
          ? 'ac'
          : '';
    if (hasLog || this.tests.length === 0) {
      const diagItems = (log.diagnostics || []).map((d) => {
        const sev = d.severity === 'warning' ? 'warning' : d.severity === 'info' ? 'info' : 'error';
        return (
          `<button class="cfse-diag-item ${sev}" data-line="${d.line}">` +
          `<span class="cfse-diag-loc">:${d.line}:${d.col || 1}</span>` +
          `<span>${escapeHtml(d.message)}</span>` +
          `</button>`
        );
      }).join('');
      cards.push(`
        <div class="cfse-cph-card ${logOpen ? 'open' : ''} ${this.justOpened === 'log' ? 'just-opened' : ''}">
          <div class="cfse-cph-card-head" data-cph-toggle="log">
            <div class="cfse-cph-card-title">
              <span class="cfse-cph-chev">${ICONS.chevronRight}</span>
              <span class="cfse-tab-dot ${logDot}"></span>
              <span>${log.status === 'error' ? 'Compile Error' : log.status === 'warning' ? 'Warnings' : 'Compiler Log'}</span>
            </div>
          </div>
          ${logOpen ? `
            <div class="cfse-cph-card-body">
              ${diagItems ? `<div class="cfse-diag-list">${diagItems}</div>` : ''}
              <pre class="cfse-pre ${log.status === 'error' ? 'err' : ''}">${escapeHtml(log.text || 'No output.')}</pre>
            </div>
          ` : ''}
        </div>
      `);
    }

    this.el.testBody.innerHTML = cards.length > 0
      ? cards.join('')
      : `<div class="cfse-empty">No test cases yet. Use <strong>Add test</strong> below to create one.</div>`;

    // Wire CPH card events
    const autoSize = (ta, maxH = 460) => {
      if (!ta) return;
      ta.style.height = 'auto';
      const nextH = Math.min(maxH, Math.max(36, ta.scrollHeight + 2));
      ta.style.height = `${nextH}px`;
    };

    this.el.testBody.querySelectorAll('[data-cph-toggle]').forEach((head) => {
      head.addEventListener('click', (e) => {
        if (e.target.closest('[data-cph-run], [data-cph-del]')) return;
        const id = head.getAttribute('data-cph-toggle');
        if (this.openCards.has(id)) this.openCards.delete(id);
        else {
          this.openCards.add(id);
          this.justOpened = id;
        }
        this.renderCphSideCards();
        this.justOpened = null;
      });
    });

    this.el.testBody.querySelectorAll('[data-cph-run]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.getAttribute('data-cph-run');
        this.openCards.add(id);
        this.runTests(id);
      });
    });

    this.el.testBody.querySelectorAll('[data-cph-del]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const id = btn.getAttribute('data-cph-del');
        this.tests = this.tests.filter((t) => t.id !== id);
        this.testResults.delete(id);
        this.openCards.delete(id);
        await saveCustomTests(this.problem.key, this.tests);
        this.renderTestTabs();
        this.renderCphSideCards();
      });
    });

    this.el.testBody.querySelectorAll('[data-input-for]').forEach((ta) => {
      const id = ta.getAttribute('data-input-for');
      const test = this.tests.find((t) => t.id === id);
      if (!test) return;
      autoSize(ta);
      ta.addEventListener('input', () => {
        test.input = ta.value;
        autoSize(ta);
        saveCustomTests(this.problem.key, this.tests);
      });
    });

    this.el.testBody.querySelectorAll('[data-exp-for]').forEach((ta) => {
      const id = ta.getAttribute('data-exp-for');
      const test = this.tests.find((t) => t.id === id);
      if (!test) return;
      autoSize(ta);
      ta.addEventListener('input', () => {
        test.expected = ta.value;
        autoSize(ta);
        saveCustomTests(this.problem.key, this.tests);
      });
    });

    this.el.testBody.querySelectorAll('[data-cph-copy-in]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const t = this.tests.find((x) => x.id === btn.getAttribute('data-cph-copy-in'));
        if (t) this.copyText(t.input, 'Input copied');
      });
    });
    this.el.testBody.querySelectorAll('[data-cph-copy-exp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const t = this.tests.find((x) => x.id === btn.getAttribute('data-cph-copy-exp'));
        if (t) this.copyText(t.expected, 'Expected output copied');
      });
    });
    this.el.testBody.querySelectorAll('[data-cph-copy-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const r = this.testResults.get(btn.getAttribute('data-cph-copy-act'));
        this.copyText(r?.actual || '', 'Output copied');
      });
    });
    this.el.testBody.querySelectorAll('[data-cph-copy-err]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const r = this.testResults.get(btn.getAttribute('data-cph-copy-err'));
        this.copyText(r?.stderr || '', 'Stderr copied');
      });
    });
    this.el.testBody.querySelectorAll('[data-cph-diff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-cph-diff');
        const r = this.testResults.get(id);
        const cur = r?.verdict === 'WA' ? (this.diffModes.get(id) ?? true) : (this.diffModes.get(id) ?? false);
        this.diffModes.set(id, !cur);
        this.renderCphSideCards();
      });
    });
    this.el.testBody.querySelectorAll('[data-line]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.editor.goToLine(Number(btn.getAttribute('data-line')));
      });
    });
  }

  renderActiveTestBody() {
    if (this.isSideLayout()) {
      this.renderCphSideCards();
      return;
    }
    if (this.activeTab === 'log') {
      this.renderLogBody();
      return;
    }

    const test = this.tests.find((t) => t.id === this.activeTab);
    if (!test) {
      this.el.testBody.innerHTML = `<div class="cfse-empty">No test cases found on this page. Click <strong>+ Test</strong> to add one.</div>`;
      return;
    }

    const res = this.testResults.get(test.id);
    const hasResult = Boolean(res && res.verdict !== 'RUNNING');
    const isWA = hasResult && res.verdict === 'WA';
    const showDiff = isWA ? (this.diffModes.get(test.id) ?? true) : (this.diffModes.get(test.id) ?? false);
    const stacked = (this.el.root.getBoundingClientRect().width || 600) < 470;

    let resultBannerHtml = '';
    if (res?.verdict === 'RUNNING') {
      resultBannerHtml = `<span class="cfse-pill running"><span class="cfse-spinner"></span>Running…</span>`;
    } else if (hasResult) {
      const meta = [];
      if (Number.isFinite(res.elapsedMs)) meta.push(`${res.elapsedMs} ms`);
      if (res.memoryBytes) meta.push(formatBytes(res.memoryBytes));
      resultBannerHtml =
        `<div class="cfse-row">` +
        `<span class="cfse-pill ${verdictClass(res.verdict)}">${escapeHtml(res.verdict)}</span>` +
        (meta.length ? `<span class="cfse-metric">${escapeHtml(meta.join(' · '))}</span>` : '') +
        (res.reason ? `<span class="cfse-hint">${escapeHtml(res.reason)}</span>` : '') +
        `</div>`;
    } else {
      resultBannerHtml = `<span class="cfse-hint">${test.isSample ? 'Scraped sample test' : 'Custom test case'}</span>`;
    }

    let outputSectionHtml = '';
    if (hasResult) {
      const toggleDiffBtn = test.expected
        ? `<button class="cfse-btn cfse-btn-ghost cfse-btn-sm" id="cfse-toggle-diff">${showDiff ? 'Raw' : 'Diff'}</button>`
        : '';
      const actualBlock = showDiff && test.expected
        ? renderDiffHtml(test.expected, res.actual || '')
        : `<pre class="cfse-pre ${res.verdict === 'RE' || res.verdict === 'TLE' || res.verdict === 'MLE' ? 'err' : ''}">${escapeHtml(res.actual || '(empty)')}</pre>`;

      outputSectionHtml += `
        <div class="cfse-field">
          <div class="cfse-field-head">
            <span class="cfse-label">${showDiff && test.expected ? 'Diff' : 'Output'}</span>
            <div class="cfse-row">
              ${toggleDiffBtn}
              <button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon" id="cfse-copy-actual" title="Copy actual output">${ICONS.copy}</button>
            </div>
          </div>
          ${actualBlock}
        </div>
      `;

      if (res.stderr && res.stderr.trim()) {
        outputSectionHtml += `
          <div class="cfse-field">
            <div class="cfse-field-head">
              <span class="cfse-label">stderr</span>
              <button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon" id="cfse-copy-stderr" title="Copy stderr">${ICONS.copy}</button>
            </div>
            <pre class="cfse-pre stderr">${escapeHtml(res.stderr)}</pre>
          </div>
        `;
      }
    }

    this.el.testBody.innerHTML = `
      <div class="cfse-test-meta-row">
        ${resultBannerHtml}
        <div class="cfse-row">
          <button class="cfse-btn cfse-btn-sm" id="cfse-run-single" title="Run only ${escapeHtml(test.name)}">${ICONS.play}<span>Run</span></button>
          <button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon cfse-btn-danger" id="cfse-delete-test" title="Delete ${escapeHtml(test.name)}">${ICONS.trash}</button>
        </div>
      </div>

      <div class="cfse-io-grid ${stacked ? 'stacked' : ''}">
        <div class="cfse-field">
          <div class="cfse-field-head">
            <span class="cfse-label">Input</span>
            <button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon" id="cfse-copy-input" title="Copy input">${ICONS.copy}</button>
          </div>
          <textarea class="cfse-textarea" id="cfse-input-edit" spellcheck="false" placeholder="stdin…">${escapeHtml(test.input)}</textarea>
        </div>
        <div class="cfse-field">
          <div class="cfse-field-head">
            <span class="cfse-label">Expected output</span>
            <button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon" id="cfse-copy-expected" title="Copy expected output">${ICONS.copy}</button>
          </div>
          <textarea class="cfse-textarea" id="cfse-expected-edit" spellcheck="false" placeholder="optional expected stdout…">${escapeHtml(test.expected)}</textarea>
        </div>
      </div>

      ${outputSectionHtml}
    `;

    const inputEl = this.el.testBody.querySelector('#cfse-input-edit');
    const expEl = this.el.testBody.querySelector('#cfse-expected-edit');

    const autoSizeBottom = (ta) => {
      if (!ta) return;
      ta.style.height = 'auto';
      ta.style.height = `${Math.min(280, Math.max(62, ta.scrollHeight + 2))}px`;
    };
    autoSizeBottom(inputEl);
    autoSizeBottom(expEl);

    const persistEdit = () => {
      test.input = inputEl.value;
      test.expected = expEl.value;
      autoSizeBottom(inputEl);
      autoSizeBottom(expEl);
      saveCustomTests(this.problem.key, this.tests);
    };
    inputEl?.addEventListener('input', persistEdit);
    expEl?.addEventListener('input', persistEdit);

    this.el.testBody.querySelector('#cfse-run-single')?.addEventListener('click', () => this.runTests(test.id));
    this.el.testBody.querySelector('#cfse-delete-test')?.addEventListener('click', async () => {
      this.tests = this.tests.filter((t) => t.id !== test.id);
      this.testResults.delete(test.id);
      await saveCustomTests(this.problem.key, this.tests);
      this.activeTab = this.tests[0]?.id || 'log';
      this.renderTestTabs();
      this.renderActiveTestBody();
    });
    this.el.testBody.querySelector('#cfse-toggle-diff')?.addEventListener('click', () => {
      this.diffModes.set(test.id, !showDiff);
      this.renderActiveTestBody();
    });
    this.el.testBody.querySelector('#cfse-copy-input')?.addEventListener('click', () => this.copyText(test.input, 'Input copied'));
    this.el.testBody.querySelector('#cfse-copy-expected')?.addEventListener('click', () => this.copyText(test.expected, 'Expected output copied'));
    this.el.testBody.querySelector('#cfse-copy-actual')?.addEventListener('click', () => this.copyText(res?.actual || '', 'Output copied'));
    this.el.testBody.querySelector('#cfse-copy-stderr')?.addEventListener('click', () => this.copyText(res?.stderr || '', 'Stderr copied'));
  }

  renderLogBody() {
    const log = this.compilerLog;
    if (!log.text && (!log.diagnostics || log.diagnostics.length === 0)) {
      const info = log.compiler
        ? `Compiled cleanly with ${escapeHtml(log.compiler)} in ${log.elapsedMs || 0} ms.`
        : 'Compiler output and diagnostics will appear here.';
      this.el.testBody.innerHTML = `<div class="cfse-empty">${info}</div>`;
      return;
    }

    const diagItems = (log.diagnostics || []).map((d) => {
      const sev = d.severity === 'warning' ? 'warning' : d.severity === 'info' ? 'info' : 'error';
      return (
        `<button class="cfse-diag-item ${sev}" data-line="${d.line}">` +
        `<span class="cfse-diag-loc">:${d.line}:${d.col || 1}</span>` +
        `<span>${escapeHtml(d.message)}</span>` +
        `</button>`
      );
    }).join('');

    this.el.testBody.innerHTML = `
      ${diagItems ? `<div class="cfse-diag-list">${diagItems}</div>` : ''}
      <div class="cfse-field">
        <div class="cfse-field-head">
          <span class="cfse-label">${log.status === 'error' ? 'Compiler Error' : log.status === 'warning' ? 'Compiler Warnings' : 'Log'} ${log.compiler ? `(${escapeHtml(log.compiler)})` : ''}</span>
          <button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon" id="cfse-copy-log" title="Copy log">${ICONS.copy}</button>
        </div>
        <pre class="cfse-pre ${log.status === 'error' ? 'err' : ''}" style="max-height:240px;">${escapeHtml(log.text)}</pre>
      </div>
    `;

    this.el.testBody.querySelectorAll('[data-line]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.editor.goToLine(Number(btn.getAttribute('data-line')));
      });
    });
    this.el.testBody.querySelector('#cfse-copy-log')?.addEventListener('click', () => this.copyText(log.text, 'Log copied'));
  }

  async copyText(text, toastMsg) {
    try {
      await navigator.clipboard.writeText(text);
      this.showToast(toastMsg);
    } catch {
      this.showToast('Copy failed');
    }
  }

  // -------------------- Templates / Snippets / Headers Hub --------------------

  async quickSaveCurrentAsTemplate() {
    const code = this.editor.getValue();
    const lang = this.settings.language;
    const defaultName = `${LANGUAGES[lang]?.label || lang} Template ${this.templates.filter((t) => t.language === lang).length + 1}`;
    this.selectedTemplateId = null;
    this.openHubModal('templates', {
      draftName: defaultName,
      draftLanguage: lang,
      draftCode: code,
    });
  }

  openHubModal(tab = 'templates', newDraft = null) {
    this.hubTab = tab;
    this.el.tplModal.classList.add('open');
    this.renderHubActiveTab(newDraft);
  }

  openTemplatesModal(newDraft = null) {
    this.openHubModal('templates', newDraft);
  }

  renderHubActiveTab(newDraft = null) {
    this.el.hubTabs.querySelectorAll('[data-hub-tab]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-hub-tab') === this.hubTab);
    });
    if (this.hubTab === 'snippets') {
      this.renderSnippetsTab();
    } else if (this.hubTab === 'headers') {
      void this.renderHeadersTab();
    } else {
      this.renderTemplatesModal(newDraft);
    }
  }

  renderSnippetsTab() {
    const packs = this.snippetPacks || [];
    const activePack = packs.find((p) => p.id === this.selectedPackId) || packs[0] || null;
    if (activePack) this.selectedPackId = activePack.id;
    const q = (this.snippetSearch || '').trim().toLowerCase();

    const filteredSnips = activePack
      ? activePack.snippets.filter((sn) => {
        if (!q) return true;
        return (
          sn.name.toLowerCase().includes(q) ||
          sn.prefixes.some((p) => p.toLowerCase().includes(q)) ||
          (sn.description || '').toLowerCase().includes(q)
        );
      })
      : [];

    const totalSnips = packs.reduce((acc, p) => acc + (p.snippets?.length || 0), 0);

    const packsHtml = packs.length === 0
      ? `<div class="cfse-empty" style="padding:12px;">No snippet files loaded yet.</div>`
      : packs.map((p) => `
          <button class="cfse-tpl-item ${activePack?.id === p.id ? 'active' : ''}" data-pack-id="${escapeHtml(p.id)}">
            <div style="min-width:0;">
              <div class="cfse-tpl-name">${escapeHtml(p.name)}</div>
              <div class="cfse-tpl-meta">${escapeHtml(p.language)} · ${p.snippets.length} snippets</div>
            </div>
          </button>
        `).join('');

    const snipsHtml = !activePack
      ? `<div class="cfse-empty">Upload your VS Code <code>.json</code> or <code>.code-snippets</code> file to get exact snippet autocomplete (e.g. type <code>disjointSet</code> + <code>Tab</code>).</div>`
      : filteredSnips.length === 0
        ? `<div class="cfse-empty">No snippets match "${escapeHtml(q)}".</div>`
        : filteredSnips.slice(0, 80).map((sn) => `
            <div class="cfse-snip-card">
              <div class="cfse-row" style="justify-content:space-between;">
                <div class="cfse-snip-prefixes">
                  ${sn.prefixes.map((pr) => `<span class="cfse-snip-prefix">${escapeHtml(pr)}</span>`).join('')}
                </div>
                <span class="cfse-hint">${escapeHtml(sn.name)}</span>
              </div>
              ${sn.description ? `<div class="cfse-hint">${escapeHtml(sn.description)}</div>` : ''}
              <pre class="cfse-snip-preview">${escapeHtml(sn.body.split('\n').slice(0, 3).join('\n'))}</pre>
            </div>
          `).join('');

    const buildFallbackRawJson = (pack) => {
      const obj = {};
      for (const sn of pack.snippets || []) {
        obj[sn.name] = {
          prefix: sn.prefixes.length === 1 ? sn.prefixes[0] : sn.prefixes,
          body: sn.body.split('\n'),
          ...(sn.description ? { description: sn.description } : {}),
          ...(sn.scopes?.length ? { scope: sn.scopes.join(',') } : {}),
        };
      }
      return JSON.stringify(obj, null, 2);
    };

    const showEditor = this.snippetEditMode;
    const editorLangOpts = [
      `<option value="all" ${(this.snippetDraftLang || 'all') === 'all' ? 'selected' : ''}>Auto / All langs</option>`,
      ...LANGUAGE_ORDER.map(
        (id) => `<option value="${id}" ${this.snippetDraftLang === id ? 'selected' : ''}>${LANGUAGES[id].label}</option>`
      ),
    ].join('');

    const rightPaneHtml = showEditor
      ? `
          <div class="cfse-row" style="flex-wrap:nowrap;">
            <input class="cfse-input" id="cfse-snip-draft-name" value="${escapeHtml(this.snippetDraftName || 'cpp.json')}" placeholder="cpp.json" />
            <select class="cfse-select" id="cfse-snip-draft-lang" style="height:30px;flex-shrink:0;">${editorLangOpts}</select>
            <button class="cfse-btn cfse-btn-submit cfse-btn-sm" id="cfse-snip-draft-save">${ICONS.save}<span>Save</span></button>
            <button class="cfse-btn cfse-btn-ghost cfse-btn-sm" id="cfse-snip-draft-cancel">Cancel</button>
          </div>
          <textarea class="cfse-textarea cfse-tpl-code" id="cfse-snip-draft-code" spellcheck="false" placeholder='{\n  "Disjoint Set Union": {\n    "prefix": "disjointSet",\n    "body": [\n      "struct DSU {",\n      "    $0",\n      "};"\n    ],\n    "description": "DSU"\n  }\n}'>${escapeHtml(this.snippetDraftJson)}</textarea>
          <div class="cfse-hint">
            Paste your VS Code <code>.json</code> / <code>.code-snippets</code> contents here (supports <code>//</code> comments, trailing commas, <code>$0</code>, <code>\${1:default}</code>).
          </div>
        `
      : `
          <div class="cfse-row" style="justify-content:space-between;flex-wrap:nowrap;">
            <input class="cfse-input" id="cfse-snip-search" value="${escapeHtml(this.snippetSearch)}" placeholder="Search ${totalSnips} snippet(s) by prefix or name…" />
            ${activePack ? `<button class="cfse-btn cfse-btn-sm" id="cfse-pack-edit" title="Edit ${escapeHtml(activePack.name)} JSON">Edit</button>` : ''}
            ${activePack ? `<button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-danger" id="cfse-pack-delete" title="Remove ${escapeHtml(activePack.name)}">${ICONS.trash}<span>Remove</span></button>` : ''}
          </div>
          <div style="display:flex;flex-direction:column;gap:6px;overflow:auto;max-height:290px;">
            ${snipsHtml}
          </div>
          <div class="cfse-hint">
            Supports JSONC (<code>//</code> comments, trailing commas), <code>prefix</code> strings/arrays, <code>body</code>, <code>scope</code>, <code>$0</code>, and <code>\${1:default}</code> placeholders. Synced to <code>~/.cf-side-editor/snippets.json</code>.
          </div>
        `;

    this.el.tplBody.innerHTML = `
      <div class="cfse-tpl-layout">
        <div class="cfse-tpl-sidebar">
          <button class="cfse-btn cfse-btn-sm" id="cfse-snip-upload" style="width:100%;">
            ${ICONS.upload}<span>Upload VS Code .json</span>
          </button>
          <button class="cfse-btn cfse-btn-sm" id="cfse-snip-new" style="width:100%;">
            ${ICONS.plus}<span>New / Paste .json</span>
          </button>
          <input type="file" id="cfse-snip-file" accept=".json,.code-snippets,application/json" multiple style="display:none;" />
          <div class="cfse-row" style="gap:4px;">
            <select class="cfse-select" id="cfse-snip-lang" style="flex:1;height:25px;font-size:11px;" title="Language for newly uploaded snippet files">
              <option value="all">Auto / All langs</option>
              ${LANGUAGE_ORDER.map((id) => `<option value="${id}">${LANGUAGES[id].label}</option>`).join('')}
            </select>
          </div>
          <div class="cfse-tpl-list">${packsHtml}</div>
          <div class="cfse-hint" style="margin-top:auto;padding-top:6px;border-top:1px solid var(--border);">
            VS Code folder (press <code>⌘⇧G</code> in Finder dialog):<br />
            <code class="cfse-code-chip" style="display:inline-block;margin-top:3px;">${escapeHtml(VSCODE_SNIPPETS_DIR)}</code>
            <button class="cfse-btn cfse-btn-ghost cfse-btn-sm" id="cfse-copy-vsc-dir" style="margin-top:4px;width:100%;">${ICONS.copy}<span>Copy Path</span></button>
          </div>
        </div>

        <div class="cfse-tpl-editor">
          ${rightPaneHtml}
        </div>
      </div>
    `;

    const fileInput = this.el.tplBody.querySelector('#cfse-snip-file');
    const langSelect = this.el.tplBody.querySelector('#cfse-snip-lang');
    this.el.tplBody.querySelector('#cfse-snip-upload')?.addEventListener('click', () => fileInput?.click());
    this.el.tplBody.querySelector('#cfse-snip-new')?.addEventListener('click', () => {
      this.snippetEditMode = true;
      this.snippetDraftName = `${this.settings.language || 'cpp'}.json`;
      this.snippetDraftLang = this.settings.language || 'cpp';
      this.snippetDraftJson = '';
      this.renderSnippetsTab();
      this.el.tplBody.querySelector('#cfse-snip-draft-code')?.focus();
    });
    this.el.tplBody.querySelector('#cfse-copy-vsc-dir')?.addEventListener('click', () => {
      this.copyText(VSCODE_SNIPPETS_DIR, 'VS Code snippets path copied');
    });

    fileInput?.addEventListener('change', async () => {
      const files = Array.from(fileInput.files || []);
      if (files.length === 0) return;
      const chosenLang = langSelect?.value || 'all';
      const nextPacks = [...this.snippetPacks];
      let addedCount = 0;

      for (const file of files) {
        try {
          const text = await file.text();
          const pack = parseVscodeSnippets(text, file.name, chosenLang);
          pack.rawJson = text;
          const existingIdx = nextPacks.findIndex((p) => p.name === file.name);
          if (existingIdx !== -1) nextPacks[existingIdx] = pack;
          else nextPacks.push(pack);
          this.selectedPackId = pack.id;
          addedCount += pack.snippets.length;
        } catch (err) {
          this.showToast(`${file.name}: ${err.message}`, 3600);
        }
      }

      if (addedCount > 0) {
        this.snippetEditMode = false;
        await this.persistSnippetPacks(nextPacks);
        this.renderSnippetsTab();
        this.showToast(`Loaded ${addedCount} snippet(s)!`);
      }
    });

    this.el.tplBody.querySelectorAll('[data-pack-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.snippetEditMode = false;
        this.selectedPackId = btn.getAttribute('data-pack-id');
        this.renderSnippetsTab();
      });
    });

    if (showEditor) {
      const nameInput = this.el.tplBody.querySelector('#cfse-snip-draft-name');
      const dLang = this.el.tplBody.querySelector('#cfse-snip-draft-lang');
      const codeInput = this.el.tplBody.querySelector('#cfse-snip-draft-code');

      nameInput?.addEventListener('input', () => { this.snippetDraftName = nameInput.value; });
      dLang?.addEventListener('change', () => { this.snippetDraftLang = dLang.value; });
      codeInput?.addEventListener('input', () => { this.snippetDraftJson = codeInput.value; });

      this.el.tplBody.querySelector('#cfse-snip-draft-cancel')?.addEventListener('click', () => {
        this.snippetEditMode = false;
        this.renderSnippetsTab();
      });

      this.el.tplBody.querySelector('#cfse-snip-draft-save')?.addEventListener('click', async () => {
        const rawName = (nameInput?.value || '').trim() || 'snippets.json';
        const fileName = /\.(json|code-snippets)$/i.test(rawName) ? rawName : `${rawName}.json`;
        const chosenLang = dLang?.value || 'all';
        const rawText = codeInput?.value || '';
        try {
          const pack = parseVscodeSnippets(rawText, fileName, chosenLang);
          pack.rawJson = rawText;
          const nextPacks = [...this.snippetPacks];
          const existingIdx = nextPacks.findIndex((p) => p.name === fileName);
          if (existingIdx !== -1) nextPacks[existingIdx] = pack;
          else nextPacks.push(pack);
          this.selectedPackId = pack.id;
          this.snippetEditMode = false;
          await this.persistSnippetPacks(nextPacks);
          this.renderSnippetsTab();
          this.showToast(`Saved ${pack.snippets.length} snippet(s) in ${fileName}!`);
        } catch (err) {
          this.showToast(`Invalid JSON: ${err.message}`, 3800);
        }
      });
      return;
    }

    this.el.tplBody.querySelector('#cfse-pack-edit')?.addEventListener('click', () => {
      if (!activePack) return;
      this.snippetEditMode = true;
      this.snippetDraftName = activePack.name;
      this.snippetDraftLang = activePack.language || 'all';
      this.snippetDraftJson = activePack.rawJson || buildFallbackRawJson(activePack);
      this.renderSnippetsTab();
    });

    this.el.tplBody.querySelector('#cfse-pack-delete')?.addEventListener('click', async () => {
      if (!activePack) return;
      const next = this.snippetPacks.filter((p) => p.id !== activePack.id);
      this.selectedPackId = next[0]?.id || null;
      await this.persistSnippetPacks(next);
      this.renderSnippetsTab();
      this.showToast(`Removed ${activePack.name}`);
    });

    const searchInput = this.el.tplBody.querySelector('#cfse-snip-search');
    searchInput?.addEventListener('input', () => {
      this.snippetSearch = searchInput.value;
      this.renderSnippetsTab();
      const refocused = this.el.tplBody.querySelector('#cfse-snip-search');
      if (refocused) {
        refocused.focus();
        const len = refocused.value.length;
        refocused.setSelectionRange(len, len);
      }
    });
  }

  async renderHeadersTab() {
    if (!this.hostReady) {
      this.el.tplBody.innerHTML = `<div class="cfse-empty">Local runner daemon is offline. Start it with <code>${escapeHtml(INSTALL_CMD)}</code> to manage headers in <code>${escapeHtml(HEADERS_DIR_DISPLAY)}</code>.</div>`;
      return;
    }

    const listRes = await this.sendBg({ type: 'cfse:headers-list' });
    this.headersList = listRes?.ok && Array.isArray(listRes.headers) ? listRes.headers : [];

    if (!this.selectedHeaderName && this.headersList.length > 0) {
      this.selectedHeaderName = this.headersList[0].name;
    }

    if (this.selectedHeaderName) {
      const readRes = await this.sendBg({ type: 'cfse:headers-read', name: this.selectedHeaderName });
      if (readRes?.ok && readRes.exists) {
        this.headerDraftContent = readRes.content || '';
      }
    }

    const listHtml = this.headersList.length === 0
      ? `<div class="cfse-empty" style="padding:10px;">No custom headers yet.<br />Upload <code>debug.h</code> below.</div>`
      : this.headersList.map((h) => `
          <button class="cfse-tpl-item ${this.selectedHeaderName === h.name ? 'active' : ''}" data-hdr-name="${escapeHtml(h.name)}">
            <div style="min-width:0;">
              <div class="cfse-tpl-name">${escapeHtml(h.name)}</div>
              <div class="cfse-tpl-meta">${h.size} bytes</div>
            </div>
          </button>
        `).join('');

    this.el.tplBody.innerHTML = `
      <div class="cfse-tpl-layout">
        <div class="cfse-tpl-sidebar">
          <button class="cfse-btn cfse-btn-sm" id="cfse-hdr-upload" style="width:100%;">
            ${ICONS.upload}<span>Upload .h File</span>
          </button>
          <input type="file" id="cfse-hdr-file" accept=".h,.hpp,.hh,.hxx" style="display:none;" />
          <button class="cfse-btn cfse-btn-sm" id="cfse-hdr-new" style="width:100%;">
            ${ICONS.plus}<span>New Header</span>
          </button>
          <div class="cfse-tpl-list">${listHtml}</div>
          <div class="cfse-hint" style="margin-top:auto;padding-top:6px;border-top:1px solid var(--border);">
            Auto-included via <code>-I</code>:<br />
            <code class="cfse-code-chip" style="display:inline-block;margin-top:3px;">${escapeHtml(HEADERS_DIR_DISPLAY)}</code>
          </div>
        </div>

        <div class="cfse-tpl-editor">
          <div class="cfse-row" style="flex-wrap:nowrap;">
            <input class="cfse-input" id="cfse-hdr-name" value="${escapeHtml(this.selectedHeaderName || 'debug.h')}" placeholder="debug.h" />
            <button class="cfse-btn cfse-btn-submit cfse-btn-sm" id="cfse-hdr-save">${ICONS.save}<span>Save</span></button>
            ${this.headersList.some((h) => h.name === this.selectedHeaderName) ? `<button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon cfse-btn-danger" id="cfse-hdr-delete" title="Delete header">${ICONS.trash}</button>` : ''}
          </div>
          <textarea class="cfse-textarea cfse-tpl-code" id="cfse-hdr-code" spellcheck="false" placeholder="Paste your debug.h content here…">${escapeHtml(this.headerDraftContent)}</textarea>
          <div class="cfse-hint">
            Any <code>#include "debug.h"</code> in local Run automatically resolves to <code>${escapeHtml(HEADERS_DIR_DISPLAY)}/debug.h</code>. Because local runs define <code>-DLOCAL</code> (not <code>ONLINE_JUDGE</code>), your <code>#ifdef ONLINE_JUDGE</code> guard works automatically!
          </div>
        </div>
      </div>
    `;

    const fileInput = this.el.tplBody.querySelector('#cfse-hdr-file');
    const nameInput = this.el.tplBody.querySelector('#cfse-hdr-name');
    const codeInput = this.el.tplBody.querySelector('#cfse-hdr-code');

    this.el.tplBody.querySelector('#cfse-hdr-upload')?.addEventListener('click', () => fileInput?.click());
    fileInput?.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      const content = await file.text();
      const saveRes = await this.sendBg({ type: 'cfse:headers-save', name: file.name, content });
      if (saveRes?.ok) {
        this.selectedHeaderName = saveRes.name;
        this.headerDraftContent = content;
        this.showToast(`Saved ${saveRes.name} to headers folder!`);
        void this.renderHeadersTab();
      } else {
        this.showToast(saveRes?.error || 'Failed to save header', 3200);
      }
    });

    this.el.tplBody.querySelector('#cfse-hdr-new')?.addEventListener('click', () => {
      this.selectedHeaderName = 'custom.h';
      this.headerDraftContent = '#pragma once\n';
      nameInput.value = 'custom.h';
      codeInput.value = '#pragma once\n';
      nameInput.focus();
      nameInput.select();
    });

    this.el.tplBody.querySelectorAll('[data-hdr-name]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedHeaderName = btn.getAttribute('data-hdr-name');
        void this.renderHeadersTab();
      });
    });

    this.el.tplBody.querySelector('#cfse-hdr-save')?.addEventListener('click', async () => {
      const name = (nameInput.value || '').trim();
      const content = codeInput.value;
      const saveRes = await this.sendBg({ type: 'cfse:headers-save', name, content });
      if (saveRes?.ok) {
        this.selectedHeaderName = saveRes.name;
        this.headerDraftContent = content;
        this.showToast(`Saved ${saveRes.name}`);
        void this.renderHeadersTab();
      } else {
        this.showToast(saveRes?.error || 'Failed to save header', 3200);
      }
    });

    this.el.tplBody.querySelector('#cfse-hdr-delete')?.addEventListener('click', async () => {
      const name = this.selectedHeaderName;
      if (!name) return;
      const delRes = await this.sendBg({ type: 'cfse:headers-delete', name });
      if (delRes?.ok) {
        this.selectedHeaderName = '';
        this.headerDraftContent = '';
        this.showToast(`Deleted ${name}`);
        void this.renderHeadersTab();
      }
    });
  }

  renderTemplatesModal(newDraft = null) {
    const filterLang = this.tplFilterLang;
    const visible = filterLang === 'all'
      ? this.templates
      : this.templates.filter((t) => t.language === filterLang);

    const selected = newDraft
      ? { id: null, name: newDraft.draftName, language: newDraft.draftLanguage, code: newDraft.draftCode, isDefault: false }
      : (visible.find((t) => t.id === this.selectedTemplateId) ||
         this.templates.find((t) => t.id === this.selectedTemplateId) ||
         visible[0] ||
         null);

    if (selected && selected.id) this.selectedTemplateId = selected.id;

    const listHtml = visible.length === 0
      ? `<div class="cfse-empty" style="padding:10px;">No templates</div>`
      : visible.map((t) => `
          <button class="cfse-tpl-item ${selected?.id === t.id ? 'active' : ''}" data-tpl-id="${escapeHtml(t.id)}">
            <div style="min-width:0;">
              <div class="cfse-tpl-name">${escapeHtml(t.name)}</div>
              <div class="cfse-tpl-meta">${escapeHtml(LANGUAGES[t.language]?.label || t.language)}${t.isDefault ? ' · default' : ''}</div>
            </div>
            ${t.isDefault ? `<span class="cfse-tpl-star" title="Default template for ${escapeHtml(t.language)}">${ICONS.star}</span>` : ''}
          </button>
        `).join('');

    const langOptions = LANGUAGE_ORDER.map(
      (id) => `<option value="${id}" ${(selected?.language || this.settings.language) === id ? 'selected' : ''}>${LANGUAGES[id].label}</option>`
    ).join('');

    this.el.tplBody.innerHTML = `
      <div class="cfse-tpl-layout">
        <div class="cfse-tpl-sidebar">
          <button class="cfse-btn cfse-btn-sm" id="cfse-tpl-new-from-editor" style="width:100%;">
            ${ICONS.plus}<span>Save Current Code</span>
          </button>
          <select class="cfse-select" id="cfse-tpl-filter" style="width:100%;height:26px;font-size:11.5px;">
            <option value="all" ${filterLang === 'all' ? 'selected' : ''}>All languages</option>
            ${LANGUAGE_ORDER.map((id) => `<option value="${id}" ${filterLang === id ? 'selected' : ''}>${LANGUAGES[id].label}</option>`).join('')}
          </select>
          <div class="cfse-tpl-list">${listHtml}</div>
          <div class="cfse-row" style="margin-top:auto;padding-top:6px;border-top:1px solid var(--border);">
            <button class="cfse-btn cfse-btn-ghost cfse-btn-sm" id="cfse-tpl-export" title="Export templates JSON">${ICONS.download}<span>Export</span></button>
            <button class="cfse-btn cfse-btn-ghost cfse-btn-sm" id="cfse-tpl-import" title="Import templates JSON">${ICONS.upload}<span>Import</span></button>
            <input type="file" id="cfse-tpl-import-file" accept=".json,application/json" style="display:none;" />
          </div>
        </div>

        <div class="cfse-tpl-editor">
          ${selected ? `
            <div class="cfse-row" style="flex-wrap:nowrap;">
              <input class="cfse-input" id="cfse-tpl-name" value="${escapeHtml(selected.name)}" placeholder="Template name" />
              <select class="cfse-select" id="cfse-tpl-lang" style="height:30px;flex-shrink:0;">${langOptions}</select>
            </div>
            <textarea class="cfse-textarea cfse-tpl-code" id="cfse-tpl-code" spellcheck="false" placeholder="Write your template or snippet…">${escapeHtml(selected.code)}</textarea>
            <div class="cfse-hint">
              Placeholders: <code>{{CURSOR}}</code> <code>{{PROBLEM_NAME}}</code> <code>{{CONTEST_ID}}</code> <code>{{INDEX}}</code> <code>{{URL}}</code> <code>{{DATE}}</code> <code>{{TIME_LIMIT}}</code> <code>{{MEMORY_LIMIT}}</code>
            </div>
            <div class="cfse-row" style="justify-content:space-between;">
              <div class="cfse-row">
                <button class="cfse-btn cfse-btn-sm" id="cfse-tpl-apply">Apply</button>
                <button class="cfse-btn cfse-btn-sm" id="cfse-tpl-insert">Insert at Cursor</button>
                <button class="cfse-btn cfse-btn-sm" id="cfse-tpl-from-editor" title="Overwrite this template with editor contents">Load from Editor</button>
              </div>
              <div class="cfse-row">
                ${selected.id ? `<button class="cfse-btn cfse-btn-sm" id="cfse-tpl-default" title="Auto-load on new problems">${selected.isDefault ? ICONS.star : ICONS.starOutline}<span>${selected.isDefault ? 'Default' : 'Set Default'}</span></button>` : ''}
                <button class="cfse-btn cfse-btn-submit cfse-btn-sm" id="cfse-tpl-save">${ICONS.save}<span>${selected.id ? 'Save' : 'Create'}</span></button>
                ${selected.id ? `<button class="cfse-btn cfse-btn-ghost cfse-btn-sm cfse-btn-icon cfse-btn-danger" id="cfse-tpl-delete" title="Delete template">${ICONS.trash}</button>` : ''}
              </div>
            </div>
          ` : `<div class="cfse-empty">Click <strong>Save Current Code</strong> to create your first template.</div>`}
        </div>
      </div>
    `;

    this.el.tplBody.querySelector('#cfse-tpl-filter')?.addEventListener('change', (e) => {
      this.tplFilterLang = e.target.value;
      this.renderTemplatesModal();
    });

    this.el.tplBody.querySelector('#cfse-tpl-new-from-editor')?.addEventListener('click', () => {
      const lang = this.settings.language;
      this.renderTemplatesModal({
        draftName: `${LANGUAGES[lang]?.label || lang} Template ${this.templates.filter((t) => t.language === lang).length + 1}`,
        draftLanguage: lang,
        draftCode: this.editor.getValue(),
      });
    });

    this.el.tplBody.querySelectorAll('[data-tpl-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedTemplateId = btn.getAttribute('data-tpl-id');
        this.renderTemplatesModal();
      });
    });

    this.el.tplBody.querySelector('#cfse-tpl-export')?.addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(this.templates, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'cf-side-editor-templates.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.showToast('Templates exported');
    });

    const importFile = this.el.tplBody.querySelector('#cfse-tpl-import-file');
    this.el.tplBody.querySelector('#cfse-tpl-import')?.addEventListener('click', () => importFile?.click());
    importFile?.addEventListener('change', async () => {
      const file = importFile.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const list = Array.isArray(parsed) ? parsed : parsed?.templates;
        if (!Array.isArray(list)) throw new Error('Invalid JSON format');
        const cleaned = list
          .filter((t) => t && typeof t.name === 'string' && typeof t.code === 'string')
          .map((t) => ({
            id: t.id || `tpl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: t.name,
            language: LANGUAGES[t.language] ? t.language : 'cpp',
            code: t.code,
            isDefault: Boolean(t.isDefault),
            updatedAt: Date.now(),
          }));
        if (cleaned.length === 0) throw new Error('No valid templates found');
        await this.persistTemplates(cleaned);
        this.selectedTemplateId = cleaned[0].id;
        this.renderTemplatesModal();
        this.showToast(`Imported ${cleaned.length} template(s)`);
      } catch (err) {
        this.showToast(`Import failed: ${err.message}`, 3200);
      }
    });

    if (!selected) return;

    const nameInput = this.el.tplBody.querySelector('#cfse-tpl-name');
    const langInput = this.el.tplBody.querySelector('#cfse-tpl-lang');
    const codeInput = this.el.tplBody.querySelector('#cfse-tpl-code');

    this.el.tplBody.querySelector('#cfse-tpl-from-editor')?.addEventListener('click', () => {
      codeInput.value = this.editor.getValue();
      this.showToast('Loaded editor code into template preview');
    });

    this.el.tplBody.querySelector('#cfse-tpl-apply')?.addEventListener('click', async () => {
      const targetLang = langInput.value;
      const expanded = expandTemplatePlaceholders(codeInput.value, this.problem);
      if (targetLang !== this.settings.language) {
        this.settings = await saveSettings({ language: targetLang });
        this.el.langSelect.value = targetLang;
        this.editor.setLanguage(targetLang);
      }
      this.editor.setValue(expanded.code, { cursorOffset: expanded.cursorOffset, recordHistory: true });
      await saveDraft(this.problem.key, targetLang, expanded.code);
      this.el.tplModal.classList.remove('open');
      this.editor.focus();
      this.showToast(`Applied "${nameInput.value || 'template'}"`);
    });

    this.el.tplBody.querySelector('#cfse-tpl-insert')?.addEventListener('click', () => {
      const expanded = expandTemplatePlaceholders(codeInput.value, this.problem);
      this.editor.insertAtCursor(expanded.code);
      this.el.tplModal.classList.remove('open');
    });

    this.el.tplBody.querySelector('#cfse-tpl-save')?.addEventListener('click', async () => {
      const name = (nameInput.value || '').trim() || 'Untitled Template';
      const language = langInput.value;
      const code = codeInput.value;
      const now = Date.now();
      let next;
      if (selected.id) {
        next = this.templates.map((t) =>
          t.id === selected.id ? { ...t, name, language, code, updatedAt: now } : t
        );
      } else {
        const id = `tpl-${now}`;
        const hasDefault = this.templates.some((t) => t.language === language && t.isDefault);
        next = [...this.templates, { id, name, language, code, isDefault: !hasDefault, updatedAt: now }];
        this.selectedTemplateId = id;
      }
      await this.persistTemplates(next);
      this.renderTemplatesModal();
      this.showToast(selected.id ? 'Template updated' : 'Template created');
    });

    this.el.tplBody.querySelector('#cfse-tpl-default')?.addEventListener('click', async () => {
      const lang = langInput.value;
      const next = this.templates.map((t) => {
        if (t.id === selected.id) return { ...t, language: lang, isDefault: true, updatedAt: Date.now() };
        if (t.language === lang && t.isDefault) return { ...t, isDefault: false, updatedAt: Date.now() };
        return t;
      });
      await this.persistTemplates(next);
      this.renderTemplatesModal();
      this.showToast(`Default template set for ${LANGUAGES[lang]?.label || lang}`);
    });

    this.el.tplBody.querySelector('#cfse-tpl-delete')?.addEventListener('click', async () => {
      const next = this.templates.filter((t) => t.id !== selected.id);
      await this.persistTemplates(next);
      this.selectedTemplateId = next[0]?.id || null;
      this.renderTemplatesModal();
      this.showToast('Template deleted');
    });
  }

  // -------------------- Settings Modal --------------------

  async openSettingsModal() {
    this.el.settingsModal.classList.add('open');
    this.renderSettingsModal();
  }

  renderSettingsModal() {
    const s = this.settings;
    const tc = this.toolchains;

    const cppOpts = tc?.cpp?.options?.length
      ? tc.cpp.options.map(
          (o) => `<option value="${escapeHtml(o.path)}" ${(s.cppCompiler || tc.cpp.default) === o.path ? 'selected' : ''}>${escapeHtml(o.label)}</option>`
        ).join('')
      : `<option value="">Not detected (install Xcode/GCC)</option>`;

    const cOpts = tc?.c?.options?.length
      ? tc.c.options.map(
          (o) => `<option value="${escapeHtml(o.path)}" ${(s.cCompiler || tc.c.default) === o.path ? 'selected' : ''}>${escapeHtml(o.label)}</option>`
        ).join('')
      : `<option value="">Not detected</option>`;

    const currentLang = s.language;
    const savedCfId = s.programTypeByLang?.[currentLang] || '';
    const autoCfId = pickBestCfProgramType(this.cfCompilers, currentLang, savedCfId);
    const cfCompilerOpts = this.cfCompilers.length > 0
      ? `<option value="">Auto (${escapeHtml(this.cfCompilers.find((c) => c.value === autoCfId)?.label || 'best match')})</option>` +
        this.cfCompilers.map(
          (c) => `<option value="${escapeHtml(c.value)}" ${String(savedCfId) === String(c.value) ? 'selected' : ''}>${escapeHtml(c.label)}</option>`
        ).join('')
      : `<option value="">Auto-detect on submit</option>`;

    const effTL = Number(this.problem.timeLimitMsOverride) || this.problem.timeLimitMs || 2000;
    const effML = Number(this.problem.memoryLimitMbOverride) || this.problem.memoryLimitMb || 256;

    this.el.settingsBody.innerHTML = `
      <div class="cfse-settings-grid">
        <div class="cfse-settings-section">
          <h4 class="cfse-settings-title">Editor and layout</h4>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Auto-open on Codeforces problems<span class="cfse-setting-sub">Opens split editor by default on problem pages</span></div>
            <div class="cfse-setting-ctrl"><input type="checkbox" class="cfse-toggle" id="st-autoOpen" ${s.autoOpen ? 'checked' : ''} /></div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Hide Codeforces right sidebar<span class="cfse-setting-sub">Gives more room for the problem statement on the left</span></div>
            <div class="cfse-setting-ctrl"><input type="checkbox" class="cfse-toggle" id="st-hideSidebar" ${s.hideSidebar ? 'checked' : ''} /></div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Match Codeforces page to editor<span class="cfse-setting-sub">Restyles the problem page while the editor is open</span></div>
            <div class="cfse-setting-ctrl"><input type="checkbox" class="cfse-toggle" id="st-restylePage" ${s.restylePage !== false ? 'checked' : ''} /></div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Test results layout<span class="cfse-setting-sub">Sideways matches CPH Judge (Question | Results | Code)</span></div>
            <div class="cfse-setting-ctrl">
              <select class="cfse-select" id="st-testsPosition">
                <option value="side" ${this.isSideLayout() ? 'selected' : ''}>Side (CPH style)</option>
                <option value="bottom" ${!this.isSideLayout() ? 'selected' : ''}>Bottom</option>
              </select>
            </div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Tab size</div>
            <div class="cfse-setting-ctrl">
              <select class="cfse-select" id="st-tabSize">
                <option value="2" ${Number(s.tabSize) === 2 ? 'selected' : ''}>2 spaces</option>
                <option value="4" ${Number(s.tabSize) !== 2 ? 'selected' : ''}>4 spaces</option>
              </select>
            </div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Word wrap</div>
            <div class="cfse-setting-ctrl"><input type="checkbox" class="cfse-toggle" id="st-wordWrap" ${s.wordWrap ? 'checked' : ''} /></div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Live error &amp; unused checker<span class="cfse-setting-sub">Red squiggles for errors, dotted lines for unused vars</span></div>
            <div class="cfse-setting-ctrl"><input type="checkbox" class="cfse-toggle" id="st-liveDiag" ${s.liveDiagnostics !== false ? 'checked' : ''} /></div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Auto-suggestions<span class="cfse-setting-sub">Clean snippets, macros, local words &amp; STL (<code>⌃Space</code>)</span></div>
            <div class="cfse-setting-ctrl"><input type="checkbox" class="cfse-toggle" id="st-autoSuggest" ${s.autoSuggest !== false ? 'checked' : ''} /></div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">clangd C++ IntelliSense<span class="cfse-setting-sub">Optional (off by default for simpler suggestions)</span></div>
            <div class="cfse-setting-ctrl"><input type="checkbox" class="cfse-toggle" id="st-clangd" ${s.clangdEnabled === true ? 'checked' : ''} /></div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">VS Code snippets &amp; custom headers<span class="cfse-setting-sub">Import <code>.json</code> snippets or upload <code>debug.h</code></span></div>
            <div class="cfse-setting-ctrl">
              <button class="cfse-btn cfse-btn-sm" id="st-open-snippets">Snippets</button>
              <button class="cfse-btn cfse-btn-sm" id="st-open-headers">Headers</button>
            </div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Font family<span class="cfse-setting-sub">Uses Fira Code / JetBrains Mono if installed on Mac</span></div>
            <div class="cfse-setting-ctrl">
              <select class="cfse-select" id="st-fontFamily" style="width:100%;">
                <option value="auto" ${(s.fontFamily || 'auto') === 'auto' ? 'selected' : ''}>Fira Code / JetBrains Mono</option>
                <option value="fira" ${s.fontFamily === 'fira' ? 'selected' : ''}>Fira Code</option>
                <option value="jetbrains" ${s.fontFamily === 'jetbrains' ? 'selected' : ''}>JetBrains Mono</option>
                <option value="sfmono" ${s.fontFamily === 'sfmono' ? 'selected' : ''}>SF Mono</option>
                <option value="menlo" ${s.fontFamily === 'menlo' ? 'selected' : ''}>Menlo</option>
              </select>
            </div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Programming ligatures<span class="cfse-setting-sub">Renders <code>&lt;=</code>, <code>&gt;=</code>, <code>!=</code>, <code>-&gt;</code>, <code>==</code> with Fira/JetBrains Mono</span></div>
            <div class="cfse-setting-ctrl"><input type="checkbox" class="cfse-toggle" id="st-fontLigatures" ${s.fontLigatures !== false ? 'checked' : ''} /></div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Font size (px)</div>
            <div class="cfse-setting-ctrl"><input type="number" step="0.5" min="10.5" max="20" class="cfse-input" id="st-fontSize" style="width:90px;" value="${escapeHtml(s.fontSize)}" /></div>
          </div>
        </div>

        <div class="cfse-settings-section">
          <div class="cfse-row" style="justify-content:space-between;">
            <h4 class="cfse-settings-title">Local runner</h4>
            <span class="cfse-pill ${this.hostReady ? 'ac' : 'ce'}">${this.hostReady ? 'Connected' : 'Not connected'}</span>
          </div>
          ${!this.hostReady ? `<div class="cfse-hint">Run once in Terminal: <code>${escapeHtml(INSTALL_CMD)}</code></div>` : ''}
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">C++ compiler</div>
            <div class="cfse-setting-ctrl"><select class="cfse-select" id="st-cppCompiler" style="width:100%;">${cppOpts}</select></div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">C++ standard</div>
            <div class="cfse-setting-ctrl">
              <select class="cfse-select" id="st-cppStd">
                <option value="c++23" ${s.cppStd === 'c++23' ? 'selected' : ''}>C++23</option>
                <option value="c++20" ${s.cppStd === 'c++20' ? 'selected' : ''}>C++20</option>
                <option value="c++17" ${s.cppStd === 'c++17' ? 'selected' : ''}>C++17</option>
              </select>
            </div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">C compiler</div>
            <div class="cfse-setting-ctrl"><select class="cfse-select" id="st-cCompiler" style="width:100%;">${cOpts}</select></div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Define <code>-DLOCAL</code><span class="cfse-setting-sub">Enables local debug macros without affecting CF judge</span></div>
            <div class="cfse-setting-ctrl"><input type="checkbox" class="cfse-toggle" id="st-defineLocal" ${s.defineLocal !== false ? 'checked' : ''} /></div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Custom compile flags<span class="cfse-setting-sub">Leave empty for default (-std -O2 -Wall -Wextra -DLOCAL)</span></div>
            <div class="cfse-setting-ctrl"><input class="cfse-input" id="st-compileFlags" value="${escapeHtml(s.compileFlags || '')}" placeholder="optional override" /></div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Output compare mode</div>
            <div class="cfse-setting-ctrl">
              <select class="cfse-select" id="st-compareMode">
                <option value="tokens" ${s.compareMode === 'tokens' ? 'selected' : ''}>Token match (CF default)</option>
                <option value="lines" ${s.compareMode === 'lines' ? 'selected' : ''}>Line match (trimmed)</option>
                <option value="float" ${s.compareMode === 'float' ? 'selected' : ''}>Float tolerance (1e-6)</option>
                <option value="exact" ${s.compareMode === 'exact' ? 'selected' : ''}>Exact match</option>
              </select>
            </div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">This problem limits<span class="cfse-setting-sub">Local runner TL (ms) / ML (MB)</span></div>
            <div class="cfse-setting-ctrl">
              <input type="number" class="cfse-input" id="st-tl" style="width:92px;" value="${effTL}" min="100" max="30000" />
              <input type="number" class="cfse-input" id="st-ml" style="width:82px;" value="${effML}" min="16" max="2048" />
            </div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Sync templates to disk<span class="cfse-setting-sub"><code>~/.cf-side-editor/templates.json</code></span></div>
            <div class="cfse-setting-ctrl"><input type="checkbox" class="cfse-toggle" id="st-syncTpl" ${s.syncTemplatesToDisk !== false ? 'checked' : ''} /></div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Save solution copy on Run/⌘S<span class="cfse-setting-sub">Writes file into directory below</span></div>
            <div class="cfse-setting-ctrl"><input type="checkbox" class="cfse-toggle" id="st-autoSaveDisk" ${s.autoSaveToDisk ? 'checked' : ''} /></div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Solutions directory</div>
            <div class="cfse-setting-ctrl"><input class="cfse-input" id="st-solDir" value="${escapeHtml(s.solutionsDir || '~/.cf-side-editor/solutions')}" /></div>
          </div>
          ${tc ? `<div class="cfse-hint">Detected: Python ${escapeHtml(tc.python?.options?.[0]?.version || 'missing')} · Java ${tc.java?.available ? escapeHtml(tc.java.version) : 'not installed'}</div>` : ''}
        </div>

        <div class="cfse-settings-section">
          <h4 class="cfse-settings-title">Submitting</h4>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Submit behavior</div>
            <div class="cfse-setting-ctrl">
              <select class="cfse-select" id="st-submitMode" style="width:100%;">
                <option value="background" ${(s.submitMode || 'background') === 'background' ? 'selected' : ''}>Auto-submit silently + live verdict</option>
                <option value="background_open" ${s.submitMode === 'background_open' ? 'selected' : ''}>Auto-submit &amp; open submission tab</option>
                <option value="open" ${s.submitMode === 'open' ? 'selected' : ''}>Open submit tab pre-filled only</option>
              </select>
            </div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">Auto-open tab on WA / error<span class="cfse-setting-sub">Opens submission page in a new tab if not Accepted</span></div>
            <div class="cfse-setting-ctrl"><input type="checkbox" class="cfse-toggle" id="st-openOnFail" ${s.openSubmissionOnFail ? 'checked' : ''} /></div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">My submissions</div>
            <div class="cfse-setting-ctrl">
              <a class="cfse-btn cfse-btn-sm" href="${escapeHtml(this.problem.mySubmissionsUrl)}" target="_blank" rel="noopener noreferrer">${ICONS.external}<span>Open My Submissions</span></a>
            </div>
          </div>
          <div class="cfse-setting-row">
            <div class="cfse-setting-label">CF compiler for ${escapeHtml(LANGUAGES[currentLang]?.label || currentLang)}</div>
            <div class="cfse-setting-ctrl">
              <select class="cfse-select" id="st-cfCompiler" style="flex:1;min-width:0;">${cfCompilerOpts}</select>
              <button class="cfse-btn cfse-btn-sm cfse-btn-icon" id="st-refresh-cf" title="Refresh compiler list from Codeforces">${ICONS.reset}</button>
            </div>
          </div>
          <div class="cfse-hint">
            Shortcuts: <code>⌘'</code> Run · <code>⌘↵</code> Submit · <code>⌘⇧L</code> Replace all · <code>⌥⇧↑/↓</code> Duplicate · <code>⌥↑/↓</code> Move · <code>⌘⇧K</code> Delete line · <code>⌘⇧↵</code>/<code>⌘⌥↵</code> Line above/below · <code>⌘L</code> Select line · <code>⌘D</code> Select word/next · <code>⌘[/]</code> Outdent/Indent · <code>⌘⇧\</code> Match bracket · <code>⌥⇧A</code> Block comment · <code>⌃G</code> Go to line · <code>⌘/</code> Comment · <code>⌘F</code> Find · <code>⌘S</code> Save · <code>⌘⇧E</code> Toggle panel
          </div>
        </div>
      </div>
    `;

    const bind = (id, handler) => {
      const el = this.el.settingsBody.querySelector(id);
      el?.addEventListener('change', () => handler(el));
    };

    bind('#st-autoOpen', async (el) => { this.settings = await saveSettings({ autoOpen: el.checked }); });
    bind('#st-hideSidebar', async (el) => {
      this.settings = await saveSettings({ hideSidebar: el.checked });
      this.applyOpenState();
    });
    bind('#st-restylePage', async (el) => {
      this.settings = await saveSettings({ restylePage: el.checked });
      this.applyOpenState();
    });
    bind('#st-testsPosition', async (el) => {
      const nextPos = el.value === 'bottom' ? 'bottom' : 'side';
      const patch = { testsPosition: nextPos };
      if (nextPos === 'side' && (Number(this.settings.panelWidthPct) || 48) < 56) {
        patch.panelWidthPct = 62;
      }
      this.bottomMinimized = false;
      this.el.bottom.classList.remove('minimized');
      this.settings = await saveSettings(patch);
      this.applyDimensions();
      this.applyLayoutMode();
    });
    bind('#st-tabSize', async (el) => {
      const sz = Number(el.value);
      this.settings = await saveSettings({ tabSize: sz });
      this.editor.setTabSize(sz);
    });
    bind('#st-wordWrap', async (el) => {
      this.settings = await saveSettings({ wordWrap: el.checked });
      this.editor.setWordWrap(el.checked);
    });
    bind('#st-autoSuggest', async (el) => {
      this.settings = await saveSettings({ autoSuggest: el.checked });
      this.editor.setAutoSuggest(el.checked);
    });
    bind('#st-liveDiag', async (el) => {
      this.settings = await saveSettings({ liveDiagnostics: el.checked });
      if (el.checked) this.scheduleLint(80);
      else this.editor.clearDiagnostics();
    });
    bind('#st-clangd', async (el) => {
      this.settings = await saveSettings({ clangdEnabled: el.checked });
    });
    this.el.settingsBody.querySelector('#st-open-snippets')?.addEventListener('click', () => {
      this.el.settingsModal.classList.remove('open');
      this.openHubModal('snippets');
    });
    this.el.settingsBody.querySelector('#st-open-headers')?.addEventListener('click', () => {
      this.el.settingsModal.classList.remove('open');
      this.openHubModal('headers');
    });
    bind('#st-fontFamily', async (el) => {
      this.settings = await saveSettings({ fontFamily: el.value });
      this.applyDimensions();
      this.editor?.scheduleRender();
    });
    bind('#st-fontLigatures', async (el) => {
      this.settings = await saveSettings({ fontLigatures: el.checked });
      this.applyDimensions();
      this.editor?.scheduleRender();
    });
    bind('#st-fontSize', async (el) => {
      this.settings = await saveSettings({ fontSize: Number(el.value) || 13.5 });
      this.applyDimensions();
      this.editor?.scheduleRender();
    });
    bind('#st-cppCompiler', async (el) => { this.settings = await saveSettings({ cppCompiler: el.value }); });
    bind('#st-cppStd', async (el) => { this.settings = await saveSettings({ cppStd: el.value }); });
    bind('#st-cCompiler', async (el) => { this.settings = await saveSettings({ cCompiler: el.value }); });
    bind('#st-defineLocal', async (el) => { this.settings = await saveSettings({ defineLocal: el.checked }); });
    bind('#st-compileFlags', async (el) => { this.settings = await saveSettings({ compileFlags: el.value }); });
    bind('#st-compareMode', async (el) => { this.settings = await saveSettings({ compareMode: el.value }); });
    bind('#st-tl', (el) => { this.problem.timeLimitMsOverride = Math.max(100, Number(el.value) || this.problem.timeLimitMs); });
    bind('#st-ml', (el) => { this.problem.memoryLimitMbOverride = Math.max(16, Number(el.value) || this.problem.memoryLimitMb); });
    bind('#st-syncTpl', async (el) => { this.settings = await saveSettings({ syncTemplatesToDisk: el.checked }); });
    bind('#st-autoSaveDisk', async (el) => { this.settings = await saveSettings({ autoSaveToDisk: el.checked }); });
    bind('#st-solDir', async (el) => { this.settings = await saveSettings({ solutionsDir: el.value }); });
    bind('#st-submitMode', async (el) => { this.settings = await saveSettings({ submitMode: el.value }); });
    bind('#st-openOnFail', async (el) => { this.settings = await saveSettings({ openSubmissionOnFail: el.checked }); });
    bind('#st-cfCompiler', async (el) => {
      const map = { ...(this.settings.programTypeByLang || {}), [currentLang]: el.value };
      this.settings = await saveSettings({ programTypeByLang: map });
    });

    this.el.settingsBody.querySelector('#st-refresh-cf')?.addEventListener('click', async () => {
      this.showToast('Fetching compilers from Codeforces…');
      const opts = await fetchCfCompilers(this.problem.submitUrl);
      if (opts.length > 0) {
        this.cfCompilers = opts;
        await saveCachedCfCompilers(opts);
        this.renderSettingsModal();
        this.showToast(`Loaded ${opts.length} Codeforces compilers`);
      } else {
        this.showToast('Could not fetch compiler list (are you logged in?)');
      }
    });
  }

  showToast(msg, durationMs = 2100) {
    this.el.toast.textContent = msg;
    this.el.toast.classList.add('show');
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.el.toast.classList.remove('show');
    }, durationMs);
  }
}
