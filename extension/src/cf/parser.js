const PROBLEM_PATTERNS = [
  {
    kind: 'problemset',
    regex: /^\/problemset\/problem\/(\d+)\/([A-Za-z0-9]+)\/?$/,
    parse: (m, origin) => ({
      kind: 'problemset',
      contestId: m[1],
      index: m[2].toUpperCase(),
      key: `contest:${m[1]}:${m[2].toUpperCase()}`,
      submitUrl: `${origin}/problemset/submit`,
      mySubmissionsUrl: `${origin}/problemset/status?my=on`,
      statusUrl: `${origin}/contest/${m[1]}/my`,
      submissionBaseUrl: `${origin}/contest/${m[1]}/submission`,
    }),
  },
  {
    kind: 'contest',
    regex: /^\/contest\/(\d+)\/problem\/([A-Za-z0-9]+)\/?$/,
    parse: (m, origin) => ({
      kind: 'contest',
      contestId: m[1],
      index: m[2].toUpperCase(),
      key: `contest:${m[1]}:${m[2].toUpperCase()}`,
      submitUrl: `${origin}/contest/${m[1]}/submit`,
      mySubmissionsUrl: `${origin}/contest/${m[1]}/my`,
      statusUrl: `${origin}/contest/${m[1]}/my`,
      submissionBaseUrl: `${origin}/contest/${m[1]}/submission`,
    }),
  },
  {
    kind: 'gym',
    regex: /^\/gym\/(\d+)\/problem\/([A-Za-z0-9]+)\/?$/,
    parse: (m, origin) => ({
      kind: 'gym',
      contestId: m[1],
      index: m[2].toUpperCase(),
      key: `gym:${m[1]}:${m[2].toUpperCase()}`,
      submitUrl: `${origin}/gym/${m[1]}/submit`,
      mySubmissionsUrl: `${origin}/gym/${m[1]}/my`,
      statusUrl: `${origin}/gym/${m[1]}/my`,
      submissionBaseUrl: `${origin}/gym/${m[1]}/submission`,
    }),
  },
  {
    kind: 'group',
    regex: /^\/group\/([^/]+)\/contest\/(\d+)\/problem\/([A-Za-z0-9]+)\/?$/,
    parse: (m, origin) => ({
      kind: 'group',
      groupId: m[1],
      contestId: m[2],
      index: m[3].toUpperCase(),
      key: `group:${m[1]}:${m[2]}:${m[3].toUpperCase()}`,
      submitUrl: `${origin}/group/${m[1]}/contest/${m[2]}/submit`,
      mySubmissionsUrl: `${origin}/group/${m[1]}/contest/${m[2]}/my`,
      statusUrl: `${origin}/group/${m[1]}/contest/${m[2]}/my`,
      submissionBaseUrl: `${origin}/group/${m[1]}/contest/${m[2]}/submission`,
    }),
  },
  {
    kind: 'edu',
    regex: /^\/edu\/course\/(\d+)\/lesson\/(\d+)\/(\d+)\/practice\/contest\/(\d+)\/problem\/([A-Za-z0-9]+)\/?$/,
    parse: (m, origin) => ({
      kind: 'edu',
      courseId: m[1],
      lessonId: m[2],
      sectionId: m[3],
      contestId: m[4],
      index: m[5].toUpperCase(),
      key: `edu:${m[4]}:${m[5].toUpperCase()}`,
      submitUrl: `${origin}/edu/course/${m[1]}/lesson/${m[2]}/${m[3]}/practice/contest/${m[4]}/submit`,
      mySubmissionsUrl: `${origin}/edu/course/${m[1]}/lesson/${m[2]}/${m[3]}/practice/contest/${m[4]}/my`,
      statusUrl: `${origin}/edu/course/${m[1]}/lesson/${m[2]}/${m[3]}/practice/contest/${m[4]}/my`,
      submissionBaseUrl: `${origin}/edu/course/${m[1]}/lesson/${m[2]}/${m[3]}/practice/contest/${m[4]}/submission`,
    }),
  },
];

export function matchProblemUrl(urlString) {
  let u;
  try {
    u = new URL(urlString);
  } catch {
    return null;
  }
  if (!/^([a-z0-9-]+\.)?codeforces\.com$/i.test(u.hostname)) return null;
  for (const p of PROBLEM_PATTERNS) {
    const m = u.pathname.match(p.regex);
    if (m) {
      return {
        ...p.parse(m, u.origin),
        origin: u.origin,
        problemUrl: `${u.origin}${u.pathname}`,
      };
    }
  }
  return null;
}

