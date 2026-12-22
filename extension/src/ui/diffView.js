export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normLines(str) {
  return String(str ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
}

/**
 * Renders a compact side-by-side or stacked line comparison highlighting mismatched lines.
 */
export function renderDiffHtml(expectedRaw, actualRaw) {
  const expLines = normLines(expectedRaw);
  const actLines = normLines(actualRaw);

  // Drop single trailing empty element produced by trailing newline for cleaner visual rows
  if (expLines.length > 0 && expLines[expLines.length - 1] === '') expLines.pop();
  if (actLines.length > 0 && actLines[actLines.length - 1] === '') actLines.pop();

  const maxLines = Math.min(Math.max(expLines.length, actLines.length), 200);
  const rows = [];
  let allMatch = expLines.length === actLines.length;

  for (let i = 0; i < maxLines; i++) {
    const e = expLines[i];
    const a = actLines[i];
    const same = (e ?? null) === (a ?? null);
    if (!same) allMatch = false;
    rows.push(
      `<tr class="${same ? 'diff-eq' : 'diff-neq'}">` +
      `<td class="diff-ln">${i + 1}</td>` +
      `<td class="diff-cell diff-exp">${e === undefined ? '<span class="diff-empty">—</span>' : highlightInlineDiff(e, a)}</td>` +
      `<td class="diff-cell diff-act">${a === undefined ? '<span class="diff-empty">—</span>' : highlightInlineDiff(a, e)}</td>` +
      `</tr>`
    );
  }

  const extra = Math.max(expLines.length, actLines.length) - maxLines;
  const extraNote = extra > 0
    ? `<div class="diff-more">… ${extra} more line(s) hidden</div>`
    : '';

  return (
    `<div class="diff-wrap${allMatch ? ' diff-all-match' : ''}">` +
    `<table class="diff-table">` +
    `<thead><tr><th class="diff-ln">#</th><th>Expected</th><th>Actual</th></tr></thead>` +
    `<tbody>${rows.join('')}</tbody>` +
    `</table>${extraNote}</div>`
  );
}

function highlightInlineDiff(line, other) {
  if (other === undefined || line === other) {
    return escapeHtml(line) || '&nbsp;';
  }
  // Find common prefix and suffix to spotlight the changed slice
  let prefix = 0;
  const minLen = Math.min(line.length, other.length);
  while (prefix < minLen && line[prefix] === other[prefix]) prefix++;

  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    line[line.length - 1 - suffix] === other[other.length - 1 - suffix]
  ) {
    suffix++;
  }

  const before = escapeHtml(line.slice(0, prefix));
  const mid = escapeHtml(line.slice(prefix, line.length - suffix));
  const after = escapeHtml(line.slice(line.length - suffix));
  if (!mid) {
    return `${before}<mark class="diff-mark diff-mark-gap">&nbsp;</mark>${after}` || '&nbsp;';
  }
  return `${before}<mark class="diff-mark">${mid}</mark>${after}`;
}
