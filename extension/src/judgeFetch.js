/**
 * Reads a page of a judge as the user sees it. On the judges' own pages that is a plain fetch. On the OCD site the browser
 * would refuse it, so the background worker reads the page (background/judge.js) and this looks the same to the caller.
 *
 * `tab` allows the worker to open a tab when Codeforces first wants to check the browser. Only for what the user asked for.
 * Failures have a `code`: 'network', 'verification_required' or 'refused'.
 */
const JUDGE_PAGE = /^https:\/\/((?:[a-z0-9-]+\.)?codeforces\.com|atcoder\.jp)\//i;
/** Whether this script is on a judge's own page. */
export const onJudge = () => typeof location === 'undefined' || JUDGE_PAGE.test(location.href);

export async function judgeFetch(url, { timeoutMs = 10000, cache = 'no-store', tab = false } = {}) {
  if (onJudge()) return fetch(url, { credentials: 'include', cache, signal: AbortSignal.timeout(timeoutMs) });
  const answer = await chrome.runtime.sendMessage({ type: 'cfse:judge-page', url, cache, timeoutMs, tab });
  if (!answer?.ok) throw Object.assign(new Error(answer?.error || 'The page could not be read'), { name: answer?.name || 'Error', code: answer?.code || 'network' });
  const { status, redirected, date, text } = answer.page;
  return {
    ok: status >= 200 && status < 300,
    status,
    url: answer.page.url,
    redirected,
    headers: new Headers(date ? { date } : {}),
    text: async () => text,
    json: async () => JSON.parse(text),
  };
}
