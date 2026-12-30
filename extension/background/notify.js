/** `cfseHandlers[type] = (msg, sender) => answer`, a promise or not. The answer goes back to the page. */
self.cfseHandlers ??= {};

/**
 * Notifications about verdicts. The id says which tab to go back to and where the submission is, so
 * a click works after Chrome has stopped this worker and forgotten everything else.
 */
(() => {
  const NOTE_PREFIX = 'cfse-verdict';
  const noteId = (tabId, url) => [NOTE_PREFIX, tabId, url].join('|');
  const siteOf = (url) => /^https:\/\/(?:[a-z0-9-]+\.)*(codeforces\.com|atcoder\.jp)\//.exec(url || '')?.[1] || '';

  async function clearNotes(tabId) {
    const ids = Object.keys(await chrome.notifications.getAll()).filter((id) => id.startsWith(noteId(tabId, '')));
    await Promise.all(ids.map((id) => chrome.notifications.clear(id)));
  }

  self.cfseHandlers['cfse:notify'] = async ({ title, message, url }, sender) => {
    const tabId = sender.tab?.id;
    if (!tabId) return { ok: false };
    await clearNotes(tabId);
    await chrome.notifications.create(noteId(tabId, siteOf(url) ? url : ''), {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon128.png'),
      title: String(title),
      message: String(message || ''),
    });
    return { ok: true };
  };

  self.cfseHandlers['cfse:notify-clear'] = async (_msg, sender) => {
    await clearNotes(sender.tab?.id);
    return { ok: true };
  };

  chrome.notifications.onClicked.addListener(async (id) => {
    const [prefix, tabId, url] = id.split('|');
    if (prefix !== NOTE_PREFIX) return;
    chrome.notifications.clear(id);
    const tab = await chrome.tabs.get(Number(tabId)).catch(() => null);
    // The tab may be closed, or its number may belong to another page since Chrome was started again.
    if (tab && (!url || siteOf(tab.url) === siteOf(url) || self.cfseSites.isOcd(tab.url))) {
      await chrome.tabs.update(tab.id, { active: true });
      await chrome.windows.update(tab.windowId, { focused: true });
    } else if (url) {
      await chrome.tabs.create({ url });
    }
  });
})();
