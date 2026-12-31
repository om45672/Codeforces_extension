import { PRESENT, WIDTH, hasProblem, onPageMessage, tellPage } from './protocol.js';

/**
 * Runs on every page of the OCD site, before anything of the page: says that the extension is there, and hands over the
 * solutions that were accepted on the judges' own pages. Also passes on what keeps somebody in a contest (background/lock.js).
 * What opens a problem is in solve.js, which comes with the panel in dist/content.js and only to pages with a problem. When the
 * site goes to one without loading it, the worker brings it.
 */
const QUEUE = 'cfse:ocdQueue';
const ANSWER_TIMEOUT_MS = 20000;
/** A page that does not say hello has nothing to say about it either, but the news should not come before it can listen. */
const LISTENS_AFTER_MS = 1500;

const { version } = chrome.runtime.getManifest();
const root = document.documentElement;

function show() {
  if (root.getAttribute(PRESENT) !== version) root.setAttribute(PRESENT, version);
  if (!root.style.getPropertyValue(WIDTH)) root.style.setProperty(WIDTH, '0px');
}
show();
// React may build <html> anew when what the server sent does not fit.
new MutationObserver(show).observe(root, { attributeFilter: [PRESENT, 'style'] });

let heard;
const listening = new Promise((resolve) => { heard = resolve; });
window.addEventListener('load', () => setTimeout(heard, LISTENS_AFTER_MS), { once: true });

async function tellSynced(completed) {
  if (!completed) return;
  await listening;
  tellPage({ type: 'synced', completed });
}

/** As the page itself would ask, so it carries the login. `status` is 0 when there was no answer. */
async function report(body) {
  try {
    const res = await fetch('/api/submissions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS) });
    return { status: res.status, body: await res.json().catch(() => null) };
  } catch {
    return { status: 0, body: null };
  }
}

async function reportSolved() {
  if (!(await chrome.storage.local.get(QUEUE))[QUEUE]?.length) return;
  const { reports = [] } = (await chrome.runtime.sendMessage({ type: 'cfse:ocd-take' })) || {};
  const answers = [];
  for (const each of reports) answers.push({ key: `${each.platform}:${each.submission_id}`, ...(await report(each)) });
  if (!answers.length) return;
  const { completed } = (await chrome.runtime.sendMessage({ type: 'cfse:ocd-results', answers })) || {};
  await tellSynced(completed);
}

const quietly = (promise) => promise.catch(() => {}); // the extension was reloaded: the next page has the new one

async function lock({ id, endsAt }) {
  const { ok = false, reason = '' } = (await chrome.runtime.sendMessage({ type: 'cfse:ocd-lock', id, endsAt })) || {};
  tellPage({ type: 'lock', locked: ok, reason });
}

let bringing = null;
/** Loading the page would bring solve.js as well, but it ends full screen, so it is only the way out. */
const bring = () => {
  bringing ??= chrome.runtime.sendMessage({ type: 'cfse:ocd-solve' }).catch(() => {}).then(() => {
    bringing = null;
    if (!window.__cfseSolve && hasProblem(location.pathname)) location.reload();
  });
};

onPageMessage((message) => {
  const { type } = message;
  if (type === 'lock') quietly(lock(message));
  if (type === 'unlock') quietly(chrome.runtime.sendMessage({ type: 'cfse:ocd-unlock' }));
  if (type === 'sign-in') quietly(chrome.runtime.sendMessage({ type: 'cfse:ocd-sign-in', platform: message.platform }));
  if (type === 'hello') {
    heard();
    tellPage({ type: 'ready', version });
    quietly(chrome.runtime.sendMessage({ type: 'cfse:ocd-hello' }));
  }
  if (window.__cfseSolve) return;
  // What solve.js begins with, once it is here
  if (type === 'open' || type === 'close') window.__cfseWaiting = type === 'open' ? message : null;
  if (type === 'open') bring();
});
chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === 'cfse:ocd-synced') tellSynced(Number(msg.completed) || 0);
  if (msg?.type === 'cfse:ocd-lock-event') tellPage({ type: msg.event === 'excused' ? 'excused' : 'blocked' });
});
quietly(reportSolved());
