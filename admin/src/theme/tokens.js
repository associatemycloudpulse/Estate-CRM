/**
 * Estate CRM design tokens — the single source of truth for colours, fonts,
 * spacing and radii. `applyThemeToDocument` writes them to <html> as
 * `--crm-*` CSS variables; theme/bootstrap-theme.css maps those onto
 * Bootstrap, and each component's own CSS file reads them directly.
 *
 * Visual direction: flat and architectural. Three palettes (Espresso & Copper, Cobalt & Ochre, Pine & Terracotta),
 * each in a light and a dark mode, so six themes in total. Cards are defined by 1px borders, not shadows. Text/background
 * pairs are contrast-tested in tokens.test.js.
 */

export const fontFamily = {
  body: '"Inter Variable", system-ui, -apple-system, "Segoe UI", sans-serif',
  display: '"Manrope Variable", "Inter Variable", system-ui, sans-serif',
  mono: '"JetBrains Mono Variable", ui-monospace, "Cascadia Mono", monospace',
};

/** 4px spacing scale (px). Exposed as --crm-space-1 … --crm-space-16. */
export const spacing = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32, 10: 40, 12: 48, 16: 64 };

/** Border radii (px). */
export const radius = { xs: 4, sm: 6, md: 8, lg: 12, xl: 16, pill: 9999 };

/** Fixed layout sizes (px). */
export const size = { header: 60, sidebar: 264, sidebarCollapsed: 76, contentMax: 1440 };

/** Semantic tones shared by badges, stat cards and state blocks. */
export const TONES = ['neutral', 'accent', 'success', 'warning', 'danger', 'info'];

/* ---------- Colour utilities ---------- */

function hexToRgb(hex) {
  const clean = hex.trim().replace('#', '');
  const full = clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) throw new Error(`Invalid hex colour: ${hex}`);
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
}

const toHex = (rgb) => `#${rgb.map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')).join('')}`;

/** Mix two colours. `weightA` is the share of `a` (0–1). */
export function mixHex(a, b, weightA) {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  return toHex(ca.map((value, i) => value * weightA + cb[i] * (1 - weightA)));
}

