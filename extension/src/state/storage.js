import { DEFAULT_SETTINGS, DEFAULT_TEMPLATES } from './defaults.js';

const KEY_SETTINGS = 'cfse:settings';
const KEY_TEMPLATES = 'cfse:templates';
const KEY_SNIPPETS = 'cfse:snippetPacks';
/** The tour: 'due' from the first run until it was shown once, then 'done'. Who had the extension before it has nothing here. */
const KEY_TOUR = 'cfse:tour';
const KEY_COMPILERS = { codeforces: 'cfse:cfCompilers', atcoder: 'cfse:acCompilers' };
const draftKey = (problemKey, language) => `cfse:draft:${problemKey}:${language}`;
const testsKey = (problemKey) => `cfse:tests:${problemKey}`;
const metaKey = (problemKey) => `cfse:meta:${problemKey}`;

function getLocal(keys) {
  return new Promise((resolve) => {
    chrome.storage.local.get(keys, (res) => resolve(res || {}));
  });
}

function setLocal(obj) {
  return new Promise((resolve) => {
    chrome.storage.local.set(obj, () => resolve());
  });
}

/** For whatever a feature keeps. Give the key a prefix of its own, such as `notes:<problem key>`. */
export async function loadValue(key, fallback = null) {
  const id = `cfse:${key}`;
  return (await getLocal([id]))[id] ?? fallback;
}

export const saveValue = (key, value) => setLocal({ [`cfse:${key}`]: value });

async function readSettings() {
  const res = await getLocal([KEY_SETTINGS]);
  return { ...DEFAULT_SETTINGS, ...(res[KEY_SETTINGS] || {}) };
}

let settingsQueue = Promise.resolve();

/** Also what is just being saved here. */
export async function loadSettings() {
  await settingsQueue.catch(() => {});
  return readSettings();
}

/** Merges a change into the stored settings. Saves run one after another, so none can undo another. */
export function saveSettings(partial) {
  settingsQueue = settingsQueue.then(async () => {
    const next = { ...(await readSettings()), ...partial };
    await setLocal({ [KEY_SETTINGS]: next });
    return next;
  });
  return settingsQueue;
}

/** Calls back when the popup or another tab changes the settings (and for this tab's own saves). */
export function onSettingsChanged(callback) {
  chrome.storage.onChanged.addListener((changes, area) => {
    const next = changes[KEY_SETTINGS]?.newValue;
    if (area === 'local' && next) callback({ ...DEFAULT_SETTINGS, ...next });
  });
}

export async function loadTemplates() {
  const res = await getLocal([KEY_TEMPLATES, KEY_TOUR]);
  const stored = res[KEY_TEMPLATES];
  if (Array.isArray(stored) && stored.length > 0) return stored;
  // Seed defaults on first run. Only then the tour is due: an empty list means that somebody deleted theirs.
  await setLocal({ [KEY_TEMPLATES]: DEFAULT_TEMPLATES, ...(stored === undefined && !res[KEY_TOUR] && { [KEY_TOUR]: 'due' }) });
  return DEFAULT_TEMPLATES.map((t) => ({ ...t }));
}

export async function saveTemplates(templates) {
  await setLocal({ [KEY_TEMPLATES]: templates });
  return templates;
}

export const isTourDue = async () => (await getLocal([KEY_TOUR]))[KEY_TOUR] === 'due';
export const finishTour = () => setLocal({ [KEY_TOUR]: 'done' });

/** Calls back when the tour was shown in this or another tab. */
export function onTourFinished(callback) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[KEY_TOUR]?.newValue === 'done') callback();
  });
}

export async function loadSnippetPacks() {
  const res = await getLocal([KEY_SNIPPETS]);
  return Array.isArray(res[KEY_SNIPPETS]) ? res[KEY_SNIPPETS] : [];
}

export async function saveSnippetPacks(packs) {
  await setLocal({ [KEY_SNIPPETS]: packs });
  return packs;
}

export async function loadDraft(problemKey, language) {
  const key = draftKey(problemKey, language);
  const res = await getLocal([key]);
  const val = res[key];
  return typeof val === 'string' ? val : null;
}

export async function saveDraft(problemKey, language, code) {
  await setLocal({ [draftKey(problemKey, language)]: code });
}

export async function loadCustomTests(problemKey) {
  const key = testsKey(problemKey);
  const res = await getLocal([key]);
  return Array.isArray(res[key]) ? res[key] : null;
}

export async function saveCustomTests(problemKey, tests) {
  await setLocal({ [testsKey(problemKey)]: tests });
}

export async function loadProblemMeta(problemKey) {
  const key = metaKey(problemKey);
  const res = await getLocal([key]);
  return res[key] || {};
}

let metaQueue = Promise.resolve();

export function saveProblemMeta(problemKey, meta) {
  metaQueue = metaQueue.then(async () => setLocal({ [metaKey(problemKey)]: { ...(await loadProblemMeta(problemKey)), ...meta } }));
  return metaQueue;
}

export async function loadCachedCompilers(siteId) {
  const key = KEY_COMPILERS[siteId];
  const res = await getLocal([key]);
  return Array.isArray(res[key]) ? res[key] : [];
}

export async function saveCachedCompilers(siteId, options) {
  if (!Array.isArray(options) || options.length === 0) return;
  await setLocal({ [KEY_COMPILERS[siteId]]: options });
}

export function getDefaultTemplateForLang(templates, language) {
  return (
    templates.find((t) => t.language === language && t.isDefault) ||
    templates.find((t) => t.language === language) ||
    null
  );
}

export function slugifyFilename(problem, ext) {
  const rawId = `${problem?.contestId || ''}${problem?.index || ''}`.trim() || 'problem';
  const rawTitle = (problem?.title || '')
    .replace(/^[A-Z0-9]+\.\s*|^Ex\.\s*/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return `${rawId}${rawTitle ? '_' + rawTitle : ''}${ext}`;
}
