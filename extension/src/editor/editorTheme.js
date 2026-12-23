import { CM } from '../vendor/codemirror.js';

const { EditorView, tags: t } = CM;

/**
 * Syntax colours point at the theme's CSS variables, so switching or previewing a theme only
 * swaps variables and never rebuilds the editor.
 */
export const HIGHLIGHT = CM.HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword], color: 'var(--tok-kw)' },
  { tag: t.modifier, color: 'var(--tok-mod)' },
  { tag: t.standard(t.typeName), color: 'var(--tok-prim)' },
  { tag: [t.typeName, t.className], color: 'var(--tok-ty)' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.special(t.name)], color: 'var(--tok-fn)' },
  { tag: t.propertyName, color: 'var(--tok-prop)' },
  { tag: [t.variableName, t.meta], color: 'var(--tok-var)' },
  { tag: [t.namespace, t.labelName], color: 'var(--tok-ns)' },
  { tag: [t.string, t.special(t.string), t.character], color: 'var(--tok-str)' },
  { tag: t.escape, color: 'var(--tok-esc)' },
  { tag: t.number, color: 'var(--tok-num)' },
  { tag: [t.bool, t.null, t.atom, t.self], color: 'var(--tok-atom)' },
  { tag: t.comment, color: 'var(--tok-com)', fontStyle: 'italic' },
  { tag: t.operator, color: 'var(--tok-op)' },
  { tag: t.punctuation, color: 'var(--tok-punc)' },
  { tag: t.processingInstruction, color: 'var(--tok-prep)' },
]);

const tint = (color, percent) => `color-mix(in srgb, var(--${color}) ${percent}%, transparent)`;
const squiggle = (color) => ({
  backgroundImage: 'none',
  paddingBottom: '0',
  textDecoration: `underline wavy 1px var(--${color})`,
  textUnderlineOffset: '4px',
  textDecorationSkipInk: 'none',
});

