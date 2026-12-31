import { loadProblemMeta, saveProblemMeta } from '../state/storage.js';

const SAVE_EVERY_TICKS = 15;

/** Time spent on a problem. Kept per problem, so it survives reloads. */
export class Stopwatch {
  constructor(problemKey, onChange) {
    this.key = problemKey;
    this.onChange = onChange;
    this.elapsed = 0;
    this.startedAt = null;
    this.away = false; // another problem is on the page
    this.waits = false; // it runs again once this one is back
    window.addEventListener('pagehide', () => { if (this.running) this.save(); });
  }

  async load(autoStart) {
    const { timerMs = 0, solved = false } = await loadProblemMeta(this.key);
    this.elapsed += timerMs;
    if (autoStart && !solved) this.start();
    else this.onChange();
  }

  get running() {
    return this.startedAt !== null;
  }

  get ms() {
    return this.elapsed + (this.running ? Date.now() - this.startedAt : 0);
  }

  toggle() {
    if (this.running) this.stop();
    else this.start();
  }

  leave() {
    this.away = true;
    this.waits = this.running;
    if (this.running) this.stop();
  }

  back() {
    this.away = false;
    if (this.waits) this.start();
    this.waits = false;
  }

  start() {
    if (this.away) this.waits = true;
    if (this.running || this.away) return;
    this.startedAt = Date.now();
    let ticks = 0;
    this.interval = setInterval(() => {
      ticks += 1;
      if (ticks % SAVE_EVERY_TICKS === 0) this.save();
      this.onChange();
    }, 1000);
    this.onChange();
  }

  stop() {
    this.elapsed = this.ms;
    this.startedAt = null;
    clearInterval(this.interval);
    this.save();
    this.onChange();
  }

  reset() {
    this.stop();
    this.elapsed = 0;
    this.save({ solved: false });
    this.onChange();
  }

  /** The problem is solved: stops the clock and returns the time it took (0 when it never ran). */
  solve() {
    this.stop();
    this.waits = false;
    this.save({ solved: true });
    return this.ms;
  }

  save(extra = {}) {
    return saveProblemMeta(this.key, { timerMs: this.ms, ...extra });
  }
}
