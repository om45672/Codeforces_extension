/**
 * Keeps somebody in a contest of the OCD site: while it runs, other tabs send them back to it. The page asks for that after
 * they agreed to it, and it ends with the contest, when they finish early, or when they close the tab.
 *
 * Only tabs are in reach. Other programs and devices are not, so the site also counts how long somebody was away.
 * Tabs the extension needs them in, to sign in on a judge or to pass a check, stay open for just that.
 */
self.cfseHandlers ??= {};

self.cfseLock = (() => {
  const { isOcd, isJudge, pageOf, originOf } = self.cfseSites;
  const LOCK = 'cfse:ocdLock'; // { tabId, id, endsAt, home, allowed: { [tab id]: address it was opened with } }
  const LONGEST_MS = 8 * 24 * 60 * 60 * 1000;
  const SIGN_IN = { Codeforces: 'https://codeforces.com/enter', AtCoder: 'https://atcoder.jp/login' };
  /** Where a judge lets people sign in, submit and prove that they are no robot. */
  const NEEDED = /^\/(?:.*\/)?(?:enter|login|register|submit)(?:\/|$)/;
  /** Chrome refuses to switch tabs while one is being dragged. */
  const TRIES = 10;
  const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

  const read = async () => {
    const lock = (await chrome.storage.session.get(LOCK))[LOCK];
    if (!lock || lock.endsAt > Date.now()) return lock || null;
    await chrome.storage.session.remove(LOCK);
    return null;
  };

  // One change at a time, or two would undo each other.
  let line = Promise.resolve();
  function change(task) {
    const mine = line.then(async () => {
      const lock = await read();
      const { next, answer } = await task(lock);
      if (next === null) await chrome.storage.session.remove(LOCK);
      else if (next) await chrome.storage.session.set({ [LOCK]: next });
      return answer;
    });
    line = mine.catch(() => {});
    return mine;
  }

  const tabOf = (tabId) => chrome.tabs.get(tabId).catch(() => null);
  const tell = (lock, event) => chrome.tabs.sendMessage(lock.tabId, { type: 'cfse:ocd-lock-event', event }).catch(() => {});

  /** Whether a tab that was opened for them is still what it was opened for. */
  function isNeeded(url, openedWith) {
    if (!url || url === 'about:blank') return true; // still opening
    if (!isJudge(url)) return false;
    const { pathname } = new URL(url);
    return NEEDED.test(pathname) || pathname === new URL(openedWith).pathname;
  }

  /** `quiet`: they were allowed to be there, so nobody hears of it. */
  async function bringBack(lock, windowId, { quiet = false } = {}) {
    for (let i = 0; i < TRIES; i += 1) {
      try {
        const tab = await chrome.tabs.update(lock.tabId, { active: true });
        // Not when Chrome is behind another program: that would pull them out of it.
        const from = await chrome.windows.get(windowId).catch(() => null);
        if (from?.focused && tab.windowId !== windowId) await chrome.windows.update(tab.windowId, { focused: true });
        if (!quiet) await tell(lock, 'blocked');
        return;
      } catch {
        await wait(100);
      }
    }
  }

  async function onShown(tabId, windowId) {
    const lock = await read();
    if (!lock || tabId === lock.tabId) return;
    if (!(await tabOf(lock.tabId))) {
      await release(lock.tabId);
      return;
    }
    const openedWith = lock.allowed[tabId];
    const tab = openedWith && await tabOf(tabId);
    if (!openedWith) await bringBack(lock, windowId);
    else if (!isNeeded(tab?.url, openedWith)) {
      // Done before they saw it, as with the sign-in page of somebody who is signed in. Only once, or it would be a way out
      await forget(tabId);
      await bringBack(lock, windowId, { quiet: true });
    }
    // Back in the contest by now: the page would take it for the next time they leave
    else if (tab?.active !== false) await tell(lock, 'excused');
  }

  const release = (tabId) => change((lock) => ({ next: lock?.tabId === tabId ? null : undefined }));

  /** A tab this extension opened for them. They may be in it while it shows what it was opened for. */
  const allow = (tabId, url) => change((lock) => ({ next: lock ? { ...lock, allowed: { ...lock.allowed, [tabId]: url } } : undefined }));

  const forget = (tabId) => change((lock) => {
    if (!lock) return {};
    const { [tabId]: _done, ...allowed } = lock.allowed;
    return { next: { ...lock, allowed } };
  });

  chrome.tabs.onActivated.addListener(({ tabId, windowId }) => { void onShown(tabId, windowId); });
  chrome.windows.onFocusChanged.addListener(async (windowId) => {
    if (windowId === chrome.windows.WINDOW_ID_NONE || !(await read())) return;
    const [tab] = await chrome.tabs.query({ active: true, windowId }).catch(() => []);
    if (tab) await onShown(tab.id, windowId);
  });
  chrome.tabs.onUpdated.addListener(async (tabId, { url, status }, tab) => {
    if (!url && status !== 'loading') return;
    const lock = await read();
    if (!lock) return;
    if (tabId === lock.tabId) {
      // Addresses the extension has no access to are not told, and those are not the site's.
      if (!isOcd(tab.url)) await chrome.tabs.update(tabId, { url: lock.home }).catch(() => {});
      return;
    }
    // They are done in it, or went on to look around.
    if (lock.allowed[tabId] && tab.active && !isNeeded(tab.url, lock.allowed[tabId])) await bringBack(lock, tab.windowId, { quiet: true });
  });
  chrome.tabs.onRemoved.addListener((tabId) => { void release(tabId); });

  /** `{ ok }`, or `{ ok: false, reason: 'other_tab' }` when they are in a contest in another tab. */
  self.cfseHandlers['cfse:ocd-lock'] = async ({ id, endsAt }, sender) => {
    const from = pageOf(sender);
    const now = Date.now();
    if (!isOcd(from) || !Number.isSafeInteger(id) || id < 1 || !(endsAt > now) || endsAt > now + LONGEST_MS) return { ok: false, reason: 'refused' };
    const tabId = sender.tab.id;
    return change(async (lock) => {
      if (lock && lock.tabId !== tabId && (await tabOf(lock.tabId))) return { answer: { ok: false, reason: 'other_tab' } };
      const allowed = lock?.tabId === tabId ? lock.allowed : {};
      return { next: { tabId, id, endsAt, home: `${originOf(from)}/rounds/${id}`, allowed }, answer: { ok: true } };
    });
  };

  self.cfseHandlers['cfse:ocd-unlock'] = async (_msg, sender) => {
    if (!isOcd(pageOf(sender))) return { ok: false };
    await release(sender.tab.id);
    return { ok: true };
  };

  self.cfseHandlers['cfse:ocd-sign-in'] = async ({ platform }, sender) => {
    if (!isOcd(pageOf(sender)) || !Object.hasOwn(SIGN_IN, platform)) return { ok: false };
    const url = SIGN_IN[platform];
    const tab = await chrome.tabs.create({ url, active: false });
    await allow(tab.id, url);
    await chrome.tabs.update(tab.id, { active: true });
    return { ok: true };
  };

  return { allow };
})();
