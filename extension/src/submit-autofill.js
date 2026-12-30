/**
 * Runs inside the submit and status tabs of Codeforces and AtCoder, opened by the background
 * worker solely when the user clicks Submit inside the side editor.
 */
(() => {
  if (window.__cfseSubmitHelperActive) return;
  window.__cfseSubmitHelperActive = true;

  const onAtCoder = location.hostname === 'atcoder.jp';
  const siteName = onAtCoder ? 'AtCoder' : 'Codeforces';
  const LANGUAGE_SELECT = onAtCoder ? '#select-lang select.current, #select-lang select[name="data.LanguageId"]' : 'select[name="programTypeId"]';
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function detectVerificationChallenge() {
    // AtCoder's form always has a Turnstile widget. The background worker waits for it to pass before submitting.
    if (onAtCoder && document.querySelector('.form-code-submit')) return { required: false, reason: '' };
    const widget = document.querySelector('.cf-turnstile, #challenge-form, #cf-challenge-running');
    if (widget) {
      return { required: true, reason: widget.className || widget.id || 'challenge_widget' };
    }
    const iframes = document.querySelectorAll('iframe');
    for (const f of iframes) {
      const src = (f.getAttribute('src') || '').toLowerCase();
      if (
        src.includes('challenges.cloudflare') ||
        src.includes('turnstile') ||
        src.includes('recaptcha') ||
        src.includes('hcaptcha')
      ) {
        return { required: true, reason: 'challenge_iframe' };
      }
    }
    return { required: false, reason: '' };
  }

  function findSubmitForm() {
    if (onAtCoder) return document.querySelector('.form-code-submit');
    const forms = Array.from(document.querySelectorAll('form'));
    // Prefer the form that actually contains the source textarea
    const withSource = forms.find((f) => f.querySelector('#sourceCodeTextarea, textarea[name="source"]'));
    if (withSource) return withSource;
    return (
      document.querySelector('form.submit-form') ||
      document.querySelector('form[action*="submit"]') ||
      null
    );
  }

  function collectErrors() {
    const els = document.querySelectorAll(onAtCoder ? '#main-container .alert-danger' : 'form.submit-form .error, span.error, .field-error, .for__source .error');
    const msgs = [];
    for (const el of els) {
      const t = (el.textContent || '').replace(/\s+/g, ' ').replace(/^\s*×\s*/, '').trim();
      if (t && !msgs.includes(t)) msgs.push(t);
    }
    return msgs;
  }

  function setSelectValue(select, targetValue, matchPatterns) {
    if (!select) return null;
    if (targetValue) {
      const exact = Array.from(select.options).find((o) => String(o.value) === String(targetValue));
      if (exact) {
        select.value = exact.value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        return { value: exact.value, label: exact.textContent?.trim() || '' };
      }
    }
    if (Array.isArray(matchPatterns)) {
      for (const pat of matchPatterns) {
        const re = new RegExp(pat, 'i');
        const found = Array.from(select.options).find((o) => re.test(o.textContent || ''));
        if (found) {
          select.value = found.value;
          select.dispatchEvent(new Event('change', { bubbles: true }));
          return { value: found.value, label: found.textContent?.trim() || '' };
        }
      }
    }
    return null;
  }

  function isStatusPage(urlStr) {
    try {
      const p = new URL(urlStr).pathname;
      return (onAtCoder ? /\/submissions\/me\/?$/ : /\/(my|status)\/?$/).test(p);
    } catch {
      return false;
    }
  }

  function extractLatestSubmissionId() {
    if (onAtCoder) {
      // The language of a row can link to "/submissions/me?…" as well, so only a link with a number counts.
      const links = [...document.querySelectorAll('table tbody a[href*="/submissions/"]')];
      return links.map((a) => a.getAttribute('href').match(/\/submissions\/(\d+)/)?.[1]).find(Boolean) || null;
    }
    const row = document.querySelector('table.status-frame-datatable tr[data-submission-id]');
    return row ? row.getAttribute('data-submission-id') : null;
  }

  /** With the name, Codeforces' public API can be asked for the verdict. The page of the problem may be older than the login. */
  function signedInAs() {
    const link = onAtCoder ? null : document.querySelector('#header .lang-chooser a[href^="/profile/"]');
    return link ? decodeURIComponent(link.getAttribute('href').split(/[/?#]/)[2]) : null;
  }

  function extractCompilerOptions() {
    const select = document.querySelector(LANGUAGE_SELECT);
    if (!select) return [];
    return Array.from(select.options)
      .map((o) => ({ value: String(o.value), label: (o.textContent || '').trim() }))
      .filter((o) => o.value && o.label);
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || msg.type !== 'cfse:submit-step') return;

    const handle = async () => {
      const url = location.href;

      if (/\/(enter|login)\/?(\?|$)/.test(url)) {
        return { status: 'login_required', url };
      }

      if (msg.phase === 'check_errors') {
        if (isStatusPage(url)) {
          return { status: 'submitted', submissionId: extractLatestSubmissionId(), handle: signedInAs(), url };
        }
        const challenge = detectVerificationChallenge();
        if (challenge.required) {
          return { status: 'verification_required', reason: challenge.reason, url };
        }
        const errs = collectErrors();
        if (errs.length > 0) {
          return { status: 'error', error: errs.join(' · '), url };
        }
        return { status: 'pending', url };
      }

      if (msg.phase === 'after_submit') {
        if (isStatusPage(url)) {
          return {
            status: 'submitted',
            submissionId: extractLatestSubmissionId(),
            handle: signedInAs(),
            url,
          };
        }
        const challenge = detectVerificationChallenge();
        if (challenge.required) {
          return { status: 'verification_required', reason: challenge.reason, url };
        }
        const errs = collectErrors();
        if (errs.length > 0) {
          return { status: 'error', error: errs.join(' · '), url };
        }
        return { status: 'unknown', url };
      }

      // Phase: 'fill'
      const form = findSubmitForm();
      if (!form) {
        const challenge = detectVerificationChallenge();
        if (challenge.required) {
          return { status: 'verification_required', reason: challenge.reason, url };
        }
        return { status: 'error', error: collectErrors().join(' · ') || `Submit form not found on the ${siteName} page. Make sure you are logged in${onAtCoder ? ' and registered for the contest' : ''}.`, url };
      }

      const taskSelect = onAtCoder && form.querySelector('#select-task');
      if (taskSelect && taskSelect.value !== msg.taskId) {
        if (![...taskSelect.options].some((o) => o.value === msg.taskId)) {
          return { status: 'error', error: `AtCoder does not offer ${msg.taskId} on its submit page.`, url };
        }
        taskSelect.value = msg.taskId;
        taskSelect.dispatchEvent(new Event('change', { bubbles: true }));
        await sleep(200); // the site swaps in the languages of this task
      }

      const compilers = extractCompilerOptions();

      // Fill problem selector / input
      const problemCodeInput = form.querySelector('input[name="submittedProblemCode"]');
      const problemIndexSelect = form.querySelector('select[name="submittedProblemIndex"]');
      const problemIndexInput = form.querySelector('input[name="submittedProblemIndex"]');

      if (problemCodeInput) {
        problemCodeInput.value = `${msg.contestId}${msg.index}`;
        problemCodeInput.dispatchEvent(new Event('input', { bubbles: true }));
        problemCodeInput.dispatchEvent(new Event('change', { bubbles: true }));
        problemCodeInput.dispatchEvent(new Event('blur', { bubbles: true }));
      } else if (problemIndexSelect) {
        const target = String(msg.index).toUpperCase();
        const opt = Array.from(problemIndexSelect.options).find(
          (o) => String(o.value).toUpperCase() === target
        );
        if (opt) {
          problemIndexSelect.value = opt.value;
          problemIndexSelect.dispatchEvent(new Event('change', { bubbles: true }));
        }
      } else if (problemIndexInput) {
        problemIndexInput.value = msg.index;
      }

      // Select compiler
      const langSelect = form.querySelector(LANGUAGE_SELECT);
      const chosenCompiler = setSelectValue(langSelect, msg.programTypeId, msg.matchPatterns);
      if (onAtCoder && !chosenCompiler) {
        return { status: 'error', error: 'AtCoder has no matching language for this task. Pick one in Settings, Submitting.', url };
      }

      // Fill source textarea
      const textarea = form.querySelector('#sourceCodeTextarea, textarea[name="source"], #plain-textarea');
      if (textarea) {
        textarea.value = msg.code;
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
        textarea.dispatchEvent(new Event('change', { bubbles: true }));
      }

      const aceActive = Boolean(
        document.querySelector('#toggleEditorCheckbox')?.checked ||
        document.querySelector('#editor.ace_editor')
      );

      // Never bypass a real verification challenge / Turnstile gate
      const challenge = detectVerificationChallenge();
      if (challenge.required) {
        return {
          status: 'verification_required',
          reason: challenge.reason,
          compilers,
          chosenCompiler,
          aceActive,
          url,
        };
      }

      if (!msg.autoClick) {
        return {
          status: 'prefilled',
          compilers,
          chosenCompiler,
          aceActive,
          url,
        };
      }

      return {
        status: 'ready_to_click',
        compilers,
        chosenCompiler,
        aceActive,
        url,
      };
    };

    handle()
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ status: 'error', error: err?.message || String(err) }));
    return true;
  });
})();
