import { readStatus } from './ac/submitter.js';
import { judgeFetch } from './judgeFetch.js';
import { roundEnd } from './state/rounds.js';
import { loadValue, saveValue } from './state/storage.js';

const STORE = 'contests';
const FRESH_MS = 3 * 60 * 1000;
/** An old list of problems is still better than none when the site is too busy to answer. */
const KEEP_MS = 24 * 60 * 60 * 1000;
const RECHECK_MS = 60 * 1000;
const RECHECK_TESTING_MS = 5 * 60 * 1000;
/** AtCoder keeps its practice contests "running" for a thousand years. */
const LONGEST_CONTEST_MS = 366 * 24 * 60 * 60 * 1000;
const UNKNOWN = { phase: 'unknown', virtual: false, name: '', startsAt: null, endsAt: null };

// ---- Reading: pure, or given the document ----

/** What Codeforces calls the state of a contest, in English or Russian. `timed` says that the time beside it runs to the start or the end. */
export function phaseOf(text) {
  const t = String(text || '').toLowerCase();
  const virtual = /virtual|виртуал/.test(t);
  if (/testing|hack|challenge|тестирован|взлом/.test(t)) return { phase: 'running', virtual, timed: false };
  if (/before|до начала|до соревнован|перед/.test(t)) return { phase: 'before', virtual, timed: true };
  if (/finished|practice|заверш|законч|дорешив/.test(t)) return { phase: 'over', virtual: false, timed: false };
  if (virtual || /running|coding|ид[её]т|кодинг/.test(t)) return { phase: 'running', virtual, timed: true };
  return { phase: 'unknown', virtual: false, timed: false };
}

