import { EXTRAS } from '../vendor/extras.js';

/** Confetti from both lower corners. canvas-confetti skips it when reduced motion is asked for. */
export async function celebrate(container, colors) {
  const canvas = document.createElement('canvas');
  canvas.className = 'cfse-confetti';
  container.append(canvas);
  const fire = EXTRAS.confetti.create(canvas, { resize: true, disableForReducedMotion: true });
  const burst = { particleCount: 90, spread: 68, startVelocity: 58, colors };
  await Promise.all([
    fire({ ...burst, angle: 60, origin: { x: 0, y: 0.92 } }),
    fire({ ...burst, angle: 120, origin: { x: 1, y: 0.92 } }),
  ]);
  canvas.remove();
}
