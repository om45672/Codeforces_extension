/**
 * Fetches live compiler options from the Codeforces submit page (read-only GET).
 */
export async function fetchCfCompilers(submitUrl) {
  try {
    const res = await fetch(submitUrl, { credentials: 'include' });
    if (!res.ok) return [];
    const html = await res.text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const select = doc.querySelector('select[name="programTypeId"]');
    if (!select) return [];
    return Array.from(select.options)
      .map((opt) => ({
        value: String(opt.value),
        label: (opt.textContent || '').trim(),
      }))
      .filter((o) => o.value && o.label);
  } catch {
    return [];
  }
}

export function formatVerdictLabel(verdict, passedTestCount) {
  const testNum = Number.isFinite(passedTestCount) ? passedTestCount + 1 : null;
  switch (verdict) {
    case 'OK':
      return { short: 'AC', label: 'Accepted', cls: 'ac', terminal: true };
    case 'WRONG_ANSWER':
      return { short: 'WA', label: testNum ? `Wrong answer on test ${testNum}` : 'Wrong answer', cls: 'wa', terminal: true };
    case 'TIME_LIMIT_EXCEEDED':
      return { short: 'TLE', label: testNum ? `Time limit exceeded on test ${testNum}` : 'Time limit exceeded', cls: 'tle', terminal: true };
    case 'MEMORY_LIMIT_EXCEEDED':
      return { short: 'MLE', label: testNum ? `Memory limit exceeded on test ${testNum}` : 'Memory limit exceeded', cls: 'mle', terminal: true };
    case 'RUNTIME_ERROR':
      return { short: 'RE', label: testNum ? `Runtime error on test ${testNum}` : 'Runtime error', cls: 're', terminal: true };
    case 'COMPILATION_ERROR':
      return { short: 'CE', label: 'Compilation error', cls: 'ce', terminal: true };
    case 'IDLENESS_LIMIT_EXCEEDED':
      return { short: 'ILE', label: testNum ? `Idleness limit exceeded on test ${testNum}` : 'Idleness limit exceeded', cls: 'tle', terminal: true };
    case 'PRESENTATION_ERROR':
      return { short: 'PE', label: testNum ? `Presentation error on test ${testNum}` : 'Presentation error', cls: 'wa', terminal: true };
    case 'CHALLENGED':
      return { short: 'HACK', label: 'Hacked', cls: 'wa', terminal: true };
    case 'PARTIAL':
      return { short: 'PT', label: 'Partial', cls: 'mle', terminal: true };
    case 'TESTING':
      return { short: '...', label: testNum ? `Running on test ${testNum}` : 'Running…', cls: 'running', terminal: false };
    case 'FAILED':
      return { short: 'FAIL', label: 'Judgement failed', cls: 're', terminal: true };
    case 'SKIPPED':
      return { short: 'SKIP', label: 'Skipped', cls: 'idle', terminal: true };
    default:
      return { short: '…', label: verdict || 'In queue…', cls: 'running', terminal: false };
  }
}

async function pollViaApi(problem, submissionId) {
  if (!problem.handle || problem.kind === 'gym' || problem.kind === 'group' || problem.kind === 'edu') {
    return null;
  }
  try {
    const url = `https://codeforces.com/api/user.status?handle=${encodeURIComponent(problem.handle)}&from=1&count=15`;
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.status !== 'OK' || !Array.isArray(data.result)) return null;

    let sub = null;
    if (submissionId) {
      sub = data.result.find((s) => String(s.id) === String(submissionId));
    }
    if (!sub) {
      sub = data.result.find(
        (s) => String(s.contestId) === String(problem.contestId) &&
               String(s.problem?.index || '').toUpperCase() === String(problem.index).toUpperCase()
      );
    }
    if (!sub) return null;

    const info = formatVerdictLabel(sub.verdict, sub.passedTestCount);
    return {
      submissionId: String(sub.id),
      verdict: sub.verdict || 'TESTING',
      label: info.label,
      short: info.short,
      cls: info.cls,
      terminal: info.terminal,
      timeMs: sub.timeConsumedMillis ?? null,
      memoryBytes: sub.memoryConsumedBytes ?? null,
      url: `${problem.submissionBaseUrl}/${sub.id}`,
      language: sub.programmingLanguage || '',
    };
  } catch {
    return null;
  }
}

