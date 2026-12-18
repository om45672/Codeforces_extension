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

function classifyHtmlVerdict(text) {
  const lower = (text || '').toLowerCase();
  if (!lower || lower.includes('in queue') || lower.includes('running') || lower.includes('judging') || lower.includes('pending')) {
    return { cls: 'running', short: '…', terminal: false };
  }
  if (lower.includes('accepted') || lower.includes('pretests passed')) {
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
    const info = classifyHtmlVerdict(verdictText);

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

export function startVerdictPolling({ problem, submissionId, onUpdate, signal }) {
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
    const status = (await pollViaApi(problem, submissionId)) || (await pollViaHtml(problem, submissionId));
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
    setTimeout(tick, delay);
  };

  // Start quickly so "Running on test X" appears almost immediately
  setTimeout(tick, 900);
  return stop;
}
