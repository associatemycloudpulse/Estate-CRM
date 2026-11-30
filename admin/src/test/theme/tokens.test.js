import { describe, expect, it } from 'vitest';
import { DEFAULT_THEME_ID, PALETTES, THEME_IDS, applyThemeToDocument, contrastRatio, isThemeId, themeIdFor, themeToCssVariables, themes } from '@/theme/tokens';

describe('themes', () => {
  it('has three palettes in light and dark, six looks in all', () => {
    expect(PALETTES.map((p) => p.id)).toEqual(['espresso', 'cobalt', 'pine']);
    expect(THEME_IDS).toHaveLength(6);
    for (const palette of PALETTES) {
      expect(isThemeId(themeIdFor(palette.id, 'light'))).toBe(true);
      expect(themes[themeIdFor(palette.id, 'dark')].mode).toBe('dark');
    }
    expect(themeIdFor('cobalt', 'dark')).toBe('cobalt-dark');
    expect(themeIdFor('cobalt', undefined)).toBe('cobalt-light');
    expect(DEFAULT_THEME_ID).toBe('espresso-light');
    expect(isThemeId('executive-slate')).toBe(false);
  });

  it('uses the specified colours for each palette', () => {
    expect(themes['espresso-light']).toMatchObject({ canvas: '#faf7f2', surface: '#ffffff', border: '#dfd6c9', brandAccent: '#b84a27', secondary: '#1e293b', text: '#181512' });
    expect(themes['espresso-dark']).toMatchObject({ canvas: '#0f0d0b', surface: '#191613', brandAccent: '#f0794f', accent: '#f0794f', secondary: '#a9b8cf' });
    expect(themes['cobalt-light']).toMatchObject({ canvas: '#f1f5f9', accent: '#1d4ed8', secondary: '#b45309' });
    expect(themes['cobalt-dark']).toMatchObject({ canvas: '#070b13', surface: '#0f1624', accent: '#4f8ff7', secondary: '#f5a524' });
    expect(themes['pine-light']).toMatchObject({ canvas: '#f2f5f3', accent: '#155e4b', secondary: '#c2410c' });
    expect(themes['pine-dark']).toMatchObject({ canvas: '#0a110f', surface: '#121b18', accent: '#34d399', secondary: '#fb923c' });
  });

  it.each(THEME_IDS)('%s: text, muted text, accent text and accent buttons are readable', (id) => {
    const t = themes[id];
    expect(contrastRatio(t.text, t.canvas)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(t.text, t.surface)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(t.textMuted, t.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(t.textMuted, t.canvas)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(t.tones.accent.text, t.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(t.tones.accent.text, t.tones.accent.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(t.accentContrast, t.accent)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(t.sidebarText, t.sidebar)).toBeGreaterThanOrEqual(7);
  });

  it.each(THEME_IDS)('%s: is flat (no gradient colours, no resting shadows)', (id) => {
    const vars = themeToCssVariables(themes[id]);
    expect(vars['--crm-shadow-xs']).toBe('none');
    expect(vars['--crm-shadow-sm']).toBe('none');
    // Both stops of the "gradient" are the same colour, so buttons render as a solid fill.
    const stops = vars['--crm-accent-gradient'].match(/#[0-9a-f]{6}/gi);
    expect(new Set(stops).size).toBe(1);
    expect(vars['--crm-secondary']).toBe(themes[id].secondary);
  });

  it('writes the palette, mode and Bootstrap theme onto the document', () => {
    const root = document.createElement('html');
    applyThemeToDocument(themes['cobalt-dark'], root);
    expect(root.dataset.theme).toBe('cobalt');
    expect(root.dataset.mode).toBe('dark');
    expect(root.dataset.bsTheme).toBe('dark');
    expect(root.style.getPropertyValue('--crm-accent')).toBe('#4f8ff7');
    expect(root.style.getPropertyValue('--crm-font-body')).toContain('Inter');
    expect(root.style.getPropertyValue('--crm-font-display')).toContain('Manrope');
  });
});
