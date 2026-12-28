import { parseVscodeSnippets } from '../../../extension/src/editor/snippets.js';
import { SITES } from '../../../extension/src/sites.js';
import { loadCustomTests, loadSettings, loadSnippetPacks, loadTemplates } from '../../../extension/src/state/storage.js';
import { SideEditorPanel } from '../../../extension/src/ui/panel.js';
import { LOOKS } from '../../../extension/src/ui/theme.js';
import { THEMES } from '../../../extension/src/ui/themes.js';

/** What content.js does, with two differences: the judge has a name of its own, and the panel is handed back. */
export async function openPanel() {
  const site = { ...SITES[0], name: 'Practice judge' };
  const problem = site.parse(document, location.href);
  problem.label = problem.index;
  const [settings, templates, savedTests, snippetPacks] = await Promise.all([loadSettings(), loadTemplates(), loadCustomTests(problem.key), loadSnippetPacks()]);
  const tests = savedTests !== null ? savedTests : problem.samples.map((s) => ({ ...s }));
  return new SideEditorPanel({ site, problem, settings, templates, tests, snippetPacks });
}

export const snippetPack = (text, name, language) => ({ ...parseVscodeSnippets(text, name, language), rawJson: text });
export const looks = LOOKS;
export const themes = THEMES;
