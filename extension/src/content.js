import { onJudge } from './judgeFetch.js';
import { startSolve } from './ocd/solve.js';
import { readPage } from './sites.js';
import { prepareInstallCommand } from './state/defaults.js';
import { loadSettings, loadTemplates, loadCustomTests, loadSnippetPacks } from './state/storage.js';
import { SideEditorPanel } from './ui/panel.js';

async function init() {
  if (window.__cfseInitialized) return;

  const page = readPage(document, location.href);
  if (!page) return;
  const { site, problem } = page;

  window.__cfseInitialized = true;

  const [settings, templates, savedTests, snippetPacks] = await Promise.all([
    loadSettings(),
    loadTemplates(),
    loadCustomTests(problem.key),
    loadSnippetPacks(),
    prepareInstallCommand(),
  ]);

  const tests = savedTests !== null
    ? savedTests
    : problem.samples.map((s) => ({ ...s }));

  new SideEditorPanel({ site, problem, settings, templates, tests, snippetPacks });
}

if (!onJudge()) {
  startSolve();
} else if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  void init();
}
