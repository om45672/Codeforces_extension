/**
 * Turns real VS Code themes (npm "tm-themes") into the small token set the UI uses.
 * Every text colour is checked against the surfaces it can sit on and nudged until it
 * is readable, so no theme can produce text that blends into its background.
 */
/** `accent` names the key inside the VS Code theme that supplies the accent colour. */
export const THEME_LIST = [
  { id: 'tokyo-night', name: 'Tokyo Night', accent: 'terminal.ansiBlue' },
  { id: 'catppuccin-mocha', name: 'Catppuccin Mocha', accent: 'button.background' },
  { id: 'one-dark-pro', name: 'One Dark Pro', accent: 'textLink.foreground' },
  { id: 'dracula', name: 'Dracula', accent: 'terminal.ansiBlue' },
  { id: 'github-dark-default', name: 'GitHub Dark', accent: 'textLink.foreground' },
  { id: 'rose-pine-moon', name: 'Rosé Pine Moon', accent: 'textLink.foreground' },
  { id: 'night-owl', name: 'Night Owl', accent: 'terminal.ansiBlue' },
  { id: 'nord', name: 'Nord', accent: 'textLink.foreground' },
  { id: 'gruvbox-dark-medium', name: 'Gruvbox Dark', accent: 'terminal.ansiBrightYellow' },
  { id: 'everforest-dark', name: 'Everforest Dark', accent: 'button.background' },
  { id: 'synthwave-84', name: "SynthWave '84", accent: 'terminal.ansiMagenta' },
  { id: 'vesper', name: 'Vesper', accent: 'button.background' },
  { id: 'github-light-default', name: 'GitHub Light', accent: 'textLink.foreground' },
  { id: 'catppuccin-latte', name: 'Catppuccin Latte', accent: 'button.background' },
  { id: 'rose-pine-dawn', name: 'Rosé Pine Dawn', accent: 'terminal.ansiMagenta' },
  { id: 'one-light', name: 'One Light', accent: 'button.background' },
  { id: 'gruvbox-light-medium', name: 'Gruvbox Light', accent: 'terminal.ansiBlue' },
  { id: 'solarized-light', name: 'Solarized Light', accent: 'terminal.ansiBlue' },
];

// Set by useColorLibrary(): vendor.mjs decides which node_modules culori is loaded from.
let parse, interpolate, formatHex, wcagContrast, oklch, clampChroma;
export function useColorLibrary(culori) {
  ({ parse, interpolate, formatHex, wcagContrast, oklch, clampChroma } = culori);
}

const mix = (a, b, t) => formatHex(interpolate([a, b], 'oklab')(t));

/** Flattens "#rrggbbaa" onto a solid background; undefined when the colour is missing or invisible. */
function solid(color, bg) {
  const c = color && parse(color);
  if (!c || (c.alpha ?? 1) < 0.08) return undefined;
  return (c.alpha ?? 1) >= 1 ? formatHex(c) : formatHex(interpolate([bg, formatHex(c)], 'rgb')(c.alpha));
}

/** Moves lightness (hue kept) until `color` reaches `min` contrast on every background given. */
function readable(color, backgrounds, min, dark) {
  const worst = (c) => Math.min(...backgrounds.map((b) => wcagContrast(c, b)));
  let c = oklch(color);
  for (let i = 0; i < 80 && worst(c) < min; i++) {
    c = clampChroma({ ...c, l: Math.max(0, Math.min(1, c.l + (dark ? 0.012 : -0.012))) }, 'oklch');
  }
  return worst(c) >= min ? formatHex(c) : dark ? '#ffffff' : '#000000';
}

/** Looks a TextMate scope up in the theme: most specific selector wins, later rules break ties. */
function scopeColor(theme, scopes) {
  for (const scope of scopes) {
    let best = null;
    let bestScore = 0;
    for (const rule of theme.tokenColors || theme.settings || []) {
      const color = rule.settings?.foreground;
      if (!color || !rule.scope) continue;
      const selectors = (Array.isArray(rule.scope) ? rule.scope : rule.scope.split(',')).map((s) => s.trim());
      for (const sel of selectors) {
        const parts = sel.split(/\s+/);
        const last = parts.at(-1);
        const parentsOk = parts.slice(0, -1).every((p) => /^source(\.(c|cpp|c\+\+))?$/.test(p));
        if (!parentsOk || (scope !== last && !scope.startsWith(`${last}.`))) continue;
        const score = last.split('.').length * 10 + parts.length;
        if (score >= bestScore) {
          best = color;
          bestScore = score;
        }
      }
    }
    if (best) return best;
  }
  return null;
}

