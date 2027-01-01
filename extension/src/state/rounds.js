import { loadValue, saveValue } from './storage.js';

/**
 * Contests of the OCD site are made of old problems, which the judges know nothing about. So the extension remembers which
 * problems are in one and until when: { "<problem key>#<contest id>": end in milliseconds }. It counts on the judge's own
 * page as well. Two contests can have the same problem, and one that is over must not open it while the other goes on.
 */
const STORE = 'ocdRounds';
const MOST = 200;

/** What is stored after a problem was opened as part of a contest. A new end replaces the old one, as staff can move it. */
export function withRound(rounds, key, { id, endsAt }, now = Date.now()) {
  const own = `${key}#${id}`;
  const others = Object.entries(rounds).filter(([other, end]) => other !== own && end > now);
  return Object.fromEntries([...others, ...(endsAt > now ? [[own, endsAt]] : [])].slice(-MOST));
}

export const latestEnd = (rounds, key, now = Date.now()) => Math.max(0, ...Object.entries(rounds).filter(([id, end]) => id.startsWith(`${key}#`) && end > now).map(([, end]) => end));

let line = Promise.resolve();
/** One after the other: two problems opened in a row would undo each other. */
export function rememberRound(key, round) {
  const mine = line.then(async () => saveValue(STORE, withRound(await loadValue(STORE, {}), key, round)));
  line = mine.catch(() => {});
  return mine;
}

/** The end of a contest was moved: the same for all of its problems that were opened before. */
export function moveRound({ id, endsAt }) {
  const mine = line.then(async () => {
    const rounds = await loadValue(STORE, {});
    const moved = Object.keys(rounds).filter((own) => own.endsWith(`#${id}`) && rounds[own] !== endsAt);
    if (moved.length) await saveValue(STORE, { ...rounds, ...Object.fromEntries(moved.map((own) => [own, endsAt])) });
  });
  line = mine.catch(() => {});
  return mine;
}

/** When the contest with this problem ends, or 0 when there is none now. */
export const roundEnd = async (key) => latestEnd(await loadValue(STORE, {}).catch(() => ({})), key); // it fails when the extension was reloaded

/**
 * A contest starts from the template, also for somebody who solved the problem before. So whatever is kept for a problem (code,
 * tests, history, notes, time) is kept for the contest alone, during it and after it, and neither side changes the other.
 */
export const forRound = (problem, round) => (round ? { ...problem, key: `${problem.key}:r${round.id}`, judgeKey: problem.key } : problem);
