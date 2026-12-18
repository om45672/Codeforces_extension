/**
 * Runs inside Codeforces /submit, /my, and /status tabs opened by the background
 * worker solely when the user clicks Submit inside the side editor.
 */
(() => {
  if (window.__cfseSubmitHelperActive) return;
  window.__cfseSubmitHelperActive = true;

  function detectVerificationChallenge() {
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
    const els = document.querySelectorAll('form.submit-form .error, span.error, .field-error, .for__source .error');
    const msgs = [];
    for (const el of els) {
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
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
      return /\/(my|status)\/?$/.test(p);
    } catch {
      return false;
    }
  }

  function extractLatestSubmissionId() {
    const row = document.querySelector('table.status-frame-datatable tr[data-submission-id]');
    return row ? row.getAttribute('data-submission-id') : null;
  }

  function extractCompilerOptions() {
    const select = document.querySelector('select[name="programTypeId"]');
    if (!select) return [];
    return Array.from(select.options)
      .map((o) => ({ value: String(o.value), label: (o.textContent || '').trim() }))
      .filter((o) => o.value && o.label);
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || msg.type !== 'cfse:submit-step') return;

    const handle = async () => {
      const url = location.href;

      if (/\/enter\/?(\?|$)/.test(url)) {
        return { status: 'login_required', url };
      }

      if (msg.phase === 'check_errors') {
        if (isStatusPage(url)) {
          return { status: 'submitted', submissionId: extractLatestSubmissionId(), url };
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
        return { status: 'error', error: 'Submit form not found on Codeforces page. Make sure you are logged in.', url };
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
      const langSelect = form.querySelector('select[name="programTypeId"]');
      const chosenCompiler = setSelectValue(langSelect, msg.programTypeId, msg.matchPatterns);

      // Fill source textarea
      const textarea = form.querySelector('#sourceCodeTextarea, textarea[name="source"]');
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
