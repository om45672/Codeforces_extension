import { extractPreText, parseMemoryLimitMb, parseTimeLimitMs } from '../cf/parser.js';

const TASK_PATH = /^\/contests\/([\w-]+)\/tasks\/([\w-]+)\/?$/;
const SAMPLE_INPUT = /^(?:Sample Input(?! and)|入力例(?!.*出力例))/i;
const SAMPLE_OUTPUT = /^(?:Sample Output|出力例|入力例.*に対する出力例)/i;

export function matchTaskUrl(urlString) {
  let u;
  try {
    u = new URL(urlString);
  } catch {
    return null;
  }
  const m = u.hostname === 'atcoder.jp' && u.pathname.match(TASK_PATH);
  if (!m) return null;
  const [, contestId, taskId] = m;
  const contestUrl = `${u.origin}/contests/${contestId}`;
  return {
    kind: 'atcoder',
    contestId,
    taskId,
    key: `atcoder:${contestId}:${taskId}`,
    origin: u.origin,
    problemUrl: `${contestUrl}/tasks/${taskId}`,
    submitUrl: `${contestUrl}/submit?taskScreenName=${taskId}`,
    mySubmissionsUrl: `${contestUrl}/submissions/me?f.Task=${taskId}`,
    submissionBaseUrl: `${contestUrl}/submissions`,
  };
}

/** "Ex - Constrained Sums" gives the index "Ex" and the name "Constrained Sums". */
export function splitTaskTitle(text) {
  const title = String(text || '').replace(/\s+/g, ' ').trim();
  const m = title.match(/^(\S{1,5}) - (.+)$/);
  return m ? { index: m[1], name: m[2] } : { index: '', name: title };
}

/** The text of an element without that of the elements inside it, such as buttons. */
const ownText = (el) => [...(el?.childNodes || [])].filter((n) => n.nodeType === 3).map((n) => n.nodeValue).join('');

/** The heading of a sample: right before the <pre>, or before the <section> around it in old contests. The oldest use a <p>. */
function headingOf(pre) {
  const heading = (el) => {
    let prev = el.previousElementSibling;
    if (prev?.matches('.div-btn-copy')) prev = prev.previousElementSibling; // the site's own copy button
    return prev;
  };
  const own = heading(pre);
  if (own) return own.localName === 'h3' || (own.localName === 'p' && pre.matches('.literal-block')) ? own : null;
  const above = pre.parentElement.localName === 'section' ? heading(pre.parentElement) : null;
  return above?.localName === 'h3' ? above : null;
}

/** Old contests have their samples numbered by a prettifier, which may already have made each line a list item. */
function sampleText(pre) {
  const lines = [...pre.querySelectorAll('ol.linenums > li')].map((li) => li.textContent.replace(/\u00a0/g, ' '));
  return lines.length ? `${lines.join('\n').trimEnd()}\n` : extractPreText(pre);
}

export function extractTaskSamples(statement) {
  // Both translations are on the page, with the same samples.
  const scope = statement.querySelector('.lang-en') || statement.querySelector('.lang-ja') || statement;
  const inputs = [];
  const outputs = [];
  for (const pre of scope.querySelectorAll('pre:not(.source-code-for-copy)')) {
    const title = ownText(headingOf(pre)).trim();
    if (SAMPLE_INPUT.test(title)) inputs.push(sampleText(pre));
    else if (SAMPLE_OUTPUT.test(title)) outputs.push(sampleText(pre));
  }
  return inputs.map((input, i) => ({ id: `sample-${i + 1}`, name: `Sample ${i + 1}`, input, expected: outputs[i] || '', isSample: true }));
}

/** The languages a page with a submit form offers. Each task can have its own list. */
export function readTaskLanguages(doc, taskId) {
  const select = doc.querySelector(`#select-lang-${CSS.escape(taskId)} select`) || doc.querySelector('#select-lang select');
  return [...(select?.options || [])].map((o) => ({ value: String(o.value), label: o.textContent.trim() })).filter((o) => o.value && o.label);
}

/** AtCoder names the user in a script of every page, and leaves the name empty for guests. */
export function extractUser(doc) {
  const named = [...doc.scripts].map((s) => /userScreenName\s*=\s*"([^"]*)"/.exec(s.textContent)).find(Boolean);
  return named?.[1] || null;
}

export function parseTaskPage(doc = document, urlString = location.href) {
  const urlInfo = matchTaskUrl(urlString);
  const statement = urlInfo && doc.querySelector('#task-statement');
  if (!statement) return null;

  const heading = doc.querySelector('#main-container .h2');
  const { index, name } = splitTaskTitle(ownText(heading) || doc.title);
  const limits = [...doc.querySelectorAll('#main-container p')].find((p) => /\/\s*(?:Memory Limit|メモリ制限)/.test(p.textContent));
  const [timeText = '', memoryText = ''] = (limits?.textContent || '').split('/').map((s) => s.replace(/^[^:]*:/, '').replace(/\s+/g, ' ').trim());

  return {
    ...urlInfo,
    index,
    title: index ? `${index}. ${name}` : name,
    name,
    label: `${urlInfo.contestId.toUpperCase()} ${index}`.trim(),
    timeLimitText: timeText,
    memoryLimitText: memoryText,
    timeLimitMs: parseTimeLimitMs(timeText),
    memoryLimitMb: parseMemoryLimitMb(memoryText),
    samples: extractTaskSamples(statement),
    handle: extractUser(doc),
    sidebarCompilers: readTaskLanguages(doc, urlInfo.taskId),
  };
}
