import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAccessToken, getAccessToken, setAccessToken } from '@/lib/auth/accessToken';
import { useAuthStore } from '@/store/auth.store';

vi.mock('@/features/auth/api/auth.api', () => ({
  authApi: { me: vi.fn(), refresh: vi.fn(), login: vi.fn(), logout: vi.fn() },
}));
const { authApi } = await import('@/features/auth/api/auth.api');
const { bootstrapSession, retryRestoreSession } = await import('@/lib/auth/session');

const me = { data: { user: { id: 'u1', name: 'Asha' }, permissions: ['lead:view'] } };

beforeEach(() => {
  vi.clearAllMocks();
  clearAccessToken();
  useAuthStore.getState().clearSession();
  // A browser that signed in earlier holds the CSRF token the refresh call needs; without it nothing is restored.
  localStorage.setItem('estate_csrf', 'csrf-token');
});

describe('bootstrapSession', () => {
  it('makes no call at all when this browser was never signed in (or already signed out)', async () => {
    localStorage.removeItem('estate_csrf');
    expect(await bootstrapSession()).toBeNull();
    expect(authApi.refresh).not.toHaveBeenCalled();
    expect(authApi.me).not.toHaveBeenCalled();
    expect(useAuthStore.getState().status).toBe('anonymous');
  });

  it('forgets the hint when the server refuses the refresh, so the next load makes no call', async () => {
    authApi.refresh.mockRejectedValue(Object.assign(new Error('Unauthorized'), { status: 401 }));
    await bootstrapSession();
    expect(localStorage.getItem('estate_csrf')).toBeNull();
    await bootstrapSession();
    expect(authApi.refresh).toHaveBeenCalledTimes(1);
  });

  it('exchanges the refresh cookie for a token first, then loads the user once', async () => {
    authApi.refresh.mockResolvedValue({ data: { accessToken: 'tok-1' } });
    authApi.me.mockResolvedValue(me);
    const user = await bootstrapSession();
    expect(authApi.refresh).toHaveBeenCalledTimes(1);
    expect(authApi.me).toHaveBeenCalledTimes(1);
    expect(authApi.refresh.mock.invocationCallOrder[0]).toBeLessThan(authApi.me.mock.invocationCallOrder[0]); // no wasted 401 from /me
    expect(user).toMatchObject({ id: 'u1' });
    expect(getAccessToken()).toBe('tok-1');
    expect(useAuthStore.getState()).toMatchObject({ status: 'authenticated', permissions: ['lead:view'] });
  });

  it('costs exactly one failed call when logged out', async () => {
    authApi.refresh.mockRejectedValue(new Error('Refresh token missing'));
    expect(await bootstrapSession()).toBeNull();
    expect(authApi.refresh).toHaveBeenCalledTimes(1);
    expect(authApi.me).not.toHaveBeenCalled();
    expect(useAuthStore.getState().status).toBe('anonymous');
    expect(getAccessToken()).toBeNull();
  });

  it('runs once when started twice at the same time (React StrictMode), so the rotating cookie is spent once', async () => {
    let release;
    authApi.refresh.mockReturnValue(new Promise((resolve) => (release = resolve)));
    authApi.me.mockResolvedValue(me);
    const first = bootstrapSession();
    const second = bootstrapSession();
    expect(second).toBe(first);
    release({ data: { accessToken: 'tok-2' } });
    await Promise.all([first, second]);
    expect(authApi.refresh).toHaveBeenCalledTimes(1);
    expect(authApi.me).toHaveBeenCalledTimes(1);
  });

  it('skips the refresh when a token is already in memory', async () => {
    setAccessToken('already-here');
    authApi.me.mockResolvedValue(me);
    await bootstrapSession();
    expect(authApi.refresh).not.toHaveBeenCalled();
  });

  it('logs out cleanly when the user cannot be loaded after a successful refresh', async () => {
    authApi.refresh.mockResolvedValue({ data: { accessToken: 'tok-3' } });
    authApi.me.mockRejectedValue(new Error('boom'));
    expect(await bootstrapSession()).toBeNull();
    expect(getAccessToken()).toBeNull();
    expect(useAuthStore.getState().status).toBe('anonymous');
  });

  it('treats a refresh answer without a token as logged out', async () => {
    authApi.refresh.mockResolvedValue({ data: {} });
    expect(await bootstrapSession()).toBeNull();
    expect(authApi.me).not.toHaveBeenCalled();
  });

  it('a network failure or a server error is not a sign-out: status "unavailable", the CSRF hint is kept, and a retry restores the session', async () => {
    authApi.refresh.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await bootstrapSession()).toBeNull();
    expect(useAuthStore.getState().status).toBe('unavailable');
    expect(localStorage.getItem('estate_csrf')).toBe('csrf-token');

    authApi.refresh.mockRejectedValueOnce(Object.assign(new Error('Bad gateway'), { status: 502 }));
    await retryRestoreSession();
    expect(useAuthStore.getState().status).toBe('unavailable');
    expect(localStorage.getItem('estate_csrf')).toBe('csrf-token');

    authApi.refresh.mockResolvedValue({ data: { accessToken: 'tok-5' } });
    authApi.me.mockResolvedValue(me);
    await retryRestoreSession();
    expect(useAuthStore.getState()).toMatchObject({ status: 'authenticated', permissions: ['lead:view'] });
  });

  it('a refused refresh (401) still ends the restore for good, and a rate limit (429) does not', async () => {
    authApi.refresh.mockRejectedValueOnce(Object.assign(new Error('Too many'), { status: 429 }));
    await bootstrapSession();
    expect(useAuthStore.getState().status).toBe('unavailable');

    authApi.refresh.mockRejectedValueOnce(Object.assign(new Error('Refresh token revoked'), { status: 401, code: 'UNAUTHORIZED' }));
    await bootstrapSession();
    expect(useAuthStore.getState().status).toBe('anonymous');
    expect(localStorage.getItem('estate_csrf')).toBeNull();
  });

  it('a server error while loading the user after a good refresh keeps the token for the retry', async () => {
    authApi.refresh.mockResolvedValue({ data: { accessToken: 'tok-6' } });
    authApi.me.mockRejectedValueOnce(Object.assign(new Error('down'), { status: 503 }));
    await bootstrapSession();
    expect(useAuthStore.getState().status).toBe('unavailable');
    expect(getAccessToken()).toBe('tok-6');

    authApi.me.mockResolvedValue(me);
    await retryRestoreSession();
    expect(authApi.refresh).toHaveBeenCalledTimes(1); // the retry reuses the token instead of spending the rotating cookie again
    expect(useAuthStore.getState().status).toBe('authenticated');
  });

  it('can start again after a finished run', async () => {
    authApi.refresh.mockRejectedValue(new Error('x'));
    await bootstrapSession();
    authApi.refresh.mockResolvedValue({ data: { accessToken: 'tok-4' } });
    authApi.me.mockResolvedValue(me);
    expect(await bootstrapSession()).toMatchObject({ id: 'u1' });
  });
});