/** Around New Year, Codeforces writes "Happy New Year!" in place of "Accepted". */
export const saysAccepted = (text) => /accepted|pretests passed|happy new year|полное решение|претесты пройдены|с новым годом/i.test(text || '');

const CODES = ['OK', 'WRONG_ANSWER', 'TIME_LIMIT_EXCEEDED', 'MEMORY_LIMIT_EXCEEDED', 'RUNTIME_ERROR', 'COMPILATION_ERROR', 'IDLENESS_LIMIT_EXCEEDED', 'PRESENTATION_ERROR', 'CHALLENGED', 'SKIPPED'];

/**
 * What a cell of the status table says. `code` and `className` are what the page marks the verdict with. They count for
 * more than its words, which depend on the language and the season.
 */
export function classifyHtmlVerdict({ text = '', code = '', className = '' }) {
  if (CODES.includes(code)) {
    const { cls, short, terminal } = formatVerdictLabel(code);
    return { cls, short, terminal };
  }
  const lower = text.toLowerCase();
  if (/\bverdict-accepted\b/.test(className) && !/partial|частичн/.test(lower)) return { cls: 'ac', short: 'AC', terminal: true };
  if (/\bverdict-waiting\b/.test(className)) return { cls: 'running', short: '…', terminal: false };
  if (!lower || lower.includes('in queue') || lower.includes('running') || lower.includes('judging') || lower.includes('pending')) {
    return { cls: 'running', short: '…', terminal: false };
  }
  if (saysAccepted(text)) {
    return { cls: 'ac', short: 'AC', terminal: true };
  }
  if (lower.includes('wrong answer')) return { cls: 'wa', short: 'WA', terminal: true };
  if (lower.includes('time limit')) return { cls: 'tle', short: 'TLE', terminal: true };
  if (lower.includes('memory limit')) return { cls: 'mle', short: 'MLE', terminal: true };
  if (lower.includes('runtime error')) return { cls: 're', short: 'RE', terminal: true };
  if (lower.includes('compilation error')) return { cls: 'ce', short: 'CE', terminal: true };
  if (lower.includes('idleness limit')) return { cls: 'tle', short: 'ILE', terminal: true };
  if (lower.includes('hacked')) return { cls: 'wa', short: 'HACK', terminal: true };
  if (lower.includes('skipped')) return { cls: 'idle', short: 'SKIP', terminal: true };
  return { cls: 'idle', short: 'CF', terminal: true };
}

