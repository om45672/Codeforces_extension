/**
 * Messages between a page of the OCD site and this extension. The site's half, with the full description, is
 * src/lib/bridge/protocol.ts in its repository. Change both together.
 *
 * The page can only ask for a problem to be opened, and for somebody to be kept in a contest. Nothing it says may run or
 * submit code, or read it.
 */
export const VERSION = 2;
const FROM_SITE = 'ocd-site';
const FROM_EXTENSION = 'cf-side-editor';
/** On <html>: the extension's version, and how much room the panel takes on the right. */
export const PRESENT = 'data-cf-side-editor';
export const WIDTH = '--cf-side-editor-width';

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
export function readMessage(data) {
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
export function problemUrl({ platform, contestId, problem }) {
  if (platform === 'AtCoder') return `https://atcoder.jp/contests/${contestId}/tasks/${problem}`;
  return Number(contestId) >= FIRST_GYM
    ? `https://codeforces.com/gym/${contestId}/problem/${problem}`
    : `https://codeforces.com/problemset/problem/${contestId}/${problem}`;
}

/** A problem of a contest that is not in the problemset, or not yet, is only at the contest. Everything else has one address. */
export const otherAddress = (url) => url.replace(/\/problemset\/problem\/(\d+)\//, '/contest/$1/problem/');

/** What the site calls a problem of the panel: "1800A" or "abc300/abc300_a". Null for groups and courses, which it does not have. */
export function siteProblem(site, { kind, contestId, index, taskId }) {
  if (site.id === 'atcoder') return { platform: 'AtCoder', problemId: `${contestId}/${taskId}`.toLowerCase() };
  return ['contest', 'problemset', 'gym'].includes(kind) && PROBLEMS.Codeforces.problem.test(index) ? { platform: 'Codeforces', problemId: `${contestId}${index}` } : null;
}

/** The pages of the site with a problem on them, where solve.js is when they were loaded. */
export const hasProblem = (path) => /^\/(?:solve|rounds\/\d+\/solve)\//.test(path);

export function tellPage(message) {
  window.postMessage({ ...message, source: FROM_EXTENSION, v: VERSION }, location.origin);
}

/** Calls back with every valid message of the page itself, none of a frame or another window. */
export function onPageMessage(callback) {
  window.addEventListener('message', (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const message = readMessage(e.data);
    if (message) callback(message);
  });
}