const TOKENS = {
  kw: ['keyword.control', 'keyword'],
  mod: ['storage.modifier', 'storage.type', 'storage', 'keyword'],
  prim: ['storage.type.built-in.primitive', 'storage.type', 'support.type', 'keyword'],
  ty: ['entity.name.type.class', 'entity.name.type', 'support.class', 'entity.name.class', 'support.type'],
  fn: ['entity.name.function', 'support.function'],
  str: ['string.quoted.double', 'string'],
  num: ['constant.numeric', 'constant'],
  atom: ['constant.language', 'constant'],
  com: ['comment.line.double-slash', 'comment'],
  op: ['keyword.operator', 'punctuation'],
  punc: ['punctuation.separator', 'punctuation', 'meta.brace'],
  var: ['variable.other.readwrite', 'variable.other', 'variable'],
  prop: ['variable.other.property', 'variable.other.object.property', 'variable.other.member', 'variable'],
  prep: ['keyword.control.directive', 'meta.preprocessor', 'keyword.control'],
  ns: ['entity.name.namespace', 'entity.name.type.namespace', 'entity.name.type', 'support.class'],
  esc: ['constant.character.escape', 'constant.character', 'constant.numeric'],
};

/**
 * Shared by the VS Code themes and the built-in Radix ones. Names follow shadcn/ui
 * (background, card, popover, muted, primary, ...) so its component CSS works unchanged;
 * the rest covers syntax colours, bracket pairs and verdict colours.
 */
export function deriveTokens({ dark, bg, fg, canvas, accent, ansi, tok, brackets, caret }) {
  const popover = dark ? mix(bg, fg, 0.045) : mix(bg, '#ffffff', 0.7);
  const well = mix(bg, canvas, dark ? 0.7 : 0.55);
  const muted = mix(bg, fg, dark ? 0.085 : 0.055);
  const hover = mix(bg, fg, dark ? 0.14 : 0.09);
  const strict = [canvas, bg, popover, well, muted, hover];
  // Long statements read better a little crisper than code, so UI text sits closer to white (or black).
  const text = readable(mix(fg, dark ? '#ffffff' : '#000000', dark ? 0.38 : 0.2), strict, 9, dark);
  const tone = (color, min = 4.6) => readable(color, strict, min, dark);
  // Light themes keep white button labels and deepen the primary colour instead of switching to black text.
  const onPrimary = !dark || wcagContrast('#ffffff', accent) >= wcagContrast('#0b0d12', accent) ? '#ffffff' : '#0b0d12';
  const primary = readable(accent, [onPrimary], 4.6, onPrimary !== '#ffffff');
  const v = {
    background: canvas,
    card: bg,
    popover,
    well,
    muted,
    accent: hover,
    border: mix(bg, fg, dark ? 0.12 : 0.13),
    input: mix(bg, fg, dark ? 0.2 : 0.24),
    foreground: text,
    'muted-foreground': readable(mix(fg, bg, 0.2), strict, 5.6, dark),
    faint: readable(mix(fg, bg, 0.44), [canvas, bg, popover, well], 4.5, dark),
    primary,
    'primary-foreground': onPrimary,
    'primary-text': tone(accent),
    success: tone(ansi.green),
    destructive: tone(ansi.red),
    warning: tone(ansi.yellow),
    orange: tone(mix(ansi.red, ansi.yellow, 0.5)),
    info: tone(ansi.blue),
    purple: tone(ansi.magenta),
    cyan: tone(ansi.cyan),
    caret: caret && wcagContrast(caret, bg) >= 3 ? caret : tone(accent),
    'line-no': readable(mix(fg, bg, 0.62), [bg], 3.6, dark),
  };
  for (const [k, color] of Object.entries(tok)) {
    v[`tok-${k}`] = readable(color || fg, [bg, muted], 4.6, dark); // muted is about as far from bg as the line with the caret
  }
  brackets.forEach((c, i) => { v[`br-${i}`] = readable(c, [bg], 4.6, dark); });
  return v;
}

