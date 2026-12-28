import { loadValue, saveValue } from './storage.js';

/**
 * Notes and revisits, one record per problem under `cfse:practice:<problem key>`:
 * { key, site, name, label, url, notes, reasons, verdicts, tries, due, interval, ease, history, updatedAt }.
 * There is no index: the browser already keeps the list of keys, and an index of our own could lose entries
 * when a Codeforces and an AtCoder tab write it at the same moment. The background worker reads the same records.
 */
const PREFIX = 'practice:';
const STORED_PREFIX = `cfse:${PREFIX}`;
const KEPT_VERDICTS = 8;
const KEPT_REVIEWS = 40;
const MAX_NOTES = 20000;
const MAX_INTERVAL_DAYS = 365;
const START_EASE = 2.5;
const MIN_EASE = 1.3;
const MAX_EASE = 3;
const STRUGGLE_TRIES = 2;
const LONG_SOLVE_MS = 60 * 60 * 1000;

export const REASONS = ['Misread the problem', 'Off by one', 'Overflow', 'Too slow', 'Wrong idea', 'Missed a case'];
export const CHOICES = [{ days: 1, label: 'Tomorrow' }, { days: 3, label: 'In 3 days' }, { days: 7, label: 'In a week' }, { days: 30, label: 'In a month' }];
export const GRADES = [{ id: 'again', label: 'Again' }, { id: 'hard', label: 'Hard' }, { id: 'good', label: 'Good' }, { id: 'easy', label: 'Easy' }];

// ---- Days: "2026-01-31" in the user's own time zone, so that they compare as text ----

const two = (n) => String(n).padStart(2, '0');
const dayNumber = (day) => {
  const [y, m, d] = day.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
};
const isDay = (text) => typeof text === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(text) && addDays(text, 0) === text;

export const dayOf = (date = new Date()) => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
export const daysBetween = (from, to) => dayNumber(to) - dayNumber(from);

export function addDays(day, count) {
  const date = new Date((dayNumber(day) + count) * 86400000);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}

export function formatDay(day, today = dayOf()) {
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  return new Date(dayNumber(day) * 86400000).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', ...(!sameYear && { year: 'numeric' }) });
}

/** "today", "tomorrow", "in 5 days", "2 days ago". */
export function relativeDay(day, today = dayOf()) {
  const days = daysBetween(today, day);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days === -1) return 'yesterday';
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
}

// ---- Spaced repetition ----

/**
 * What an answer to "How did it go?" does to the days until the next time, a small version of SM-2.
 * Again: tomorrow. Hard: a little longer than last time. Good: `ease` times as long (2.5 at first).
 * Easy: longer still. Hard and Again lower the ease of the problem, Easy raises it, so problems that stay
 * hard come back more often. A better answer never comes back earlier than a worse one, and nothing waits over a year.
 */
export function nextInterval({ interval, ease }, grade) {
  const last = Math.max(1, interval || 1);
  const factor = ease || START_EASE;
  const hard = Math.max(last + 1, Math.round(last * 1.2));
  const good = Math.max(hard + 1, Math.round(last * factor));
  const easy = Math.max(good + 1, Math.round(last * factor * 1.3));
  return Math.min(MAX_INTERVAL_DAYS, { again: 1, hard, good, easy }[grade]);
}

export function review(record, grade, today = dayOf()) {
  const interval = nextInterval(record, grade);
  const change = { again: -0.2, hard: -0.15, good: 0, easy: 0.15 }[grade];
  return {
    interval,
    ease: Math.round(Math.min(MAX_EASE, Math.max(MIN_EASE, (record.ease || START_EASE) + change)) * 100) / 100,
    due: addDays(today, interval),
    history: [...(record.history || []), { day: today, grade, interval }].slice(-KEPT_REVIEWS),
  };
}

export const plan = (days, today = dayOf()) => ({ due: addDays(today, days), interval: days });
export const isDue = (record, today = dayOf()) => Boolean(record?.due) && record.due <= today;

// ---- Verdicts ----

/** What a verdict changes in the record, or null when it is already in there. */
export function withVerdict(record, { id, verdict, label }, at = Date.now()) {
  const verdicts = record.verdicts || [];
  if (id && verdicts.some((v) => v.id === String(id))) return null;
  return {
    verdicts: [...verdicts, { id: id ? String(id) : '', verdict, label: label || verdict, at }].slice(-KEPT_VERDICTS),
    tries: (record.tries || 0) + (verdict === 'CE' ? 0 : 1),
  };
}

