import { ensureContrast } from '@/theme/tokens';

const HEX = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/**
 * Soft badges use the stage colour as text. Near-black colours vanish on dark
 * surfaces (and near-white on light ones). Lift or darken just enough for 4.5:1
 * against the live theme surfaces — bright mid-tones are left alone.
 */
// themeId is not read: callers pass it so the colour is worked out again when the theme changes.
// eslint-disable-next-line no-unused-vars
export function readableCustomBadgeColor(color, _themeId) {
  if (!color || typeof document === 'undefined') return color;
  const hex = String(color).trim();
  if (!HEX.test(hex)) return color;
  const cs = getComputedStyle(document.documentElement);
  const backgrounds = ['--crm-surface', '--crm-canvas', '--crm-surface-muted']
    .map((name) => cs.getPropertyValue(name).trim())
    .filter((value) => HEX.test(value));
  if (!backgrounds.length) return color;
  try {
    return ensureContrast(hex, backgrounds, 4.5);
  } catch {
    return color;
  }
}
