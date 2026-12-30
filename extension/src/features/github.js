import { contestOf } from '../contest.js';
import { LANGUAGES } from '../state/defaults.js';
import { COMPUTER, SYSTEM, TERMINAL } from '../state/platform.js';
import { loadValue, saveValue } from '../state/storage.js';
import { html, icon } from '../ui/dom.js';
import { row, toggle } from '../ui/settingsDialog.js';

const HOLDS = 'github:holds';
const UNPUSHED = 'github:unpushed';
const GET_GIT = { mac: 'xcode-select --install', windows: 'winget install --id Git.Git -e', linux: 'sudo apt install git' }[SYSTEM];

/** A folder as an argument of a command to paste. PowerShell escapes with ` and takes curly quotes for quotes. It leaves ~ to the program, which does not know it. */
export function quoteFolder(folder, system = SYSTEM) {
  if (system === 'windows') {
    if (/^[\w:\\/.-]+$/.test(folder)) return folder;
    return `"${folder.replace(/[`$"“”„]/g, '`$&').replace(/^~(?=[\\/]|$)/, '$HOME')}"`;
  }
  return /^[\w~/.-]+$/.test(folder) ? folder : `"${folder.replace(/["\\`$]/g, '\\$&').replace(/^~(?=\/|$)/, '$HOME')}"`;
}
/** Rounds are sometimes made longer at the last minute, so a stored end time only counts a while after it. */
const MARGIN_MS = 15 * 60 * 1000;
const LONGEST_WAIT_MS = 24 * 60 * 60 * 1000;

// ---- Fair play: a solution must not be public while its contest runs. A push sends the whole branch, so one that waits holds back all. ----

/** Whether solutions to this contest may be public. Anything not known for sure is a no. */
export function mayPublish({ phase, endsAt }, now = Date.now()) {
  return phase === 'over' || (Number.isFinite(endsAt) && endsAt > 0 && now > endsAt + MARGIN_MS);
}

/** What still has to wait. `here` is the contest of this page, `contest` what is known about it; a newer end time replaces the stored one. */
export function stillHeld(holds, here, contest, now = Date.now()) {
  return holds
    .map((hold) => (hold.contest === here ? { ...hold, phase: contest.phase === 'unknown' ? hold.phase : contest.phase, endsAt: contest.endsAt ?? hold.endsAt } : hold))
    .filter((hold) => !mayPublish(hold, now));
}

/** How the user's repository names a problem. */
export function describe(site, problem) {
  const name = problem.name || problem.title.replace(/^(?:[A-Z]\d*|Ex)\.\s*/, '');
  const label = problem.label || `${problem.contestId}${problem.index}`;
  return {
    judge: site.id,
    contest: `${problem.kind === 'gym' ? 'gym' : ''}${problem.contestId}`,
    index: problem.index || problem.taskId || '',
    name,
    label: `${label} ${name}`,
  };
}

const exclusive = (task) => (globalThis.navigator?.locks ? navigator.locks.request('cfse-github', task) : task());
const joined = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

export class Repository {
  constructor(panel) {
    this.panel = panel;
    this.contestKey = `${panel.site.id}:${panel.problem.contestId}`;
    this.found = null; // the last answer of /github/check
  }

  /** The contest of this page. The courses of Codeforces have no contest to be fair to. */
  contest() {
    return this.panel.problem.kind === 'edu' ? { phase: 'over', endsAt: null } : contestOf(this.panel);
  }

  /** Drops the holds whose contest is over by now, and returns the others. */
  async holds() {
    const stored = await loadValue(HOLDS, []);
    if (!stored.length) return stored;
    const contest = stored.some((h) => h.contest === this.contestKey) ? await this.contest() : { phase: 'unknown', endsAt: null };
    const held = stillHeld(stored, this.contestKey, contest);
    if (JSON.stringify(held) !== JSON.stringify(stored)) await saveValue(HOLDS, held);
    return held;
  }

  /** Commits the code, and pushes if that is wanted and fair. `solved` is false for code that was not accepted just now. */
  save(code, language, { solved, byHand }) {
    return exclusive(() => this.saveNow(code, language, { solved, byHand }));
  }

  async saveNow(code, language, { solved, byHand }) {
    const { panel } = this;
    const { githubFolder: folder, githubPush } = panel.settings;
    const { label, ...place } = describe(panel.site, panel.problem);
    const again = { label: 'Try again', run: () => this.save(code, language, { solved, byHand }) };
    const contest = await this.contest();
    const before = await loadValue(HOLDS, []);
    const fair = mayPublish(contest);
    if (!fair) {
      // Noted before the commit exists, so that no push of another tab can slip in between.
      const others = before.filter((h) => h.key !== panel.problem.key);
      await saveValue(HOLDS, [...others, { key: panel.problem.key, contest: contest.round ? `round:${panel.problem.key}` : this.contestKey, label, url: panel.problem.problemUrl, phase: contest.phase, endsAt: contest.endsAt ?? null }]);
    }
    const res = await panel.daemon('/github/save', { folder, ...place, ext: LANGUAGES[language].ext, code, message: `${solved ? 'Solve' : 'Add'} ${label} (${panel.site.ownName || panel.site.name})` });
    if (!res.ok) {
      if (!fair) await saveValue(HOLDS, before);
      panel.toast({ title: 'Not saved to your repository', description: res.hostMissing ? 'The local runner is off.' : res.error, category: 'warning', action: again, duration: 9000 });
      return;
    }
    const file = panel.covered ? 'Your solution' : res.file; // its folder is named after the judge
    const known = { title: res.committed ? 'Saved to your repository' : 'Already in your repository', description: file, category: res.committed ? 'success' : 'info' };
    if (res.committed) await saveValue(UNPUSHED, true);
    else if (!fair) await saveValue(HOLDS, before); // committed earlier, so whatever was decided then still holds
    if (!githubPush) {
      if (res.committed || byHand) panel.toast(known);
      return;
    }
    const sent = await this.push();
    if (!res.committed && !byHand && !sent.pushed) return;
    if (sent.held) {
      const reason = fair ? 'It is pushed together with others that still wait for the end of their contest.'
        : contest.phase === 'unknown' ? 'It is not pushed yet, as it is not clear whether the contest is over.' : 'It is pushed once the contest is over.';
      panel.toast({ ...known, description: `${file}. ${reason}`, duration: 7000 });
      this.wakeUp(sent.held);
    } else if (sent.error) {
      panel.toast({ title: res.committed ? 'Saved to your repository, but not pushed' : 'Already in your repository, but not pushed', description: `${sent.error} The next push takes it along.`, category: 'warning', duration: 9000 });
    } else {
      panel.toast({ ...known, description: sent.pushed ? `${file}, pushed to ${sent.remote}` : sent.noRemote ? `${file}. The repository has no remote to push to.` : file });
    }
  }

  /** Pushes the branch if there is something to push and nothing has to wait. */
  async push() {
    const held = await this.holds();
    if (held.length) return { held };
    if (!(await loadValue(UNPUSHED, false))) return {};
    const res = await this.panel.daemon('/github/push', { folder: this.panel.settings.githubFolder });
    if (res.ok && (res.pushed || res.noRemote)) await saveValue(UNPUSHED, false);
    return { pushed: res.pushed, noRemote: res.noRemote, remote: res.remote, error: res.error || (res.ok ? '' : 'The push failed.') };
  }

  /** What had to wait goes out as soon as it may. Quiet when it does not work, as the next page tries again. */
  catchUp() {
    return exclusive(async () => {
      const { githubSync, githubPush, githubFolder } = this.panel.settings;
      if (!githubSync || !githubPush || !githubFolder) return;
      const waited = await loadValue(HOLDS, []);
      if (!waited.length && !(await loadValue(UNPUSHED, false))) return;
      const { held, pushed, remote } = await this.push();
      if (held) this.wakeUp(held);
      else if (pushed && waited.length) this.panel.toast({ title: 'Your solutions are pushed', description: `The contest is over: ${joined(waited.map((h) => h.label))} went to ${remote}.`, category: 'success', duration: 7000 });
    });
  }

  /** For a page that stays open past the end of the contest. */
  wakeUp(held) {
    clearTimeout(this.timer);
    const next = Math.min(...held.map((h) => (h.endsAt ? h.endsAt + MARGIN_MS : Infinity))) - Date.now() + 1000;
    if (next < LONGEST_WAIT_MS) this.timer = setTimeout(() => this.catchUp(), Math.max(1000, next));
  }

  // ---- By hand ----

  saveByHand() {
    const { panel } = this;
    const code = panel.editor.getValue();
    if (!panel.settings.githubFolder) {
      panel.toast({ title: 'Choose your repository first', description: 'It is the folder where your solutions are committed.', action: { label: 'Open settings', run: () => panel.settingsDialog.open('submit') } });
      return;
    }
    if (!code.trim()) {
      panel.toast({ title: 'There is no code to save yet' });
      return;
    }
    this.save(code, panel.settings.language, { solved: code === this.acceptedCode, byHand: true });
  }

  /** The user says that the contests we know nothing about are over. Those known to be on are not theirs to release here. */
  release() {
    return exclusive(async () => {
      await saveValue(HOLDS, (await loadValue(HOLDS, [])).filter((h) => h.phase !== 'unknown'));
      const { held, pushed, error } = await this.push();
      if (pushed) this.panel.toast({ title: 'Your solutions are pushed', category: 'success' });
      else if (error && !held) this.panel.toast({ title: 'Not pushed', description: error, category: 'warning' });
    }).then(() => this.check());
  }

  // ---- What the settings say about the folder ----

  async check() {
    const { panel } = this;
    const folder = panel.settings.githubFolder;
    const turn = (this.turn = (this.turn || 0) + 1);
    if (!folder) this.found = null;
    else {
      const found = await panel.daemon('/github/check', { folder });
      if (turn !== this.turn) return;
      this.found = found;
    }
    this.held = await this.holds();
    const place = panel.root.querySelector('#cfse-github-state');
    if (place) place.innerHTML = this.stateMarkup();
  }

  stateMarkup() {
    const { found, held = [] } = this;
    const { githubFolder: folder, githubPush } = this.panel.settings;
    const command = (text) => html`<br /><code>${text}</code>`;
    const quoted = quoteFolder(folder);
    const branch = html`Solutions are committed to ${found?.branch} as ${found?.name}`;
    const [title, text] = !folder ? ['No repository yet', `Enter the folder of a git repository on this ${COMPUTER}, such as a clone of one of yours on GitHub.`]
      : !found ? ['Looking at the folder…', '']
        : !found.ok ? ['The folder could not be checked', found.hostMissing ? 'The local runner is off.' : found.error]
          : {
            ok: () => (!githubPush ? ['Ready', html`${branch}. They stay on this ${COMPUTER}.`]
              : found.remote ? ['Ready', html`${branch} and pushed to ${found.address || found.remote}, together with any other commits on that branch.`]
                : ['Ready, but there is nowhere to push to', html`${branch}. To push them too, make an empty repository on GitHub and connect it in ${TERMINAL}:${command(`git -C ${quoted} remote add origin <address>`)}`]),
            git: () => ['Git is not installed', html`Install it in ${TERMINAL}${SYSTEM === 'linux' && ', on Debian or Ubuntu with'}:${command(GET_GIT)}`],
            folder: () => ['There is no such folder', html`Check the path, or make a new repository there in ${TERMINAL}:${command(`git init ${quoted}`)}`],
            repository: () => ['This folder is not a git repository yet', html`Make it one in ${TERMINAL}:${command(`git init ${quoted}`)}`],
            branch: () => ['The repository is not on a branch', html`Switch to one in ${TERMINAL}, for example:${command(`git -C ${quoted} switch main`)}`],
            identity: () => ['Git does not know who you are yet', html`Tell it in ${TERMINAL}:${command('git config --global user.name "Your Name"')}${command('git config --global user.email "you@example.com"')}`],
            other: () => ['This folder cannot be used', found.error],
          }[found.state]();
    const unknown = held.filter((h) => h.phase === 'unknown');
    return html`
      ${row(title, text, folder && html`<button type="button" class="btn" data-variant="outline" data-github="check">${icon('reset')}Check again</button>`)}
      ${held.length > 0 && row('Not pushed yet', html`${held.map((h, i) => html`${i > 0 && ', '}<a href="${h.url}" target="_blank" rel="noopener noreferrer">${h.label}</a>`)}. ${unknown.length
        ? 'It is not known whether the contest is over. Open the problem again to check, or push if you know that it is.' : 'This waits until the contest is over, so that nobody can copy from you.'}`,
        unknown.length > 0 && html`<button type="button" class="btn" data-variant="outline" data-github="release">The contest is over</button>`)}`;
  }
}

export function githubSync(panel) {
  const repository = new Repository(panel);
  return {
    id: 'github',
    css: `
      #cfse-github-state { border-top: 1px solid var(--border); }
      #cfse-github-state > .field { padding: 10px 0; }
      #cfse-github-state > .field + .field { border-top: 1px solid var(--border); }
      #cfse-github-state code { display: inline-block; margin-top: 4px; font-size: 11.5px; overflow-wrap: anywhere; user-select: all; }
      #cfse-github-state a { color: var(--primary-text); }`,
    commands: () => [{ title: 'Save this solution to my repository', icon: 'branch', words: 'github git commit push', run: () => repository.saveByHand() }],
    settings: () => {
      repository.check();
      return [{
        section: 'submit',
        title: 'Your solutions on GitHub',
        fields: [
          toggle('githubSync', 'Save accepted solutions to my repository', 'Each one becomes a commit in your name.'),
          { key: 'githubFolder', label: 'Folder of the repository', type: 'text', placeholder: '~/code/solutions' },
          toggle('githubPush', 'Push after each commit', 'Waits until the contest is over.'),
        ],
        body: html`<div id="cfse-github-state">${repository.stateMarkup()}</div>`,
      }];
    },
    start() {
      panel.root.addEventListener('click', (e) => {
        const button = e.target.closest?.('[data-github]');
        if (!button) return;
        button.disabled = true;
        if (button.dataset.github === 'release') repository.release();
        else repository.check();
      });
      return repository.catchUp();
    },
    onSettings(patch) {
      if ('githubFolder' in patch || 'githubPush' in patch) repository.check();
    },
    onVerdict(job) {
      if (!job.accepted) return null;
      repository.acceptedCode = job.code;
      const { githubSync: on, githubFolder } = panel.settings;
      return on && githubFolder ? repository.save(job.code, job.language, { solved: true, byHand: false }) : null;
    },
  };
}
