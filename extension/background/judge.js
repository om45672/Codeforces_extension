/**
 * Reads pages of the judges for the panel on the OCD site, with the user's own login. When Codeforces first wants to check
 * the browser, the page opens in a tab like any other, and is read there once the check has passed by itself. When it does
 * not, the tab comes forward for the user.
 */
self.cfseHandlers ??= {};

(() => {
  const { isJudge, isOcd, pageOf, originOf } = self.cfseSites;
  const PASS_MS = 15000;
  const LOOK_EVERY_MS = 400;
  const LONGEST_MS = 30000;
  /** The tab in use, kept so that a new worker finds the one its predecessor left behind. */
  const TAB = 'cfse:judgeTab';
  const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

  async function readDirectly(url, { cache, timeoutMs }) {
    const res = await fetch(url, { credentials: 'include', cache, signal: AbortSignal.timeout(timeoutMs) });
    if (!isJudge(res.url || url)) throw new Error('The judge sent us to another site');
    return {
      status: res.status,
      url: res.url || url,
      redirected: res.redirected,
      date: res.headers.get('date') || '',
      text: await res.text(),
      checked: res.headers.get('cf-mitigated') === 'challenge',
    };
  }

  /** Cloudflare's page in place of the real one, or the small page with which Codeforces sets a cookie: "Your browser is being checked". */
  const looksLikeCheck = ({ text, checked }) => checked || /_cf_chl_opt|<title>\s*Just a moment/i.test(text) || (text.length < 20000 && /\bRCPC\s*=|browser is being checked/i.test(text));
  const isCheck = (page) => looksLikeCheck(page) || [403, 503].includes(page.status);

  // ---- The tab. One for all requests, which take turns. ----

  let turn = Promise.resolve();
  let waiting = 0;

  const look = async (tabId, func, args = []) => (await chrome.scripting.executeScript({ target: { tabId }, func, args }))?.[0]?.result;
  const tabOf = (tabId) => (tabId ? chrome.tabs.get(tabId).catch(() => null) : null);

  /** `theirs` once it was handed to the user: from then on it is only looked into, never sent elsewhere or closed. */
  async function openTab(url) {
    const kept = (await chrome.storage.session.get(TAB))[TAB];
    const tab = await tabOf(kept?.id);
    if (tab && originOf(tab.url || tab.pendingUrl) === originOf(url)) return kept;
    if (tab && !kept.theirs) {
      await chrome.tabs.update(tab.id, { url });
      return kept;
    }
    const opened = { id: (await chrome.tabs.create({ url, active: false })).id, theirs: false };
    await chrome.storage.session.set({ [TAB]: opened });
    return opened;
  }

  async function closeTab() {
    const kept = (await chrome.storage.session.get(TAB))[TAB];
    if (!kept || kept.theirs) return;
    await chrome.storage.session.remove(TAB);
    await chrome.tabs.remove(kept.id).catch(() => {});
  }

  async function hasPassed(tabId, origin) {
    const until = Date.now() + PASS_MS;
    do {
      const seen = await look(tabId, () => ({
        origin: location.origin,
        ready: document.readyState !== 'loading',
        check: /^Just a moment/i.test(document.title) || Boolean(document.querySelector('#challenge-form, #challenge-running, #cf-challenge-running'))
          || [...document.scripts].some((s) => /_cf_chl_opt|\bRCPC\s*=/.test(s.textContent))
          || (document.body?.textContent.length < 20000 && /browser is being checked/i.test(document.body.textContent)),
      })).catch(() => null); // between two pages
      if (seen?.ready && !seen.check && seen.origin === origin) return true;
      await wait(LOOK_EVERY_MS);
    } while (Date.now() < until);
    return false;
  }

  /** Always throws: what comes next is up to the user. */
  async function leaveToUser(tab, url, change = {}) {
    await self.cfseLock.allow(tab.id, url);
    const shown = await chrome.tabs.update(tab.id, { active: true, ...change }).catch(() => null);
    if (!shown) throw new Error('The tab was closed');
    await chrome.windows.update(shown.windowId, { focused: true }).catch(() => {});
    await chrome.storage.session.set({ [TAB]: { ...tab, theirs: true } });
    throw Object.assign(new Error(`${/atcoder\.jp$/.test(originOf(url)) ? 'AtCoder' : 'Codeforces'} wants to check your browser. Finish that in the tab that just opened, then try again here.`), { code: 'verification_required' });
  }

  async function readInTab(url) {
    const tab = await openTab(url);
    if (!(await hasPassed(tab.id, originOf(url)))) await leaveToUser(tab, url);
    const page = await look(tab.id, async (address) => {
      try {
        const res = await fetch(address, { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(15000) });
        return { status: res.status, url: res.url, redirected: res.redirected, date: res.headers.get('date') || '', text: await res.text(), checked: res.headers.get('cf-mitigated') === 'challenge' };
      } catch {
        return null;
      }
    }, [url]);
    if (!page || !isJudge(page.url)) throw new Error('The page could not be read');
    // The tab shows a page that needed no check, and this one does.
    if (looksLikeCheck(page)) await leaveToUser(tab, url, tab.theirs ? {} : { url });
    return page;
  }

  function throughTab(url) {
    waiting += 1;
    const mine = turn.then(() => readInTab(url)).finally(async () => {
      waiting -= 1;
      if (!waiting) await closeTab();
    });
    turn = mine.catch(() => {});
    return mine;
  }

  /** Answers `{ ok, page: { status, url, redirected, date, text } }` or `{ ok: false, code, name, error }`. GET only. */
  self.cfseHandlers['cfse:judge-page'] = async (msg, sender) => {
    const from = pageOf(sender);
    if (!(isOcd(from) || isJudge(from)) || typeof msg.url !== 'string' || !isJudge(msg.url)) return { ok: false, code: 'refused', error: 'Unknown request' };
    const { href } = new URL(msg.url);
    try {
      const page = await readDirectly(href, {
        cache: msg.cache === 'default' ? 'default' : 'no-store',
        timeoutMs: Math.min(LONGEST_MS, Math.max(1000, Number(msg.timeoutMs) || 10000)),
      });
      return { ok: true, page: msg.tab === true && isCheck(page) ? await throughTab(href) : page };
    } catch (err) {
      return { ok: false, code: err?.code === 'verification_required' ? err.code : 'network', name: err?.name, error: err?.message || String(err) };
    }
  };
})();
