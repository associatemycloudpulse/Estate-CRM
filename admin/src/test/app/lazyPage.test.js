import { describe, expect, it, vi } from 'vitest';
import { loadPage } from '@/app/lazyPage';

describe('loadPage', () => {
  it('hands the named page to React.lazy', async () => {
    const Page = () => null;
    await expect(loadPage(() => Promise.resolve({ Page }), 'Page')).resolves.toEqual({ default: Page });
  });

  it('reports the failure when a reload is not possible', async () => {
    const failed = () => Promise.reject(new Error('missing chunk'));
    await expect(loadPage(failed, 'Page', () => false)).rejects.toThrow('missing chunk');
  });

  it('stays pending while the page reloads', async () => {
    const done = vi.fn();
    loadPage(() => Promise.reject(new Error('missing chunk')), 'Page', () => true).then(done, done);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(done).not.toHaveBeenCalled();
  });
});
