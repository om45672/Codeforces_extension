import { createChrome } from './chrome.js';
import { CONTEST, createJudge, problemUrl } from './judge.js';
import { codeOf, createRunner } from './runner.js';

const MY_SNIPPETS = `{
  "Prefix sums": {
    "prefix": "pre",
    "description": "Sums of the first i values",
    "body": [
      "vector<long long> \${1:pre}(\${2:n} + 1);",
      "for (int i = 1; i <= \${2:n}; i++) {",
      "    \${1:pre}[i] = \${1:pre}[i - 1] + \${3:a}[i - 1];",
      "}$0"
    ]
  },
  "Disjoint sets": {
    "prefix": "dsu",
    "description": "Union-find with path halving",
    "body": [
      "struct DSU {",
      "    vector<int> up;",
      "    DSU(int n) : up(n) { iota(up.begin(), up.end(), 0); }",
      "    int find(int x) {",
      "        while (up[x] != x) x = up[x] = up[up[x]];",
      "        return x;",
      "    }",
      "    bool unite(int a, int b) {",
      "        a = find(a), b = find(b);",
      "        if (a == b) return false;",
      "        up[a] = b;",
      "        return true;",
      "    }",
      "};$0"
    ]
  },
  "First true": {
    "prefix": "bs",
    "description": "Binary search for the first value that works",
    "body": [
      "int low = \${1:0}, high = \${2:n};",
      "while (low < high) {",
      "    int mid = low + (high - low) / 2;",
      "    if (\${3:works}(mid)) high = mid;",
      "    else low = mid + 1;",
      "}$0"
    ]
  }
}
`;

/** Listeners the extension puts on the page and the window, so that they can be taken away with its panel. */
function collectListeners() {
  const added = [];
  for (const target of [window, document, document.documentElement]) {
    target.addEventListener = (...args) => {
      added.push([target, args]);
      EventTarget.prototype.addEventListener.apply(target, args);
    };
  }
  return () => { for (const [target, args] of added) EventTarget.prototype.removeEventListener.apply(target, args); };
}

/** The page of a problem with the extension running on it, as after opening it in a tab. */
export class App {
  constructor({ settings }) {
    this.baseSettings = settings;
    this.index = '';
    this.panel = null;
    this.toldLinks = 0;
  }

  /** Everything the visitor or a scene did is gone. */
  async reset({ keepLook = false } = {}) {
    const { theme, darkTheme, lightTheme, restylePage } = keepLook && this.panel ? this.panel.settings : {};
    this.leave();
    this.browser = createChrome((message) => this.answer(message));
    this.runner = createRunner((event) => this.browser.tell({ type: 'cfse:native-event', event }));
    this.judge = createJudge((event) => this.browser.tell({ type: 'cfse:submit-event', event }));
    const helper = (name) => ({ language: 'cpp', code: { cpp: codeOf(name) } });
    this.browser.fill({
      'cfse:settings': { ...this.baseSettings, ...(theme && { theme, darkTheme, lightTheme, restylePage }) },
      // Shown once, over the very result that a scene is about.
      'cfse:debug:explained': true,
      'cfse:tour': 'done',
      'cfse:draft:contest:0:C:cpp': codeOf('buggy'),
      'cfse:draft:contest:0:E:cpp': codeOf('guess'),
      'cfse:stress:contest:0:C': { brute: helper('brute'), generator: helper('generator') },
      'cfse:history:contest:0:C': { versions: this.judge.earlier([['brute', 52], ['skips', 31]]) },
    });
    this.fresh = true;
    await this.show('C');
  }

  /** What the background worker would answer. */
  answer(message) {
    const { runner, judge } = this;
    switch (message.type) {
      case 'cfse:native-ping': return runner.ping();
      case 'cfse:runner-pair': return { pair: '' };
      case 'cfse:native-run': return runner.run(message.payload);
      case 'cfse:native-cancel': return { ok: true, cancelled: runner.cancel() };
      case 'cfse:daemon': return runner.daemon(message.path, message.body);
      case 'cfse:daemon-stream': return runner.daemon(message.path, message.body, { stream: true });
      case 'cfse:lint': return runner.lint(message);
      case 'cfse:complete': return { ok: true, items: [] };
      case 'cfse:headers-list': case 'cfse:headers-read': case 'cfse:headers-save': case 'cfse:headers-delete':
        return runner.headers[message.type.replace('cfse:headers-', '')](message);
      // The copies on disk are the runner's business. The panel keeps its own.
      case 'cfse:native-load-templates': case 'cfse:snippets-load': return { ok: true, exists: false };
      case 'cfse:native-save-templates': case 'cfse:snippets-save': return { ok: true };
      case 'cfse:native-save-solution': return { ok: false, error: 'The demo cannot write files on your computer.' };
      case 'cfse:submit': judge.submit(message.job); return { ok: true };
      case 'cfse:problem-rating': return judge.rating(message);
      case 'cfse:judge-page': case 'cfse:ocd-solved': return { ok: false }; // not asked for on a judge's page of its own, and without an OCD account
      case 'cfse:notify': case 'cfse:notify-clear': return { ok: true };
      case 'cfse:open-url': this.explainLink(); return { ok: true };
      default: return { ok: false, error: 'This is not part of the demo.' };
    }
  }

