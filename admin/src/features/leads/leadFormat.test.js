import { describe, expect, it } from 'vitest';
import {
  formatBudget,
  formatMoney,
  fromMinor,
  labelOf,
  stageName,
  stageShortName,
  toMinor,
  toneForCategory,
} from './leadFormat';

describe('leadFormat', () => {
  it('converts between whole units and minor units', () => {
    expect(toMinor('50,00,000')).toBe(500_000_000);
    expect(toMinor('1.5')).toBe(150);
    expect(toMinor('')).toBeNull();
    expect(toMinor('abc')).toBeNull();
    expect(fromMinor(5_000_000)).toBe('50000');
    expect(fromMinor(null)).toBe('');
  });

  it('formats money and budget ranges', () => {
    expect(formatMoney(5_000_000)).toContain('50,000');
    expect(formatMoney(null)).toBe('—');
    expect(formatBudget(null, null)).toBe('—');
    expect(formatBudget(100, null)).toMatch(/^From /);
    expect(formatBudget(null, 100)).toMatch(/^Up to /);
    expect(formatBudget(100, 200)).toContain('–');
  });

  it('maps stage helpers', () => {
    expect(toneForCategory('won')).toBe('success');
    expect(toneForCategory('lost')).toBe('danger');
    expect(toneForCategory('whatever')).toBe('neutral');
    expect(stageName([{ key: 'a', name: 'Alpha' }], 'a')).toBe('Alpha');
    expect(stageName([], 'zzz')).toBe('zzz');
    expect(stageShortName([], 'site_visit_scheduled')).toBe('Scheduled');
    expect(stageShortName([], 'site_visit_completed')).toBe('Visited');
    expect(stageShortName([], 'won')).toBe('Won');
    expect(stageShortName([{ key: 'custom', name: 'Custom Stage' }], 'custom')).toBe('Custom Stage');
    expect(labelOf([['x', 'Ex']], 'x')).toBe('Ex');
  });
});
