import { describe, expect, it } from 'vitest';
import {
  CUSTOM_PRESETS,
  buildCustomTheme,
  hexToHsl,
  hslToHex,
  isKnownThemeId,
  modeOfThemeId,
  normalizeHex,
  paletteOfThemeId,
  readability,
  resolveCustomColors,
  resolveTheme,
} from '@/theme/customTheme';
import { applyThemeToDocument, contrastRatio } from '@/theme/tokens';

// Awkward colours on purpose: pure white and black, neon, pastel and mid-tone colours are the ones that break contrast.
const COLOURS = ['#ffffff', '#000000', '#ffe066', '#ff0000', '#00ff00', '#0000ff', '#ff00ff', '#808080', '#123456', '#fafafa', '#222222', '#c85a32', '#7fffd4', '#8b4513', ...CUSTOM_PRESETS.map((p) => p.accent)];

describe('colour helpers', () => {
  it('normalises hex input and rejects anything else', () => {
    expect(normalizeHex('#ABC')).toBe('#aabbcc');
    expect(normalizeHex('7C3AED')).toBe('#7c3aed');
    expect(normalizeHex(' #7c3aed ')).toBe('#7c3aed');
    for (const bad of ['', '#12', '#12345', 'blue', '#gggggg', null, undefined, '#1234567']) expect(normalizeHex(bad)).toBeNull();
  });

  it('converts between hex and HSL and back', () => {
    expect(hexToHsl('#ff0000')).toMatchObject({ h: 0, s: 100, l: 50 });
    expect(hexToHsl('#808080').s).toBe(0);
    for (const hex of ['#7c3aed', '#0e7c86', '#c2410c', '#3f4a5a']) {
      const { h, s, l } = hexToHsl(hex);
      const back = hexToHsl(hslToHex(h, s, l));
      expect(Math.abs(back.h - h)).toBeLessThan(2);
      expect(Math.abs(back.l - l)).toBeLessThan(1);
    }
    expect(hslToHex(120, 100, 50)).toBe('#00ff00');
  });
});

describe('buildCustomTheme', () => {
  it.each(COLOURS.flatMap((c) => [[c, 'light'], [c, 'dark']]))('%s in %s mode keeps every text and button readable', (accent, mode) => {
    const t = buildCustomTheme({ accent }, mode);
    expect(t.mode).toBe(mode);
    expect(contrastRatio(t.accentContrast, t.accent)).toBeGreaterThanOrEqual(4.5); // button text on the button
    expect(contrastRatio(t.text, t.surface)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(t.text, t.canvas)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(t.textMuted, t.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(t.textMuted, t.canvas)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(t.tones.accent.text, t.surface)).toBeGreaterThanOrEqual(4.5); // links
    expect(contrastRatio(t.tones.accent.text, t.tones.accent.bg)).toBeGreaterThanOrEqual(4.5); // badges
    expect(contrastRatio(t.sidebarText, t.sidebar)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(t.accent, t.surface)).toBeGreaterThanOrEqual(3); // the accent can be seen on the page
    expect(contrastRatio(t.secondary, t.surface)).toBeGreaterThanOrEqual(3);
    for (const tone of ['success', 'warning', 'danger', 'info']) {
      expect(contrastRatio(t.tones[tone].text, t.tones[tone].bg), tone).toBeGreaterThanOrEqual(4.5);
    }
    expect(readability(t).every((r) => r.ok)).toBe(true);
  });

  it('switches button text between white and dark to suit the button colour', () => {
    const light = buildCustomTheme({ accent: '#ffe066' }, 'light'); // a pale yellow button needs dark text
    const dark = buildCustomTheme({ accent: '#1d3a8a' }, 'light'); // a deep blue button needs white text
    expect(light.accentContrast).not.toBe('#ffffff'); // dark text on the pale button
    expect(dark.accentContrast).toBe('#ffffff');
    expect(light.accentContrast).not.toBe(dark.accentContrast);
  });

  it('lightens a dark accent in dark mode and darkens a pale one in light mode, so it stays visible', () => {
    const inDark = buildCustomTheme({ accent: '#1a1a40' }, 'dark');
    expect(contrastRatio(inDark.accent, inDark.surface)).toBeGreaterThanOrEqual(3);
    const inLight = buildCustomTheme({ accent: '#fff3b0' }, 'light');
    expect(contrastRatio(inLight.accent, inLight.surface)).toBeGreaterThanOrEqual(3);
    expect(inLight.accent).not.toBe('#fff3b0');
  });

  it('makes light surfaces light and dark surfaces dark, in the accent hue family', () => {
    const light = buildCustomTheme({ accent: '#7c3aed' }, 'light');
    const dark = buildCustomTheme({ accent: '#7c3aed' }, 'dark');
    expect(hexToHsl(light.canvas).l).toBeGreaterThan(94);
    expect(hexToHsl(dark.canvas).l).toBeLessThan(15);
    expect(hexToHsl(dark.surface).l).toBeGreaterThan(hexToHsl(dark.canvas).l); // dark mode lifts surfaces by lightness, not by borders
    expect(Math.abs(hexToHsl(dark.canvas).h - hexToHsl('#7c3aed').h)).toBeLessThan(6);
    expect(light.surface).toBe('#ffffff');
  });

  it('uses a second colour that goes with the first unless one is given', () => {
    const auto = resolveCustomColors({ accent: '#7c3aed' });
    expect(auto.automaticSecondary).toBe(true);
    expect(auto.secondary).not.toBe('#7c3aed');
    expect(Math.abs(hexToHsl(auto.secondary).h - hexToHsl('#7c3aed').h)).toBeGreaterThan(60);
    expect(resolveCustomColors({ accent: '#7c3aed', secondary: '#0f766e' })).toMatchObject({ secondary: '#0f766e', automaticSecondary: false });
    expect(buildCustomTheme({ accent: '#7c3aed', secondary: '#0f766e' }, 'light').secondary).toBe('#0f766e');
  });

  it('falls back to the default colour for something that is not a colour', () => {
    expect(resolveCustomColors({ accent: 'nope' }).accent).toBe('#7c3aed');
    expect(buildCustomTheme(null, 'light').accent).toBeTruthy();
  });

  it('writes a custom theme onto the document like any other', () => {
    const root = document.createElement('html');
    applyThemeToDocument(buildCustomTheme({ accent: '#0e7c86' }, 'dark'), root);
    expect(root.dataset.theme).toBe('custom');
    expect(root.dataset.mode).toBe('dark');
    expect(root.dataset.bsTheme).toBe('dark');
    expect(root.style.getPropertyValue('--crm-accent')).toMatch(/^#[0-9a-f]{6}$/);
    expect(root.style.getPropertyValue('--crm-accent-gradient')).toContain('linear-gradient');
  });
});

describe('theme ids', () => {
  it('knows the custom ids, and resolves them from the saved colours', () => {
    expect(isKnownThemeId('custom-light')).toBe(true);
    expect(isKnownThemeId('custom-dark')).toBe(true);
    expect(isKnownThemeId('custom-blue')).toBe(false);
    expect(isKnownThemeId('terracotta-light')).toBe(false); // a retired id: the store falls back to the default
    expect(resolveTheme('custom-dark', { accent: '#c2410c' })).toMatchObject({ id: 'custom-dark', mode: 'dark', palette: 'custom' });
    expect(resolveTheme('custom-light', null).mode).toBe('light');
    expect(modeOfThemeId('custom-dark')).toBe('dark');
    expect(paletteOfThemeId('custom-dark')).toBe('custom');
    expect(paletteOfThemeId('navy-light')).toBe('navy');
  });
});
