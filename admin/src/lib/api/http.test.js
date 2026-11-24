import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccessToken, setAccessToken } from '@/lib/auth/accessToken';
import { SIGN_IN_GRACE_MS, clearSignedIn, markSignedIn } from '@/lib/auth/sessionEvents';
import { useAuthStore } from '@/store/auth.store';
import { ApiError, apiRequest, forgetCsrf } from './http';

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const user = { id: 'me', name: 'Me' };

/** Answers each call in order; the last answer repeats. */
function fetchReturns(...answers) {
  const fn = vi.fn(async () => (answers.length > 1 ? answers.shift() : answers[0]).clone());
  vi.stubGlobal('fetch', fn);
  return fn;
}

beforeEach(() => {
  setAccessToken('old-token');
  useAuthStore.getState().setSession({ user, permissions: ['*'] });
});
afterEach(() => vi.unstubAllGlobals());

describe('apiRequest: refresh and session end', () => {
  it('refreshes once after a 401 and retries the call with the new token', async () => {
    const fn = fetchReturns(json(401, { message: 'expired' }), json(200, { data: { accessToken: 'new-token' } }), json(200, { data: 'ok' }));
    expect(await apiRequest('/leads')).toEqual({ data: 'ok' });
    expect(getAccessToken()).toBe('new-token');
    expect(fn.mock.calls[2][1].headers.Authorization).toBe('Bearer new-token');
    expect(useAuthStore.getState().status).toBe('authenticated');
  });

  it('a refused refresh (401) ends the session: store becomes "expired" and nothing of the user is kept', async () => {
    fetchReturns(json(401, { message: 'expired' }), json(401, { message: 'Refresh token revoked', code: 'UNAUTHORIZED' }));
    await expect(apiRequest('/leads')).rejects.toBeInstanceOf(ApiError);
    const state = useAuthStore.getState();
    expect(state.status).toBe('expired');
    expect(state.user).toBeNull();
    expect(state.permissions).toEqual([]);
    expect(getAccessToken()).toBeNull();
  });

  it('a new token that is refused straight away also ends the session', async () => {
    fetchReturns(json(401, {}), json(200, { data: { accessToken: 'new-token' } }), json(401, { message: 'Session has ended' }));
    await expect(apiRequest('/leads')).rejects.toMatchObject({ status: 401 });
    expect(useAuthStore.getState().status).toBe('expired');
  });

  it('a rate limit or a server error while refreshing is temporary: the user stays signed in', async () => {
    fetchReturns(json(401, {}), json(429, { message: 'Too many attempts' }));
    await expect(apiRequest('/leads')).rejects.toMatchObject({ status: 429 });
    expect(useAuthStore.getState().status).toBe('authenticated');

    fetchReturns(json(401, {}), json(500, { message: 'boom' }));
    await expect(apiRequest('/leads')).rejects.toMatchObject({ status: 500 });
    expect(useAuthStore.getState().status).toBe('authenticated');
  });

  it('a network failure is not a session end', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json(401, {})).mockRejectedValueOnce(new TypeError('Failed to fetch')));
    await expect(apiRequest('/leads')).rejects.toBeInstanceOf(ApiError);
    expect(useAuthStore.getState().status).toBe('authenticated');
  });

  it('a wrong password on the login call (no auth) never triggers it', async () => {
    useAuthStore.getState().setSession({ user: null });
    fetchReturns(json(401, { message: 'Invalid email or password' }));
    await expect(apiRequest('/auth/login', { method: 'POST', auth: false, body: {} })).rejects.toMatchObject({ status: 401 });
    expect(useAuthStore.getState().status).toBe('anonymous');
  });

  it('several calls failing together expire the session once', async () => {
    fetchReturns(json(401, {}), json(401, { message: 'revoked' }));
    const results = await Promise.allSettled([apiRequest('/a'), apiRequest('/b'), apiRequest('/c')]);
    expect(results.every((r) => r.status === 'rejected')).toBe(true);
    expect(useAuthStore.getState().status).toBe('expired');
  });
});

