import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadFile, filenameFromDisposition } from '@/lib/api/download';

vi.mock('@/lib/api/http', () => ({ apiRequest: vi.fn() }));
const { apiRequest } = await import('@/lib/api/http');

describe('filenameFromDisposition', () => {
  it('reads RFC 5987 and quoted names, with a fallback', () => {
    expect(filenameFromDisposition("attachment; filename*=UTF-8''my%20file.pdf")).toBe('my file.pdf');
    expect(filenameFromDisposition('attachment; filename="leads-2026-11-17.csv"')).toBe('leads-2026-11-17.csv');
    expect(filenameFromDisposition(null, 'fallback.csv')).toBe('fallback.csv');
    expect(filenameFromDisposition('inline')).toBe('download');
  });
});

describe('downloadFile', () => {
  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => vi.restoreAllMocks());

  it('fetches with auth, then saves the blob under the server file name', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    apiRequest.mockResolvedValue({
      blob: async () => new Blob(['a,b']),
      headers: { get: () => 'attachment; filename="leads.csv"' },
    });
    const name = await downloadFile('/leads/export?priority=hot', 'x.csv');
    expect(apiRequest).toHaveBeenCalledWith('/leads/export?priority=hot', { raw: true });
    expect(name).toBe('leads.csv');
    expect(click).toHaveBeenCalledTimes(1);
    expect(document.querySelector('a[download]')).toBeNull(); // temporary anchor is removed
  });

  it('propagates API errors so the UI can show them', async () => {
    apiRequest.mockRejectedValue(new Error('Too many leads to export at once'));
    await expect(downloadFile('/leads/export')).rejects.toThrow(/Too many leads/);
  });
});
