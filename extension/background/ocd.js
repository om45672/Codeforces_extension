/**
 * Tells the OCD site about solutions accepted on the judges' own pages. They wait in a stored list until the site has
 * confirmed or refused them. This worker sends them, and so does any page of the site when it opens (src/ocd/bridge.js),
 * as its requests carry the login even where a browser keeps cookies from the worker. Whoever sends an item takes it first.
 *
 * Nothing is kept or sent before a page of the site has asked for the extension, which it only does for its own users.
 */
self.cfseHandlers ??= {};

(() => {
  const { ocd: SITES, patterns, isJudge, isOcd, pageOf, originOf } = self.cfseSites;
  const USED = 'cfse:ocd'; // { site, at }: the OCD site this person uses
  const QUEUE = 'cfse:ocdQueue'; // [{ report, addedAt, tries, nextAt, takenUntil, unheard }]
  const SETTINGS = 'cfse:settings';
  const ALARM = 'cfse-ocd-reports';
  const MINUTE_MS = 60 * 1000;
  const KEEP_MS = 48 * 60 * MINUTE_MS;
  const LONGEST_PAUSE_MS = 3 * 60 * MINUTE_MS;
  const TAKEN_MS = 3 * MINUTE_MS;
  const POST_TIMEOUT_MS = 20000;
  const MOST = 60;
  const BATCH = 5;

  const read = async (key) => (await chrome.storage.local.get(key))[key];
  const keyOf = (report) => `${report.platform}:${report.submission_id}`;

  const PROBLEM_ID = { Codeforces: /^\d{1,7}[A-Z]\d{0,2}$/, AtCoder: /^[a-z0-9_-]{1,80}\/[a-z0-9_-]{1,80}$/ };
  /** A report with nothing in it but what belongs there, or null. */
  function cleanReport(report) {
    const { platform, problem_id: problemId, submission_id: submissionId } = report || {};
    if (!Object.hasOwn(PROBLEM_ID, platform) || !PROBLEM_ID[platform].test(problemId) || !/^\d{1,20}$/.test(submissionId)) return null;
    return { platform, problem_id: problemId, submission_id: String(submissionId), verdict: 'AC' };
  }

  // ---- The list. One change at a time, or two would undo each other. ----

  let line = Promise.resolve();
  function change(task) {
    const mine = line.then(async () => {
      const now = Date.now();
      const queue = ((await read(QUEUE)) || []).filter((item) => now - item.addedAt < KEEP_MS);
      const answer = await task(queue, now);
      await chrome.storage.local.set({ [QUEUE]: queue.slice(-MOST) });
      await setAlarm(queue, now);
      return answer;
    });
    line = mine.catch(() => {});
    return mine;
  }

  async function setAlarm(queue, now) {
    if (!queue.length) await chrome.alarms.clear(ALARM);
    else await chrome.alarms.create(ALARM, { when: Math.max(now + MINUTE_MS / 2, Math.min(...queue.map((i) => Math.max(i.nextAt, i.takenUntil)))) });
  }

  /** The site to report to, or '' when this person does not use it or does not want that. */
  async function siteInUse() {
    const [used, settings] = [await read(USED), await read(SETTINGS)];
    return settings?.reportToOcd !== false && SITES.includes(used?.site) ? used.site : '';
  }

  /** Hands out reports that nobody else is sending. A page that opens also gets those the site could not be reached for. */
  const take = (byPage = false) => change(async (queue, now) => {
    if (!(await siteInUse())) {
      queue.length = 0;
      return [];
    }
    const due = queue.filter((i) => i.takenUntil <= now && (i.nextAt <= now || (byPage && i.unheard))).slice(0, BATCH);
    for (const item of due) Object.assign(item, { takenUntil: now + TAKEN_MS, tries: item.tries + 1 });
    return due.map((item) => item.report);
  });

  /** What to do after an answer: 'done', 'later' for a judge whose data lags, or 'unheard' when the site did not take it in. */
  function outcomeOf({ status, body }) {
    if (status >= 200 && status < 300) return ['confirmed', 'rejected'].includes(body?.status) ? 'done' : body?.status === 'waiting' ? 'later' : 'unheard';
    return [401, 403, 408, 429].includes(status) || status < 400 || status >= 500 ? 'unheard' : 'done';
  }

  /** `answers` are { key, status, body } with status 0 for no answer. Resolves to how many tasks they completed. */
  const settle = (answers) => change((queue, now) => {
    let completed = 0;
    for (const answer of answers) {
      const at = queue.findIndex((item) => keyOf(item.report) === answer.key);
      if (at < 0) continue;
      const outcome = outcomeOf(answer);
      if (outcome === 'done') {
        queue.splice(at, 1);
        completed += Math.max(0, Math.trunc(Number(answer.body?.completed)) || 0);
      } else {
        const pause = Math.min(LONGEST_PAUSE_MS, MINUTE_MS * 2 ** (queue[at].tries - 1));
        Object.assign(queue[at], { takenUntil: 0, nextAt: now + pause, unheard: outcome === 'unheard' });
      }
    }
    return completed;
  });

  // ---- Sending ----

  async function post(site, report) {
    try {
      const res = await fetch(`${site}/api/submissions`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(report),
        signal: AbortSignal.timeout(POST_TIMEOUT_MS),
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    } catch {
      return { status: 0, body: null };
    }
  }

  async function sendAll() {
    let completed = 0;
    for (;;) {
      const reports = await take();
      if (!reports.length) break;
      const site = await siteInUse();
      const answers = [];
      for (const report of reports) {
        const last = answers.at(-1);
        // Without a connection or a login, the others need not be tried.
        const answer = last && [0, 401, 403].includes(last.status) ? last : await post(site, report);
        answers.push({ ...answer, key: keyOf(report) });
      }
      completed += await settle(answers);
    }
    if (completed) {
      for (const tab of await chrome.tabs.query({ url: patterns })) chrome.tabs.sendMessage(tab.id, { type: 'cfse:ocd-synced', completed }).catch(() => {});
    }
    return completed;
  }

  // ---- Messages ----

  /** A page of the site asked whether the extension is there. */
  self.cfseHandlers['cfse:ocd-hello'] = async (_msg, sender) => {
    const from = pageOf(sender);
    if (!isOcd(from)) return { ok: false };
    const site = originOf(from);
    if ((await read(USED))?.site !== site) await chrome.storage.local.set({ [USED]: { site, at: Date.now() } });
    return { ok: true };
  };

  /** The page went to a problem without being loaded, so the manifest did not bring what opens one. Loading it would end full screen. */
  self.cfseHandlers['cfse:ocd-solve'] = async (_msg, sender) => {
    if (!isOcd(pageOf(sender)) || !sender.documentId) return { ok: false };
    await chrome.scripting.executeScript({ target: { tabId: sender.tab.id, documentIds: [sender.documentId] }, files: ['dist/content.js'], injectImmediately: true });
    return { ok: true };
  };

  /** An accepted verdict on a judge's own page. Answers once the site was told, or could not be. */
  self.cfseHandlers['cfse:ocd-solved'] = async (msg, sender) => {
    const report = isJudge(pageOf(sender)) && cleanReport(msg.report);
    if (!report || !(await siteInUse())) return { ok: false };
    await change((queue, now) => {
      if (!queue.some((item) => keyOf(item.report) === keyOf(report))) queue.push({ report, addedAt: now, tries: 0, nextAt: now, takenUntil: 0, unheard: false });
    });
    return { ok: true, completed: await sendAll() };
  };

  self.cfseHandlers['cfse:ocd-take'] = async (_msg, sender) => {
    const from = pageOf(sender);
    const allowed = isOcd(from) && originOf(from) === (await siteInUse());
    return { ok: allowed, reports: allowed ? await take(true) : [] };
  };

  self.cfseHandlers['cfse:ocd-results'] = async (msg, sender) => {
    if (!isOcd(pageOf(sender)) || !Array.isArray(msg.answers)) return { ok: false };
    const answers = msg.answers.map((a) => ({ key: String(a?.key), status: Number(a?.status) || 0, body: a?.body }));
    return { ok: true, completed: await settle(answers) };
  };

  chrome.alarms.onAlarm.addListener((alarm) => { if (alarm.name === ALARM) sendAll().catch((err) => console.warn('[CF Side Editor] OCD:', err)); });
  // Chrome may forget alarms when it is closed.
  chrome.runtime.onStartup.addListener(() => { change(() => {}).catch(() => {}); });
})();
