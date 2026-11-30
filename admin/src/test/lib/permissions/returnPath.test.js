import { describe, expect, it } from 'vitest';
import { safeReturnPath } from '@/lib/permissions/returnPath';

describe('safeReturnPath', () => {
  it('follows in-app paths, with their query', () => {
    expect(safeReturnPath('/leads')).toBe('/leads');
    expect(safeReturnPath('/leads?priority=hot&page=2')).toBe('/leads?priority=hot&page=2');
    expect(safeReturnPath('/leads/abc123')).toBe('/leads/abc123');
  });

  it('falls back to the dashboard for nothing, other types, and anything that could leave the app', () => {
    const bad = [undefined, null, '', 42, {}, 'leads', 'https://evil.example/x', '//evil.example', '/\\evil.example', 'javascript:alert(1)'];
    for (const value of bad) expect(safeReturnPath(value)).toBe('/');
  });
});
