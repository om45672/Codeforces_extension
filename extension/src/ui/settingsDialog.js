import { HEADERS_DIR, installCmd, LANGUAGES, pickBestCfProgramType } from '../state/defaults.js';
import { COMPUTER, HAS_RUNNER, NO_RUNNER, ON_MAC, SYSTEM, TERMINAL, keyLabel } from '../state/platform.js';
import { saveCachedCompilers, saveProblemMeta } from '../state/storage.js';
import { capital, copyFrom, html, icon, iconButton } from './dom.js';

const SECTIONS = [
  ['appearance', 'Appearance', 'palette'],
  ['editor', 'Editor', 'code'],
  ['runner', 'Running tests', 'terminal'],
  ['submit', 'Submitting', 'send'],
  ['keys', 'Shortcuts', 'keyboard'],
];

export const toggle = (key, label, hint) => ({ key, label, hint, type: 'switch' });
/** An option is [value, text], and those that only one system has say which. */
export const choice = (key, label, options, hint) => ({ key, label, hint, type: 'select', options });

/** What these do shows on the judge's own page only. */
const JUDGE_PAGE_FIELDS = ['autoOpen', 'hideSidebar'];
const PAGE_FIELDS = [
  toggle('autoOpen', 'Open on every problem', 'The editor appears as soon as a problem page loads.'),
  toggle('hideSidebar', 'Hide the Codeforces sidebar', 'Leaves more room for the problem.'),
  toggle('variableHints', 'Explain variables on hover', 'Point at a variable in the problem to see its limits and everywhere it is used.'),
  choice('testsPosition', 'Tests', [['side', 'Beside the editor'], ['bottom', 'Below the editor']], 'A narrow editor always shows them below the code.'),
];
const EDITOR_FIELDS = [
  choice('fontFamily', 'Font', [
    ['auto', 'Best installed'], ['fira', 'Fira Code'], ['jetbrains', 'JetBrains Mono'],
    ['sfmono', 'SF Mono', 'mac'], ['menlo', 'Menlo', 'mac'], ['cascadia', 'Cascadia Code', 'windows'], ['consolas', 'Consolas', 'windows'], ['ubuntu', 'Ubuntu Mono', 'linux'], ['dejavu', 'DejaVu Sans Mono', 'linux'],
  ], `Fira Code and JetBrains Mono are used when they are installed on this ${COMPUTER}.`),
  { key: 'fontSize', label: 'Font size', type: 'number', min: 10.5, max: 20, step: 0.5, hint: `${keyLabel('⌘=')} and ${keyLabel('⌘-')} change it while you type.` },
  toggle('fontLigatures', 'Ligatures', 'Draws <=, !=, -> and == as single symbols, if the font has them.'),
  choice('tabSize', 'Indentation', [['2', '2 spaces'], ['4', '4 spaces']]),
  toggle('wordWrap', 'Wrap long lines'),
  toggle('minimap', 'Minimap', 'A small overview of the code at the right edge.'),
  toggle('autoSuggest', 'Suggestions while typing', `Snippets, macros, names from your code and the standard library. ${keyLabel('⌃Space')} opens them any time.`),
  toggle('clangdEnabled', 'Smarter C++ suggestions', 'Adds results from clangd. Slower, but it knows the types of your variables.'),
  toggle('liveDiagnostics', 'Check the code while typing', 'Underlines errors, warnings and unused variables.'),
];
const RUNNER_FIELDS = [
  choice('cppStd', 'C++ standard', [['c++23', 'C++23'], ['c++20', 'C++20'], ['c++17', 'C++17']]),
  toggle('defineLocal', 'Define LOCAL', 'Lets #ifdef LOCAL code run here but not on the judge.'),
  { key: 'compileFlags', label: 'Compiler flags', type: 'text', placeholder: '-O3 -Wshadow', hint: 'Added to the usual -O2 -Wall -Wextra. Where two disagree, yours wins.' },
  choice('compareMode', 'Compare output', [['tokens', 'By token, like Codeforces'], ['lines', 'By line, ignoring edges'], ['float', 'Numbers within 1e-6'], ['exact', 'Exactly']]),
];
const DISK_FIELDS = [
  toggle('syncTemplatesToDisk', 'Keep a copy of the templates', '~/.cf-side-editor/templates.json'),
  toggle('autoSaveToDisk', `Save the solution when running or pressing ${keyLabel('⌘S')}`),
  { key: 'solutionsDir', label: 'Folder for solutions', type: 'text', placeholder: '~/.cf-side-editor/solutions' },
];
const SUBMIT_FIELDS = [
  choice('submitMode', 'When you submit', [['background', 'Send it, show the verdict here'], ['background_open', 'Send it, open the submission'], ['open', 'Only fill in the form']]),
  toggle('openSubmissionOnFail', 'Open the submission if it fails', 'In a new tab, when the verdict is anything but Accepted.'),
  toggle('confetti', 'Confetti for Accepted'),
  toggle('autoTimer', 'Start the stopwatch with each new problem', 'It stops by itself when the solution is accepted.'),
];
/** As on a Mac. `keyLabel` knows what they are elsewhere. */
const KEYS = [
  ['Run tests', "⌘'"], ['Submit', '⌘↵'], ['Do anything', '⌘K'], ['Show or hide the editor', '⌘⇧E'], ['Save', '⌘S'], ['Go to line', '⌃G'],
  ['Find, replace', '⌘F  ⌥⌘F'], ['Next, previous match', '⌘G  ⌘⇧G'], ['Select word, then the next one', '⌘D'], ['Edit every occurrence', '⌘⇧L'], ['Select line', '⌘L'], ['Toggle comment', '⌘/'],
  ['Block comment', '⌥⇧A'], ['Move line', '⌥↑  ⌥↓'], ['Copy line', '⌥⇧↑  ⌥⇧↓'], ['Delete line', '⌘⇧K'], ['New line below, above', '⌥⌘↵  ⇧⌘↵'], ['Indent, outdent', '⌘]  ⌘['],
  ['Matching bracket', '⇧⌘\\'], ['Suggestions', '⌃Space'], ['Next problem in the code', 'F8'], ['Text size', '⌘=  ⌘-'],
];