/** Why a problem that was just accepted is worth another look, or '' when it went well. */
export function whyRevisit({ verdicts = [], solvedIn = 0, sawEditorial = false }) {
  const before = verdicts.slice(0, -1);
  const misses = before.slice(before.findLastIndex((v) => v.verdict === 'AC') + 1).filter((v) => v.verdict !== 'CE').length;
  if (misses >= STRUGGLE_TRIES) return `It took ${misses + 1} tries.`;
  if (sawEditorial) return 'You had a look at the editorial.';
  if (solvedIn >= LONG_SOLVE_MS) return 'It took over an hour.';
  return '';
}

/**
 * Whether a contest, as contest.js describes it, may be going on. Only 'over' says for certain that it is not:
 * the phase can be unknown, and after `endsAt` the system tests may still run.
 */
export const inContest = (contest) => contest?.phase !== 'over';

// ---- The list ----

const byDue = (a, b) => (a.due || '9999').localeCompare(b.due || '9999') || a.name.localeCompare(b.name);
const SORTS = {
  due: byDue,
  recent: (a, b) => b.updatedAt - a.updatedAt,
  name: (a, b) => a.label.localeCompare(b.label, 'en', { numeric: true }) || a.name.localeCompare(b.name),
};
export const hasNotes = (record) => Boolean(record.notes?.trim() || record.reasons?.length);

export function groupRecords(records, { query = '', sort = 'due', today = dayOf() } = {}) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = records
    .filter((r) => {
      const text = `${r.label} ${r.name} ${r.site} ${r.notes} ${r.reasons.join(' ')}`.toLowerCase();
      return words.every((word) => text.includes(word));
    })
    .sort(SORTS[sort] || byDue);
  return { due: found.filter((r) => isDue(r, today)), soon: found.filter((r) => r.due && !isDue(r, today)), notes: found.filter(hasNotes) };
}

