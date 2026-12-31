import { CodeEditor } from '../editor/codeEditor.js';
import { renderCode } from '../editor/editorTheme.js';
import { parseVscodeSnippets } from '../editor/snippets.js';
import { HEADERS_DIR, installCmd, LANGUAGES, LANGUAGE_ORDER, expandTemplatePlaceholders } from '../state/defaults.js';
import { COMPUTER, HAS_RUNNER, NO_RUNNER, SYSTEM, TERMINAL, snippetsPlace } from '../state/platform.js';
import { copyFrom, formatBytes, html, icon, iconButton, raw } from './dom.js';

const AUTOSAVE_MS = 500;
const SNIPPETS = snippetsPlace(SYSTEM);
const TOKENS = ['CURSOR', 'PROBLEM_NAME', 'CONTEST_ID', 'INDEX', 'URL', 'DATE', 'TIME_LIMIT', 'MEMORY_LIMIT'].map((t) => `{{${t}}}`);
const NEW_PACK = `{
  "Disjoint set": {
    "prefix": "dsu",
    "description": "Union-find",
    "body": [
      "struct DSU {",
      "    $0",
      "};"
    ]
  }
}
`;

/** Opens the system's file picker. */
const pickFiles = (accept, multiple = false) => new Promise((resolve) => {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept, multiple });
  input.addEventListener('change', () => resolve([...input.files]));
  input.click();
});

const languageOptions = (selected, first = '') => html`${first && html`<option value="all" ${selected === 'all' ? 'selected' : ''}>${first}</option>`}
  ${LANGUAGE_ORDER.map((id) => html`<option value="${id}" ${id === selected ? 'selected' : ''}>${LANGUAGES[id].label}</option>`)}`;
const button = (action, name, label, variant = 'outline', extra = '') =>
  html`<button type="button" class="btn" data-variant="${variant}" data-do="${action}" ${extra}>${name && icon(name)}${label}</button>`;
const entry = (id, title, note, current, badge = '') =>
  html`<button type="button" class="cfse-entry" data-do="select" data-id="${id}" aria-current="${current}"><b>${title}</b>${badge}<small>${note}</small></button>`;
const uniqueName = (name, taken) => {
  const [, stem, extension] = /^(.*?)(\.[^.]*)?$/.exec(name);
  let result = name;
  for (let i = 2; taken.includes(result); i += 1) result = `${stem}${i}${extension || ''}`;
  return result;
};

/** One tab of the library: a list on the left, the selected entry on the right. Edits save themselves. */
class Shelf {
  constructor(panel, el, close) {
    this.panel = panel;
    this.el = el;
    this.close = close;
    this.id = null;
    el.addEventListener('click', (e) => {
      const target = e.target.closest('[data-do]');
      if (target) this[target.dataset.do](target, e);
    });
    el.addEventListener('change', (e) => { if (e.target.dataset.field) this.changeField(e.target.dataset.field, e.target.value); });
  }

  layout(side, work) {
    this.editor?.destroy();
    this.editor = null;
    this.el.innerHTML = html`<div class="cfse-split"><div class="cfse-side">${side}</div><div class="cfse-work">${work}</div></div>`;
  }

  mountEditor(code, language) {
    const parent = this.el.querySelector('.cfse-field-editor');
    this.editor = new CodeEditor({
      parent,
      initialCode: code,
      language,
      tabSize: this.panel.settings.tabSize,
      autoSuggest: false,
      onChange: () => this.saveSoon(),
      onSave: () => this.flush(),
    });
  }

  select(target) {
    this.flush();
    this.id = target.dataset.id;
    this.render();
    this.el.querySelector('[aria-current="true"]')?.focus();
  }