describe('apiRequest: server-enforced session limits and CSRF', () => {
  it('a SESSION_EXPIRED answer ends the session at once with its reason, without trying a refresh', async () => {
    const fn = fetchReturns(json(401, { message: 'Your session has ended', code: 'SESSION_EXPIRED', details: { reason: 'idle' } }));
    await expect(apiRequest('/leads')).rejects.toMatchObject({ status: 401, code: 'SESSION_EXPIRED' });
    expect(fn).toHaveBeenCalledTimes(1); // no /auth/refresh round trip
    const state = useAuthStore.getState();
    expect(state.status).toBe('expired');
    expect(state.expiredReason).toBe('idle');
  });

  it('a refused refresh passes the server’s reason on (the 8-hour limit)', async () => {
    fetchReturns(json(401, {}), json(401, { message: 'Your session has ended', code: 'SESSION_EXPIRED', details: { reason: 'absolute' } }));
    await expect(apiRequest('/leads')).rejects.toBeInstanceOf(ApiError);
    expect(useAuthStore.getState().expiredReason).toBe('absolute');
  });

  it('sends the CSRF token on refresh and logout, read from its cookie, and on nothing else', async () => {
    document.cookie = 'estate_csrf=token-123; path=/';
    const fn = fetchReturns(json(401, {}), json(200, { data: { accessToken: 'new-token' } }), json(200, { data: 'ok' }));
    await apiRequest('/leads');
    expect(fn.mock.calls[0][1].headers['X-CSRF-Token']).toBeUndefined();
    expect(fn.mock.calls[1][1].headers['X-CSRF-Token']).toBe('token-123');

    const out = fetchReturns(json(200, { data: { ok: true } }));
    await apiRequest('/auth/logout', { method: 'POST' });
    expect(out.mock.calls[0][1].headers['X-CSRF-Token']).toBe('token-123');
    document.cookie = 'estate_csrf=; path=/; max-age=0';
  });
});

describe('apiRequest: admin and API on different sites', () => {
  it('keeps the CSRF token the API sends at sign-in and echoes it on refresh when the cookie is not readable', async () => {
    document.cookie = 'estate_csrf=; path=/; max-age=0';
    localStorage.removeItem('estate_csrf');
    const fn = vi.fn();
    fn.mockResolvedValueOnce({ ok: true, status: 200, text: async () => JSON.stringify({ data: { accessToken: 'a1', csrfToken: 'from-body-1' } }) });
    fn.mockResolvedValueOnce({ ok: true, status: 200, text: async () => JSON.stringify({ data: { accessToken: 'a2', csrfToken: 'from-body-2' } }) });
    vi.stubGlobal('fetch', fn);
    await apiRequest('/auth/login', { method: 'POST', auth: false, body: { email: 'a@b.c', password: 'x' } });
    expect(localStorage.getItem('estate_csrf')).toBe('from-body-1');
    await apiRequest('/auth/refresh', { method: 'POST', auth: false });
    expect(fn.mock.calls[1][1].headers['X-CSRF-Token']).toBe('from-body-1'); // sent on the refresh, then replaced by the new one
    expect(localStorage.getItem('estate_csrf')).toBe('from-body-2');
    forgetCsrf();
    expect(localStorage.getItem('estate_csrf')).toBeNull();
    vi.unstubAllGlobals();
  });
});

describe('apiRequest: 15-second grace after sign-in', () => {
  afterEach(() => {
    vi.useRealTimers();
    clearSignedIn();
  });

  it('a refused refresh right after sign-in keeps the session and the token', async () => {
    markSignedIn();
    fetchReturns(json(401, { message: 'expired' }), json(401, { message: 'No cookie' }));
    await expect(apiRequest('/leads')).rejects.toBeInstanceOf(ApiError);
    expect(useAuthStore.getState().status).toBe('authenticated');
    expect(getAccessToken()).toBe('old-token');
  });

  it('after 15 seconds a refused refresh ends the session again', async () => {
    vi.useFakeTimers();
    markSignedIn();
    vi.advanceTimersByTime(SIGN_IN_GRACE_MS + 1);
    fetchReturns(json(401, { message: 'expired' }), json(401, { message: 'No cookie' }));
    await expect(apiRequest('/leads')).rejects.toBeInstanceOf(ApiError);
    expect(useAuthStore.getState().status).toBe('expired');
  });
});