/** WCAG 2.x relative luminance. */
function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((value) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.x contrast ratio between two colours (1–21). */
export function contrastRatio(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * Returns `fg` adjusted (towards black or white, whichever helps) until it
 * reaches `min` contrast against every colour in `backgrounds`.
 */
export function ensureContrast(fg, backgrounds, min = 4.5) {
  const bgs = [].concat(backgrounds);
  const worst = (colour) => Math.min(...bgs.map((bg) => contrastRatio(colour, bg)));
  if (worst(fg) >= min) return fg;
  const target = worst('#000000') >= worst('#ffffff') ? '#000000' : '#ffffff';
  for (let keep = 0.92; keep > 0; keep -= 0.08) {
    const candidate = mixHex(fg, target, keep);
    if (worst(candidate) >= min) return candidate;
  }
  return target;
}

const INK = '#0b1220';
const PAPER = '#ffffff';

/** Text colour for content placed on top of the given solid fills. */
function onSolid(...fills) {
  const worst = (colour) => Math.min(...fills.map((fill) => contrastRatio(colour, fill)));
  return worst(PAPER) >= 4.5 || worst(PAPER) >= worst(INK) ? PAPER : INK;
}

/* ---------- Themes ---------- */

/**
 * The specified brand accent can sit a hair under 4.5:1 against white button text (terracotta in light mode).
 * Darken it just enough to pass, and keep the original as `brandAccent` for reference.
 */
function readableAccent(accent) {
  const onWhite = contrastRatio(PAPER, accent);
  if (Math.max(onWhite, contrastRatio(INK, accent)) >= 4.5) return accent;
  return ensureContrast(accent, PAPER);
}

export function createTheme(input) {
  const accent = readableAccent(input.accent);
  const base = { ...input, brandAccent: input.accent, accent, accentEnd: accent };
  const dark = base.mode === 'dark';
  const backgrounds = [base.surface, base.canvas, base.surfaceMuted];

  const tone = (solid) => {
    const bg = mixHex(solid, base.surface, dark ? 0.2 : 0.1);
    return {
      solid,
      onSolid: onSolid(solid),
      bg,
      text: ensureContrast(solid, [bg, ...backgrounds]),
      border: mixHex(solid, base.surface, dark ? 0.45 : 0.3),
    };
  };

  const lift = (colour) => (dark ? mixHex(colour, PAPER, 0.86) : mixHex(colour, '#000000', 0.86));
  const accentContrast = onSolid(base.accent, base.accentEnd);
  const shadowRgb = dark ? '0, 0, 0' : '11, 18, 32';
  const alpha = (n) => Math.min(0.7, n * (dark ? 2.4 : 1)).toFixed(2);

  return {
    ...base,
    textPlaceholder: ensureContrast(mixHex(base.textMuted, base.surface, 0.8), [base.surface, base.controlBg]),
    textDisabled: mixHex(base.textMuted, base.surface, 0.55),
    sidebarText: ensureContrast(base.text, base.sidebar, 7),
    sidebarTextMuted: ensureContrast(base.textMuted, base.sidebar),
    accentHover: lift(base.accent),
    accentEndHover: lift(base.accentEnd),
    accentContrast,
    tooltipBg: dark ? '#334155' : INK,
    tones: {
      neutral: tone(base.semantic.neutral),
      accent: { ...tone(base.accent), onSolid: accentContrast },
      success: tone(base.semantic.success),
      warning: tone(base.semantic.warning),
      danger: tone(base.semantic.danger),
      info: tone(base.semantic.info),
    },
    // Flat design: cards use borders. Only layers that float above the page (menus, dialogs) get a soft shadow.
    shadow: {
      xs: 'none',
      sm: 'none',
      md: `0 6px 16px -6px rgba(${shadowRgb}, ${alpha(0.1)})`,
      lg: `0 16px 36px -12px rgba(${shadowRgb}, ${alpha(0.16)})`,
    },
  };
}

export const lightSemantic = { neutral: '#57534e', success: '#2f7a4d', warning: '#a8631a', danger: '#b4443a', info: '#35618f' };
export const darkSemantic = { neutral: '#b3aea6', success: '#6fc491', warning: '#e5b04f', danger: '#ee8a7e', info: '#7fb0e3' };

/** Palette = the colours of one look; each exists in light and dark. `secondary` is used by charts and secondary actions. */
const palette = (id, name, tagline, light, dark) => [
  createTheme({ id: `${id}-light`, palette: id, name, tagline, mode: 'light', semantic: lightSemantic, ...light, accentEnd: light.accent }),
  createTheme({ id: `${id}-dark`, palette: id, name, tagline, mode: 'dark', semantic: darkSemantic, ...dark, accentEnd: dark.accent }),
];

const defined = [
  ...palette(
    'espresso',
    'Espresso & Copper',
    'Warm architectural luxury',
    { canvas: '#faf7f2', surface: '#ffffff', surfaceRaised: '#ffffff', surfaceMuted: '#f2ece3', controlBg: '#ffffff', border: '#dfd6c9', borderStrong: '#eae1d5', text: '#181512', textMuted: '#4d453e', sidebar: '#ffffff', accent: '#b84a27', secondary: '#1e293b' },
    { canvas: '#0f0d0b', surface: '#191613', surfaceRaised: '#221e1a', surfaceMuted: '#2a2521', controlBg: '#130f0d', border: '#3b342d', borderStrong: '#4d443b', text: '#f7f3ee', textMuted: '#c2b9ad', sidebar: '#14110f', accent: '#f0794f', secondary: '#a9b8cf' },
  ),
  ...palette(
    'cobalt',
    'Cobalt & Ochre',
    'Executive corporate trust',
    { canvas: '#f1f5f9', surface: '#ffffff', surfaceRaised: '#ffffff', surfaceMuted: '#e2e8f0', controlBg: '#ffffff', border: '#cbd5e1', borderStrong: '#cbd5e1', text: '#0f172a', textMuted: '#334155', sidebar: '#ffffff', accent: '#1d4ed8', secondary: '#b45309' },
    { canvas: '#070b13', surface: '#0f1624', surfaceRaised: '#162037', surfaceMuted: '#1b2740', controlBg: '#0a101c', border: '#2a3a58', borderStrong: '#3a4d72', text: '#f8fafc', textMuted: '#c0cde0', sidebar: '#0c121e', accent: '#4f8ff7', secondary: '#f5a524' },
  ),
  ...palette(
    'pine',
    'Pine & Terracotta',
    'Modern proptech architectural',
    { canvas: '#f2f5f3', surface: '#ffffff', surfaceRaised: '#ffffff', surfaceMuted: '#e4ebe7', controlBg: '#ffffff', border: '#cbd7d0', borderStrong: '#d4e0d9', text: '#111816', textMuted: '#31423c', sidebar: '#ffffff', accent: '#155e4b', secondary: '#c2410c' },
    { canvas: '#0a110f', surface: '#121b18', surfaceRaised: '#192521', surfaceMuted: '#1f2e29', controlBg: '#0d1512', border: '#2c4139', borderStrong: '#3c564b', text: '#ecfdf5', textMuted: '#bcd6cc', sidebar: '#0e1613', accent: '#34d399', secondary: '#fb923c' },
  ),
];

export const themes = Object.fromEntries(defined.map((theme) => [theme.id, theme]));

/** The three looks, for the switcher. `swatch` is the light-mode accent, shown as a small dot. */
export const PALETTES = [
  { id: 'espresso', name: 'Espresso & Copper', swatch: themes['espresso-light'].accent },
  { id: 'cobalt', name: 'Cobalt & Ochre', swatch: themes['cobalt-light'].accent },
  { id: 'pine', name: 'Pine & Terracotta', swatch: themes['pine-light'].accent },
];

/** "navy" + "dark" -> "navy-dark". */
export const themeIdFor = (paletteId, mode) => `${paletteId}-${mode === 'dark' ? 'dark' : 'light'}`;

export const THEME_IDS = Object.keys(themes);
export const DEFAULT_THEME_ID = 'espresso-light';

export const isThemeId = (value) => typeof value === 'string' && Object.hasOwn(themes, value);

/* ---------- CSS variables ---------- */

const rgbTriplet = (hex) => hexToRgb(hex).join(', ');

/** Flattens a theme plus the static tokens into `--crm-*` custom properties. */
export function themeToCssVariables(theme) {
  const vars = {
    '--crm-font-body': fontFamily.body,
    '--crm-font-display': fontFamily.display,
    '--crm-font-mono': fontFamily.mono,

    '--crm-canvas': theme.canvas,
    '--crm-surface': theme.surface,
    '--crm-surface-raised': theme.surfaceRaised,
    '--crm-surface-muted': theme.surfaceMuted,
    '--crm-control-bg': theme.controlBg,
    '--crm-border': theme.border,
    '--crm-border-strong': theme.borderStrong,
    '--crm-text': theme.text,
    '--crm-text-muted': theme.textMuted,
    '--crm-text-placeholder': theme.textPlaceholder,
    '--crm-text-disabled': theme.textDisabled,
    '--crm-tooltip-bg': theme.tooltipBg,

    '--crm-sidebar': theme.sidebar,
    '--crm-sidebar-text': theme.sidebarText,
    '--crm-sidebar-text-muted': theme.sidebarTextMuted,

    '--crm-accent': theme.accent,
    '--crm-accent-end': theme.accentEnd,
    '--crm-accent-hover': theme.accentHover,
    '--crm-accent-contrast': theme.accentContrast,
    '--crm-secondary': theme.secondary,
    // Flat fills (no gradients). Kept as image values so existing `background-image` rules still work.
    '--crm-accent-gradient': `linear-gradient(${theme.accent}, ${theme.accent})`,
    '--crm-accent-gradient-hover': `linear-gradient(${theme.accentHover}, ${theme.accentHover})`,

    // Bootstrap builds translucent colours from "r, g, b" triplets.
    '--crm-text-rgb': rgbTriplet(theme.text),
    '--crm-canvas-rgb': rgbTriplet(theme.canvas),
    '--crm-accent-text-rgb': rgbTriplet(theme.tones.accent.text),

    '--crm-shadow-xs': theme.shadow.xs,
    '--crm-shadow-sm': theme.shadow.sm,
    '--crm-shadow-md': theme.shadow.md,
    '--crm-shadow-lg': theme.shadow.lg,

    '--crm-header-height': `${size.header}px`,
    '--crm-sidebar-width': `${size.sidebar}px`,
    '--crm-sidebar-width-collapsed': `${size.sidebarCollapsed}px`,
    '--crm-content-max': `${size.contentMax}px`,
  };

  for (const name of TONES) {
    const tone = theme.tones[name];
    vars[`--crm-${name}-solid`] = tone.solid;
    vars[`--crm-${name}-solid-rgb`] = rgbTriplet(tone.solid);
    vars[`--crm-${name}-on-solid`] = tone.onSolid;
    vars[`--crm-${name}-bg`] = tone.bg;
    vars[`--crm-${name}-text`] = tone.text;
    vars[`--crm-${name}-border`] = tone.border;
  }
  for (const [key, value] of Object.entries(spacing)) vars[`--crm-space-${key}`] = `${value}px`;
  for (const [key, value] of Object.entries(radius)) vars[`--crm-radius-${key}`] = `${value}px`;
  return vars;
}

/** Writes the theme onto the document root. Safe to call repeatedly. */
export function applyThemeToDocument(theme, root = document.documentElement) {
  for (const [name, value] of Object.entries(themeToCssVariables(theme))) root.style.setProperty(name, value);
  root.dataset.theme = theme.palette;
  root.dataset.mode = theme.mode;
  // Bootstrap's own light/dark switch (close buttons, select carets, etc.).
  root.dataset.bsTheme = theme.mode;
  root.style.colorScheme = theme.mode;
}
