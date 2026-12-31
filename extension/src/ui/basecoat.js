import { createBasecoat } from '../vendor/basecoat.js';

/**
 * Basecoat's scripts look things up on `document`. This stand-in answers from the panel's shadow
 * tree instead, and hears events both inside the panel and on the page around it, as long as the panel is there.
 */
function scopedDocument(root) {
  const outsideListeners = new WeakMap();
  return {
    body: document.body,
    get activeElement() { return root.activeElement || document.body; },
    createElement: (name) => document.createElement(name),
    getElementById: (id) => root.getElementById(id),
    dispatchEvent: (event) => root.dispatchEvent(event),
    addEventListener(type, listener, options) {
      const outside = (event) => { if (root.host.isConnected && event.target !== root.host) listener(event); };
      outsideListeners.set(listener, outside);
      root.addEventListener(type, listener, options);
      document.addEventListener(type, outside, options);
    },
    removeEventListener(type, listener, options) {
      root.removeEventListener(type, listener, options);
      document.removeEventListener(type, outsideListeners.get(listener), options);
    },
  };
}

/** Returns a function that starts every Basecoat component under an element (once each). */
export function mountBasecoat(root) {
  const components = Object.values(createBasecoat(scopedDocument(root)));
  return (scope = root) => {
    for (const { selector, init } of components) scope.querySelectorAll(selector).forEach((el) => init(el));
  };
}
