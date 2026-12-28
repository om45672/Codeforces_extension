import { $$, motion } from './core.js';

/**
 * A field of small squares that flicker, after Flickering Grid of Magic UI (MIT, https://magicui.design). Here every
 * square stands for a test, and `wave` runs over them when something gets a verdict.
 */
const SIZE = 4;
const STEP = 12;
const FLICKER = 1.1; // changes per square and second
const MOST = 0.22;
const FLICKERS = 5000; // ms after it came on the screen, then it rests
const COLOURS = { ok: '#3ddc84', bad: '#ff5c5c', late: '#ffb224', plain: '#ffffff' };
const grids = new Map();

class Grid {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.waves = [];
    this.seen = false;
    this.last = 0;
    new ResizeObserver(() => this.fit()).observe(canvas);
    new IntersectionObserver(([entry]) => { if (entry.isIntersecting && !this.seen) this.from = performance.now(); this.seen = entry.isIntersecting; this.wake(); }).observe(canvas);
    motion.watch(() => this.wake());
  }

  fit() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    const dpr = Math.min(2, devicePixelRatio || 1);
    Object.assign(this.canvas, { width: w * dpr, height: h * dpr });
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // A square with round corners costs more than a picture of one.
    this.stamps = Object.fromEntries(Object.entries(COLOURS).map(([name, colour]) => {
      const stamp = Object.assign(document.createElement('canvas'), { width: SIZE * dpr, height: SIZE * dpr });
      const ctx = stamp.getContext('2d');
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.roundRect(0, 0, SIZE * dpr, SIZE * dpr, 1.25 * dpr);
      ctx.fill();
      return [name, stamp];
    }));
    this.cols = Math.ceil(w / STEP);
    this.rows = Math.ceil(h / STEP);
    this.squares = Float32Array.from({ length: this.cols * this.rows }, () => Math.random() ** 3 * MOST);
    this.draw(performance.now());
  }

  wake() {
    const busy = (now) => this.waves.length || now - this.from < FLICKERS;
    if (this.running || !this.seen || !motion.on || !busy(performance.now())) return;
    this.running = true;
    const frame = (now) => {
      if (!this.seen || !motion.on || !busy(now)) { this.running = false; this.waves = []; if (this.squares) this.draw(now); return; }
      // A calm field needs few pictures. A wave gets all of them.
      if (this.waves.length || now - this.last > 90) {
        const seconds = Math.min(0.2, (now - this.last) / 1000);
        this.last = now;
        for (let i = 0; i < this.squares.length; i += 1) if (Math.random() < FLICKER * seconds) this.squares[i] = Math.random() ** 3 * MOST;
        this.draw(now);
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  /** `x` and `y` are parts of the width and height. */
  wave(colour, { x = 0.5, y = 0.5 } = {}) {
    if (!motion.on || !this.seen) return;
    this.waves.push({ colour, x: x * this.cols, y: y * this.rows, from: performance.now() });
    this.wake();
  }

  draw(now) {
    const { ctx, cols, rows, squares, stamps } = this;
    ctx.clearRect(0, 0, cols * STEP, rows * STEP);
    for (let x = 0; x < cols; x += 1) {
      for (let y = 0; y < rows; y += 1) {
        const a = squares[x * rows + y];
        if (a < 0.03) continue;
        ctx.globalAlpha = a;
        ctx.drawImage(stamps.plain, x * STEP, y * STEP, SIZE, SIZE);
      }
    }
    const far = Math.hypot(cols, rows);
    this.waves = this.waves.filter((w) => (now - w.from) / 22 < far + 16);
    for (const w of this.waves) {
      const front = (now - w.from) / 22;
      for (let x = 0; x < cols; x += 1) {
        for (let y = 0; y < rows; y += 1) {
          const behind = front - Math.hypot(x - w.x, y - w.y);
          if (behind < 0 || behind > 16) continue;
          ctx.globalAlpha = (1 - behind / 16) * (0.35 + squares[x * rows + y] * 2.6);
          ctx.drawImage(stamps[w.colour], x * STEP, y * STEP, SIZE, SIZE);
        }
      }
    }
    ctx.globalAlpha = 1;
  }
}

export const startGrids = () => { for (const canvas of $$('[data-grid]')) grids.set(canvas.dataset.grid, new Grid(canvas)); };
export const wave = (name, ...args) => grids.get(name)?.wave(...args);
