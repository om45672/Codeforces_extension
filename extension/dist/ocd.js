(() => {
"use strict";

// --- extension/src/ocd/protocol.js ---
const __mod_0 = (() => {
/**
 * Messages between a page of the OCD site and this extension. The site's half, with the full description, is
 * src/lib/bridge/protocol.ts in its repository. Change both together.
 *
 * The page can only ask for a problem to be opened, and for somebody to be kept in a contest. Nothing it says may run or
 * submit code, or read it.
 */
const VERSION = 2;
const FROM_SITE = 'ocd-site';
const FROM_EXTENSION = 'cf-side-editor';
/** On <html>: the extension's version, and how much room the panel takes on the right. */
const PRESENT = 'data-cf-side-editor';
const WIDTH = '--cf-side-editor-width';

const PROBLEMS = {
  Codeforces: { contestId: /^\d{1,7}$/, problem: /^[A-Z]\d{0,2}$/i, clean: (text) => text.toUpperCase() },
  AtCoder: { contestId: /^[a-z0-9_-]{1,80}$/i, problem: /^[a-z0-9_-]{1,80}$/i, clean: (text) => text },
};
/** Ids from here on are gyms, which the problemset does not have. */
const FIRST_GYM = 100000;

const isText = (value) => typeof value === 'string';

/**
 * `{ id, title, endsAt, label }` with the end in milliseconds, null for no contest, undefined when it makes no sense. With a
 * `label`, the problem's letter there, nothing may show which judge it is from.
 */
function readRound(round) {
  if (round === null || round === undefined) return null;
  const { id, title, endsAt, label = null } = round;
  const end = isText(endsAt) ? Date.parse(endsAt) : NaN;
  return Number.isSafeInteger(id) && id > 0 && isText(title) && Number.isFinite(end) && (label === null || (isText(label) && /^[A-Z]$/.test(label))) ? { id, title: title.slice(0, 200), endsAt: end, label } : undefined;
}

/**
 * What the page asks for, rebuilt from checked parts: `{ type: 'hello' | 'close' | 'unlock' }`, `{ type: 'open', … }`,
 * `{ type: 'lock', id, endsAt }`, `{ type: 'sign-in', platform }`, or null for anything else.
 */
function readMessage(data) {
  if (!data || typeof data !== 'object' || data.source !== FROM_SITE || data.v !== VERSION) return null;
  if (['hello', 'close', 'unlock'].includes(data.type)) return { type: data.type };
  if (data.type === 'sign-in') return isText(data.platform) && Object.hasOwn(PROBLEMS, data.platform) ? { type: 'sign-in', platform: data.platform } : null;
  if (data.type === 'lock') {
    const round = readRound(data.round);
    return round ? { type: 'lock', id: round.id, endsAt: round.endsAt } : null;
  }
  if (data.type !== 'open' || !isText(data.platform) || !Object.hasOwn(PROBLEMS, data.platform)) return null;
  const { platform, contestId, problem } = data;
  const rules = PROBLEMS[platform];
  const round = readRound(data.round);
  if (!isText(contestId) || !isText(problem) || !rules.contestId.test(contestId) || !rules.problem.test(problem) || round === undefined) return null;
  return { type: 'open', platform, contestId, problem: rules.clean(problem), round };
}

/** Where the judge has it. Built here, so the page cannot name an address. */
function problemUrl({ platform, contestId, problem }) {
  if (platform === 'AtCoder') return `https://atcoder.jp/contests/${contestId}/tasks/${problem}`;
  return Number(contestId) >= FIRST_GYM
    ? `https://codeforces.com/gym/${contestId}/problem/${problem}`
    : `https://codeforces.com/problemset/problem/${contestId}/${problem}`;
}

/** A problem of a contest that is not in the problemset, or not yet, is only at the contest. Everything else has one address. */
const otherAddress = (url) => url.replace(/\/problemset\/problem\/(\d+)\//, '/contest/$1/problem/');

/** What the site calls a problem of the panel: "1800A" or "abc300/abc300_a". Null for groups and courses, which it does not have. */
function siteProblem(site, { kind, contestId, index, taskId }) {
  if (site.id === 'atcoder') return { platform: 'AtCoder', problemId: `${contestId}/${taskId}`.toLowerCase() };
  return ['contest', 'problemset', 'gym'].includes(kind) && PROBLEMS.Codeforces.problem.test(index) ? { platform: 'Codeforces', problemId: `${contestId}${index}` } : null;
}

/** The pages of the site with a problem on them, where solve.js is when they were loaded. */
const hasProblem = (path) => /^\/(?:solve|rounds\/\d+\/solve)\//.test(path);

function tellPage(message) {
  window.postMessage({ ...message, source: FROM_EXTENSION, v: VERSION }, location.origin);
}

/** Calls back with every valid message of the page itself, none of a frame or another window. */
function onPageMessage(callback) {
  window.addEventListener('message', (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const message = readMessage(e.data);
    if (message) callback(message);
  });
}
return { readMessage, problemUrl, siteProblem, tellPage, onPageMessage, VERSION, PRESENT, WIDTH, otherAddress, hasProblem };
})();

// --- extension/src/ocd/bridge.js ---
const __mod_1 = (() => {
const { PRESENT, WIDTH, hasProblem, onPageMessage, tellPage } = __mod_0;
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
})();
})();
