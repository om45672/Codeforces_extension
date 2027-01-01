import { judgeFetch } from '../judgeFetch.js';
import { prepareInstallCommand } from '../state/defaults.js';
import { forRound, moveRound } from '../state/rounds.js';
import { loadCustomTests, loadSettings, loadSnippetPacks, loadTemplates } from '../state/storage.js';
import { SideEditorPanel } from '../ui/panel.js';
import { OcdPage } from './page.js';
import { createProblems } from './problems.js';
import { onPageMessage, otherAddress, tellPage } from './protocol.js';
import { readAnswer } from './reading.js';
import { statementHtml } from './statement.js';

/**
 * What the extension does on pages of the OCD site with a problem: reads the problem from the judge, hands it to the page and puts
 * the panel beside it. In a contest the site goes from problem to problem without loading a page, as that would end full screen.
 */

const PAUSE_MS = 1500;
const failure = (code, message) => Object.assign(new Error(message), { code });

async function ask(platform, url) {
  try {
    const res = await judgeFetch(url, { timeoutMs: 20000, tab: true });
    const { status, redirected } = res;
    return { status, redirected, url: res.url, text: await res.text() };
  } catch (err) {
    if (err.code === 'verification_required') throw err;
    if (/context invalidated/i.test(err.message)) throw failure('network', 'The extension was updated. Reload this page.');
    throw failure('network', err.name === 'TimeoutError' ? `${platform} took too long to answer.` : `${platform} could not be reached.`);
  }
}

/** The judge's page of a problem and where it was, or an error with one of the codes of the protocol. */
async function loadProblem(platform, address) {
  for (const last of [false, true]) {
    const url = last ? otherAddress(address) : address;
    const { page, code, message, final, seen } = readAnswer(platform, url, await ask(platform, url));
    if (page) return { ...page, url };
    console.warn('[CF Side Editor] No statement:', JSON.stringify(seen));
    if (final || last) throw failure(code, message);
    await new Promise((resolve) => { setTimeout(resolve, PAUSE_MS); });
  }
}

function describe({ platform, contestId, problem: name }, { problem, doc, url }) {
  return {
    platform,
    contestId,
    problem: name,
    title: problem.title,
    url,
    timeLimit: problem.timeLimitText,
    memoryLimit: problem.memoryLimitText,
    statementHtml: statementHtml(doc, url),
    samples: problem.samples.map(({ input, expected }) => ({ input, output: expected })),
    handle: problem.handle || null,
  };
}

/**
 * In a contest the site does not say where a problem is from, so the panel does not either: it has the letter of the contest,
 * and "the judge" for a name. All else stays, as submitting and what is kept for later need it.
 */
function coverUp({ site, problem, doc }, label) {
  return {
    doc,
    site: { ...site, name: 'the judge', ownName: site.name, hiddenTestsNote: 'The judge does not show the tests of this submission.' },
    problem: { ...problem, shownAs: label },
  };
}

async function prepare(read, round) {
  const label = round?.label;
  const { site, problem: found, doc } = label ? coverUp(read, label) : read;
  const problem = forRound(found, round);
  const [settings, templates, savedTests, snippetPacks] = await Promise.all([loadSettings(), loadTemplates(), loadCustomTests(problem.key), loadSnippetPacks(), prepareInstallCommand()]);
  return () => {
    const page = new OcdPage();
    settings.theme = page.mode(); // for this panel only, it is not saved
    const created = new SideEditorPanel({ site, problem, settings, templates, snippetPacks, doc, page, tests: savedTests ?? problem.samples.map((s) => ({ ...s })), covered: Boolean(label) });
    page.onMode = (mode) => {
      if (settings.theme === mode) return;
      settings.theme = mode;
      created.paint();
      created.appearance.render();
    };
    return created;
  };
}

export function startSolve() {
  if (window.__cfseSolve) return;
  window.__cfseSolve = true; // for bridge.js
  const problems = createProblems({
    load: async (request, url) => {
      const page = await loadProblem(request.platform, url);
      return { page, answer: describe(request, page) };
    },
    prepare,
    tell: tellPage,
  });
  onPageMessage((message) => {
    if (message.type === 'open') problems.open(message);
    if (message.type === 'close') problems.close();
    // The page asks for this again when the end of its contest changes (bridge.js does the rest)
    if (message.type === 'lock') moveRound(message).catch(() => {});
  });
  // Asked for before this script was here
  if (window.__cfseWaiting) problems.open(window.__cfseWaiting);
}
