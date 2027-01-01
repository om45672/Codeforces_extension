importScripts('background/sites.js', 'background/lock.js', 'background/notify.js', 'background/practice.js', 'background/revisit.js', 'background/judge.js', 'background/ocd.js', 'background/engine.js');

const DAEMON_BASE = 'http://127.0.0.1:27125';

let cachedToken = null;
let activeRunAbort = null;
/** The worker opens nothing but web pages, and sends code to nobody but the judges. */
const isSecure = (url) => /^https:\/\//i.test(url || '');
const { isJudge } = self.cfseSites;
const pendingSubmits = new Map();
/** Submit tabs left to the user, by tab id. Stored, as the worker may stop before they are done. */
const handedOverKey = (tabId) => `cfse:handedOver:${tabId}`;

/** The key that install.sh puts beside an unpacked extension. */
async function loadRunnerToken() {
  if (cachedToken) return cachedToken;
  try {
    const res = await fetch(chrome.runtime.getURL('local-token.json'), { cache: 'no-store' });
    if (!res.ok) return '';
    const data = await res.json();
    const token = typeof data?.token === 'string' ? data.token.trim() : '';
    if (token) cachedToken = token;
    return token;
  } catch {
    return '';
  }
}

const RUNNER_KEY = 'cfse:runnerKey';
let ownKey = null;
/** An install from the Chrome Web Store has no such file. It makes its own key, and the command it shows gives it to the runner. */
function loadOwnKey() {
  ownKey ??= (async () => {
    const stored = (await chrome.storage.local.get(RUNNER_KEY))[RUNNER_KEY];
    if (/^[0-9a-f]{32}$/.test(stored)) return stored;
    const key = [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    await chrome.storage.local.set({ [RUNNER_KEY]: key });
    return key;
  })().catch(() => { ownKey = null; return ''; });
  return ownKey;
}

/** Why the runner refused, or null when it did not. */
async function refusalOf(status) {
  if (status !== 401 && status !== 403) return null;
  cachedToken = null;
  return (await loadRunnerToken())
    ? 'Runner token mismatch. Reload the extension in chrome://extensions.'
    : 'The local runner does not know this browser yet. Settings has the command that connects it.';
}

function sendToTab(tabId, message) {
  if (!tabId) return;
  try {
    chrome.tabs.sendMessage(tabId, message, () => {
      void chrome.runtime.lastError;
    });
  } catch {
    // ignore
  }
}

async function daemonFetch(pathname, { method = 'GET', body = null, signal = undefined } = {}) {
  const token = (await loadRunnerToken()) || (await loadOwnKey());

  const headers = { 'X-CFSE-Token': token };
  let encodedBody;
  if (body !== null) {
    headers['Content-Type'] = 'application/json';
    encodedBody = JSON.stringify(body);
  }

  try {
    const res = await fetch(`${DAEMON_BASE}${pathname}`, {
      method,
      headers,
      body: encodedBody,
      cache: 'no-store',
      signal,
    });
    return { ok: true, res };
  } catch (err) {
    if (err?.name === 'AbortError') {
      return { ok: false, aborted: true, error: 'Cancelled' };
    }
    return {
      ok: false,
      hostMissing: true,
      error: 'The local runner does not answer on 127.0.0.1:27125. Settings has the command that starts it.',
    };
  }
}

async function daemonJson(pathname, options) {
  const fetched = await daemonFetch(pathname, options);
  if (!fetched.ok) return fetched;
  const { res } = fetched;
  const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  const refusal = await refusalOf(res.status);
  return refusal ? { ok: false, hostMissing: true, error: refusal } : data;
}

async function handleStreamingRun(tabId, payload, path = '/run') {
  if (activeRunAbort) {
    activeRunAbort.abort();
    activeRunAbort = null;
  }

  const abortController = new AbortController();
  activeRunAbort = abortController;

  const fetched = await daemonFetch(path, {
    method: 'POST',
    body: payload,
    signal: abortController.signal,
  });

  if (!fetched.ok) {
    if (activeRunAbort === abortController) activeRunAbort = null;
    if (fetched.aborted) {
      sendToTab(tabId, {
        type: 'cfse:native-event',
        event: { type: 'run_cancelled', runId: payload.runId },
      });
      return;
    }
    sendToTab(tabId, {
      type: 'cfse:native-event',
      event: { type: 'host_error', runId: payload.runId, error: fetched.error },
    });
    return;
  }

  const { res } = fetched;
  if (!res.ok) {
    if (activeRunAbort === abortController) activeRunAbort = null;
    const refusal = await refusalOf(res.status);
    const errBody = await res.json().catch(() => ({}));
    sendToTab(tabId, {
      type: 'cfse:native-event',
      event: {
        type: 'host_error',
        runId: payload.runId,
        error: refusal || errBody.error || `Runner HTTP ${res.status}`,
      },
    });
    return;
  }

  const reader = res.body?.getReader();
  if (!reader) {
    if (activeRunAbort === abortController) activeRunAbort = null;
    sendToTab(tabId, {
      type: 'cfse:native-event',
      event: { type: 'host_error', runId: payload.runId, error: 'Stream unavailable from runner.' },
    });
    return;
  }

  const decoder = new TextDecoder();
  let buf = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          sendToTab(tabId, { type: 'cfse:native-event', event: JSON.parse(trimmed) });
        } catch {
          // ignore malformed line
        }
      }
    }
    const tail = buf.trim();
    if (tail) {
      try {
        sendToTab(tabId, { type: 'cfse:native-event', event: JSON.parse(tail) });
      } catch {
        // ignore
      }
    }
  } catch (err) {
    if (err?.name === 'AbortError') {
      sendToTab(tabId, {
        type: 'cfse:native-event',
        event: { type: 'run_cancelled', runId: payload.runId },
      });
    } else {
      sendToTab(tabId, {
        type: 'cfse:native-event',
        event: { type: 'host_error', runId: payload.runId, error: err?.message || String(err) },
      });
    }
  } finally {
    if (activeRunAbort === abortController) activeRunAbort = null;
  }
}

