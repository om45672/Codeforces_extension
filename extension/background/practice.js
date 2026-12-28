/**
 * Ratings and tags for the practice popover. `cfseHandlers[type] = (msg, sender) => answer`, a promise or not.
 * The full lists are megabytes long, so what is needed of them is kept for a day and only the asked problem is sent back.
 */
self.cfseHandlers ??= {};

const RATING_LISTS = {
  codeforces: {
    name: 'Codeforces',
    url: 'https://codeforces.com/api/problemset.problems',
    /** { "1999C": [rating or 0, [tags], name] } */
    reduce(data) {
      if (data?.status !== 'OK' || !Array.isArray(data.result?.problems)) throw new Error(data?.comment || 'unexpected answer');
      return Object.fromEntries(data.result.problems.map((p) => [`${p.contestId}${p.index}`, [p.rating || 0, p.tags || [], p.name || '']]));
    },
    find(list, { contestId, index, name }) {
      const own = list[`${contestId}${index}`];
      if (own) return { rating: own[0], tags: own[1] };
      // A problem used in both divisions of a round is listed under one of them only, the contest right before or after.
      const twin = name && Object.keys(list).find((id) => Math.abs(parseInt(id, 10) - contestId) === 1 && list[id][2] === name);
      return twin ? { rating: list[twin][0], tags: list[twin][1] } : null;
    },
  },
  atcoder: {
    name: 'AtCoder Problems',
    url: 'https://kenkoooo.com/atcoder/resources/problem-models.json',
    /** { "abc300_c": [difficulty] }, with a 1 behind it when the estimate is experimental */
    reduce(data) {
      const known = Object.entries(data || {}).filter(([, model]) => Number.isFinite(model?.difficulty));
      if (!known.length) throw new Error('unexpected answer');
      return Object.fromEntries(known.map(([id, model]) => [id, model.is_experimental ? [model.difficulty, 1] : [model.difficulty]]));
    },
    find(list, { taskId }) {
      const own = list[taskId];
      return own ? { rating: own[0], experimental: Boolean(own[1]), tags: [] } : null;
    },
  },
};
const RATINGS_FRESH_MS = 24 * 60 * 60 * 1000;
const ratingFetches = new Map();

async function fetchRatings(site) {
  const { url, name, reduce } = RATING_LISTS[site];
  try {
    // With `no-cache` the browser asks whether its copy is still good, and downloads the list only when it is not.
    const res = await fetch(url, { cache: 'no-cache', signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const list = reduce(await res.json());
    await chrome.storage.local.set({ [`cfse:ratings:${site}`]: { at: Date.now(), list } });
    return list;
  } catch (err) {
    const reason = err?.name === 'TimeoutError' ? 'it took too long' : err instanceof SyntaxError ? 'unexpected answer' : err?.message || String(err);
    throw new Error(`${name} did not send its list (${reason}).`);
  }
}

/** One download at a time for each site, whichever tabs ask. An old list is better than none. */
async function ratingsOf(site) {
  const key = `cfse:ratings:${site}`;
  const kept = (await chrome.storage.local.get(key))[key];
  if (kept?.list && Date.now() - kept.at < RATINGS_FRESH_MS) return kept.list;
  if (!ratingFetches.has(site)) ratingFetches.set(site, fetchRatings(site).finally(() => ratingFetches.delete(site)));
  try {
    return await ratingFetches.get(site);
  } catch (err) {
    if (kept?.list) return kept.list;
    throw err;
  }
}

/** Answers `{ ok, found: { rating, tags, experimental } | null }`. */
self.cfseHandlers['cfse:problem-rating'] = async (msg) => {
  const source = RATING_LISTS[msg.site];
  if (!source) return { ok: false, error: 'Unknown site' };
  return { ok: true, found: source.find(await ratingsOf(msg.site), msg) };
};