  saveSoon() {
    this.pending = true;
    this.say('');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), AUTOSAVE_MS);
  }

  /** Saves pending edits now. The text is read before the first await, so the editor may go away. */
  async flush() {
    clearTimeout(this.timer);
    if (!this.pending) return;
    this.pending = false;
    try {
      this.say((await this.save()) || 'Saved');
    } catch (err) {
      this.say(`Not saved yet: ${err.message}`, true);
    }
  }

  say(text, bad = false) {
    const status = this.el.querySelector('[data-status]');
    if (!status) return;
    status.textContent = text;
    status.style.color = bad ? 'var(--destructive)' : '';
  }

  leave() {
    this.flush();
    this.editor?.destroy();
    this.editor = null;
  }
}

class TemplateShelf extends Shelf {
  current() {
    const { templates, settings } = this.panel;
    return templates.find((t) => t.id === this.id) || templates.find((t) => t.language === settings.language && t.isDefault) || templates[0] || null;
  }

  render() {
    const { templates } = this.panel;
    const current = this.current();
    this.id = current?.id || null;
    this.layout(
      html`${button('create', 'filePlus', 'Save my current code')}
        <div class="cfse-side-list">${LANGUAGE_ORDER.flatMap((language) => templates.filter((t) => t.language === language)).map((t) =>
          entry(t.id, t.name, t.isDefault ? `Default for ${LANGUAGES[t.language].label}` : LANGUAGES[t.language].label, t.id === this.id, t.isDefault ? icon('star') : ''))}</div>
        <footer>${button('importFile', 'upload', 'Import', 'ghost')}${button('exportFile', 'download', 'Export', 'ghost')}</footer>`,
      current ? html`
        <header>
          <input type="text" class="input" data-field="name" value="${current.name}" aria-label="Template name" spellcheck="false" />
          <select class="select" data-field="language" aria-label="Language">${languageOptions(current.language)}</select>
          ${button('makeDefault', current.isDefault ? 'star' : 'starOutline', current.isDefault ? 'Default' : 'Make default', 'ghost', raw(`data-tip="New ${LANGUAGES[current.language].label} problems start with the default template" aria-pressed="${current.isDefault}"`))}
        </header>
        <div class="cfse-field-editor"></div>
        <div class="cfse-tokens" aria-label="Placeholders">${TOKENS.map((t) => html`<button type="button" data-do="insertToken" data-tip="${t === '{{CURSOR}}' ? 'Where the caret goes' : 'Filled in when the template is used'}">${t}</button>`)}</div>
        <footer>${button('apply', '', 'Use in editor', 'primary')}${button('insert', '', 'Insert at cursor')}${button('takeCode', '', 'Replace with my code', 'ghost')}
          <span class="cfse-spacer"></span><span class="cfse-note" data-status role="status"></span>${iconButton('trash', 'Delete template', 'data-do="remove" data-danger')}</footer>`
        : html`<div class="cfse-empty">${icon('fileCode')}<b>No templates yet</b><p>Save the code you have open and start every new problem from it.</p></div>`
    );
    if (current) this.mountEditor(current.code, current.language);
  }

  change(patch) {
    const now = Date.now();
    return this.panel.saveTemplates(this.panel.templates.map((t) => (t.id === this.id ? { ...t, ...patch, updatedAt: now } : t)));
  }

  save() {
    return this.change({ code: this.editor.getValue() }).then(() => 'Saved');
  }

  async changeField(field, value) {
    await this.flush();
    if (field === 'name') await this.change({ name: value.trim() || 'Untitled' });
    if (field === 'language') {
      const taken = this.panel.templates.some((t) => t.id !== this.id && t.language === value && t.isDefault);
      await this.change({ language: value, isDefault: !taken });
    }
    this.render();
    this.say('Saved');
  }

  async create() {
    this.flush();
    const { templates, settings, editor } = this.panel;
    const { language } = settings;
    const template = {
      id: `tpl-${Date.now()}`,
      name: uniqueName(`${LANGUAGES[language].label} template`, templates.map((t) => t.name)),
      language,
      code: editor.getValue(),
      isDefault: !templates.some((t) => t.language === language && t.isDefault),
      updatedAt: Date.now(),
    };
    this.id = template.id;
    await this.panel.saveTemplates([...templates, template]);
    this.render();
    this.say('Saved. Give it a name.');
    this.el.querySelector('[data-field="name"]').select();
  }