async function pollViaHtml(problem, submissionId) {
  try {
    const res = await fetch(problem.mySubmissionsUrl, {
      credentials: 'include',
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const html = await res.text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const row = submissionId
      ? doc.querySelector(`tr[data-submission-id="${CSS.escape(String(submissionId))}"]`)
      : doc.querySelector('table.status-frame-datatable tr[data-submission-id]');
    if (!row) return null;

    const id = row.getAttribute('data-submission-id') || submissionId;
    const verdictEl = row.querySelector('td.status-verdict-cell');
    const timeEl = row.querySelector('td.time-consumed-cell');
    const memEl = row.querySelector('td.memory-consumed-cell');
    const langEl = row.querySelector('td:nth-child(5)');
    const verdictText = (verdictEl?.textContent || '').replace(/\s+/g, ' ').trim();
    const timeMatch = (timeEl?.textContent || '').match(/(\d+)\s*ms/i);
    const memMatch = (memEl?.textContent || '').match(/(\d+)\s*kb/i);
    const info = classifyHtmlVerdict({
      text: verdictText,
      code: verdictEl?.querySelector('[submissionverdict]')?.getAttribute('submissionverdict') || '',
      className: verdictEl?.querySelector('[class*="verdict-"]')?.getAttribute('class') || '',
    });

    return {
      submissionId: id ? String(id) : null,
      verdict: verdictText,
      label: verdictText || 'In queue…',
      short: info.short,
      cls: info.cls,
      terminal: info.terminal,
      timeMs: timeMatch ? Number(timeMatch[1]) : null,
      memoryBytes: memMatch ? Number(memMatch[1]) * 1024 : null,
      url: id ? `${problem.submissionBaseUrl}/${id}` : problem.mySubmissionsUrl,
      language: (langEl?.textContent || '').trim(),
    };
  } catch {
    return null;
  }
}

export async function pollCodeforces(problem, submissionId) {
  return (await pollViaApi(problem, submissionId)) || pollViaHtml(problem, submissionId);
}

/** Asks `poll` for the state of a submission until it is judged, waiting `minDelay` ms or more in between. */
export function startVerdictPolling({ poll, minDelay = 0, problem, submissionId, onUpdate, signal }) {
  let attempt = 0;
  let stopped = false;

  const stop = () => {
    stopped = true;
  };
  if (signal) {
    signal.addEventListener('abort', stop, { once: true });
  }

  const tick = async () => {
    if (stopped) return;
    attempt++;
    const status = await poll(problem, submissionId, attempt);
    if (stopped) return;

    if (status) {
      onUpdate(status);
      if (status.terminal) return;
    }

    if (attempt >= 70) {
      onUpdate({
        submissionId,
        cls: 'idle',
        short: '…',
        label: 'Still judging — check status page',
        terminal: true,
        url: submissionId ? `${problem.submissionBaseUrl}/${submissionId}` : problem.mySubmissionsUrl,
      });
      return;
    }

    const delay = attempt <= 12 ? 1800 : attempt <= 30 ? 2800 : 4200;
    setTimeout(tick, Math.max(delay, minDelay));
  };

  // Start quickly so "Running on test X" appears almost immediately
  setTimeout(tick, 900);
  return stop;
}

function readBlockText(el) {
  if (!el) return '';
  return (el.textContent || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

/**
 * Fetches and parses a Codeforces submission page (same-origin, logged-in cookies).
 * Returns submitted source code, summary verdict, and any exposed judge test cases.
 */
export async function fetchSubmissionDetails(submissionUrl) {
  const res = await fetch(submissionUrl, { credentials: 'include', cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} loading submission`);
  }
  const html = await res.text();
  const doc = new DOMParser().parseFromString(html, 'text/html');

  // Extract metadata table row if present
  const tableRow = doc.querySelector('table.status-frame-datatable tr[data-submission-id], table.table-form tr');
  let verdict = '';
  let time = '';
  let memory = '';
  let language = '';
  if (tableRow) {
    const vEl = doc.querySelector('.verdict-accepted, .verdict-rejected, .verdict-waiting, td.status-verdict-cell');
    if (vEl) verdict = vEl.textContent.replace(/\s+/g, ' ').trim();
    const cells = doc.querySelectorAll('table tr td');
    for (const c of cells) {
      const txt = c.textContent.replace(/\s+/g, ' ').trim();
      if (!time && /^\d+\s*ms$/i.test(txt)) time = txt;
      if (!memory && /^\d+\s*KB$/i.test(txt)) memory = txt;
    }
  }
  const sourceEl = doc.querySelector('#program-source-text, pre.program-source');
  const source = sourceEl ? readBlockText(sourceEl) : '';

  // Extract compiler message (if Compilation Error)
  // The boxes of the tests look the same, apart from the class that names what they show.
  const ceEl = doc.querySelector('.roundbox .file:not(.input-view, .output-view, .answer-view, .checker-comment-view) .text pre, div.compile-error pre, .compiler-output');
  const compilerMessage = ceEl ? readBlockText(ceEl).trim() : '';

  // Extract exposed judge test cases (available for practice/past contests)
  const tests = [];
  const boxes = doc.querySelectorAll('.roundbox');
  for (const box of boxes) {
    const captionEl = box.querySelector(':scope > .caption');
    const caption = captionEl ? captionEl.textContent.replace(/\s+/g, ' ').trim() : '';
    const inPre = box.querySelector('.file.input-view .text pre');
    const outPre = box.querySelector('.file.output-view .text pre');
    const ansPre = box.querySelector('.file.answer-view .text pre');
    const chkPre = box.querySelector('.file.checker-comment-view .text pre');
    if (!inPre && !outPre && !ansPre && !chkPre) continue;

    const testNumMatch = caption.match(/Test:\s*#?(\d+)/i);
    const verdictMatch = caption.match(/verdict:\s*([A-Z_]+)/i);
    tests.push({
      index: testNumMatch ? Number(testNumMatch[1]) : tests.length + 1,
      caption,
      verdict: verdictMatch ? verdictMatch[1] : '',
      input: readBlockText(inPre),
      output: readBlockText(outPre),
      answer: readBlockText(ansPre),
      checker: readBlockText(chkPre),
    });
  }

  return {
    url: submissionUrl,
    verdict,
    time,
    memory,
    language,
    source,
    compilerMessage,
    tests,
    hasTestDetails: tests.length > 0,
  };
}
