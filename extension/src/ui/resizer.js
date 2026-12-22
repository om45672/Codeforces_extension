const KEY_STEP = 16;

/**
 * Turns an element into a drag handle that also takes the arrow keys; a double-click resets.
 * `axis()` returns the pointer coordinate to follow and which way makes the pane grow.
 */
export function makeResizer(handle, { axis, read, write, save, reset }) {
  let drag = null;
  handle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    handle.classList.add('dragging');
    const { coordinate, direction } = axis();
    drag = { coordinate, direction, from: e[coordinate], size: read() };
  });
  handle.addEventListener('pointermove', (e) => {
    if (drag) write(drag.size + (e[drag.coordinate] - drag.from) * drag.direction);
  });
  handle.addEventListener('lostpointercapture', () => {
    if (!drag) return;
    drag = null;
    handle.classList.remove('dragging');
    save();
  });
  handle.addEventListener('dblclick', reset);
  handle.addEventListener('keydown', (e) => {
    const { coordinate, direction } = axis();
    const keys = coordinate === 'clientX' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
    if (!keys.includes(e.key)) return;
    e.preventDefault();
    write(read() + (e.key === keys[1] ? KEY_STEP : -KEY_STEP) * direction);
    save();
  });
}