/** "1:02:03" in milliseconds. Null for anything else, such as "2 days", which is too vague to count down from. */
export function parseClock(text) {
  const m = String(text || '').trim().match(/^(\d+):([0-5]\d):([0-5]\d)$/);
  return m ? ((Number(m[1]) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000 : null;
}

/** The answer of contest.standings. Its relative time makes it independent of this computer's clock. */
export function readStandings(json, now = Date.now()) {
  const contest = json?.status === 'OK' && json.result?.contest;
  if (!contest) return null;
  const { phase, startTimeSeconds: start, durationSeconds: duration, relativeTimeSeconds: elapsed } = contest;
  const at = (seconds) => (Number.isFinite(elapsed) ? now + (seconds - elapsed) * 1000 : Number.isFinite(start) ? (start + seconds) * 1000 : null);
  return {
    phase: { BEFORE: 'before', CODING: 'running', PENDING_SYSTEM_TEST: 'running', SYSTEM_TEST: 'running', FINISHED: 'over' }[phase] || 'unknown',
    virtual: false,
    name: contest.name || '',
    startsAt: at(0),
    endsAt: phase === 'CODING' || phase === 'BEFORE' ? at(duration) : null, // after that it is up to the system tests
    problems: (json.result.problems || []).filter((p) => /^\w+$/.test(p.index)).map((p) => ({ id: p.index, index: p.index, name: p.name || '', status: '' })),
  };
}

/** Puts together what the page and the public API say. The page knows about the user, so it wins. */
export function settle(page, api) {
  if (!api || api.phase === 'unknown') return page;
  const { phase, virtual, name, startsAt, endsAt } = api;
  if (page.phase === 'unknown') return { phase, virtual, name: page.name || name, startsAt, endsAt };
  if (page.phase === 'over') return page;
  // Going on for this user but over for everybody else: a virtual participation. The times of the real contest do not count then.
  if (page.virtual || phase === 'over') return { ...page, name: page.name || name, virtual: true };
  return { ...page, name: page.name || name, startsAt: page.startsAt ?? startsAt, endsAt: page.endsAt ?? (page.phase === phase ? endsAt : null) };
}

/** Start and end from the inline script of an AtCoder page, or from the times it shows ("2023-04-29 21:00:00+0900"). */
export function readAtCoderTimes(text) {
  const scripted = ['startTime', 'endTime'].map((name) => String(text).match(new RegExp(`${name}\\s*=\\s*moment\\("([^"]+)"\\)`))?.[1]);
  const shown = [...String(text).matchAll(/(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)([+-]\d\d):?(\d\d)/g)].map((m) => `${m[1]}T${m[2]}${m[3]}:${m[4]}`);
  const [startsAt, endsAt] = [0, 1].map((i) => Date.parse(scripted[i] || shown[i] || '')).map((ms) => (Number.isFinite(ms) ? ms : null));
  return { startsAt, endsAt };
}

/** `ahead` is how far the clock of the server is ahead of this computer's. */
export function phaseByTime({ startsAt, endsAt }, { now = Date.now(), ahead = 0 } = {}) {
  if (startsAt === null || endsAt === null || endsAt <= startsAt || endsAt - startsAt > LONGEST_CONTEST_MS) return { phase: 'unknown', startsAt, endsAt: null };
  const times = { startsAt: startsAt - ahead, endsAt: endsAt - ahead };
  return { phase: now < times.startsAt ? 'before' : now < times.endsAt ? 'running' : 'over', ...times };
}

/** From the [task, status] pairs of a list of submissions to the best status of each task. */
export function statusesFrom(pairs) {
  const found = new Map();
  for (const [task, text] of pairs) {
    const { terminal, cls } = readStatus(text);
    if (!task || !terminal || cls === 'ce' || found.get(task) === 'solved') continue;
    found.set(task, cls === 'ac' ? 'solved' : 'tried');
  }
  return found;
}

/** True once the time has come at which `phase` ends. */
export function hasPassed({ phase, startsAt, endsAt }, now = Date.now()) {
  const until = { before: startsAt, running: endsAt }[phase] ?? null;
  return until !== null && now >= until;
}

/** True when a contest that was on should be looked at again. System tests take a while, so they are not asked about too often. */
export function isDue(info, readAt, now = Date.now()) {
  if (info.phase === 'running' && info.endsAt === null) return now - readAt >= RECHECK_TESTING_MS;
  return now - readAt >= RECHECK_MS && hasPassed(info, now);
}

const textOf = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim();

/** The box in the sidebar that is about this contest. Others announce the next round with the same classes. */
function readCodeforcesState(doc, problem) {
  const ownLink = new RegExp(`/(?:contest|gym)/${problem.contestId}/?$`);
  const states = [...doc.querySelectorAll('.contest-state-phase')].flatMap((el) => {
    const box = el.closest('.sidebox') || el.closest('table');
    const link = [...(box?.querySelectorAll('a[href]') || [])].find((a) => ownLink.test(a.getAttribute('href')));
    if (!link) return [];
    const regular = [...box.querySelectorAll('.contest-state-regular, .countdown, .countdown [title]')];
    const { phase, virtual, timed } = phaseOf(textOf(el));
    const left = timed ? regular.flatMap((e) => [parseClock(e.getAttribute('title')), parseClock(textOf(e))]).find((ms) => ms !== null) : undefined;
    const at = left === undefined ? null : Date.now() + left;
    return [{
      phase,
      virtual: virtual || (phase !== 'over' && regular.some((e) => /virtual|виртуал/i.test(textOf(e)))),
      name: textOf(link),
      startsAt: phase === 'before' ? at : null,
      endsAt: phase === 'running' ? at : null,
    }];
  });
  return ['running', 'before', 'over'].map((phase) => states.find((s) => s.phase === phase)).find(Boolean) || { ...UNKNOWN, name: states[0]?.name || '' };
}

function readCodeforcesProblems(doc, problem) {
  const path = new RegExp(`/${problem.contestId}/problem/(\\w+)/?$`);
  const found = new Map();
  for (const row of doc.querySelectorAll('table.problems tr')) {
    const links = [...row.querySelectorAll('a[href]')].filter((a) => path.test(a.getAttribute('href')));
    if (!links.length) continue;
    const id = links[0].getAttribute('href').match(path)[1];
    const status = row.classList.contains('accepted-problem') ? 'solved' : row.classList.contains('rejected-problem') ? 'tried' : '';
    if (!found.has(id)) found.set(id, { id, index: id, name: links.map(textOf).find((t) => t && t !== id) || '', status });
  }
  return [...found.values()];
}

const taskIn = (el) => [...el.querySelectorAll('a[href]')].map((a) => a.getAttribute('href').match(/\/tasks\/([\w-]+)$/)?.[1]).find(Boolean);

function readAtCoderTasks(doc) {
  return [...doc.querySelectorAll('table tbody tr')].flatMap((row) => {
    const id = taskIn(row);
    const [index, name] = [...row.cells].map(textOf);
    return id && index ? [{ id, index, name: name || '', status: '' }] : [];
  });
}

const readAtCoderSubmissions = (doc) => [...doc.querySelectorAll('table tbody tr')].map((row) => [taskIn(row), textOf(row.querySelector('.label'))]);

/** The part of an AtCoder page that names the times of the contest. */
const atCoderTimesText = (doc) => {
  const script = [...doc.scripts].find((s) => /startTime\s*=\s*moment/.test(s.textContent));
  return script ? script.textContent : [...doc.querySelectorAll('time.fixtime')].map(textOf).join(' ');
};

// ---- Fetching ----

/** One page of the site as the user sees it, and how far the server's clock is ahead. */
async function getPage(url) {
  const res = await judgeFetch(url, { timeoutMs: 8000 });
  if (!res.ok || (res.redirected && /^\/(?:login|enter)/.test(new URL(res.url).pathname))) throw new Error(`No access to ${url}`);
  const ahead = Date.parse(res.headers.get('date') || '') - Date.now();
  // The header counts whole seconds and took a moment to arrive, so a small difference means nothing.
  return { doc: new DOMParser().parseFromString(await res.text(), 'text/html'), ahead: Math.abs(ahead) > 3000 ? ahead : 0 };
}

const softly = (promise) => promise.catch(() => null);

const askStandings = (problem) => softly((async () => {
  const res = await judgeFetch(`${problem.origin}/api/contest.standings?contestId=${problem.contestId}&from=1&count=1`, { cache: 'default', timeoutMs: 4000 });
  return readStandings(await res.json());
})());

// ---- Keeping what was read, for all tabs ----

const storeId = (site, problem) => `${site.id}:${problem.contestId}`;
const recall = async (id) => (await loadValue(STORE, {}))[id] || null;

async function keep(id, entry) {
  const others = Object.entries(await loadValue(STORE, {})).filter(([, e]) => Date.now() - e.at < KEEP_MS);
  await saveValue(STORE, { ...Object.fromEntries(others), [id]: entry });
}

const isFresh = (entry) => Boolean(entry) && Date.now() - entry.at < FRESH_MS;

// ---- The sites ----

async function loadCodeforces(id, problem, again, doc) {
  // Good enough to start with, but the browser may have restored an old copy, and the countdown in it.
  const here = again ? UNKNOWN : readCodeforcesState(doc, problem);
  if (problem.kind === 'edu') return { ...here, problems: [] };
  const url = problem.submissionBaseUrl.replace(/\/submission$/, '');
  const askable = problem.kind !== 'group';
  const old = await recall(id);
  const agrees = isFresh(old) && !hasPassed(settle(old.page, old.api)) && [old.page.phase, 'unknown'].includes(here.phase);
  let entry = again || !agrees ? null : old;
  if (!entry) {
    const early = askable && ['running', 'before'].includes(here.phase) ? askStandings(problem) : null;
    const fetched = await softly(getPage(url));
    const read = fetched ? readCodeforcesState(fetched.doc, problem) : UNKNOWN;
    const page = read.phase === 'unknown' ? { ...here, name: here.name || read.name } : read;
    const problems = fetched ? readCodeforcesProblems(fetched.doc, problem) : [];
    const { problems: listed = [], ...api } = (await (early || (askable && (page.phase !== 'over' || !problems.length) ? askStandings(problem) : null))) || { phase: 'unknown' };
    entry = { at: Date.now(), page, api, problems: problems.length ? problems : old?.problems || listed };
    if (problems.length) await keep(id, entry);
  }
  return { ...settle(entry.page, entry.api), problems: entry.problems.map((p) => ({ ...p, url: `${url}/problem/${p.id}`, current: p.index.toUpperCase() === problem.index })) };
}

async function loadAtCoder(id, problem, again, doc) {
  const url = `${problem.origin}/contests/${problem.contestId}`;
  const old = await recall(id);
  let entry = !again && isFresh(old) ? old : null;
  if (!entry) {
    const loggedOut = [...doc.scripts].some((s) => /userScreenName\s*=\s*""/.test(s.textContent));
    const [tasks, mine] = await Promise.all([softly(getPage(`${url}/tasks`)), loggedOut ? null : softly(getPage(`${url}/submissions/me`))]);
    const read = tasks ? readAtCoderTasks(tasks.doc) : [];
    let pairs = mine ? readAtCoderSubmissions(mine.doc) : [];
    // The list has 20 on a page. What was solved further back takes one more look.
    if (mine?.doc.querySelector('.pagination a[href*="page=2"]')) {
      const accepted = await softly(getPage(`${url}/submissions/me?f.Status=AC`));
      if (accepted) pairs = [...pairs, ...readAtCoderSubmissions(accepted.doc)];
    }
    const statuses = statusesFrom(pairs);
    const before = new Map((mine ? [] : old?.problems || []).map((p) => [p.id, p.status]));
    const problems = (read.length ? read : old?.problems || []).map((p) => ({ ...p, status: statuses.get(p.id) || before.get(p.id) || '' }));
    entry = { at: Date.now(), ahead: (tasks || mine)?.ahead || 0, problems };
    if (read.length) await keep(id, entry);
  }
  return {
    ...UNKNOWN,
    name: textOf(doc.querySelector('.contest-title')),
    ...phaseByTime(readAtCoderTimes(atCoderTimesText(doc)), { ahead: entry.ahead }),
    problems: entry.problems.map((p) => ({ ...p, url: `${url}/tasks/${p.id}`, current: p.id === problem.taskId })),
  };
}

/**
 * What is known about the contest of a problem. Several features ask, so the answer is shared for the life of the page.
 * `phase` is 'before', 'running', 'over' or 'unknown'. `virtual` is true while the user takes part virtually.
 * Times are milliseconds since 1970 by this computer's clock, or null. System tests count as running, without an end.
 * `problems` are { id, index, name, url, status, current }, and `status` is 'solved', 'tried' or ''.
 * `again` asks the site even if the answer is known. `doc` is the judge's page of the problem.
 */
export async function loadContest(site, problem, { again = false, doc = document } = {}) {
  return (site.id === 'atcoder' ? loadAtCoder : loadCodeforces)(storeId(site, problem), problem, again, doc);
}

/** Problem key -> { cached, known }. `known` is { info, at }, once `cached` has settled. The OCD site has several problems on one page. */
const answers = new Map();

/** A problem of a contest on the OCD site counts as one of a running contest, however long ago the judge's own was. */
export async function contestOf(panel) {
  const endsAt = await roundEnd(panel.problem.judgeKey || panel.problem.key);
  return endsAt ? { ...UNKNOWN, phase: 'running', endsAt, problems: [], round: true } : judgeContestOf(panel);
}

function judgeContestOf(panel) {
  const { key } = panel.problem;
  const { cached = null, known: last = null } = answers.get(key) || {};
  const again = Boolean(last) && isDue(last.info, last.at);
  if (cached && !again) return cached;
  const entry = { known: null };
  answers.set(key, entry);
  entry.cached = loadContest(panel.site, panel.problem, { again, doc: panel.doc })
    .catch(() => ({ ...UNKNOWN, problems: [] }))
    .then((info) => {
      // A contest that was on is not suddenly a mystery because the site did not answer.
      const kept = last && info.phase === 'unknown' ? last.info : info;
      entry.known = { info: kept, at: Date.now() };
      return kept;
    });
  return entry.cached;
}

/** Marks the current problem after a verdict, here and in the other tabs of the contest. */
export async function noteVerdict(panel, status) {
  const { problems } = await contestOf(panel);
  const problem = problems.find((p) => p.current);
  if (!problem || problem.status === 'solved' || problem.status === status) return;
  problem.status = status;
  const id = storeId(panel.site, panel.problem);
  const entry = await recall(id);
  if (entry) await keep(id, { ...entry, problems: entry.problems.map((p) => (p.id === problem.id ? { ...p, status } : p)) });
}

/** Calls back when another tab learned that a problem was tried or solved. */
export function onContestChanged(panel, callback) {
  chrome.storage.onChanged.addListener(async (changes, area) => {
    const entry = area === 'local' && changes[`cfse:${STORE}`]?.newValue?.[storeId(panel.site, panel.problem)];
    if (!entry) return;
    const { problems } = await contestOf(panel);
    let changed = false;
    for (const { id, status } of entry.problems) {
      const problem = problems.find((p) => p.id === id);
      if (!problem || !status || problem.status === 'solved' || problem.status === status) continue;
      problem.status = status;
      changed = true;
    }
    if (changed) callback();
  });
}