/** Two shortcuts share a box where they are signs. Written out they may need a line each. */
const combos = (keys) => (ON_MAC ? [keys] : keyLabel(keys).split('  '));

function field({ key, label, hint, type, options, ...attributes }, value) {
  const id = `cfse-set-${key}`;
  const control = {
    switch: () => html`<input type="checkbox" role="switch" class="input" data-size="sm" id="${id}" data-setting="${key}" ${value ? 'checked' : ''} />`,
    select: () => html`<select class="select" id="${id}" data-setting="${key}">${options.filter(([v, , system]) => !system || system === SYSTEM || v === value).map(([v, text]) => html`<option value="${v}" ${String(value ?? '') === v ? 'selected' : ''}>${text}</option>`)}</select>`,
    number: () => html`<input type="number" class="input" id="${id}" data-setting="${key}" value="${value}" min="${attributes.min}" max="${attributes.max}" step="${attributes.step}" />`,
    text: () => html`<input type="text" class="input" id="${id}" data-setting="${key}" value="${value || ''}" placeholder="${attributes.placeholder}" spellcheck="false" autocomplete="off" />`,
  }[type]();
  return row(label, hint, control, id);
}

export const row = (label, hint, control, id = '') => html`<div class="field" data-orientation="horizontal"><section>${id ? html`<label for="${id}">${label}</label>` : html`<label>${label}</label>`}${hint && html`<p>${hint}</p>`}</section>${control}</div>`;

/** All options in one place. Everything applies at once, so there is nothing to confirm. */
export class SettingsDialog {
  constructor(panel, dialog) {
    this.panel = panel;
    this.dialog = dialog;
    dialog.innerHTML = html`<div>
      <header><h2>Settings</h2></header>
      <div class="tabs cfse-settings-tabs">
        <nav role="tablist" aria-orientation="vertical" aria-label="Settings">${SECTIONS.map(([id, label, name], i) => html`<button type="button" role="tab" id="cfse-tab-${id}" aria-controls="cfse-section-${id}" aria-selected="${i === 0}">${icon(name)}${label}</button>`)}</nav>
        ${SECTIONS.map(([id], i) => html`<div role="tabpanel" id="cfse-section-${id}" aria-labelledby="cfse-tab-${id}" class="cfse-rows" tabindex="-1" ${i === 0 ? '' : 'hidden'}></div>`)}
      </div>
      <button type="button" class="btn cfse-close" data-variant="ghost" data-size="icon-sm" data-close aria-label="Close">${icon('close')}</button>
    </div>`;
    dialog.addEventListener('change', (e) => this.onChange(e));
    dialog.addEventListener('click', (e) => this.onClick(e));
    this.part('appearance').innerHTML = html`<div class="cfse-appearance-body" id="cfse-appearance-settings"></div><div class="cfse-rows" data-part="page"></div>`;
  }