function waitForTabComplete(tabId, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.tabs.onRemoved.removeListener(onRemoved);
      reject(new Error('Timed out waiting for the submit page.'));
    }, timeoutMs);

    const onUpdated = (updatedId, changeInfo, tab) => {
      if (updatedId === tabId && changeInfo.status === 'complete') {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(onUpdated);
        chrome.tabs.onRemoved.removeListener(onRemoved);
        resolve(tab);
      }
    };

    const onRemoved = (removedId) => {
      if (removedId === tabId) {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(onUpdated);
        chrome.tabs.onRemoved.removeListener(onRemoved);
        reject(new Error('Submit tab was closed before finishing.'));
      }
    };

    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(onRemoved);
  });
}

/** `languageId` is chosen once more before the click, as AtCoder's page may restore the language used last. */
async function syncAceAndOptionallyClick(tabId, code, shouldClick, useRequestSubmitFallback = false, languageId = '') {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: async (src, clickSubmit, useFallback, language) => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const forms = Array.from(document.querySelectorAll('form'));
        const form =
          forms.find((f) => f.querySelector('#sourceCodeTextarea, textarea[name="source"], #plain-textarea')) ||
          document.querySelector('form.submit-form') ||
          document.querySelector('form[action*="submit"]');
        if (!form) return { ok: false, reason: 'no_form' };

        const ta = form.querySelector('#sourceCodeTextarea, textarea[name="source"], #plain-textarea');
        const syncEditor = () => {
          const languages = language && form.querySelector('#select-lang select.current, #select-lang select[name="data.LanguageId"]');
          if (languages && languages.value !== language) {
            languages.value = language;
            languages.dispatchEvent(new Event('change', { bubbles: true }));
          }
          if (ta) {
            ta.value = src;
            ta.dispatchEvent(new Event('input', { bubbles: true }));
            ta.dispatchEvent(new Event('change', { bubbles: true }));
          }
          const editorEl = document.querySelector('#editor.ace_editor');
          if (editorEl && window.ace && typeof window.ace.edit === 'function') {
            try {
              const ed = window.ace.edit(editorEl);
              ed.setValue(src, -1);
              ed.clearSelection();
            } catch {
              // ignore
            }
          }
        };

        // Wait briefly for ACE to finish attaching if enabled
        if (document.querySelector('#editor')) {
          for (let i = 0; i < 6 && !window.ace; i++) await sleep(120);
        }
        syncEditor();

        if (!clickSubmit) return { ok: true, reason: 'synced' };

        // Do not auto-submit if a challenge widget appeared after load
        const passed = form.querySelector('[name="cf-turnstile-response"]')?.value;
        if (!passed && document.querySelector('.cf-turnstile, .cf-challenge, #challenge-form, #cf-challenge-running')) {
          return { ok: false, reason: 'verification_required' };
        }

        const findBtn = () =>
          document.getElementById('singlePageSubmitButton') ||
          form.querySelector('#submit') ||
          form.querySelector('input[type="submit"][value="Submit"]') ||
          form.querySelector('input.submit[type="submit"]') ||
          form.querySelector('button[type="submit"]') ||
          form.querySelector('input[type="submit"]');

        let btn = findBtn();
        if (!btn) return { ok: false, reason: 'no_button' };

        // Wait briefly if Codeforces keeps the submit button disabled while initializing
        for (let i = 0; i < 12 && btn.disabled; i++) {
          await sleep(100);
          btn = findBtn() || btn;
        }
        if (btn.disabled) {
          return { ok: false, reason: 'button_disabled' };
        }

        // Let editor change handlers settle, then re-verify textarea right before clicking
        await sleep(120);
        syncEditor();

        if (useFallback && typeof form.requestSubmit === 'function') {
          form.requestSubmit(btn);
          return { ok: true, reason: 'requestSubmit', buttonId: btn.id || btn.value || 'submit' };
        }

        btn.click();
        return { ok: true, reason: 'clicked', buttonId: btn.id || btn.value || 'submit' };
      },
      args: [code, shouldClick, useRequestSubmitFallback, languageId],
    });
    return results?.[0]?.result || { ok: true, reason: 'navigated' };
  } catch {
    // If clicking Submit immediately navigates the frame, Chrome rejects executeScript cleanly.
    return { ok: true, reason: 'navigated' };
  }
}

