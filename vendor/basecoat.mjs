/**
 * Prepares Basecoat (shadcn/ui as plain CSS + small scripts) for a Shadow DOM panel:
 *   - keeps only the components the panel uses
 *   - `html.dark` becomes `.dark`, because the page's <html> is outside the shadow tree
 *   - `@property` defaults become ordinary declarations (they are ignored inside a shadow tree)
 *   - `rem` becomes `px`, so the page's root font size cannot rescale the panel
 */
const COMPONENTS = [
  'btn', 'button-group', 'badge', 'kbd', 'card', 'dialog', 'command', 'command-dialog', 'toaster', 'toast', 'tabs', 'input', 'input-group',
  'select', 'textarea', 'field', 'fieldset', 'label', 'item', 'item-group', 'popover', 'dropdown-menu', 'progress', 'empty', 'alert', 'skeleton',
];
export const SCRIPTS = ['toast', 'command', 'popover', 'dropdown-menu', 'tabs'];

const KEEP = new RegExp(`\\.(${COMPONENTS.join('|')})(?![\\w-])|\\[data-popover`);
const DROP = /(^|[^\w-])(html|body)(?![\w-])|:dir\(rtl\)|\.(alert-dialog|combobox|select:not\(select\))(?![\w-])/;

export function basecoatCss(source, postcss) {
  const root = postcss.parse(source.replaceAll('html.dark', '.dark'));
  const px = (text) => text.replace(/(-?\d*\.?\d+)rem\b/g, (_, n) => `${+(n * 16).toFixed(3)}px`);

  /** Removes selectors (then empty rules) the panel has no use for. Nested rules follow their parent. */
  const prune = (container) => {
    for (const node of [...container.nodes || []]) {
      if (node.type === 'comment') node.remove();
      else if (node.type === 'rule') {
        const kept = node.selectors.filter((s) => KEEP.test(s) && !DROP.test(s));
        if (kept.length) node.selectors = kept;
        else node.remove();
      } else if (node.type === 'atrule' && node.nodes) {
        prune(node);
        if (!node.nodes.length) node.remove();
      }
    }
  };

  for (const node of [...root.nodes]) {
    if (node.type === 'comment') node.remove();
    else if (node.type === 'rule') node.remove(); // default :root and .dark colours: supplied by our themes
    else if (node.name === 'property') node.remove();
    else if (node.name === 'layer' && node.nodes) {
      if (node.params === 'components' || node.params === 'utilities') {
        prune(node);
        if (!node.nodes.length) node.remove();
      } else if (node.params === 'theme') {
        node.walkRules((r) => { r.selector = ':host'; });
      } else if (node.params === 'base') {
        node.walkRules((r) => {
          const kept = r.selectors.filter((s) => s === ':host' || !DROP.test(s));
          if (kept.length) r.selectors = kept;
          else r.remove();
        });
      } else if (node.params === 'properties') {
        const supports = node.nodes.find((n) => n.name === 'supports');
        if (!supports) throw new Error('Basecoat: the @property fallback block has moved');
        node.append(supports.nodes);
        supports.remove();
      }
    }
  }
  // Right-to-left variants are never used here.
  root.walkRules((r) => { if (/:dir\(rtl\)/.test(r.selector)) r.remove(); });
  const text = root.toString();
  root.walkAtRules('keyframes', (k) => {
    if (!new RegExp(`(animation|animate)[^;{}]*\\b${k.params}\\b`).test(text.replace(k.toString(), ''))) k.remove();
  });
  root.walkDecls((d) => { d.value = px(d.value); });
  root.walkAtRules((a) => { a.params = px(a.params); });
  return root.toString();
}

/**
 * Wraps the untouched component scripts in a function whose `document` and `window` parameters
 * shadow the globals, so the scripts look for elements and events inside the panel's shadow tree.
 */
export function basecoatRuntime(scripts) {
  return (
    'export function createBasecoat(document) {\n' +
    'const components = {};\n' +
    'const window = {\n' +
    'addEventListener: (...args) => globalThis.addEventListener(...args),\n' +
    'removeEventListener: (...args) => globalThis.removeEventListener(...args),\n' +
    'basecoat: { register(name, options, init) { components[name] = typeof options === "object" ? options : { selector: options, init }; } },\n' +
    '};\n' +
    `${scripts.join('\n')}\n` +
    'return components;\n}\n'
  );
}
