import { beforeEach, describe, expect, it } from 'vitest';
import { applyThemeToDocument, contrastRatio, themes } from '@/theme/tokens';
import { readableCustomBadgeColor } from '@/components/ui/readableBadgeColor';

describe('readableCustomBadgeColor', () => {
  beforeEach(() => {
    applyThemeToDocument(themes['cobalt-dark'], document.documentElement);
  });

  it('lifts near-black stage colours so soft badges stay readable in dark mode', () => {
    const resolved = readableCustomBadgeColor('#000000');
    expect(resolved).not.toBe('#000000');
    expect(contrastRatio(resolved, themes['cobalt-dark'].surface)).toBeGreaterThanOrEqual(4.5);
  });

  it('leaves a mid-tone stage colour alone when it already contrasts', () => {
    expect(readableCustomBadgeColor('#0ea5e9')).toBe('#0ea5e9');
  });

  it('passes through non-hex values unchanged', () => {
    expect(readableCustomBadgeColor('tomato')).toBe('tomato');
    expect(readableCustomBadgeColor(null)).toBeNull();
  });
});
