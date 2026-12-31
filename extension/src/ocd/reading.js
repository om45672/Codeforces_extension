import { matchTaskUrl } from '../ac/parser.js';
import { matchProblemUrl } from '../cf/parser.js';
import { readPage } from '../sites.js';

/**
 * What a judge answered when it was asked for a problem. Codeforces often answers with HTTP 200 and another page: its front page
 * with a message such as "Rate limit exceeded", for example. Only its own word or a 404 means that there is no such problem.
 */
const LIMITED = /rate limit exceeded|too many requests|you are being rate limited/i;
const NONE = /\bno such (?:problem|contest)\b|\billegal contest id\b/i;

export const keyOf = (url) => (matchTaskUrl(url) || matchProblemUrl(url))?.key;

/**
 * `{ page }`, or `{ code, message, final, seen }`: why there is none, whether asking again is of no use, and what to note in the
 * console, without anything about the user.
 */
export function readAnswer(platform, url, { status, url: from, redirected, text }, parse = (html) => new DOMParser().parseFromString(html, 'text/html')) {
  const { pathname } = new URL(from);
  const doc = parse(text);
  const ok = status >= 200 && status < 300;
  // After a redirect somewhere else, a statement would be one of another problem.
  const page = ok && keyOf(from) === keyOf(url) && readPage(doc, url);
  if (page) return { page: { ...page, doc } };

  const isAtCoder = platform === 'AtCoder';
  const no = (why, code, message, final = false) => ({ code, message, final, seen: { why, status, redirected, to: `/${pathname.split('/')[1]}`, length: text.length } });
  if (/^\/(?:login|enter)\b/.test(pathname)) return no('login', 'login_required', `Log in to ${platform} to see this problem.`, true);
  if (status === 429 || LIMITED.test(text)) return no('rate limit', 'network', `${platform} had too many requests from you. Wait a minute, then try again.`, true);
  const said = [...doc.scripts].some((script) => NONE.test(script.textContent)); // Codeforces shows its messages with a script
  // On Codeforces the problem can still have its other address.
  if (status === 404 || said) return no('no such problem', 'not_found', `${platform} has no such problem, or does not show it yet.`, isAtCoder);
  if (!ok) return no('error', 'network', `${platform} did not send the problem (HTTP ${status}).`);
  return no('another page', 'network', `${platform} answered with another page instead of the problem. Try again in a moment.`);
}
