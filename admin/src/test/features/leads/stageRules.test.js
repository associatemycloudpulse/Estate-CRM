import { describe, expect, it } from 'vitest';
import { formatDuration, stageAllows, stageShortName } from '@/features/leads/leadFormat';

describe('stage rules and history helpers (Part 10)', () => {
  const stages = [
    { key: 'new', name: 'New / Initial', allowedNext: ['contacted'] },
    { key: 'contacted', name: 'First Call Done', allowedNext: [] },
    { key: 'site_visit_scheduled', name: 'Site Visit Scheduled' },
  ];

  it('shows a renamed stage under its new name, and the compact label while it still has a built-in name', () => {
    expect(stageShortName(stages, 'contacted')).toBe('First Call Done');
    expect(stageShortName(stages, 'new')).toBe('New');
    expect(stageShortName(stages, 'site_visit_scheduled')).toBe('Scheduled');
  });

  it('knows which moves a stage allows', () => {
    expect(stageAllows(stages, 'new', 'contacted')).toBe(true);
    expect(stageAllows(stages, 'new', 'site_visit_scheduled')).toBe(false);
    expect(stageAllows(stages, 'contacted', 'new')).toBe(true); // no rule: anything goes
    expect(stageAllows(stages, 'unknown', 'new')).toBe(true);
    expect(stageAllows(undefined, 'new', 'contacted')).toBe(true);
  });

  it('formats how long a lead stayed', () => {
    expect(formatDuration(null)).toBe('');
    expect(formatDuration(20_000)).toBe('under a minute');
    expect(formatDuration(12 * 60_000)).toBe('12m');
    expect(formatDuration((5 * 60 + 10) * 60_000)).toBe('5h 10m');
    expect(formatDuration((3 * 1440 + 4 * 60) * 60_000)).toBe('3d 4h');
    expect(formatDuration(2 * 1440 * 60_000)).toBe('2d');
  });
});