/** [['Overflow', 4], …], the most common first. */
export function commonReasons(records) {
  const counts = new Map();
  for (const reason of records.flatMap((r) => r.reasons)) counts.set(reason, (counts.get(reason) || 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

// ---- Export and import ----

const SITE_OF_HOST = [[/^([a-z0-9-]+\.)?codeforces\.com$/i, 'codeforces'], [/^atcoder\.jp$/i, 'atcoder']];
const text = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');
const number = (value, min, max, fallback) => (Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback);
const list = (value) => (Array.isArray(value) ? value : []);

/** A record made only of what we expect, or null. Files and older versions may hold anything. */
export function cleanRecord(value, now = Date.now()) {
  const key = text(value?.key, 200);
  let url = null;
  try {
    url = new URL(value.url);
  } catch {
    return null;
  }
  const site = SITE_OF_HOST.find(([host]) => host.test(url.hostname))?.[1];
  if (!/^[\w:.-]+$/.test(key) || url.protocol !== 'https:' || !site) return null;
  const due = isDay(value.due) ? value.due : null;
  return {
    key,
    site,
    name: text(value.name, 300),
    label: text(value.label, 60),
    url: url.href,
    notes: text(value.notes, MAX_NOTES),
    reasons: [...new Set(list(value.reasons).map((r) => text(r, 60).trim()).filter(Boolean))].slice(0, 12),
    verdicts: list(value.verdicts).filter((v) => typeof v?.verdict === 'string').map((v) => ({ id: text(v.id, 30), verdict: v.verdict.slice(0, 10), label: text(v.label, 80) || v.verdict.slice(0, 10), at: number(v.at, 0, now, 0) })).slice(-KEPT_VERDICTS),
    tries: Math.round(number(value.tries, 0, 10000, 0)),
    due,
    interval: due ? Math.round(number(value.interval, 1, MAX_INTERVAL_DAYS, 1)) : 0,
    ease: number(value.ease, MIN_EASE, MAX_EASE, START_EASE),
    history: list(value.history).filter((h) => isDay(h?.day) && GRADES.some((g) => g.id === h.grade)).map((h) => ({ day: h.day, grade: h.grade, interval: Math.round(number(h.interval, 1, MAX_INTERVAL_DAYS, 1)) })).slice(-KEPT_REVIEWS),
    // A date in the future would win over every later change.
    updatedAt: number(value.updatedAt, 0, now, 0),
  };
}

export const exportText = (records) => JSON.stringify({ app: 'cf-side-editor', type: 'practice', version: 1, exportedAt: new Date().toISOString(), records }, null, 2);

/** The records of an exported file, and how many entries could not be used. Throws a sentence for the user. */
export function parseExport(content, now = Date.now()) {
  let data;
  try {
    data = JSON.parse(content);
  } catch {
    throw new Error('This is not a JSON file.');
  }
  if (data?.type !== 'practice' || !Array.isArray(data.records)) throw new Error('This file was not exported from My practice.');
  const records = data.records.map((r) => cleanRecord(r, now)).filter(Boolean);
  return { records, refused: data.records.length - records.length };
}

// ---- Storage ----

let queue = Promise.resolve();

/** Runs one change after another, in this tab and in the other tabs of the same site. */
function alone(action) {
  const locks = globalThis.navigator?.locks;
  const run = queue.then(() => (locks ? locks.request('cfse:practice', action) : action()));
  queue = run.catch(() => {});
  return run;
}

const write = (record) => saveValue(PREFIX + record.key, record);
const remove = (keys) => chrome.storage.local.remove(keys.map((key) => STORED_PREFIX + key));

export async function loadRecord(key) {
  const stored = await loadValue(PREFIX + key);
  return stored && cleanRecord({ ...stored, key });
}

export async function loadRecords() {
  const { local } = chrome.storage;
  // getKeys came with Chrome 130. Without it everything is read, which is slower but the same.
  const keys = (local.getKeys ? await local.getKeys() : Object.keys(await local.get(null))).filter((key) => key.startsWith(STORED_PREFIX));
  const stored = keys.length ? await local.get(keys) : {};
  return keys.map((key) => cleanRecord({ ...stored[key], key: key.slice(STORED_PREFIX.length) })).filter(Boolean);
}

/** What a record says about its problem. */
export const describeProblem = ({ site, problem }) => ({
  key: problem.key,
  site: site.id,
  name: problem.name || (problem.title || '').replace(/^(?:[A-Z]\d*|Ex)\.\s*/, ''),
  label: problem.label || `${problem.contestId}${problem.index}`,
  url: problem.problemUrl,
});

/**
 * Changes one record. `about` is what describeProblem gives, or a record. `change` gets the record as it is
 * stored now and returns what differs, or null for nothing. Resolves to the record before and after.
 */
export function changeRecord(about, change) {
  return alone(async () => {
    const before = await loadRecord(about.key);
    const base = before || cleanRecord(about);
    if (!base) return { before, after: null };
    const patch = change(base);
    if (!patch) return { before, after: before };
    const { key, site, name, label, url } = about;
    const after = cleanRecord({ ...base, key, site, name, label, url, ...patch, updatedAt: Date.now() });
    await write(after);
    return { before, after };
  });
}

export const deleteRecord = (key) => alone(async () => {
  const record = await loadRecord(key);
  await remove([key]);
  return record;
});

/** Adds records from a file. Of two versions of a problem the one that changed last stays. `changed` is what undoImport needs. */
export const importRecords = (records) => alone(async () => {
  const result = { added: 0, updated: 0, kept: 0, changed: [] };
  for (const record of records) {
    const before = await loadRecord(record.key);
    if (before && before.updatedAt >= record.updatedAt) {
      result.kept += 1;
      continue;
    }
    await write(record);
    result.changed.push({ before, after: record });
    result[before ? 'updated' : 'added'] += 1;
  }
  return result;
});

/** Puts back what was there, except where something changed since. */
export const undoChanges = (changes) => alone(async () => {
  for (const { before, after } of [...changes].reverse()) {
    const now = await loadRecord(after?.key || before.key);
    if (now?.updatedAt !== after?.updatedAt) continue;
    if (before) await write(before);
    else await remove([after.key]);
  }
});

/** Calls back with the key and the new record (or null) when this or another tab changed one. */
export function onRecordsChanged(callback) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const [key, { newValue }] of Object.entries(changes)) {
      if (key.startsWith(STORED_PREFIX)) callback(key.slice(STORED_PREFIX.length), newValue ? cleanRecord({ ...newValue, key: key.slice(STORED_PREFIX.length) }) : null);
    }
  });
}