  part(id) {
    return this.dialog.querySelector(`#cfse-section-${id}`);
  }

  open(section = null) {
    this.render();
    if (!this.dialog.open) this.dialog.showModal();
    if (section) this.dialog.querySelector('.tabs').select(this.dialog.querySelector(`#cfse-tab-${section}`));
    this.dialog.querySelector('[role="tab"][aria-selected="true"]').focus({ preventScroll: true });
  }

  render() {
    const { settings, problem, toolchains, hostReady, builtin, compilers, site, hosted } = this.panel;
    const fields = (list) => list.map((f) => field(f, settings[f.key]));
    const groups = this.panel.features.collect('settings');
    // Groups without a heading come first, or they would seem to belong to the heading before them.
    const added = (section) => groups.filter((g) => g.section === section).sort((a, b) => Boolean(a.title) - Boolean(b.title)).map((g) => html`${g.title && html`<h3>${g.title}</h3>`}${fields(g.fields || [])}${g.body}`);
    this.dialog.querySelector('[data-part="page"]').innerHTML = html`${fields(PAGE_FIELDS.filter((f) => !hosted || !JUDGE_PAGE_FIELDS.includes(f.key)))}${added('appearance')}`;
    this.part('editor').innerHTML = html`${fields(EDITOR_FIELDS)}
      ${row('Snippets and headers', `Your VS Code snippets, and files like debug.h from ${HEADERS_DIR}.`, html`<div class="cfse-pair"><button type="button" class="btn" data-variant="outline" data-library="snippets">Snippets</button><button type="button" class="btn" data-variant="outline" data-library="headers">Headers</button></div>`)}${added('editor')}`;

    this.part('keys').innerHTML = html`<div class="cfse-keys">${[...KEYS, ...this.panel.features.collect('keys')].map(([label, key]) => html`<div><span>${label}</span><span>${combos(key).map((combo) => html`<kbd class="kbd">${combo}</kbd>`)}</span></div>`)}</div>${ON_MAC && html`<p class="cfse-note" style="margin-top:14px">⌃ also works in place of ⌘, except in ⌘K.</p>`}`;
    const compilerRow = (key, label, tools) => {
      const options = tools?.options?.map((o) => [o.path, o.label]) || [];
      return field(choice(key, label, options.length ? options : [['', 'None found']]), settings[key] || tools?.default || '');
    };
    this.part('runner').innerHTML = html`
      ${builtin && row('Built-in compiler', `Runs C++ and C inside your browser, with bits/stdc++.h, pb_ds and deep recursion. Nothing to install, and your code stays on this ${COMPUTER}.${hostReady ? ' While the local runner is connected, that one is used.' : ''}`, html`<span class="badge" data-variant="secondary">${hostReady ? 'Ready' : 'In use'}</span>`)}
      ${row(
        builtin ? 'Local runner (optional)' : 'Local runner',
        hostReady ? `Connected. ${toolchains?.python?.options?.[0]?.version || 'Python not found'}, Java ${toolchains?.java?.available ? 'found' : 'not installed'}.` : HAS_RUNNER ? html`${builtin ? 'For Python and Java, and to use the compilers of this computer. It is started once in' : 'Not running. Start it once in'} ${TERMINAL}:<br /><code>${installCmd()}</code>` : NO_RUNNER,
        html`<div class="cfse-pair">${!hostReady && HAS_RUNNER && html`<button type="button" class="btn" data-variant="outline" data-copy-install>${icon('copy')}Copy command</button>`}<button type="button" class="btn" data-variant="outline" data-ping>${icon('reset')}${hostReady ? 'Check again' : 'Retry'}</button></div>`
      )}
      ${hostReady && ['python', 'java'].map((language) => {
        const { command, page, packages } = toolchains?.install?.[language] || {}; // older runners do not say it
        if (!command && !page && !packages) return '';
        const name = language === 'java' ? 'Java' : 'Python';
        return row(`${name} is not installed`, command ? html`Paste this in ${TERMINAL}, then press Check again:<br /><code>${command}</code>` : page ? html`Get it from <a href="${page}" target="_blank" rel="noopener">${new URL(page).host}</a>, then press Check again.` : `Install ${packages} with the package manager of your system, then press Check again.`,
          command ? html`<button type="button" class="btn" data-variant="outline" data-copy-command="${command}">${icon('copy')}Copy command</button>` : '');
      })}
      ${row('Limits for this problem', 'Milliseconds and megabytes. Taken from the page unless you change them.', html`<div class="cfse-pair">
        <input type="number" class="input" data-limit="timeLimitMs" aria-label="Time limit in milliseconds" min="100" max="30000" step="100" value="${problem.timeLimitMsOverride || problem.timeLimitMs}" />
        <input type="number" class="input" data-limit="memoryLimitMb" aria-label="Memory limit in megabytes" min="16" max="2048" value="${problem.memoryLimitMbOverride || problem.memoryLimitMb}" /></div>`)}
      ${(hostReady || !builtin) && html`${compilerRow('cppCompiler', 'C++ compiler', toolchains?.cpp)}
      ${compilerRow('cCompiler', 'C compiler', toolchains?.c)}`}
      ${fields(RUNNER_FIELDS)}
      ${added('runner')}
      <h3>Files on this ${COMPUTER}</h3>
      ${fields(DISK_FIELDS)}`;

    const { language } = settings;
    const saved = settings[site.languageSetting]?.[language] || '';
    const best = compilers.find((c) => c.value === pickBestCfProgramType(compilers, language, '', site.languagePatterns))?.label;
    this.part('submit').innerHTML = html`${fields(SUBMIT_FIELDS)}
      ${row(`${capital(site.name)} compiler for ${LANGUAGES[language].label}`, best && `Automatic picks ${best}.`, html`<div class="cfse-pair">
        <select class="select" data-program-type aria-label="${site.name} compiler">
          <option value="">Automatic</option>
          ${compilers.map((c) => html`<option value="${c.value}" ${String(c.value) === String(saved) ? 'selected' : ''}>${c.label}</option>`)}
        </select>
        ${iconButton('reset', `Get the current list from ${site.name}`, 'data-refresh-compilers')}</div>`)}
      ${row('Your submissions to this contest', '', html`<a class="btn" data-variant="outline" href="${problem.mySubmissionsUrl}" target="_blank" rel="noopener noreferrer">Open${icon('external')}</a>`)}
      ${added('submit')}
      `;
  }

