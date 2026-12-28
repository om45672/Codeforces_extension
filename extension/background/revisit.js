/**
 * Reminds of problems to revisit: a number on the toolbar icon, and at most one notification a day.
 * The records are written by src/state/practice.js, which also defines what "due" means.
 */
const revisitReminder = (() => {
  const NAME = 'cfse-revisit'; // of the alarm, and what the ids of our notifications start with
  const RECORDS = 'cfse:practice:';
  const SETTINGS = 'cfse:settings';
  const NOTIFIED = 'cfse:revisitNotified';
  const CHECK_EVERY_MINUTES = 180;
  const EARLIEST_HOUR = 8;

  const dayOf = (date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  /** Records that are due, the longest waiting first. */
  const dueOf = (records, today) => records.filter((r) => r?.due && r.due <= today).sort((a, b) => a.due.localeCompare(b.due) || String(a.name).localeCompare(String(b.name)));

  async function loadDue(now) {
    const { local } = chrome.storage;
    const settings = (await local.get(SETTINGS))[SETTINGS];
    if (settings?.revisitReminders === false) return [];
    const keys = (local.getKeys ? await local.getKeys() : Object.keys(await local.get(null))).filter((key) => key.startsWith(RECORDS));
    return keys.length ? dueOf(Object.values(await local.get(keys)), dayOf(now)) : [];
  }

  async function showCount(due) {
    await chrome.action.setBadgeBackgroundColor({ color: '#1c6fd1' });
    await chrome.action.setBadgeTextColor?.({ color: '#ffffff' });
    await chrome.action.setBadgeText({ text: due.length ? String(due.length) : '' });
    await chrome.action.setTitle({ title: due.length ? `CF Side Editor: ${due.length} to revisit` : 'CF Side Editor' });
  }

  async function check(now = new Date()) {
    const due = await loadDue(now);
    await showCount(due);
    const today = dayOf(now);
    if (!due.length || now.getHours() < EARLIEST_HOUR || (await chrome.storage.local.get(NOTIFIED))[NOTIFIED] === today) return;
    await chrome.storage.local.set({ [NOTIFIED]: today });
    const names = due.slice(0, 3).map((r) => `${r.label} ${r.name}`.trim());
    chrome.notifications.create(`${NAME}:${today}`, {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon128.png'),
      title: due.length === 1 ? '1 problem to revisit today' : `${due.length} problems to revisit today`,
      message: due.length > names.length ? `${names.join(', ')} and ${due.length - names.length} more` : names.join(', '),
      silent: true,
    });
  }

  /** Opens the problem that waits longest. With several, the page opens "My practice" on top (see revisit.js). */
  async function open() {
    const due = await loadDue(new Date());
    const target = due.find((r) => /^https:\/\/(([a-z0-9-]+\.)?codeforces\.com|atcoder\.jp)\//i.test(r.url));
    if (!target) return;
    const url = `${target.url.split('#')[0]}${due.length > 1 ? '#cfse-my-practice' : ''}`;
    try {
      const tab = await chrome.tabs.create({ url });
      await chrome.windows.update(tab.windowId, { focused: true });
    } catch {
      await chrome.windows.create({ url }); // no window was open
    }
  }

  async function ensureAlarm() {
    if (!(await chrome.alarms.get(NAME))) await chrome.alarms.create(NAME, { delayInMinutes: 1, periodInMinutes: CHECK_EVERY_MINUTES });
  }

  const quietly = (action) => action().catch((err) => console.warn('[CF Side Editor] revisit:', err));
  const start = () => {
    quietly(ensureAlarm);
    quietly(async () => showCount(await loadDue(new Date())));
  };
  chrome.runtime.onInstalled.addListener(start);
  chrome.runtime.onStartup.addListener(start);
  chrome.alarms.onAlarm.addListener((alarm) => { if (alarm.name === NAME) quietly(check); });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && Object.keys(changes).some((key) => key.startsWith(RECORDS) || key === SETTINGS)) quietly(async () => showCount(await loadDue(new Date())));
  });
  chrome.notifications.onClicked.addListener((id) => {
    if (!id.startsWith(`${NAME}:`)) return;
    chrome.notifications.clear(id);
    quietly(open);
  });

  return { dayOf, dueOf, check, open };
})();