/**
 * AtCoder's submit form carries a Turnstile widget that usually passes by itself. This only waits for it:
 * when it asks for the user, or takes too long, the answer is false and the tab is theirs to finish.
 */
async function waitForTurnstile(tabId, timeoutMs = 12000) {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: async (timeout) => {
      const until = Date.now() + timeout;
      const widget = () => document.querySelector('.form-code-submit :is(.cf-turnstile, .cf-challenge)');
      const passed = () => Boolean(document.querySelector('.form-code-submit [name="cf-turnstile-response"]')?.value);
      while (widget() && !passed() && Date.now() < until) await new Promise((r) => setTimeout(r, 250));
      return !widget() || passed();
    },
    args: [timeoutMs],
  });
  return Boolean(results?.[0]?.result);
}

/** Leaves the tab to the user, and still picks up the submission once they send it. */
async function handOver(tabId, originTabId, job, sent) {
  await chrome.tabs.update(tabId, { active: true });
  if (job.site === 'atcoder') await chrome.storage.session.set({ [handedOverKey(tabId)]: { originTabId, key: job.key, sent } });
}

chrome.tabs.onRemoved.addListener((tabId) => { void chrome.storage.session.remove(handedOverKey(tabId)); });
chrome.tabs.onUpdated.addListener(async (tabId, change, tab) => {
  if (change.status !== 'complete' || !/^https:\/\/atcoder\.jp\/contests\/[^/]+\/submissions\/me/.test(tab.url || '')) return;
  const key = handedOverKey(tabId);
  const from = (await chrome.storage.session.get(key))[key];
  if (!from) return;
  await chrome.storage.session.remove(key);
  const step = await sendSubmitStep(tabId, { phase: 'after_submit', ...from.sent }).catch(() => null);
  if (step?.status !== 'submitted') return;
  sendToTab(from.originTabId, {
    type: 'cfse:submit-event',
    key: from.key,
    event: { status: 'submitted', submissionId: step.submissionId || null, after: from.sent?.after ?? null, skip: from.sent?.skip, message: 'Submitted! Waiting for verdict…' },
  });
});

