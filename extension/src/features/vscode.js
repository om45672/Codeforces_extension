import { LANGUAGES } from '../state/defaults.js';
import { loadDraft, loadValue, saveValue, slugifyFilename } from '../state/storage.js';
import { html } from '../ui/dom.js';

const POLL_MS = 1000;
const OFFLINE_POLL_MS = 5000;
/** Typing rests this long before the file is written. */
const PAUSE_MS = 500;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const plain = (text) => String(text ?? '').replace(/\r\n?/g, '\n');
const isOffline = (res) => Boolean(res?.hostMissing) || /context invalidated|receiving end|message (channel|port)/i.test(res?.error || '');

/** Where the caret belongs after the text around it was replaced: next to the same characters as before, if they are still there. */
export function caretAfter(before, after, caret) {
  const most = Math.min(before.length, after.length);
  let start = 0;
  while (start < most && before[start] === after[start]) start += 1;
  if (caret <= start) return caret;
  let end = 0;
  while (end < most - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end += 1;
  return caret >= before.length - end ? after.length - (before.length - caret) : Math.min(caret, after.length - end);
}

/**
 * One file in the user's folder that the page and VS Code both write. `base` is the text both sides had last, and `hash` that of the
 * file then, so each side can tell what the other one did. The runner refuses to write over a version the page has not seen.
 */
export class SharedFile {
  constructor(panel) {
    this.panel = panel;
    this.link = null; // { language, folder, fileName, editor, base, hash }
    this.typedAt = 0;
  }

  key(language) {
    return `vscode:${this.panel.problem.key}:${language}`;
  }

  /** What the panel's file would be right now. */
  target() {
    const { problem, settings } = this.panel;
    return { language: settings.language, folder: settings.vscodeFolder, fileName: slugifyFilename(problem, LANGUAGES[settings.language].ext) };
  }

  remember(link, linked = true) {
    const { language, ...rest } = link;
    return saveValue(this.key(language), { ...rest, linked });
  }

  ask(path, link, body = {}) {
    return this.panel.daemon(path, { folder: link.folder, fileName: link.fileName, ...body });
  }

  // ---- Opening ----

  async open() {
    if (this.opening) return;
    this.opening = true;
    try {
      await this.openNow();
    } finally {
      this.opening = false;
    }
  }

  async openNow() {
    const { panel } = this;
    const failed = (res) => panel.toast(isOffline(res)
      ? { title: 'VS Code cannot be opened', description: 'It is opened by the local runner, which is off.', category: 'warning' }
      : { title: 'VS Code was not opened', description: res.error, category: 'error', duration: 7000 });
    if (this.link) {
      await this.sync({ now: true });
      const again = this.link && (await this.ask('/vscode/open', this.link));
      if (again && !again.ok) failed(again);
      if (again?.ok) panel.saved(`Opened in ${again.editor}`);
      return;
    }

    const link = this.target();
    await panel.saveDraftNow();
    const found = await this.ask('/vscode/read', link);
    if (!found.ok) {
      failed(found);
      return;
    }
    const stored = await loadValue(this.key(link.language));
    const seen = stored?.folder === link.folder ? stored : null;
    let mine = panel.editor.getValue();
    const theirs = plain(found.code);
    if (found.exists && theirs !== mine) {
      const choice = seen?.hash === found.hash ? 'page' : seen?.base === mine ? 'disk' : await this.choose(mine, found);
      if (!choice) return;
      const undo = () => panel.editor.run('undo');
      if (choice === 'disk') {
        this.show(theirs);
        panel.toast({ title: 'Now using the code from the file', undo });
      } else if (seen?.hash !== found.hash) {
        // The version that is about to be replaced on disk stays within reach.
        this.show(theirs);
        this.show(mine);
        panel.toast({ title: 'Now using the code from this page', description: 'Undo brings back the one from the file.', undo });
      }
      mine = panel.editor.getValue();
    }
    link.base = mine;
    link.hash = found.hash || '';
    if (!found.exists || theirs !== mine) {
      const res = await this.ask('/vscode/write', link, { code: mine, hash: link.hash });
      if (!res.ok || !res.written) {
        failed(res.ok ? { error: 'The file changed at the same moment. Try again.' } : res);
        return;
      }
      link.hash = res.hash;
    }
    const opened = await this.ask('/vscode/open', link);
    if (!opened.ok) {
      failed(opened.missing ? { error: `${opened.error} Your code is saved in ${found.path}.` } : opened);
      return;
    }
    link.editor = opened.editor;
    if (panel.settings.language !== link.language) return;
    this.start(link);
    panel.toast({ title: `Opened in ${link.editor}`, description: `Saved changes appear on both sides. The file is ${link.fileName}.`, category: 'success' });
  }

  /** Two versions that do not know each other: only the user can tell which one to go on with. */
  choose(mine, found) {
    this.sheet?.dialog.remove();
    this.sheet = this.panel.sheet({ id: 'vscode', title: 'Which version do you want to keep?', width: 880, height: 560 });
    const { dialog, body } = this.sheet;
    const date = new Date(found.changedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
    const side = (id, title, note, code) => html`<section class="cfse-vscode-side">
      <header><div><b>${title}</b><p class="cfse-note">${note}</p></div><button type="button" class="btn" data-variant="${id === 'page' ? 'primary' : 'outline'}" data-size="sm" data-keep="${id}">Keep this one</button></header>
      <pre class="cfse-well" tabindex="0" aria-label="${title}">${code || '(empty)'}</pre></section>`;
    body.innerHTML = html`<p class="cfse-note cfse-vscode-why">The folder already has a file for this problem, with other code: ${found.path}</p>
      <div class="cfse-vscode-sides">${side('page', 'On this page', 'What the editor shows now', mine)}${side('disk', 'In the file', `Changed ${date}`, plain(found.code))}</div>`;
    return new Promise((resolve) => {
      body.addEventListener('click', (e) => {
        const { keep } = e.target.closest('[data-keep]')?.dataset || {};
        if (!keep) return;
        resolve(keep);
        dialog.close();
      });
      dialog.addEventListener('close', () => resolve(null));
      this.sheet.open();
    });
  }

  // ---- Keeping both sides the same ----

  start(link) {
    this.link = link;
    this.missing = 0;
    this.offline = false;
    this.remember(link);
    this.schedule(POLL_MS);
  }

  /** Ends the link. What both sides had last stays known, so that opening it again needs no question. */
  stop(reason = null) {
    const { link } = this;
    if (!link) return;
    this.link = null;
    clearTimeout(this.timer);
    this.remember(link, false);
    this.panel.toast({ title: `No longer syncing with ${link.editor}`, description: reason || `${link.fileName} stays in your folder.`, category: reason ? 'warning' : 'info' });
  }

  /** Goes on after a reload, or after the user came back to this language. */
  async resume() {
    const target = this.target();
    const stored = await loadValue(this.key(target.language));
    if (!stored?.linked || stored.folder !== target.folder || stored.fileName !== target.fileName) return;
    const { panel } = this;
    for (;;) {
      const draft = await loadDraft(panel.problem.key, target.language);
      if (panel.settings.language !== target.language || this.link || draft === null) return;
      // Right after a change of language the editor still shows the code of the other one, which must not get into this file.
      if (draft === panel.editor.getValue()) break;
      await sleep(PAUSE_MS);
    }
    const { linked, ...link } = stored;
    this.start({ ...link, language: target.language });
    await this.sync();
  }

  schedule(delay) {
    clearTimeout(this.timer);
    this.timer = setTimeout(async () => {
      if (!this.link || document.visibilityState === 'hidden') return;
      await this.sync();
      if (this.link) this.schedule(this.offline ? OFFLINE_POLL_MS : POLL_MS);
    }, delay);
  }

  /** `now` does not wait for a pause in typing. */
  async sync({ now = false } = {}) {
    if (this.syncing) {
      await this.syncing;
      if (!now) return;
    }
    const { link } = this;
    if (!link) return;
    this.syncing = this.exchange(link, now);
    try {
      await this.syncing;
    } finally {
      this.syncing = null;
    }
  }

  async exchange(link, now) {
    const { panel } = this;
    const mine = panel.editor.getValue();
    const changed = mine !== link.base;
    if (changed && !now && Date.now() - this.typedAt < PAUSE_MS) return;
    const res = changed
      ? await this.ask('/vscode/write', link, { code: mine, hash: link.hash })
      : await this.ask('/vscode/read', link, { hash: link.hash });
    // The link may have ended while the runner answered.
    if (this.link !== link) return;
    if (!res.ok) {
      this.trouble(res);
      return;
    }
    if (this.offline) {
      this.offline = false;
      panel.saved(`Syncing with ${link.editor} again`);
    }
    if (changed && res.written) {
      Object.assign(link, { base: mine, hash: res.hash });
      this.remember(link);
      panel.saved(`Synced with ${link.editor}`);
      return;
    }
    if (!changed && !res.exists) {
      this.missing += 1; // some editors replace a file instead of writing it, so it can be away for a moment
      if (this.missing > 1) this.stop(`${link.fileName} is gone from the folder. Your code is still here.`);
      return;
    }
    this.missing = 0;
    if (changed || res.changed) this.receive(link, res);
  }

  /** The file has something new. */
  receive(link, res) {
    const { panel } = this;
    const mine = panel.editor.getValue();
    const theirs = plain(res.code);
    const conflict = mine !== link.base && mine !== theirs;
    if (mine !== theirs) this.show(theirs);
    Object.assign(link, { base: theirs, hash: res.hash });
    this.remember(link);
    if (!conflict) {
      if (mine !== theirs) panel.saved(`Updated from ${link.editor}`);
      return;
    }
    panel.toast({
      title: 'The code changed on both sides',
      description: `You now see the one from ${link.editor}. Yours is one undo away.`,
      category: 'warning',
      duration: 15000,
      action: {
        label: 'Use mine',
        run: () => {
          if (panel.settings.language !== link.language) return;
          this.show(mine);
          this.sync({ now: true });
        },
      },
    });
  }

  show(code) {
    const { editor } = this.panel;
    const before = editor.getValue();
    const caret = editor.view?.state.selection.main.head ?? 0;
    editor.setValue(code, { cursorOffset: caretAfter(before, code, caret), recordHistory: true });
    this.panel.saveDraftNow();
    this.panel.lintSoon(150);
  }

  trouble(res) {
    if (!isOffline(res)) {
      this.stop(res.error);
      return;
    }
    if (!this.offline) this.panel.toast({ title: `Not syncing with ${this.link.editor} right now`, description: 'The local runner does not answer. It goes on by itself once the runner is back.', category: 'warning' });
    this.offline = true;
  }

  // ---- What happens in the panel ----

  onCodeChange() {
    this.typedAt = Date.now();
    if (this.link && !this.offline) this.schedule(PAUSE_MS + 30);
  }

  onSettings(patch) {
    if ('vscodeFolder' in patch) this.stop('The folder is another one now. Open the code again to sync it there.');
    if ('language' in patch) {
      this.link = null; // each language has its own file
      clearTimeout(this.timer);
      this.resume();
    }
  }

  onVisibility() {
    if (!this.link) return;
    // Someone who types here and then turns to VS Code expects to find it there.
    if (document.visibilityState === 'hidden') this.sync({ now: true });
    else this.schedule(0);
  }
}

export function vscode(panel) {
  if (panel.covered) return null; // the file is named after the judge's problem, and leaving the browser counts as being away
  const file = new SharedFile(panel);
  const entries = () => [
    { title: 'Open in VS Code', icon: 'openFile', words: 'cursor external editor file sync', note: file.link ? 'Linked' : '', run: () => file.open() },
    ...(file.link ? [{ title: `Stop syncing with ${file.link.editor}`, icon: 'close', words: 'vs code unlink disconnect', run: () => file.stop() }] : []),
  ];
  return {
    id: 'vscode',
    css: `
      .cfse-vscode-why { padding: 14px 18px 0; }
      .cfse-vscode-sides { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr)); gap: 16px; flex: 1; min-height: 0; padding: 14px 18px 18px; }
      .cfse-vscode-side { display: flex; flex-direction: column; gap: 9px; min-width: 0; min-height: 160px; }
      .cfse-vscode-side header { display: flex; align-items: center; gap: 10px; }
      .cfse-vscode-side header > div { flex: 1; min-width: 0; font-size: 12.5px; }
      .cfse-vscode-side pre { flex: 1; min-height: 0; max-height: none; margin: 0; overflow: auto; }`,
    codeMenu: entries,
    commands: entries,
    settings: () => [{
      section: 'editor',
      fields: [{ key: 'vscodeFolder', label: 'Folder for VS Code', type: 'text', placeholder: '~/.cf-side-editor/workspace', hint: '“Open in VS Code” saves your code here. From then on, changes on either side appear on the other.' }],
    }],
    start() {
      document.addEventListener('visibilitychange', () => file.onVisibility());
      return file.resume();
    },
    onCodeChange: () => file.onCodeChange(),
    onSettings: (patch) => file.onSettings(patch),
  };
}