  async makeDefault() {
    await this.flush();
    const { language } = this.current();
    await this.panel.saveTemplates(this.panel.templates.map((t) => (t.language === language ? { ...t, isDefault: t.id === this.id, updatedAt: Date.now() } : t)));
    this.render();
  }

  insertToken(target) {
    this.editor.insertAtCursor(target.textContent);
  }

  takeCode() {
    this.editor.setValue(this.panel.editor.getValue(), { recordHistory: true });
    this.saveSoon();
  }

  apply() {
    const template = { ...this.current(), code: this.editor.getValue() };
    this.close();
    this.panel.applyTemplate(template);
  }

  insert() {
    const { code } = expandTemplatePlaceholders(this.editor.getValue(), this.panel.problem);
    this.close();
    this.panel.editor.insertAtCursor(code);
  }

  async remove() {
    this.pending = false;
    const before = this.panel.templates;
    const { name } = this.current();
    await this.panel.saveTemplates(before.filter((t) => t.id !== this.id));
    this.render();
    this.panel.toast({ title: `${name} deleted`, undo: async () => { await this.panel.saveTemplates(before); this.render(); } });
  }

  exportFile() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(this.panel.templates, null, 2)], { type: 'application/json' }));
    Object.assign(document.createElement('a'), { href: url, download: 'cf-side-editor-templates.json' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async importFile() {
    const [file] = await pickFiles('.json,application/json');
    if (!file) return;
    const before = this.panel.templates;
    try {
      const parsed = JSON.parse(await file.text());
      const list = (Array.isArray(parsed) ? parsed : parsed?.templates || []).filter((t) => typeof t?.name === 'string' && typeof t.code === 'string');
      if (!list.length) throw new Error('there are no templates in it');
      const added = list.map((t, i) => ({
        id: t.id || `tpl-${Date.now()}-${i}`,
        name: t.name,
        language: LANGUAGES[t.language] ? t.language : 'cpp',
        code: t.code,
        isDefault: Boolean(t.isDefault),
        updatedAt: Date.now(),
      }));
      const replacedDefaults = new Set(added.filter((t) => t.isDefault).map((t) => t.language));
      const kept = before.filter((t) => !added.some((a) => a.id === t.id)).map((t) => (replacedDefaults.has(t.language) ? { ...t, isDefault: false } : t));
      await this.panel.saveTemplates([...kept, ...added]);
      this.id = added[0].id;
      this.render();
      this.panel.toast({ title: `${added.length} template${added.length > 1 ? 's' : ''} imported`, category: 'success', undo: async () => { await this.panel.saveTemplates(before); this.render(); } });
    } catch (err) {
      this.panel.toast({ title: `Could not import ${file.name}`, description: err.message, category: 'error' });
    }
  }
}

class SnippetShelf extends Shelf {
  constructor(...args) {
    super(...args);
    this.editing = false;
    this.el.addEventListener('input', (e) => { if (e.target.matches('[type="search"]')) this.filter(e.target.value); });
    this.el.addEventListener('toggle', (e) => this.expand(e.target), true);
  }

  current() {
    return this.panel.snippetPacks.find((p) => p.id === this.id) || this.panel.snippetPacks[0] || null;
  }

  render() {
    const packs = this.panel.snippetPacks;
    const pack = this.current();
    this.id = pack?.id || null;
    const count = (p) => `${p.snippets.length} snippet${p.snippets.length === 1 ? '' : 's'}`;
    this.layout(
      html`${button('upload', 'upload', 'Add a VS Code file')}${button('create', 'plus', 'Write or paste one', 'ghost')}
        <div class="cfse-side-list">${packs.map((p) => entry(p.id, p.name, `${LANGUAGES[p.language]?.label || 'Any language'}, ${count(p)}`, p.id === this.id))}</div>
        <p class="cfse-note">VS Code keeps yours in <code>${SNIPPETS.folder}</code>. ${SNIPPETS.hint} ${iconButton('copy', 'Copy the path', 'data-do="copyPath"')}</p>`,
      pack ? html`
        <header>
          <input type="text" class="input" data-field="name" value="${pack.name}" aria-label="File name" spellcheck="false" />
          <select class="select" data-field="language" aria-label="Language">${languageOptions(pack.language, 'Any language')}</select>
          ${button('toggleEditing', this.editing ? 'eye' : 'pencil', this.editing ? 'Browse' : 'Edit file')}
          ${iconButton('trash', 'Remove this file', 'data-do="remove" data-danger')}
        </header>
        ${this.editing
          ? html`<div class="cfse-field-editor"></div><footer><span class="cfse-note">Comments, trailing commas, <code>$0</code> and <code>\${1:name}</code> all work.</span><span class="cfse-spacer"></span><span class="cfse-note" data-status role="status"></span></footer>`
          : html`<input type="search" class="input" placeholder="Search ${count(pack)}" aria-label="Search snippets" />
            <div class="cfse-snips">${pack.snippets.map((s, i) => html`<details class="cfse-snip" data-index="${i}"><summary>${s.prefixes.slice(0, 2).map((p) => html`<code>${p}</code>`)}<span>${s.description || s.name}</span><button type="button" class="btn" data-variant="outline" data-size="xs" data-do="insert">Insert</button></summary></details>`)}</div>
            <p class="cfse-note">In the editor, type the highlighted name and press Tab.</p>`}`
        : html`<div class="cfse-empty">${icon('puzzle')}<b>Bring your VS Code snippets</b><p>Add your <code>.json</code> or <code>.code-snippets</code> file, then type a snippet’s name in the editor and press Tab.</p></div>`
    );
    if (pack && this.editing) this.mountEditor(pack.rawJson || rawPack(pack), 'json');
  }

  expand(details) {
    if (!details.open || details.querySelector('pre')) return;
    const pack = this.current();
    const pre = document.createElement('pre');
    pre.className = 'cfse-well';
    const body = pack.snippets[details.dataset.index].body.replace(/\$\{\d+:([^{}]*)\}|\$\{?\d+\}?/g, '$1');
    pre.append(renderCode(body, LANGUAGES[pack.language] ? pack.language : this.panel.settings.language));
    details.append(pre);
  }

  filter(query) {
    const q = query.trim().toLowerCase();
    const { snippets } = this.current();
    this.el.querySelectorAll('.cfse-snip').forEach((el) => {
      const s = snippets[el.dataset.index];
      el.hidden = !`${s.name} ${s.prefixes.join(' ')} ${s.description}`.toLowerCase().includes(q);
    });
  }

  insert(target, e) {
    e.preventDefault();
    const { body } = this.current().snippets[target.closest('.cfse-snip').dataset.index];
    this.close();
    this.panel.editor.insertSnippet(body);
  }

  toggleEditing() {
    this.flush();
    this.editing = !this.editing;
    this.render();
  }

  store(pack) {
    const packs = this.panel.snippetPacks;
    const at = packs.findIndex((p) => p.id === pack.id || p.name === pack.name);
    return this.panel.saveSnippets(at === -1 ? [...packs, pack] : packs.with(at, pack));
  }

  async save() {
    const pack = this.current();
    const rawJson = this.editor.getValue();
    const next = { ...parseVscodeSnippets(rawJson, pack.name, pack.language), id: pack.id, rawJson };
    await this.store(next);
    return `Saved, ${next.snippets.length} snippets`;
  }

  async changeField(field, value) {
    await this.flush();
    const pack = this.current();
    const name = field === 'name' ? (/\.(json|code-snippets)$/i.test(value) ? value : `${value.trim() || 'snippets'}.json`) : pack.name;
    await this.store({ ...pack, name, language: field === 'language' ? value : pack.language, updatedAt: Date.now() });
    this.render();
  }

  async create() {
    this.flush();
    const { language } = this.panel.settings;
    const name = uniqueName(`${language}.json`, this.panel.snippetPacks.map((p) => p.name));
    const pack = { ...parseVscodeSnippets(NEW_PACK, name, language), rawJson: NEW_PACK };
    await this.store(pack);
    this.id = pack.id;
    this.editing = true;
    this.render();
    this.editor.focus();
  }

  async upload() {
    for (const file of await pickFiles('.json,.code-snippets,application/json', true)) {
      try {
        const rawJson = await file.text();
        const pack = { ...parseVscodeSnippets(rawJson, file.name, 'all'), rawJson };
        await this.store(pack);
        this.id = pack.id;
        this.editing = false;
        this.panel.toast({ title: `${pack.snippets.length} snippets ready`, description: `From ${file.name}`, category: 'success' });
      } catch (err) {
        this.panel.toast({ title: `Could not read ${file.name}`, description: err.message, category: 'error' });
      }
    }
    this.render();
  }

  async remove() {
    this.pending = false;
    const before = this.panel.snippetPacks;
    const { name, id } = this.current();
    this.editing = false;
    await this.panel.saveSnippets(before.filter((p) => p.id !== id));
    this.render();
    this.panel.toast({ title: `${name} removed`, undo: async () => { await this.panel.saveSnippets(before); this.render(); } });
  }

  copyPath(target) {
    copyFrom(target, SNIPPETS.folder);
  }
}

/** The file text of a pack saved before the original text was kept. */
function rawPack(pack) {
  return JSON.stringify(Object.fromEntries(pack.snippets.map((s) => [s.name, {
    prefix: s.prefixes.length === 1 ? s.prefixes[0] : s.prefixes,
    body: s.body.split('\n'),
    ...(s.description ? { description: s.description } : {}),
    ...(s.scopes?.length ? { scope: s.scopes.join(',') } : {}),
  }])), null, 2);
}

/** Header files live on disk with the local runner, which passes their folder to the compiler. */
class HeaderShelf extends Shelf {
  async request(type, fields = {}) {
    const res = await this.panel.send({ type: `cfse:headers-${type}`, ...fields });
    if (!res?.ok) throw new Error(res?.error || 'the local runner did not answer');
    return res;
  }

  async render() {
    if (!this.panel.hostReady) {
      this.el.innerHTML = html`<div class="cfse-empty">${icon('terminal')}<b>The local runner is not running</b>${HAS_RUNNER ? html`<p>Headers of your own are files on this ${COMPUTER}, so only the local runner can use them. Start the runner once in ${TERMINAL}:</p><code>${installCmd()}</code>` : html`<p>${NO_RUNNER}</p>`}</div>`;
      return;
    }
    this.files = (await this.request('list')).headers || [];
    if (!this.files.some((h) => h.name === this.id)) this.id = this.files[0]?.name || null;
    const content = this.id ? (await this.request('read', { name: this.id })).content || '' : '';
    this.layout(
      html`${button('upload', 'upload', 'Add a header file')}${button('create', 'plus', 'New header', 'ghost')}
        <div class="cfse-side-list">${this.files.map((h) => entry(h.name, h.name, formatBytes(h.size) || 'Empty', h.name === this.id))}</div>
        <p class="cfse-note">Stored in <code>${HEADERS_DIR}</code></p>`,
      this.id ? html`
        <header><input type="text" class="input" data-field="name" value="${this.id}" aria-label="File name" spellcheck="false" />${iconButton('trash', 'Delete header', 'data-do="remove" data-danger')}</header>
        <div class="cfse-field-editor"></div>
        <footer><span class="cfse-note"><code>#include "${this.id}"</code> works when you run tests here. The judge does not have the file, so guard it with <code>#ifdef LOCAL</code>.</span><span class="cfse-spacer"></span><span class="cfse-note" data-status role="status"></span></footer>`
        : html`<div class="cfse-empty">${icon('hash')}<b>Your own headers</b><p>Add a file like <code>debug.h</code> and include it from any solution you run here.</p></div>`
    );
    if (this.id) this.mountEditor(content, 'cpp');
  }

  async save() {
    await this.request('save', { name: this.id, content: this.editor.getValue() });
  }

  async write(name, content) {
    const saved = await this.request('save', { name, content });
    this.id = saved.name;
    await this.render();
  }

  async changeField(field, value) {
    const content = this.editor.getValue();
    const old = this.id;
    try {
      await this.write(value.trim(), content);
      if (this.id !== old) await this.request('delete', { name: old });
      await this.render();
      this.say('Saved');
    } catch (err) {
      this.say(`Not renamed: ${err.message}`, true);
    }
  }

  async create() {
    await this.flush();
    await this.write(uniqueName('debug.h', this.files.map((h) => h.name)), '#pragma once\n');
    this.editor.goToLine(2);
  }

  async upload() {
    const [file] = await pickFiles('.h,.hpp,.hh,.hxx');
    if (!file) return;
    try {
      await this.write(file.name, await file.text());
    } catch (err) {
      this.panel.toast({ title: `Could not add ${file.name}`, description: err.message, category: 'error' });
    }
  }

  async remove() {
    this.pending = false;
    const name = this.id;
    const content = this.editor.getValue();
    await this.request('delete', { name });
    this.id = null;
    await this.render();
    this.panel.toast({ title: `${name} deleted`, undo: () => this.write(name, content) });
  }
}

const SHELVES = { templates: ['Templates', TemplateShelf], snippets: ['Snippets', SnippetShelf], headers: ['Headers', HeaderShelf] };

export class Library {
  constructor(panel, dialog) {
    this.dialog = dialog;
    dialog.innerHTML = html`<div>
      <div class="tabs cfse-library-tabs">
        <h2>Library</h2>
        <nav role="tablist" data-variant="line" aria-orientation="horizontal" aria-label="Library">${Object.entries(SHELVES).map(([id, [label]], i) => html`<button type="button" role="tab" id="cfse-shelf-${id}" aria-controls="cfse-shelf-${id}-panel" aria-selected="${i === 0}">${label}</button>`)}</nav>
        ${Object.keys(SHELVES).map((id, i) => html`<div role="tabpanel" id="cfse-shelf-${id}-panel" aria-labelledby="cfse-shelf-${id}" ${i === 0 ? '' : 'hidden'}></div>`)}
      </div>
      <button type="button" class="btn cfse-close" data-variant="ghost" data-size="icon-sm" data-close aria-label="Close">${icon('close')}</button>
    </div>`;
    const close = () => dialog.close();
    this.shelves = Object.fromEntries(Object.entries(SHELVES).map(([id, [, Type]]) => [id, new Type(panel, dialog.querySelector(`#cfse-shelf-${id}-panel`), close)]));
    this.tabs = dialog.querySelector('.tabs');
    new MutationObserver(() => this.showSelected()).observe(dialog.querySelector('nav'), { subtree: true, attributeFilter: ['aria-selected'] });
    dialog.addEventListener('close', () => { this.shown?.leave(); this.shown = null; });
  }

  open(shelf = 'templates') {
    if (!this.dialog.open) this.dialog.showModal();
    this.tabs.select(this.dialog.querySelector(`#cfse-shelf-${shelf}`));
    this.showSelected();
  }

  /** Opens the library on a new template made from the current code. */
  saveCurrentCode() {
    this.open('templates');
    return this.shelves.templates.create();
  }

  showSelected() {
    if (!this.dialog.open) return;
    const shelf = this.shelves[this.tabs.querySelector('[role="tab"][aria-selected="true"]').id.replace('cfse-shelf-', '')];
    if (shelf === this.shown) return;
    this.shown?.leave();
    this.shown = shelf;
    shelf.render();
  }
}
