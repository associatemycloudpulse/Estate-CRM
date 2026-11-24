import { clearAccessToken, getAccessToken, setAccessToken } from '@/lib/auth/accessToken';
import { inSignInGrace, notifySessionExpired } from '@/lib/auth/sessionEvents';

export const BASE_URL = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/$/, '');

let refreshPromise = null;

/**
 * The refresh and logout calls are authenticated by the refresh cookie alone, so the API also wants the CSRF token it set in a
 * readable cookie at sign-in, echoed back in a header. A page on another site cannot read that cookie, so it cannot send it.
 */
const CSRF_STORAGE_KEY = 'estate_csrf';

/**
 * The token comes from the readable cookie when the admin and the API share a site. On a different site that cookie is
 * invisible to the page, so the copy the API sends with every sign-in and refresh is used instead (kept in localStorage so a
 * reload or a second tab still has it). It is only half of the check: the API also needs the matching cookie, which only
 * the real browser session can send.
 */
function csrfToken() {
  try {
    const hit = document.cookie.split('; ').find((c) => c.startsWith('estate_csrf='));
    if (hit) return decodeURIComponent(hit.slice('estate_csrf='.length));
    return localStorage.getItem(CSRF_STORAGE_KEY);
  } catch {
    return null;
  }
}

/**
 * True when this browser could hold a refresh session: the refresh call needs the CSRF token the server hands out at sign-in,
 * so with none there is nothing to restore and no point asking the server (it would only answer 401).
 */
export function hasSessionHint() {
  return Boolean(csrfToken());
}

function rememberCsrf(body) {
  try {
    const token = body?.data?.csrfToken;
    if (token) localStorage.setItem(CSRF_STORAGE_KEY, token);
  } catch {
    // storage can be blocked; the cookie route still works on one site
  }
}

/** Called when the session ends, so a stale token is not kept. */
export function forgetCsrf() {
  try {
    localStorage.removeItem(CSRF_STORAGE_KEY);
  } catch {
    // nothing to do
  }
}
const needsCsrf = (path) => /\/auth\/(refresh|logout)(\?|$)/.test(path);

export class ApiError extends Error {
  constructor(message, { status, code, details } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status ?? 0;
    this.code = code;
    this.details = details;
  }
}

async function parseBody(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function refreshAccessToken() {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const response = await fetch(`${BASE_URL}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { Accept: 'application/json', ...(csrfToken() ? { 'X-CSRF-Token': csrfToken() } : {}) },
      });
      const body = await parseBody(response);
      if (!response.ok) {
        // In the first seconds after sign-in a refused refresh is not trusted (a cross-site cookie may not be stored yet):
        // keep the fresh token and the session, and just fail this one call.
        if (inSignInGrace()) throw new ApiError(body?.message || 'Please try again', { status: response.status, code: body?.code, details: body?.details });
        clearAccessToken();
        // Only a refused refresh (401) ends the session. A rate limit or a server error is temporary.
        if (response.status === 401) {
          forgetCsrf(); // the session is gone for good: the next page load need not ask again
          notifySessionExpired(body?.details?.reason);
        }
        throw new ApiError(body?.message || 'Session expired', { status: response.status, code: body?.code, details: body?.details });
      }
      const token = body?.data?.accessToken ?? body?.accessToken;
      rememberCsrf(body);
      setAccessToken(token);
      return token;
    })().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

/**
 * Authenticated JSON API helper. Sends the in-memory Bearer token and
 * retries once after a refresh when the server returns 401.
 */
export async function apiRequest(path, { method = 'GET', body, headers, auth = true, signal, raw = false } = {}) {
  const url = path.startsWith('http') ? path : `${BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;

  async function once(token) {
    const nextHeaders = {
      Accept: 'application/json',
      ...headers,
    };
    if (body != null && !(body instanceof FormData)) {
      nextHeaders['Content-Type'] = 'application/json';
    }
    if (auth && token) nextHeaders.Authorization = `Bearer ${token}`;
    if (needsCsrf(path) && csrfToken()) nextHeaders['X-CSRF-Token'] = csrfToken();

    const response = await fetch(url, {
      method,
      credentials: 'include',
      headers: nextHeaders,
      body: body == null ? undefined : body instanceof FormData ? body : JSON.stringify(body),
      signal,
    });

    // raw: hand the Response back untouched on success (file downloads); errors are still parsed.
    const parsed = raw && response.ok ? null : await parseBody(response);
    if (response.ok && /\/auth\/(login|refresh)(\?|$)/.test(path)) rememberCsrf(parsed);
    return { response, parsed };
  }

  let { response, parsed } = await once(auth ? getAccessToken() : null);

  // The server already says why: the session itself is over (idle, 8-hour limit, revoked). A refresh cannot help.
  if (response.status === 401 && auth && parsed?.code === 'SESSION_EXPIRED' && !inSignInGrace()) {
    clearAccessToken();
    notifySessionExpired(parsed?.details?.reason);
    throw new ApiError(parsed?.message || 'Your session has ended', { status: 401, code: parsed.code, details: parsed.details });
  }

  if (response.status === 401 && auth) {
    try {
      const token = await refreshAccessToken();
      ({ response, parsed } = await once(token));
      // A fresh token that is refused straight away means the session was ended in between.
      if (response.status === 401 && !inSignInGrace()) notifySessionExpired(parsed?.details?.reason);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError('Session expired', { status: 401 });
    }
  }

  if (!response.ok) {
    throw new ApiError(parsed?.message || response.statusText || 'Request failed', {
      status: response.status,
      code: parsed?.code,
      details: parsed?.details ?? parsed?.errors,
    });
  }

  return raw ? response : parsed;
}
