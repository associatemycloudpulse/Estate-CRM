// Custom colours: from one or two colours the person picks, build a COMPLETE theme for light and for dark mode, with every
// text / background pair kept readable automatically. The same createTheme() as the built-in palettes does the contrast
// work: button text switches between white and near-black to suit the button colour, links and badges are darkened or
// lightened until they pass, and the accent itself is nudged until it is visible on the page surface.
import { contrastRatio, createTheme, darkSemantic, ensureContrast, lightSemantic, mixHex, themes } from './tokens';

export const CUSTOM_PALETTE_ID = 'custom';
export const CUSTOM_THEME_IDS = ['custom-light', 'custom-dark'];
export const DEFAULT_CUSTOM_COLORS = { accent: '#7c3aed', secondary: null };

/** A handful of rich starting points. Each is only a suggestion: any colour can be typed or picked. */
export const CUSTOM_PRESETS = [
  { name: 'Ruby', accent: '#b4233c' },
  { name: 'Amber', accent: '#c27803' },
  { name: 'Emerald', accent: '#0f7a55' },
  { name: 'Teal', accent: '#0e7c86' },
  { name: 'Ocean', accent: '#1d5fb8' },
  { name: 'Indigo', accent: '#4338ca' },
  { name: 'Violet', accent: '#7c3aed' },
  { name: 'Rose', accent: '#c2410c' },
  { name: 'Graphite', accent: '#3f4a5a' },
];

/** `#abc`, `ABCDEF` or `#aabbcc` -> `#aabbcc`; anything else -> null. */
export function normalizeHex(value) {
  const text = String(value ?? '').trim().replace(/^#/, '');
  if (!/^([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(text)) return null;
  const full = text.length === 3 ? text.replace(/(.)/g, '$1$1') : text;
  return `#${full.toLowerCase()}`;
}

function toRgb(hex) {
  const n = normalizeHex(hex);
  return [1, 3, 5].map((i) => parseInt(n.slice(i, i + 2), 16));
}

export function hexToHsl(hex) {
  const [r, g, b] = toRgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l: l * 100 };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: s * 100, l: l * 100 };
}

export function hslToHex(h, s, l) {
  const sat = Math.max(0, Math.min(100, s)) / 100;
  const light = Math.max(0, Math.min(100, l)) / 100;
  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = light - c / 2;
  const [r, g, b] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(((h % 360) + 360) % 360 / 60) % 6];
  return `#${[r, g, b].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('')}`;
}

/** Moves a colour toward white or black (whichever helps) until it reaches `min` contrast against `background`. */
function visibleOn(colour, background, min = 3) {
  if (contrastRatio(colour, background) >= min) return colour;
  const target = contrastRatio('#ffffff', background) >= contrastRatio('#000000', background) ? '#ffffff' : '#000000';
  for (let keep = 0.9; keep > 0; keep -= 0.05) {
    const candidate = mixHex(colour, target, keep);
    if (contrastRatio(candidate, background) >= min) return candidate;
  }
  return target;
}

/** The colour pair actually used: the second colour is chosen to go with the first when the person leaves it out. */
export function resolveCustomColors(colors) {
  const accent = normalizeHex(colors?.accent) ?? DEFAULT_CUSTOM_COLORS.accent;
  const given = normalizeHex(colors?.secondary);
  if (given) return { accent, secondary: given, automaticSecondary: false };
  const { h, s, l } = hexToHsl(accent);
  // A partner colour a third of the way round the wheel, with enough colour to stand apart from neutral surfaces.
  return { accent, secondary: hslToHex((h + 130) % 360, Math.max(45, Math.min(75, s)), Math.max(32, Math.min(52, l))), automaticSecondary: true };
}

/** Full theme for `mode` ('light' | 'dark') built from the person's colours. */
export function buildCustomTheme(colors, mode) {
  const dark = mode === 'dark';
  const { accent: pickedAccent, secondary: pickedSecondary } = resolveCustomColors(colors);
  const { h, s } = hexToHsl(pickedAccent);
  // Surfaces carry a whisper of the accent's hue, so the whole app feels like one colour family without being tinted.
  const tint = Math.min(s, 30);
  const hsl = (sat, light) => hslToHex(h, Math.min(sat, tint), light);

  const surfaces = dark
    ? {
        canvas: hsl(18, 8),
        surface: hsl(16, 11),
        surfaceRaised: hsl(16, 14),
        surfaceMuted: hsl(15, 15),
        controlBg: hsl(17, 9),
        border: hsl(12, 20),
        borderStrong: hsl(12, 28),
        text: hsl(20, 95),
        textMuted: hsl(10, 66),
      }
    : {
        canvas: hsl(22, 97),
        surface: '#ffffff',
        surfaceRaised: '#ffffff',
        surfaceMuted: hsl(18, 94),
        controlBg: hsl(25, 98.5),
        border: hsl(16, 88),
        borderStrong: hsl(14, 78),
        text: hsl(30, 10),
        textMuted: hsl(12, 38),
      };

  // The accent and its partner must be visible on the page surface (buttons, charts, active markers).
  const accent = visibleOn(pickedAccent, surfaces.surface, 3);
  const secondary = visibleOn(pickedSecondary, surfaces.surface, 3);
  const textMuted = ensureContrast(surfaces.textMuted, [surfaces.surface, surfaces.canvas], 4.5);

  return createTheme({
    id: `custom-${dark ? 'dark' : 'light'}`,
    palette: CUSTOM_PALETTE_ID,
    name: 'Custom colours',
    tagline: 'Your own colours',
    mode: dark ? 'dark' : 'light',
    semantic: dark ? darkSemantic : lightSemantic,
    ...surfaces,
    textMuted,
    sidebar: surfaces.surface,
    accent,
    secondary,
    accentEnd: accent,
  });
}

/** How readable a theme is, for the live check on the settings page. Ratios are WCAG contrast (4.5 is the normal-text minimum). */
export function readability(theme) {
  const rows = [
    ['Button text', contrastRatio(theme.accentContrast, theme.accent)],
    ['Body text', contrastRatio(theme.text, theme.surface)],
    ['Muted text', contrastRatio(theme.textMuted, theme.surface)],
    ['Links and badges', contrastRatio(theme.tones.accent.text, theme.surface)],
    ['Accent on the page', contrastRatio(theme.accent, theme.surface)],
  ];
  return rows.map(([label, ratio]) => ({ label, ratio: Math.round(ratio * 10) / 10, ok: ratio >= (label === 'Accent on the page' ? 3 : 4.5) }));
}

export const isCustomThemeId = (value) => CUSTOM_THEME_IDS.includes(value);
export const isKnownThemeId = (value) => typeof value === 'string' && (Object.hasOwn(themes, value) || isCustomThemeId(value));

/** The theme object for any theme id; custom ids are built from the saved colours. */
export function resolveTheme(themeId, customColors) {
  if (isCustomThemeId(themeId)) return buildCustomTheme(customColors, themeId === 'custom-dark' ? 'dark' : 'light');
  return themes[themeId];
}

/** 'navy-dark' -> 'dark'; works for custom ids too. */
export const modeOfThemeId = (themeId) => (String(themeId).endsWith('-dark') ? 'dark' : 'light');
/** 'navy-dark' -> 'navy'; 'custom-light' -> 'custom'. */
export const paletteOfThemeId = (themeId) => String(themeId).replace(/-(light|dark)$/, '');
