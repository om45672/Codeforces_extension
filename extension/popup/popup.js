import { BASECOAT_CSS } from '../src/vendor/basecoat.js';
import { installCmd, prepareInstallCommand } from '../src/state/defaults.js';
import { COMPUTER, HAS_RUNNER, NO_RUNNER, TERMINAL, keyLabel } from '../src/state/platform.js';
import { loadSettings, saveSettings } from '../src/state/storage.js';
import { lookButtons } from '../src/ui/appearance.js';
import { copyFrom, html, icon, raw } from '../src/ui/dom.js';
import { PANEL_CSS } from '../src/ui/panelStyles.js';
import { LOOKS, panelThemeCss, themeFor } from '../src/ui/theme.js';

const PROBLEM_SET = 'https://codeforces.com/problemset';
const root = document.getElementById('popup').attachShadow({ mode: 'open' });
const $ = (id) => root.getElementById(id);

const [settings] = await Promise.all([loadSettings(), prepareInstallCommand()]);
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const onJudgesProblem = /^https:\/\/(([\w-]+\.)?codeforces\.com\/.*\/problem\/|atcoder\.jp\/contests\/[^/]+\/tasks\/[^/?#]+\/?(?:[?#]|$))/.test(tab?.url || '');
const onProblem = onJudgesProblem || (self.cfseSites.isOcd(tab?.url) && /^\/(?:solve|rounds\/\d+\/solve)\//.test(new URL(tab.url).pathname));

const toggle = (key, label) => html`
  <div class="field" data-orientation="horizontal"><section><label for="${key}">${label}</label></section>
    <input type="checkbox" role="switch" class="input" data-size="sm" id="${key}" ${settings[key] !== false ? 'checked' : ''} /></div>`;

root.innerHTML = html`<style>${raw(BASECOAT_CSS)}</style><style id="theme"></style><style>${raw(PANEL_CSS)}</style><link rel="stylesheet" href="popup.css" />
  <div class="cfse-app" id="app"><main class="cfse-popup">
    <header><div class="cfse-bars" aria-hidden="true"><i></i><i></i><i></i></div><b>CF Side Editor</b><span class="badge" data-variant="secondary" id="runner" role="status"><i class="cfse-dot"></i><span>Checking…</span></span></header>
    <button type="button" class="btn" data-variant="primary" id="main">${onProblem ? html`Show or hide the editor<kbd class="kbd">${keyLabel('⌘⇧E')}</kbd>` : html`Pick a problem on Codeforces${icon('external')}`}</button>
    <div id="looks"></div>
    <div class="cfse-pane cfse-rows">${toggle('autoOpen', 'Open on every problem')}${toggle('hideSidebar', 'Hide the Codeforces sidebar')}</div>
    <div class="cfse-pane" id="tools" hidden></div>
  </main></div>`;

function paint() {
  const theme = themeFor(settings);
  $('theme').textContent = panelThemeCss(theme);
  $('app').classList.toggle('dark', theme.type === 'dark');
  document.documentElement.style.background = theme.vars.background;
  $('looks').innerHTML = lookButtons(settings);
}

/** Open problem pages hear about the change and follow. */
function change(patch) {
  Object.assign(settings, patch);
  saveSettings(patch);
  paint();
}

function showRunner(res) {
  const [dot, label] = $('runner').children;
  dot.className = `cfse-dot ${res?.ok || res?.builtin ? 'ok' : 'err'}`;
  label.textContent = res?.ok ? 'Runner connected' : res?.builtin ? 'Compiler ready' : 'Runner off';
  $('tools').hidden = false;
  if (!res?.ok && res?.builtin) {
    $('tools').innerHTML = html`<dl class="cfse-tools"><dt>C++</dt><dd>Clang 22, built in</dd><dt>C</dt><dd>Clang 22, built in</dd></dl>`;
    return;
  }
  if (!res?.ok && !HAS_RUNNER) {
    $('tools').innerHTML = html`<div class="cfse-install"><p>${NO_RUNNER}</p></div>`;
    return;
  }
  if (!res?.ok) {
    $('tools').innerHTML = html`<div class="cfse-install"><p>Optional: to run tests on this ${COMPUTER}, set up the local runner once in ${TERMINAL}:</p><code>${installCmd()}</code><button type="button" class="btn" data-variant="outline" data-size="sm" id="copy">${icon('copy')}Copy command</button></div>`;
    $('copy').addEventListener('click', () => copyFrom($('copy'), installCmd()));
    return;
  }
  const { cpp, c, python, java } = res.toolchains || {};
  const tools = [
    ['C++', cpp?.options?.[0]?.label],
    ['C', c?.options?.[0]?.label],
    ['Python', python?.options?.[0]?.version],
    ['Java', java?.available && (java.version || 'installed')],
    ['Node', res.nodeVersion],
  ];
  $('tools').innerHTML = html`<dl class="cfse-tools">${tools.map(([name, version]) => html`<dt>${name}</dt><dd title="${version || ''}">${version || 'not installed'}</dd>`)}</dl>`;
}

paint();
$('looks').addEventListener('click', (e) => {
  const look = LOOKS.find((l) => l.id === e.target.closest('[data-look]')?.dataset.look);
  if (look) change({ theme: look.theme, restylePage: look.restylePage });
});
for (const key of ['autoOpen', 'hideSidebar']) $(key).addEventListener('change', (e) => change({ [key]: e.target.checked }));
$('main').addEventListener('click', async () => {
  if (!onProblem) {
    await chrome.tabs.create({ url: PROBLEM_SET });
  } else if ($('main').dataset.reload) {
    await chrome.tabs.reload(tab.id);
  } else {
    try {
      await chrome.tabs.sendMessage(tab.id, { type: 'cfse:toggle-panel' });
    } catch {
      // The page was opened before the extension was installed or updated.
      $('main').dataset.reload = 'true';
      $('main').textContent = 'Reload the page to start the editor';
      return;
    }
  }
  window.close();
});
showRunner(await chrome.runtime.sendMessage({ type: 'cfse:native-ping', refresh: true }).catch(() => null));
