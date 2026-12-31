import { THEMES, EASINGS } from './themes.js';

const DEFAULT_THEME_IDS = { dark: 'github-dark-default', light: 'github-light-default' };

/**
 * The four ways the page and the editor can be combined. `theme` is the editor's mode and
 * `restylePage` says whether Codeforces follows it or keeps its own light look.
 */
export const LOOKS = [
  { id: 'dark', label: 'Dark', theme: 'dark', restylePage: true },
  { id: 'split', label: 'Light page, dark editor', theme: 'dark', restylePage: false },
  { id: 'light', label: 'Light', theme: 'light', restylePage: true },
  { id: 'classic', label: 'Original light', theme: 'light', restylePage: false },
];

export function lookOf(settings) {
  const mode = settings.theme === 'light' ? 'light' : 'dark';
  const restyle = settings.restylePage !== false;
  return LOOKS.find((l) => l.theme === mode && l.restylePage === restyle);
}

export function themesOfType(type) {
  return THEMES.filter((t) => t.type === type);
}

/** The theme for a mode, falling back to the default when a stored id is unknown. */
export function themeFor(settings, mode = settings.theme === 'light' ? 'light' : 'dark') {
  const id = mode === 'light' ? settings.lightTheme : settings.darkTheme;
  const pool = themesOfType(mode);
  return pool.find((t) => t.id === id) || pool.find((t) => t.id === DEFAULT_THEME_IDS[mode]) || pool[0];
}

export function themeById(id) {
  return THEMES.find((t) => t.id === id) || null;
}

function declarations(theme, prefix = '') {
  return Object.entries(theme.vars).map(([name, value]) => `--${prefix}${name}: ${value};`).join(' ');
}

/** Variables for the panel's Shadow DOM, plus the shadcn/ui names that only alias others. */
export function panelThemeCss(theme) {
  return `.cfse-app { color-scheme: ${theme.type}; }
:host {
  ${declarations(theme)}
  --card-foreground: var(--foreground);
  --popover-foreground: var(--foreground);
  --secondary: var(--muted);
  --secondary-foreground: var(--foreground);
  --accent-foreground: var(--foreground);
  --ring: var(--primary-text);
  ${EASINGS}
}`;
}

/** The same colours for the Codeforces page, prefixed so they cannot clash with the site's own. */
export function pageThemeCss(theme) {
  return `html.cfse-restyle { color-scheme: ${theme.type}; ${declarations(theme, 'cfse-')} }`;
}
