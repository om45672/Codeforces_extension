import { parseProblemPage } from './cf/parser.js';
import { loadSettings, loadTemplates, loadCustomTests, loadSnippetPacks } from './state/storage.js';
import { SideEditorPanel } from './ui/panel.js';

async function init() {
  if (window.__cfseInitialized) return;

  const problem = parseProblemPage(document, location.href);
  if (!problem) return;

  window.__cfseInitialized = true;

  const [settings, templates, savedTests, snippetPacks] = await Promise.all([
    loadSettings(),
    loadTemplates(),
    loadCustomTests(problem.key),
    loadSnippetPacks(),
  ]);

  const tests = savedTests !== null
    ? savedTests
    : problem.samples.map((s) => ({ ...s }));

  new SideEditorPanel({ problem, settings, templates, tests, snippetPacks });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  void init();
}
