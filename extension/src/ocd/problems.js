import { rememberRound } from '../state/rounds.js';
import { problemUrl } from './protocol.js';
import { keyOf } from './reading.js';

/**
 * The problems of one page of the site, of which one at a time has its panel there. All of them stay in memory, so going
 * back to one asks the judge for nothing, and finds the panel as it was left.
 *
 * `load(request, url)` reads one: `{ page, answer }`, with the answer for the site. `prepare(page, round)` loads what a panel
 * needs and resolves to a function that puts it on the page. `tell(message)` is for the site.
 */
export function createProblems({ load, prepare, tell }) {
  const opened = new Map(); // address and contest -> { reading, panel }
  const accounts = new Map(); // judge -> who is signed in there, by the page that was read last
  let wanted = null; // the last request, or null when the page wants no problem
  let shown = null; // the panel on the page

  function takeOff() {
    shown?.leave();
    shown = null;
  }

  function read(key, request, url) {
    if (!opened.has(key)) {
      const reading = load(request, url).then((read) => {
        accounts.set(request.platform, read.answer.handle);
        return read;
      });
      opened.set(key, { reading, panel: null });
      reading.catch(() => opened.delete(key));
    }
    return opened.get(key);
  }

  /** Of several requests in a row only the last one is answered. What the others read is kept all the same. */
  async function open(request) {
    wanted = request;
    const isOutdated = () => wanted !== request;
    const { platform, round } = request;
    const url = problemUrl(request);
    const key = round ? `${url}#${round.id}${round.label || ''}` : url;
    if (shown !== opened.get(key)?.panel) takeOff();
    try {
      if (!chrome.runtime?.id) {
        // The extension was updated, so nothing can be stored or read any more. The panel tells them, and has a way to save the code
        const { panel } = opened.get(key) || {};
        if (!panel) throw Object.assign(new Error('The extension was updated. Reload this page.'), { code: 'network' });
        tell({ type: 'problem', problem: { ...(await opened.get(key).reading).answer, handle: accounts.get(platform) } });
        if (!shown && !isOutdated()) {
          panel.back();
          shown = panel;
        }
        return;
      }
      if (round) await rememberRound(keyOf(url), round);
      const kept = read(key, request, url);
      const { page, answer } = await kept.reading;
      // Asked again for the problem they see, without an account: they come back from signing in, perhaps
      if (shown && shown === kept.panel && !accounts.get(platform)) {
        const again = await load(request, url).catch(() => null);
        if (again) accounts.set(platform, again.answer.handle);
      }
      if (isOutdated()) return;
      tell({ type: 'problem', problem: { ...answer, handle: accounts.get(platform) } });
      if (shown) return; // it was asked for again
      if (kept.panel) {
        await kept.panel.catchUp();
        if (isOutdated()) return;
        kept.panel.back();
      } else {
        const create = await prepare(page, round);
        if (isOutdated()) return;
        kept.panel = create();
      }
      shown = kept.panel;
    } catch (err) {
      console.warn('[CF Side Editor]', err);
      if (!isOutdated()) tell({ type: 'problem-error', code: err.code || 'network', message: err.message, url });
    }
  }

  function close() {
    wanted = null;
    takeOff();
  }

  return { open, close };
}