export function extractPreText(preEl) {
  if (!preEl) return '';

  // Newer Codeforces multi-line sample format: <div class="test-example-line ...">
  const lineDivs = preEl.querySelectorAll('.test-example-line');
  if (lineDivs && lineDivs.length > 0) {
    const lines = [];
    for (const div of lineDivs) {
      lines.push((div.textContent || '').replace(/\u00a0/g, ' ').replace(/\r/g, ''));
    }
    const text = lines.join('\n');
    return text.endsWith('\n') ? text : text + '\n';
  }

  // Fallback: clone and convert <br> tags into literal newlines
  const clone = preEl.cloneNode(true);
  clone.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  clone.querySelectorAll('div, p').forEach((block) => {
    block.appendChild(clone.ownerDocument.createTextNode('\n'));
  });
  let text = (clone.textContent || '').replace(/\u00a0/g, ' ').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  // Strip single leading newline sometimes introduced by formatting inside <pre>
  text = text.replace(/^\n/, '');
  text = text.replace(/\n{2,}$/, '\n');
  if (text && !text.endsWith('\n')) text += '\n';
  return text;
}

export function parseTimeLimitMs(text) {
  if (!text) return 2000;
  const s = String(text).toLowerCase();
  const msMatch = s.match(/(\d+(?:\.\d+)?)\s*(?:milliseconds?|msec|ms)\b/);
  if (msMatch) return Math.round(Number(msMatch[1]));
  const secMatch = s.match(/(\d+(?:\.\d+)?)\s*(?:seconds?|secs?|s)\b/);
  if (secMatch) return Math.round(Number(secMatch[1]) * 1000);
  return 2000;
}

export function parseMemoryLimitMb(text) {
  if (!text) return 256;
  const s = String(text).toLowerCase();
  const gbMatch = s.match(/(\d+(?:\.\d+)?)\s*(?:gigabytes?|gi?b)\b/);
  if (gbMatch) return Math.round(Number(gbMatch[1]) * 1024);
  const mbMatch = s.match(/(\d+(?:\.\d+)?)\s*(?:megabytes?|mi?b)\b/);
  if (mbMatch) return Math.round(Number(mbMatch[1]));
  const kbMatch = s.match(/(\d+(?:\.\d+)?)\s*(?:kilobytes?|ki?b)\b/);
  if (kbMatch) return Math.max(1, Math.round(Number(kbMatch[1]) / 1024));
  return 256;
}

function getHeaderLimitText(headerEl, selector) {
  const el = headerEl?.querySelector(selector);
  if (!el) return '';
  const clone = el.cloneNode(true);
  clone.querySelectorAll('.property-title').forEach((t) => t.remove());
  return (clone.textContent || '').trim();
}

export function extractSamples(doc = document) {
  const samples = [];
  const sampleBlocks = doc.querySelectorAll('.sample-tests .sample-test');
  let sampleIdx = 1;

  for (const block of sampleBlocks) {
    const inputs = block.querySelectorAll('.input pre');
    const outputs = block.querySelectorAll('.output pre');
    const count = Math.max(inputs.length, outputs.length);
    for (let i = 0; i < count; i++) {
      samples.push({
        id: `sample-${sampleIdx}`,
        name: `Sample ${sampleIdx}`,
        input: extractPreText(inputs[i]),
        expected: extractPreText(outputs[i]),
        isSample: true,
      });
      sampleIdx++;
    }
  }
  return samples;
}

export function extractHandle(doc = document) {
  // Check top header user link (not random profile links inside blog/statement)
  const headerLinks = doc.querySelectorAll('#header .lang-chooser a[href^="/profile/"]');
  for (const a of headerLinks) {
    const href = a.getAttribute('href') || '';
    const m = href.match(/^\/profile\/([^/?#]+)/);
    if (m) return decodeURIComponent(m[1]);
  }
  return null;
}

export function extractSidebarCompilers(doc = document) {
  const select = doc.querySelector('#sidebar select[name="programTypeId"]');
  if (!select) return [];
  return Array.from(select.options)
    .map((opt) => ({
      value: String(opt.value),
      label: (opt.textContent || '').trim(),
    }))
    .filter((o) => o.value && o.label);
}

export function parseProblemPage(doc = document, urlString = location.href) {
  const urlInfo = matchProblemUrl(urlString);
  if (!urlInfo) return null;

  const statementEl = doc.querySelector('.problem-statement');
  if (!statementEl) return null;

  const headerEl = statementEl.querySelector('.header');
  const title = (headerEl?.querySelector('.title')?.textContent || '').trim() || `${urlInfo.contestId}${urlInfo.index}`;
  const timeText = getHeaderLimitText(headerEl, '.time-limit');
  const memText = getHeaderLimitText(headerEl, '.memory-limit');
  const timeLimitMs = parseTimeLimitMs(timeText);
  const memoryLimitMb = parseMemoryLimitMb(memText);
  const samples = extractSamples(doc);
  const handle = extractHandle(doc);
  const sidebarCompilers = extractSidebarCompilers(doc);

  return {
    ...urlInfo,
    title,
    timeLimitText: timeText || `${timeLimitMs / 1000} seconds`,
    memoryLimitText: memText || `${memoryLimitMb} megabytes`,
    timeLimitMs,
    memoryLimitMb,
    samples,
    handle,
    sidebarCompilers,
  };
}
