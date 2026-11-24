import { describe, expect, it } from 'vitest';
import { defaultDueInput, formatTime, fromLocalInput, localDayKey, toLocalInput, typeLabel } from './followUpFormat';

describe('followUpFormat', () => {
  it('round-trips a local datetime through ISO', () => {
    const iso = fromLocalInput('2026-11-18T10:30');
    expect(iso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(toLocalInput(iso)).toBe('2026-11-18T10:30');
  });

  it('treats blank and invalid input as null / empty', () => {
    expect(fromLocalInput('')).toBeNull();
    expect(fromLocalInput('nonsense')).toBeNull();
    expect(toLocalInput('')).toBe('');
    expect(toLocalInput('garbage')).toBe('');
  });

  it('defaults to tomorrow at 10:00 local time', () => {
    expect(defaultDueInput(new Date(2026, 10, 17, 15, 45))).toBe('2026-11-18T10:00');
    expect(defaultDueInput(new Date(2026, 11, 31, 9, 0))).toBe('2027-01-01T10:00');
  });

  it('groups by local calendar day and labels types', () => {
    expect(localDayKey(new Date(2026, 10, 5, 23, 59).toISOString())).toBe('2026-11-05');
    expect(typeLabel('site_visit')).toBe('Site visit');
    expect(typeLabel('mystery')).toBe('mystery');
    expect(formatTime(new Date(2026, 10, 5, 9, 5).toISOString())).toBe('9:05 AM');
  });
});