async function sendSubmitStep(tabId, payload) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['src/submit-autofill.js'],
  });
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, { type: 'cfse:submit-step', ...payload }, (res) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(res);
      }
    });
  });
}

async function handleAutoSubmit(originTabId, job) {
  const openOnly = job.submitMode === 'open';
  const siteName = job.siteName || 'Codeforces';
  const SiteName = siteName[0].toUpperCase() + siteName.slice(1); // to start a sentence with
  let submitTab = null;

  try {
    sendToTab(originTabId, {
      type: 'cfse:submit-event',
      key: job.key,
      event: { status: 'opening', message: 'Opening the submit form…' },
    });

    submitTab = await chrome.tabs.create({
      url: job.submitUrl,
      active: openOnly,
    });
    const tabId = submitTab.id;
    await self.cfseLock.allow(tabId, job.submitUrl);
    pendingSubmits.set(tabId, { originTabId, openOnly });

    await waitForTabComplete(tabId, 25000);
    await new Promise((r) => setTimeout(r, 400));

    const step1 = await sendSubmitStep(tabId, {
      phase: 'fill',
      contestId: job.contestId,
      index: job.index,
      taskId: job.taskId,
      code: job.code,
      programTypeId: job.programTypeId,
      matchPatterns: job.matchPatterns,
      mySubmissionsUrl: job.mySubmissionsUrl,
      autoClick: !openOnly,
    });

    if (!step1) throw new Error('No response from the submit page.');

    // What tells the new submission from older ones. The judge's list may lack the last one that was sent from here
    const before = step1.newestBefore ?? null;
    // With others on their way to the same problem, it is the one after those
    const { after, skip } = job.unlisted || { after: before === null ? null : Math.max(before, job.newestKnown || 0), skip: 0 };
    const sent = { contestId: job.contestId, index: job.index, taskId: job.taskId, after, skip };

    if (step1.status === 'login_required') {
      await chrome.tabs.update(tabId, { active: true });
      pendingSubmits.delete(tabId);
      sendToTab(originTabId, {
        type: 'cfse:submit-event',
        key: job.key,
        event: { status: 'login_required', message: `Please log in to ${siteName} in the opened tab.` },
      });
      return;
    }

    if (step1.status === 'ready_to_click' && job.site === 'atcoder' && !(await waitForTurnstile(tabId))) {
      step1.status = 'verification_required';
    }

    if (step1.status === 'verification_required') {
      await syncAceAndOptionallyClick(tabId, job.code, false);
      await handOver(tabId, originTabId, job, sent);
      pendingSubmits.delete(tabId);
      sendToTab(originTabId, {
        type: 'cfse:submit-event',
        key: job.key,
        event: {
          status: 'verification_required',
          compilers: step1.compilers || [],
          message: `${SiteName} verification required — code is filled in the opened tab, complete it & click Submit.`,
        },
      });
      return;
    }

    if (step1.status === 'prefilled') {
      await syncAceAndOptionallyClick(tabId, job.code, false);
      await handOver(tabId, originTabId, job, sent);
      pendingSubmits.delete(tabId);
      sendToTab(originTabId, {
        type: 'cfse:submit-event',
        key: job.key,
        event: {
          status: 'prefilled',
          compilers: step1.compilers || [],
          chosenCompiler: step1.chosenCompiler,
          message: 'Submit tab opened with code pre-filled.',
        },
      });
      return;
    }

    if (step1.status !== 'ready_to_click') {
      await chrome.tabs.remove(tabId).catch(() => {});
      pendingSubmits.delete(tabId);
      sendToTab(originTabId, {
        type: 'cfse:submit-event',
        key: job.key,
        event: { status: 'error', message: step1.error || 'Could not prepare submission.' },
      });
      return;
    }

    sendToTab(originTabId, {
      type: 'cfse:submit-event',
      key: job.key,
      event: {
        status: 'submitting',
        compilers: step1.compilers || [],
        chosenCompiler: step1.chosenCompiler,
        message: `Submitting${step1.chosenCompiler?.label ? ` (${step1.chosenCompiler.label})` : ''}…`,
      },
    });

    const languageId = job.site === 'atcoder' ? step1.chosenCompiler?.value || '' : '';
    let navigated = false;
    const navPromise = waitForTabComplete(tabId, 20000).then((t) => {
      navigated = true;
      return t;
    });

    const clickRes = await syncAceAndOptionallyClick(tabId, job.code, true, false, languageId);
    if (!clickRes?.ok) {
      pendingSubmits.delete(tabId);
      await handOver(tabId, originTabId, job, sent);
      const reasonMsg = clickRes?.reason === 'verification_required'
        ? `${SiteName} verification required — code is filled in the opened tab.`
        : clickRes?.reason === 'button_disabled'
          ? 'Submit button stayed disabled — please click Submit in the opened tab.'
          : clickRes?.reason === 'no_button'
            ? 'Could not find the Submit button — code is filled in the opened tab.'
            : 'Could not click Submit automatically — please check the opened tab.';
      sendToTab(originTabId, {
        type: 'cfse:submit-event',
        key: job.key,
        event: { status: clickRes?.reason === 'verification_required' ? 'verification_required' : 'error', message: reasonMsg },
      });
      return;
    }

    // If clicking didn't trigger navigation after 2.2s, inspect for inline validation errors or retry via requestSubmit
    const quickCheck = await Promise.race([
      navPromise.then(() => ({ kind: 'navigated' })),
      new Promise((r) => setTimeout(() => r({ kind: 'still_waiting' }), 2200)),
    ]);

    if (quickCheck.kind === 'still_waiting' && !navigated) {
      const check = await sendSubmitStep(tabId, { phase: 'check_errors', ...sent }).catch(() => null);
      if (check?.status === 'submitted') {
        pendingSubmits.delete(tabId);
        await chrome.tabs.remove(tabId).catch(() => {});
        sendToTab(originTabId, {
          type: 'cfse:submit-event',
          key: job.key,
          event: {
            status: 'submitted',
            submissionId: check.submissionId || null,
            after,
            skip,
            handle: check.handle,
            chosenCompiler: step1.chosenCompiler,
            compilers: step1.compilers || [],
            message: 'Submitted! Waiting for verdict…',
          },
        });
        return;
      }
      if (check?.status === 'verification_required') {
        pendingSubmits.delete(tabId);
        await chrome.tabs.update(tabId, { active: true });
        sendToTab(originTabId, {
          type: 'cfse:submit-event',
          key: job.key,
          event: {
            status: 'verification_required',
            message: `${SiteName} verification required — complete it & click Submit in the opened tab.`,
          },
        });
        return;
      }
      if (check?.status === 'error') {
        pendingSubmits.delete(tabId);
        await chrome.tabs.remove(tabId).catch(() => {});
        sendToTab(originTabId, {
          type: 'cfse:submit-event',
          key: job.key,
          event: { status: 'error', message: check.error || `${SiteName} rejected the submission.` },
        });
        return;
      }
      // Retry once using native form.requestSubmit(btn), but not while the judge takes its time to answer: that would send it twice
      if ((await chrome.tabs.get(tabId)).status !== 'loading') await syncAceAndOptionallyClick(tabId, job.code, true, true, languageId);
      await navPromise;
    }

    await new Promise((r) => setTimeout(r, 250));
    const step2 = await sendSubmitStep(tabId, { phase: 'after_submit', ...sent });
    pendingSubmits.delete(tabId);

    if (step2?.status === 'submitted') {
      const subId = step2.submissionId || null;
      if (job.submitMode === 'background_open') {
        const targetUrl = subId
          ? `${job.submissionBaseUrl || ''}/${subId}`
          : step2.url;
        if (subId && isJudge(job.submissionBaseUrl)) {
          await chrome.tabs.update(tabId, { url: targetUrl, active: true }).catch(() => {});
        } else {
          await chrome.tabs.update(tabId, { active: true }).catch(() => {});
        }
      } else {
        await chrome.tabs.remove(tabId).catch(() => {});
      }
      sendToTab(originTabId, {
        type: 'cfse:submit-event',
        key: job.key,
        event: {
          status: 'submitted',
          submissionId: subId,
          after,
          skip,
          handle: step2.handle,
          chosenCompiler: step1.chosenCompiler,
          compilers: step1.compilers || [],
          message: 'Submitted! Waiting for verdict…',
        },
      });
      return;
    }

    if (step2?.status === 'verification_required') {
      await chrome.tabs.update(tabId, { active: true });
      sendToTab(originTabId, {
        type: 'cfse:submit-event',
        key: job.key,
        event: {
          status: 'verification_required',
          message: 'Verification required — please finish in the opened tab.',
        },
      });
      return;
    }

    if (step2?.status === 'error') {
      await chrome.tabs.remove(tabId).catch(() => {});
      sendToTab(originTabId, {
        type: 'cfse:submit-event',
        key: job.key,
        event: {
          status: 'error',
          message: step2.error || `${SiteName} rejected the submission.`,
        },
      });
      return;
    }

    await chrome.tabs.update(tabId, { active: true });
    sendToTab(originTabId, {
      type: 'cfse:submit-event',
      key: job.key,
      event: {
        status: 'error',
        message: 'Unexpected response after submit — please check the opened tab.',
      },
    });
  } catch (err) {
    if (submitTab?.id) {
      pendingSubmits.delete(submitTab.id);
      await chrome.tabs.update(submitTab.id, { active: true }).catch(() => {});
    }
    sendToTab(originTabId, {
      type: 'cfse:submit-event',
      key: job.key,
      event: { status: 'error', message: err?.message || String(err) },
    });
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'cfse:native-ping') {
    const q = msg.refresh ? '?refresh=1' : '';
    Promise.all([daemonJson(`/ping${q}`), self.cfseEngine.isAvailable()]).then(([res, builtin]) => sendResponse({ ...res, builtin }));
    return true;
  }

  // From the compiler inside the extension, for the page that asked
  if (msg.type === 'cfse:engine-event') {
    if (!sender.tab) sendToTab(msg.tabId, { type: 'cfse:native-event', event: msg.event });
    return false;
  }

  if (msg.type === 'cfse:runner-pair') {
    loadRunnerToken()
      .then(async (token) => (token ? '' : `${chrome.runtime.id}:${await loadOwnKey()}`))
      .then((pair) => sendResponse({ pair }));
    return true;
  }

  if (msg.type === 'cfse:native-save-templates') {
    daemonJson('/templates/save', { method: 'POST', body: { templates: msg.templates } }).then(sendResponse);
    return true;
  }

  if (msg.type === 'cfse:native-load-templates') {
    daemonJson('/templates/load').then(sendResponse);
    return true;
  }

  if (msg.type === 'cfse:native-save-solution') {
    daemonJson('/solution/save', {
      method: 'POST',
      body: { directory: msg.directory, fileName: msg.fileName, code: msg.code },
    }).then(sendResponse);
    return true;
  }

  if (msg.type === 'cfse:headers-list') {
    daemonJson('/headers/list').then(sendResponse);
    return true;
  }

  if (msg.type === 'cfse:headers-read') {
    daemonJson(`/headers/read?name=${encodeURIComponent(msg.name || '')}`).then(sendResponse);
    return true;
  }

  if (msg.type === 'cfse:headers-save') {
    daemonJson('/headers/save', {
      method: 'POST',
      body: { name: msg.name, content: msg.content },
    }).then(sendResponse);
    return true;
  }

  if (msg.type === 'cfse:headers-delete') {
    daemonJson('/headers/delete', {
      method: 'POST',
      body: { name: msg.name },
    }).then(sendResponse);
    return true;
  }

  if (msg.type === 'cfse:snippets-save') {
    daemonJson('/snippets/save', {
      method: 'POST',
      body: { packs: msg.packs },
    }).then(sendResponse);
    return true;
  }

  if (msg.type === 'cfse:snippets-load') {
    daemonJson('/snippets/load').then(sendResponse);
    return true;
  }

  if (msg.type === 'cfse:daemon' || msg.type === 'cfse:daemon-stream') {
    if (!/^(\/[a-z-]+)+(\?[^#]*)?$/.test(msg.path || '')) {
      sendResponse({ ok: false, error: 'Unknown request' });
      return false;
    }
    if (msg.builtin) {
      self.cfseEngine.request(msg.path, msg.body, sender.tab?.id).then(sendResponse);
      return true;
    }
    if (msg.type === 'cfse:daemon-stream') {
      void handleStreamingRun(sender.tab?.id, msg.body, msg.path);
      sendResponse({ ok: true });
      return false;
    }
    daemonJson(msg.path, msg.body ? { method: 'POST', body: msg.body } : undefined).then(sendResponse);
    return true;
  }

  // Registered by the scripts in background/
  const handler = self.cfseHandlers[msg.type];
  if (handler) {
    Promise.resolve(handler(msg, sender)).then(sendResponse, (err) => sendResponse({ ok: false, error: err?.message || String(err) }));
    return true;
  }

  if (msg.type === 'cfse:native-run') {
    const tabId = sender.tab?.id;
    if (msg.builtin) {
      self.cfseEngine.request('/run', msg.payload, tabId).then(sendResponse);
      return true;
    }
    void handleStreamingRun(tabId, msg.payload);
    sendResponse({ ok: true, id: msg.payload?.runId });
    return false;
  }

  if (msg.type === 'cfse:native-cancel') {
    if (activeRunAbort) {
      activeRunAbort.abort();
      activeRunAbort = null;
    }
    void self.cfseEngine.cancel();
    daemonJson('/cancel', { method: 'POST', body: {} }).then(sendResponse);
    return true;
  }

  if (msg.type === 'cfse:complete') {
    daemonJson('/complete', {
      method: 'POST',
      body: {
        language: msg.language,
        code: msg.code,
        line: msg.line,
        character: msg.character,
        cppStd: msg.cppStd,
      },
    }).then(sendResponse);
    return true;
  }

  if (msg.type === 'cfse:lint') {
    if (msg.builtin) {
      self.cfseEngine.request('/lint', { language: msg.language, code: msg.code, settings: { cppStd: msg.cppStd, ...msg.settings } }).then(sendResponse);
      return true;
    }
    daemonJson('/lint', {
      method: 'POST',
      body: {
        language: msg.language,
        code: msg.code,
        cppStd: msg.cppStd,
      },
    }).then(sendResponse);
    return true;
  }

  if (msg.type === 'cfse:submit') {
    const originTabId = sender.tab?.id;
    if (!originTabId) {
      sendResponse({ ok: false, error: 'Missing origin tab' });
      return false;
    }
    if (!isJudge(msg.job?.submitUrl)) {
      sendResponse({ ok: false, error: 'This is not the submit page of a judge' });
      return false;
    }
    void handleAutoSubmit(originTabId, msg.job);
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === 'cfse:open-url') {
    if (!isSecure(msg.url)) {
      sendResponse({ ok: false });
      return false;
    }
    chrome.tabs.create({ url: msg.url, active: true });
    sendResponse({ ok: true });
    return false;
  }
});

chrome.commands.onCommand.addListener((command) => {
  if (command === 'toggle-editor') {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs?.[0];
      if (tab?.id) sendToTab(tab.id, { type: 'cfse:toggle-panel' });
    });
  }
});