export const EDITOR_THEME = EditorView.theme({
  '&': { height: '100%', backgroundColor: 'var(--card)', color: 'var(--tok-var)', fontSize: 'var(--cfse-font-size, 14px)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily: 'var(--font-mono)',
    lineHeight: '1.6',
    fontVariantLigatures: 'var(--cfse-ligatures, contextual)',
    overscrollBehavior: 'contain',
  },
  '.cm-content': { padding: '10px 0 38vh', caretColor: 'var(--caret)' },
  '.cm-line': { padding: '0 18px 0 6px' },

  // Gutter
  '.cm-gutters': { backgroundColor: 'var(--card)', border: 'none', color: 'var(--line-no)' },
  '.cm-lineNumbers .cm-gutterElement': { minWidth: '40px', padding: '0 2px 0 12px' },
  '.cm-activeLine': { backgroundColor: tint('foreground', 5) },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--foreground)' },
  '.cm-errorLine': { color: 'var(--destructive)', fontWeight: '700' },
  '.cm-foldGutter .cm-gutterElement': { width: '16px', color: 'var(--faint)', cursor: 'pointer' },
  '.cm-foldMarker': { display: 'grid', placeItems: 'center', width: '100%', height: '100%', opacity: '0', transition: 'opacity .15s' },
  '.cm-foldMarker svg': { width: '12px', height: '12px' },
  '.cm-gutters:hover .cm-foldMarker, .cm-foldMarker.closed': { opacity: '1' },
  '.cm-foldPlaceholder': {
    margin: '0 4px',
    padding: '0 7px',
    border: 'none',
    borderRadius: '5px',
    backgroundColor: 'var(--accent)',
    color: 'var(--muted-foreground)',
  },

  // Caret and selection
  '.cm-cursor, .cm-dropCursor': { borderLeft: '2px solid var(--caret)', marginLeft: '-1px' },
  '.cm-cursor': { transition: 'left 70ms ease-out, top 70ms ease-out' },
  '&.cm-focused > .cm-scroller > .cm-cursorLayer': { animationTimingFunction: 'ease-in-out' },
  '@media (prefers-reduced-motion: reduce)': {
    '.cm-cursor': { transition: 'none' },
    '&.cm-focused > .cm-scroller > .cm-cursorLayer': { animationTimingFunction: 'steps(1)' },
  },
  '.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': {
    backgroundColor: tint('primary', 30),
  },
  '.cm-selectionMatch': { borderRadius: '3px', backgroundColor: tint('foreground', 11) },
  '.cm-selectionMatch-main': { backgroundColor: 'transparent' },
  '.cm-searchMatch': { borderRadius: '3px', backgroundColor: tint('warning', 28) },
  '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: tint('warning', 55) },
  '&.cm-focused .cm-matchingBracket': { borderRadius: '3px', backgroundColor: tint('foreground', 14), boxShadow: `0 0 0 1px ${tint('foreground', 22)}` },
  '&.cm-focused .cm-nonmatchingBracket': { backgroundColor: tint('destructive', 25) },
  '.br-0': { color: 'var(--br-0)' },
  '.br-1': { color: 'var(--br-1)' },
  '.br-2': { color: 'var(--br-2)' },
  '.cm-snippetField': { borderRadius: '3px', backgroundColor: tint('primary', 18) },

  // Problems
  '.cm-lintRange-error': squiggle('destructive'),
  '.cm-lintRange-warning': squiggle('warning'),
  '.cm-lintRange-info': squiggle('info'),
  '.cm-lintRange-hint': { backgroundImage: 'none', paddingBottom: '0' },
  '.cm-unused': { opacity: '.74', textDecoration: 'underline dotted 1px var(--faint)', textUnderlineOffset: '4px' },
  '.cm-lintPoint': { display: 'none' },

  // Floating boxes: problems, completions, snippet preview
  '.cm-tooltip': {
    zIndex: '60',
    overflow: 'hidden',
    border: '1px solid var(--input)',
    borderRadius: '9px',
    backgroundColor: 'var(--popover)',
    color: 'var(--foreground)',
    boxShadow: '0 10px 30px rgb(0 0 0 / .28)',
  },
  '.cm-problems': { maxWidth: '420px', maxHeight: '160px', overflow: 'auto', padding: '6px 10px', font: '12px/1.45 var(--font-ui)', userSelect: 'text' },
  '.cm-problems > div + div': { marginTop: '4px' },
  '.cm-problems b': { marginRight: '6px', fontWeight: '600' },
  '.cm-problems .error b': { color: 'var(--destructive)' },
  '.cm-problems .warning b': { color: 'var(--warning)' },
  '.cm-problems .hint b': { color: 'var(--faint)' },
  '.cm-problems .info b': { color: 'var(--info)' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul': {
    minWidth: '230px',
    maxWidth: '360px',
    maxHeight: '236px',
    padding: '4px',
    fontFamily: 'var(--font-mono)',
    fontSize: '12.5px',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li': { display: 'flex', alignItems: 'center', gap: '8px', padding: '3px 8px 3px 4px', borderRadius: '6px' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'var(--accent)', color: 'var(--foreground)' },
  '.cm-completionLabel': { overflow: 'hidden', textOverflow: 'ellipsis' },
  '.cm-completionDetail': {
    flex: '1',
    margin: '0',
    overflow: 'hidden',
    color: 'var(--faint)',
    fontFamily: 'var(--font-ui)',
    fontSize: '11px',
    fontStyle: 'normal',
    textAlign: 'right',
    textOverflow: 'ellipsis',
  },
  '.cm-kind': {
    display: 'grid',
    placeItems: 'center',
    flex: 'none',
    width: '18px',
    height: '18px',
    borderRadius: '5px',
    backgroundColor: 'color-mix(in srgb, currentColor 16%, transparent)',
    fontSize: '10.5px',
    fontWeight: '700',
    lineHeight: '1',
  },
  '.cm-kind-fn': { color: 'var(--tok-fn)' },
  '.cm-kind-ty': { color: 'var(--tok-prim)' },
  '.cm-kind-snip': { color: 'var(--success)' },
  '.cm-kind-macro': { color: 'var(--orange)' },
  '.cm-kind-kw': { color: 'var(--tok-kw)' },
  '.cm-kind-var, .cm-kind-word, .cm-kind-sym': { color: 'var(--info)' },
  '.cm-tooltip.cm-completionInfo': { maxWidth: '380px', padding: '0' },
  '.cm-snippetPreview': { margin: '0', maxHeight: '260px', overflow: 'auto', padding: '8px 12px', font: '12px/1.55 var(--font-mono)' },

  // Minimap
  '.cm-gutter.cm-minimap-gutter': { backgroundColor: 'var(--card)' },
  '.cm-minimap-overlay-container .cm-minimap-overlay': { backgroundColor: 'var(--foreground)', opacity: '.1' },

  '.cm-placeholder': { color: 'var(--faint)' },
  '&.cm-flash .cm-activeLine': { animation: 'cm-flash .9s ease-out' },
  '@keyframes cm-flash': { from: { backgroundColor: tint('primary', 42) } },

  // Find and replace
  '.cm-panels': { zIndex: '20', backgroundColor: 'transparent', color: 'inherit' },
  '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--border)' },
});

const LANGUAGE_SUPPORT = { cpp: CM.cpp, c: CM.cpp, python: CM.python, java: CM.java, json: CM.json };
const loaded = new Map();

/** Parsers are created once and shared between editors and code previews. */
export function languageSupport(language) {
  const create = LANGUAGE_SUPPORT[language];
  if (!create) return [];
  if (!loaded.has(create)) loaded.set(create, create());
  return loaded.get(create);
}

/** Read-only highlighted code for previews. Needs an open editor in the same root for its colours. */
export function renderCode(code, language) {
  const out = document.createDocumentFragment();
  const support = languageSupport(language);
  if (!support.language) {
    out.append(code);
    return out;
  }
  let at = 0;
  const plain = (to) => { if (to > at) out.append(code.slice(at, to)); };
  CM.highlightTree(support.language.parser.parse(code), HIGHLIGHT, (from, to, classes) => {
    plain(from);
    const span = document.createElement('span');
    span.className = classes;
    span.textContent = code.slice(from, to);
    out.append(span);
    at = to;
  });
  plain(code.length);
  return out;
}