export function fromVscodeTheme({ id, name, accent }, json) {
  const c = json.colors || {};
  const dark = json.type === 'dark';
  const bg = formatHex(c['editor.background']);
  const fg = solid(c['editor.foreground'] || c.foreground || scopeColor(json, ['source']), bg) || (dark ? '#e6e6e6' : '#1f2328');
  const ref = dark ? '#000000' : '#ffffff';
  // The page canvas is the theme's own darker chrome colour when it has one that differs from the editor.
  const canvas = ['sideBar.background', 'editorGroupHeader.tabsBackground', 'activityBar.background', 'titleBar.activeBackground', 'statusBar.background']
    .map((k) => solid(c[k], bg))
    .filter((x) => x && wcagContrast(x, dark ? '#ffffff' : '#000000') > wcagContrast(bg, dark ? '#ffffff' : '#000000') * (dark ? 1.04 : 0) && (dark || wcagContrast(x, ref) > wcagContrast(bg, ref) * 1.03))
    .sort((a, b) => wcagContrast(a, bg) - wcagContrast(b, bg))[0] || (dark ? mix(bg, '#000000', 0.22) : mix(bg, fg, 0.045));
  const pick = (k, fallback) => solid(c[`terminal.${k}`], bg) || fallback;
  const base = dark
    ? { red: '#f07178', green: '#7fd88f', yellow: '#f5c26b', blue: '#6cb6ff', magenta: '#d2a8ff', cyan: '#66d9e8' }
    : { red: '#cf222e', green: '#1a7f37', yellow: '#9a6700', blue: '#0969da', magenta: '#8250df', cyan: '#1b7c83' };
  const ansi = {
    red: pick('ansiRed', base.red),
    green: pick('ansiGreen', base.green),
    yellow: pick('ansiYellow', base.yellow),
    blue: pick('ansiBlue', base.blue),
    magenta: pick('ansiMagenta', base.magenta),
    cyan: pick('ansiCyan', base.cyan),
  };
  const tok = Object.fromEntries(Object.entries(TOKENS).map(([k, scopes]) => [k, solid(scopeColor(json, scopes), bg)]));
  const brackets = [1, 2, 3].map((n) => solid(c[`editorBracketHighlight.foreground${n}`], bg)).filter(Boolean);
  const vars = deriveTokens({
    dark,
    bg,
    fg,
    canvas,
    accent: solid(c[accent], bg) || ansi.blue,
    ansi,
    tok,
    brackets: brackets.length === 3 ? brackets : [ansi.yellow, ansi.magenta, ansi.cyan],
    caret: solid(c['editorCursor.foreground'], bg),
  });
  return { id, name, type: dark ? 'dark' : 'light', vars };
}

/** The two original looks of this extension, built from Radix Colors scales. */
export function fromRadix({ id, name, type, scale }) {
  const dark = type === 'dark';
  const s = (color, step) => formatHex(scale(color)[`--${color}-${step}`]);
  return {
    id,
    name,
    type,
    vars: deriveTokens({
      dark,
      bg: dark ? s('slate', 2) : '#ffffff',
      fg: s('slate', 12),
      canvas: dark ? s('slate', 1) : s('slate', 3),
      accent: s('indigo', 9),
      ansi: { red: s('red', 11), green: s('green', 11), yellow: s('amber', 11), blue: s('indigo', 11), magenta: s('purple', 11), cyan: s('cyan', 11) },
      tok: {
        kw: s('purple', 11), mod: s('purple', 11), prim: s('cyan', 11), ty: s('cyan', 11), fn: s('indigo', 11), str: s('green', 11),
        num: s('amber', 11), atom: s('amber', 11), com: s('slate', 10), op: s('slate', 11), punc: s('slate', 11), var: s('slate', 12),
        prop: s('slate', 12), prep: s('crimson', 11), ns: s('cyan', 11), esc: s('amber', 11),
      },
      brackets: [s('amber', 11), s('purple', 11), s('cyan', 11)],
      caret: s('indigo', 11),
    }),
  };
}