  explainLink() {
    this.panel?.toast({ title: 'This would open a page of the judge', description: 'The demo has only this one.' });
  }

  /** Where the extension goes when it opens another problem. */
  go(address) {
    const index = /^\/contest\/0\/problem\/(\w)$/.exec(new URL(address, CONTEST).pathname)?.[1];
    if (index === this.index) return;
    if (document.getElementById(`problem-${index}`)) void this.show(index);
    else this.panel.toast({ title: 'This problem is not in the demo', description: 'Only C and E are, and E is an interactive one.' });
  }

  /** Takes the panel away with everything it has running, as leaving a page does. */
  leave() {
    if (!this.panel) return;
    this.runner.cancel();
    this.judge.stop();
    this.panel.page.hints.toggle(false);
    this.panel.page.guard.stop();
    this.panel.submission.stopFollowing();
    this.browser.disconnect();
    this.forget();
  }

  async show(index) {
    if (this.index && !this.fresh) this.leave();
    this.fresh = false;
    this.index = index;
    const template = document.getElementById(`problem-${index}`);
    const { tags, rating } = template.dataset;
    document.getElementById('problem').replaceChildren(template.content.cloneNode(true));
    // In a box of their own: the panel before may still look at its tags when they are gone from the page.
    const box = document.createElement('div');
    box.append(...['Tags', ...tags.split('|'), `*${rating}`].map((text, i) => Object.assign(document.createElement(i ? 'span' : 'div'), { className: i ? 'tag-box' : 'caption', textContent: text })));
    document.getElementById('problem-tags').replaceChildren(box);
    scrollTo(0, 0);

    const dropListeners = collectListeners();
    const timers = new Set();
    const own = (start) => (action, ms, ...args) => { const id = start(action, ms, ...args); timers.add(id); return id; };
    this.forget = () => { dropListeners(); timers.forEach(clearTimeout); };
    const url = new URL(problemUrl(index));
    const extension = startExtension({
      chrome: this.browser.chrome,
      fetch: this.judge.fetch,
      location: { href: url.href, origin: url.origin, hostname: url.hostname, pathname: url.pathname, search: '', hash: '', assign: (to) => this.go(to), reload: () => { void this.show(this.index); } },
      setTimeout: own(setTimeout),
      setInterval: own(setInterval),
    });
    this.extension = extension;
    if (!this.browser.chrome.storage.local.seeded) {
      this.browser.chrome.storage.local.seeded = true;
      await this.browser.chrome.storage.local.set({ 'cfse:snippetPacks': [extension.snippetPack(MY_SNIPPETS, 'my-snippets.json', 'cpp')] });
    }
    this.panel = await extension.openPanel();
    this.dressUp();
    this.onShow?.();
    // Until the runner has answered and the code is in the editor.
    while (!this.panel.hostReady || !this.panel.editor.getValue()) await new Promise((resolve) => { setTimeout(resolve, 20); });
    document.documentElement.dataset.ready = '';
  }

  /** What the demo adds to the panel: a caret that shows while a scene types, and links that lead nowhere. */
  dressUp() {
    // The panel closes its shadow root to scripts of the page. main.js keeps it open here, where nothing can be run.
    const { host } = this.panel;
    const style = document.createElement('style');
    style.textContent = `
      :host([data-view="panel"]) .cfse-app { --cfse-width: 100vw; }
      :host([data-view="page"]) .cfse-root { visibility: hidden; translate: calc(100% + 30px) 0; }
      :host([data-strip]) .cfse-root { top: 40px; }
      :host([data-view="panel"]) .cfse-appearance > [data-popover] { position: fixed; inset: 52px 8px auto auto; max-width: calc(100vw - 16px); max-height: calc(100vh - 62px); }
      :host([data-view="panel"][data-strip]) .cfse-appearance > [data-popover] { top: 92px; max-height: calc(100vh - 100px); }
      @media (max-width: 560px) {
        dialog .cfse-split { grid-template: auto minmax(0, 1fr) / minmax(0, 1fr) !important; }
        dialog .cfse-side { max-height: 172px; border-right: 0 !important; border-bottom: 1px solid var(--border); }
      }
      .cfse-app[data-typing] .cm-editor > .cm-scroller > .cm-cursorLayer .cm-cursor { display: block; }`;
    host.shadowRoot.append(style);
    const follow = (e) => {
      const link = e.composedPath().find((el) => el.localName === 'a' && el.hasAttribute?.('href'));
      if (!link || link.hasAttribute('download') || link.closest('.cfse-contest-tabs') || link.className === 'cfse-show-spoilers') return;
      e.preventDefault();
      this.explainLink();
    };
    host.shadowRoot.addEventListener('click', follow);
    host.shadowRoot.addEventListener('auxclick', follow);
    this.followLink = follow;
  }
}
