import { describe, expect, it } from 'vitest';
import { can, canAny } from '@/lib/permissions/can';

describe('can()', () => {
  it('allows when nothing is required', () => expect(can([], null)).toBe(true));
  it('matches exact keys', () => expect(can(['lead:view'], 'lead:view')).toBe(true));
  it('matches namespace wildcard (colon and dot forms)', () => {
    expect(can(['lead:*'], 'lead:delete')).toBe(true);
    expect(can(['lead.*'], 'lead:delete')).toBe(true);
  });
  it('matches global wildcard', () => expect(can(['*'], 'x:y')).toBe(true));
  it('denies missing permission', () => expect(can(['lead:view'], 'lead:delete')).toBe(false));
  it('requires all keys in an array', () => expect(can(['a:x'], ['a:x', 'b:y'])).toBe(false));
  it('canAny needs just one', () => {
    expect(canAny(['b:y'], ['a:x', 'b:y'])).toBe(true);
    expect(canAny([], ['a:x'])).toBe(false);
  });
});
