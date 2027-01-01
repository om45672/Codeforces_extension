import { judgeFetch } from '../judgeFetch.js';
import { readTaskLanguages } from './parser.js';

const STATUSES = {
  AC: ['ac', 'Accepted'],
  WA: ['wa', 'Wrong answer'],
  TLE: ['tle', 'Time limit exceeded'],
  MLE: ['mle', 'Memory limit exceeded'],
  OLE: ['ole', 'Output limit exceeded'],
  RE: ['re', 'Runtime error'],
  CE: ['ce', 'Compilation error'],
  QLE: ['wa', 'Query limit exceeded'],
  IE: ['re', 'Internal error of the judge'],
};

async function fetchPage(url, options) {
  const res = await judgeFetch(url, options);
  if (!res.ok) throw new Error(`HTTP ${res.status} loading ${new URL(url).pathname}`);
  if (new URL(res.url || url).pathname === '/login') throw new Error('You are not logged in to AtCoder');
  return new DOMParser().parseFromString(await res.text(), 'text/html');
}

export async function fetchTaskLanguages(problem) {
  try {
    return readTaskLanguages(await fetchPage(problem.submitUrl), problem.taskId);
  } catch {
    return [];
  }
}

/** Reads what a status cell says: "AC", "WJ" while waiting, "3/20" or "3/20 WA" while judging. */
export function readStatus(text) {
  const status = String(text || '').replace(/\s+/g, ' ').trim();
  const progress = status.match(/^(\d+)\s*\/\s*(\d+)\s*([A-Z]*)/);
  if (progress) {
    const [, done, total, soFar] = progress;
    return { verdict: 'TESTING', short: '…', cls: 'running', terminal: false, label: `Judged ${done} of ${total}${STATUSES[soFar] ? `, ${STATUSES[soFar][1].toLowerCase()} so far` : ''}` };
  }
  const known = STATUSES[status];
  if (known) return { verdict: status, short: status, cls: known[0], terminal: true, label: known[1] };
  return { verdict: status, short: '…', cls: 'running', terminal: false, label: status === 'WR' ? 'Waiting to be judged again' : 'In queue' };
}

const numberIn = (text, unit) => {
  const m = String(text || '').match(new RegExp(`([\\d.]+)\\s*${unit}`, 'i'));
  return m ? Number(m[1]) : null;
};

/** Takes the status, time and memory cells of a submission. */
export function describeSubmission(cells, id, problem) {
  const texts = cells.map((c) => c.textContent);
  const memoryKb = numberIn(texts.find((t) => /\d\s*Ki?B\s*$/i.test(t)), 'Ki?B');
  return {
    ...readStatus(texts[0]),
    submissionId: id ? String(id) : null,
    timeMs: numberIn(texts.find((t) => /\d\s*ms\s*$/i.test(t)), 'ms'),
    memoryBytes: memoryKb === null ? null : memoryKb * 1024,
    url: id ? `${problem.submissionBaseUrl}/${id}` : problem.mySubmissionsUrl,
  };
}

/** The language of a row can link to "/submissions/me?…" as well, so only a link with a number counts. */
const idIn = (row) => [...row.querySelectorAll('a[href*="/submissions/"]')].map((a) => a.getAttribute('href').match(/\/submissions\/(\d+)/)?.[1]).find(Boolean);

const isTo = (row, taskId) => [...row.querySelectorAll('a[href*="/tasks/"]')].some((a) => a.getAttribute('href').split(/[?#]/)[0].endsWith(`/tasks/${taskId}`));

/** Reads the user's own list of submissions. Without an id it takes one to this task that is newer than `after`, see pollCodeforces. */
async function pollList(problem, id, after, skip) {
  const doc = await fetchPage(problem.mySubmissionsUrl);
  const rows = [...doc.querySelectorAll('table tbody tr')];
  const row = id ? rows.find((r) => idIn(r) === String(id)) : after !== null && rows.filter((r) => Number(idIn(r)) > after && isTo(r, problem.taskId)).at(-1 - skip);
  const status = row && row.querySelector('.label')?.closest('td');
  if (!status) throw new Error('The submission is not in your list yet');
  return describeSubmission([...row.cells].slice(status.cellIndex), idIn(row), problem);
}

async function pollPage(problem, id) {
  const url = `${problem.submissionBaseUrl}/${id}`;
  const { status, time, memory } = readSubmissionPage(await fetchPage(url), url);
  if (!status) throw new Error('The submission page shows no status');
  return describeSubmission([status, time, memory].map((textContent) => ({ textContent })), id, problem);
}

/**
 * Follows the submission in the user's own list. When that fails, and on every third look while it shows
 * no verdict, the page of the submission is read too. `note` says why neither could be read.
 */
export async function pollAtCoder(problem, id, attempt = 1, sentAt = 0, after = null, skip = 0) {
  let listed = null;
  let problemFound = '';
  try {
    listed = await pollList(problem, id, after, skip);
  } catch (err) {
    problemFound = err.message;
  }
  if (id && !listed?.terminal && (!listed || attempt % 3 === 0)) {
    const own = await pollPage(problem, id).catch(() => null);
    if (own && (own.terminal || !listed)) return own;
  }
  return listed || { ...readStatus(''), submissionId: id, note: problemFound };
}

/** What a submission page shows. AtCoder names its test cases there but keeps their contents to itself. */
export function readSubmissionPage(doc, url) {
  const facts = new Map();
  for (const row of doc.querySelectorAll('table tr')) {
    const [name, value] = row.children;
    if (row.children.length === 2 && name.localName === 'th' && !facts.has(name.textContent.trim())) facts.set(name.textContent.trim(), value.textContent.replace(/\s+/g, ' ').trim());
  }
  const fact = (...names) => names.map((n) => facts.get(n)).find(Boolean) || '';
  const tests = [];
  for (const row of doc.querySelectorAll('table tbody tr')) {
    const cells = [...row.children].map((c) => c.textContent.replace(/\s+/g, ' ').trim());
    if (cells.length < 2 || row.querySelector('th') || !/^[A-Z]{2,3}$/.test(cells[1]) || !row.children[1].querySelector('.label')) continue;
    tests.push({ index: tests.length + 1, name: cells[0], verdict: cells[1] === 'AC' ? 'OK' : cells[1], cost: cells.slice(2).join(' · ') });
  }
  const compiler = [...doc.querySelectorAll('h4')].find((h) => /Compile Error|コンパイルエラー/i.test(h.textContent));
  const status = readStatus(fact('Status', '結果'));
  return {
    url,
    status: fact('Status', '結果'),
    verdict: status.terminal ? status.label : '',
    time: fact('Exec Time', '実行時間'),
    memory: fact('Memory', 'メモリ'),
    language: fact('Language', '言語'),
    source: (doc.querySelector('#submission-code')?.textContent || '').replace(/\r\n?/g, '\n'),
    compilerMessage: compiler?.parentElement.querySelector('h4 ~ pre')?.textContent.trim() || '',
    tests,
    hasTestDetails: false,
  };
}

export async function fetchTaskSubmission(url) {
  return readSubmissionPage(await fetchPage(url, { tab: true }), url);
}
