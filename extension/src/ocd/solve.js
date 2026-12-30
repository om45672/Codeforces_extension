import { matchTaskUrl } from '../ac/parser.js';
import { matchProblemUrl } from '../cf/parser.js';
import { judgeFetch } from '../judgeFetch.js';
import { readPage } from '../sites.js';
import { prepareInstallCommand } from '../state/defaults.js';
import { forRound, rememberRound } from '../state/rounds.js';
import { loadCustomTests, loadSettings, loadSnippetPacks, loadTemplates } from '../state/storage.js';
import { SideEditorPanel } from '../ui/panel.js';
import { OcdPage } from './page.js';
import { onPageMessage, problemUrl, tellPage } from './protocol.js';
import { statementHtml } from './statement.js';

/**
 * What the extension does on pages of the OCD site with a problem: reads the problem from the judge, hands it to the page and puts
 * the panel beside it.
 */

const failure = (code, message) => Object.assign(new Error(message), { code });

/** The judge's page of a problem, or an error with one of the codes of the protocol. */
async function loadProblem(platform, url) {
  let res;
  try {
    res = await judgeFetch(url, { timeoutMs: 20000, tab: true });
  } catch (err) {
    if (err.code === 'verification_required') throw err;
    if (/context invalidated/i.test(err.message)) throw failure('network', 'The extension was updated. Reload this page.');
    throw failure('network', err.name === 'TimeoutError' ? `${platform} took too long to answer.` : `${platform} could not be reached.`);
  }
  if (/^\/(?:login|enter)\b/.test(new URL(res.url).pathname)) throw failure('login_required', `Log in to ${platform} to see this problem.`);
  if (res.status === 404) throw failure('not_found', `${platform} has no such problem, or does not show it yet.`);
  if (!res.ok) throw failure('network', `${platform} did not send the problem (HTTP ${res.status}).`);
  const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
  const page = readPage(doc, url);
  if (!page) throw failure('not_found', res.redirected ? `${platform} has no such problem, or does not show it to you.` : `${platform} has no statement for this problem that can be shown here.`);
  return { ...page, doc };
}

function describe({ platform, contestId, problem: name }, { problem, doc }, url) {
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

async function createPanel(read, round) {
  const label = round?.label;
  const { site, problem: found, doc } = label ? coverUp(read, label) : read;
  const problem = forRound(found, round);
  const [settings, templates, savedTests, snippetPacks] = await Promise.all([loadSettings(), loadTemplates(), loadCustomTests(problem.key), loadSnippetPacks(), prepareInstallCommand()]);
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
}

let wanted = null; // what the page wants to show at this moment, or null
let loaded = null; // { url, page, shown }: a page has one problem, and one panel
let panel = null;
let busy = false;

async function open(request) {
  wanted = request;
  if (busy) return; // whoever is loading looks at `wanted` when it is done
  busy = true;
  const url = problemUrl(request);
  try {
    if (request.round) await rememberRound((matchTaskUrl(url) || matchProblemUrl(url)).key, request.round);
    if (loaded && loaded.url !== url) throw failure('network', 'Reload this page to open another problem.');
    if (!loaded) {
      const page = await loadProblem(request.platform, url);
      loaded = { url, page, shown: describe(request, page, url) };
    }
    if (!wanted) return;
    tellPage({ type: 'problem', problem: loaded.shown });
    panel ||= await createPanel(loaded.page, request.round);
    placePanel();
  } catch (err) {
    console.warn('[CF Side Editor]', err);
    if (wanted) tellPage({ type: 'problem-error', code: err.code || 'network', message: err.message, url });
  } finally {
    busy = false;
  }
}

/** Puts the panel on the page or takes it off, whichever the page wants by now. A submission is followed either way. */
function placePanel() {
  if (!panel) return;
  const { page, host } = panel;
  const away = !wanted;
  if (page.away === away) return;
  if (away && panel.draftTimer) panel.saveDraftNow();
  page.away = away;
  if (away) host.remove();
  else document.documentElement.append(host);
  panel.toggleOpen(!away);
}

export function startSolve() {
  window.__cfseSolve = true; // for bridge.js
  onPageMessage((message) => {
    if (message.type === 'open') open(message);
    if (message.type === 'close') {
      wanted = null;
      placePanel();
    }
  });
}
