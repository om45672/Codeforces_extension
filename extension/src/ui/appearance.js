import { LOOKS, lookOf, themeFor, themesOfType } from './theme.js';
import { html, icon, iconButton } from './dom.js';

const PREVIEW_DELAY_MS = 70;
const ZOOM_STEPS = [0.85, 0.9, 1, 1.1, 1.2, 1.3, 1.45, 1.6];
/** The untouched site: white, with dark text and blue links. */
const ORIGINAL_PAGE = { background: '#ffffff', card: '#ffffff', foreground: '#2c2c2c', 'muted-foreground': '#b6b6b6', 'primary-text': '#3b5998' };

const pageColors = (look, theme) => (look.restylePage ? theme.vars : ORIGINAL_PAGE);
const bar = (width, color, indent = 0) => html`<i style="width:${width}%;margin-left:${indent}%;background:${color}"></i>`;

/** A tiny picture of the page and the editor in one of the four looks. */
function miniature(look, settings) {
  const theme = themeFor(settings, look.theme);
  const page = pageColors(look, theme);
  const code = theme.vars;
  return html`<span class="cfse-mini" aria-hidden="true" style="background:${page.background}">
    <span class="cfse-mini-page">${bar(72, page.foreground)}${bar(100, page['muted-foreground'])}${bar(84, page['muted-foreground'])}${bar(46, page['primary-text'])}${bar(92, page['muted-foreground'])}</span>
    <span class="cfse-mini-editor" style="background:${code.card};box-shadow:0 0 0 1px ${code.border}">${bar(44, code['tok-kw'])}${bar(62, code['tok-fn'], 10)}${bar(50, code['tok-str'], 10)}${bar(34, code['tok-num'], 20)}${bar(18, code['tok-op'])}</span>
  </span>`;
}

/** The four looks as buttons with a picture each. */
export const lookButtons = (settings) => html`<div class="cfse-looks">${LOOKS.map((l) => html`
  <button type="button" class="cfse-look" data-look="${l.id}" aria-pressed="${l === lookOf(settings)}">${miniature(l, settings)}<span>${l.label}${icon('check')}</span></button>`)}</div>`;

/** A look in the size of an icon: the page's colour beside the editor's accent. */
export function lookGlyph(settings) {
  const theme = themeFor(settings);
  return html`<i style="background:${pageColors(lookOf(settings), theme).background}"></i><i style="background:${theme.vars.primary}"></i>`;
}

export function themePaint(theme) {
  const { card, primary, success, warning, purple } = theme.vars;
  return html`<span class="cfse-paint" style="background:${card}">${[primary, success, warning, purple].map((c) => html`<i style="background:${c}"></i>`)}</span>`;
}

/** Look, theme and reading options. The same controls serve the header popover and the settings. */
export class Appearance {
  constructor(panel, containers) {
    this.panel = panel;
    this.containers = containers;
    for (const el of containers) {
      el.addEventListener('click', (e) => this.onClick(e));
      el.addEventListener('change', (e) => { if (e.target.name === 'focus') panel.setFocusMode(e.target.checked); });
      el.addEventListener('pointerover', (e) => this.preview(e.target.closest('[data-theme-id]')));
      el.addEventListener('pointerleave', () => this.preview(null));
    }
    this.render();
  }

  render() {
    const { settings, focusMode, hosted } = this.panel;
    const theme = themeFor(settings);
    const zoom = settings.statementZoom || 1;
    for (const el of this.containers) {
      const focused = [...el.querySelectorAll('button, input')].indexOf(el.getRootNode().activeElement);
      el.innerHTML = html`
        ${!hosted && lookButtons(settings)}
        <div>
          <h3>${theme.type === 'dark' ? 'Dark' : 'Light'} theme</h3>
          <div class="cfse-swatches">
            ${themesOfType(theme.type).map((t) => html`<button type="button" class="cfse-swatch" data-theme-id="${t.id}" aria-pressed="${t === theme}">${themePaint(t)}<span>${t.name}</span></button>`)}
          </div>
          ${hosted && html`<p class="cfse-note">Light or dark follows this site.</p>`}
        </div>
        ${!hosted && html`<div>
          <div class="cfse-line">
            <span>Problem text size</span>
            <span class="cfse-line">${iconButton('zoomOut', 'Smaller problem text', 'data-zoom="-1"')}<output>${Math.round(zoom * 100)}%</output>${iconButton('zoomIn', 'Bigger problem text', 'data-zoom="1"')}</span>
          </div>
          <div class="cfse-line">
            <label for="cfse-focus-${el.id}">Show only the problem on the page</label>
            <input type="checkbox" role="switch" class="input" data-size="sm" name="focus" id="cfse-focus-${el.id}" ${focusMode ? 'checked' : ''} />
          </div>
        </div>`}`;
      el.querySelectorAll('button, input')[focused]?.focus({ preventScroll: true });
    }
  }

  onClick(e) {
    e.stopPropagation(); // the clicked button is about to be redrawn, which the popover would take for a click outside
    const { look, themeId, zoom } = e.target.closest('[data-look], [data-theme-id], [data-zoom]')?.dataset || {};
    if (look) this.setLook(LOOKS.find((l) => l.id === look), { x: e.clientX, y: e.clientY });
    if (themeId) this.setTheme(themeId);
    if (zoom) this.zoomStatement(Number(zoom));
  }

  setLook({ theme, restylePage }, origin = null) {
    clearTimeout(this.previewTimer);
    this.panel.update({ theme, restylePage }, origin);
  }

  setTheme(id) {
    clearTimeout(this.previewTimer);
    this.panel.update({ [this.panel.settings.theme === 'light' ? 'lightTheme' : 'darkTheme']: id });
  }

  zoomStatement(direction) {
    const now = this.panel.settings.statementZoom || 1;
    const next = direction > 0 ? ZOOM_STEPS.find((z) => z > now + 0.001) : ZOOM_STEPS.findLast((z) => z < now - 0.001);
    if (next) this.panel.update({ statementZoom: next });
  }

  /** Shows a theme on the real page and editor while the pointer rests on it. */
  preview(swatch) {
    const id = swatch?.dataset.themeId || null;
    if (id === this.previewed) return;
    this.previewed = id;
    clearTimeout(this.previewTimer);
    this.previewTimer = setTimeout(() => this.panel.previewTheme(id), id ? PREVIEW_DELAY_MS : 0);
  }
}