  onChange({ target }) {
    const { panel } = this;
    const { setting, limit } = target.dataset;
    if (setting) {
      const value = target.type === 'checkbox' ? target.checked
        : target.type === 'number' ? Math.min(Number(target.max), Math.max(Number(target.min), Number(target.value) || panel.settings[setting]))
          : setting === 'tabSize' ? Number(target.value) : target.value;
      if (target.type === 'number') target.value = value;
      panel.update({ [setting]: value });
    } else if (limit) {
      const value = Math.min(Number(target.max), Math.max(Number(target.min), Number(target.value) || panel.problem[limit]));
      target.value = value;
      panel.problem[`${limit}Override`] = value === panel.problem[limit] ? 0 : value;
      saveProblemMeta(panel.problem.key, { [limit]: panel.problem[`${limit}Override`] });
      panel.renderLimits();
    } else if ('programType' in target.dataset) {
      const key = panel.site.languageSetting;
      panel.update({ [key]: { ...panel.settings[key], [panel.settings.language]: target.value } });
    }
  }

  async onClick(e) {
    const button = e.target.closest('button');
    if (!button) return;
    const { panel } = this;
    if (button.dataset.library) {
      this.dialog.close();
      panel.library.open(button.dataset.library);
    } else if ('copyInstall' in button.dataset) {
      copyFrom(button, installCmd());
    } else if (button.dataset.copyCommand) {
      copyFrom(button, button.dataset.copyCommand);
    } else if ('ping' in button.dataset) {
      button.disabled = true;
      await panel.pingHost(true);
      this.render();
    } else if ('refreshCompilers' in button.dataset) {
      button.disabled = true;
      const list = await panel.site.fetchCompilers(panel.problem);
      if (list.length) {
        panel.compilers = list;
        saveCachedCompilers(panel.site.id, list);
      }
      panel.toast(list.length ? { title: `Found ${list.length} compilers`, category: 'success' } : { title: `No list from ${panel.site.name}`, description: 'Are you logged in there?', category: 'warning' });
      this.render();
    }
  }
}
