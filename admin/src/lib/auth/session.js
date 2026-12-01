/**
 * Auth actions: login, logout, bootstrapSession, password reset.
 * Always goes through authApi — never call http.js from pages.
 * Map: features/auth/README.md
 */
import { authApi } from '@/features/auth/api/auth.api';
import { forgetCsrf, hasSessionHint } from '@/lib/api/http';
import { clearAccessToken, getAccessToken, setAccessToken } from '@/lib/auth/accessToken';
import { queryClient } from '@/lib/query/queryClient';
import { useAuthStore } from '@/store/auth.store';

/** Stores user, permissions and access token from a login/me response in the auth store. */
function applySessionPayload(payload) {
  const data = payload?.data ?? payload ?? {};
  const user = data.user ?? null;
  const permissions = data.permissions ?? user?.permissions ?? [];
  const accessToken = data.accessToken;
  useAuthStore.getState().setSession({ user, permissions, access: data.access ?? null, ledTeams: data.ledTeams ?? [], accessToken });
  return user;
}

/** Sign in with email + password (POST /auth/login) and start the session. */
export async function login({ email, password }) {
  // No 'loading' status here: the route guard would swap the sign-in page for a skeleton, and a failed attempt would
  // come back to a fresh page with its error message gone. The form shows its own busy state on the button.
  try {
    const payload = await authApi.login({ email, password });
    queryClient.clear(); // nothing fetched for an earlier session may show up in this one
    return applySessionPayload(payload);
  } catch (error) {
    useAuthStore.getState().setError(error);
    throw error;
  }
}

/** Sign out (POST /auth/logout); always clears the local session, even if the call fails. */
export async function logout() {
  try {
    await authApi.logout();
  } catch {
    // Clear local session even if the network call fails.
  } finally {
    forgetCsrf();
    clearAccessToken();
    useAuthStore.getState().clearSession({ signedOut: true });
  }
}

/**
 * Re-reads who you are and what you may do (GET /auth/me). Used when the Super Admin changes your access while you are
 * signed in, so screens and the notice banner follow at once. A failed call changes nothing.
 */
export async function refreshAccess() {
  try {
    applySessionPayload(await authApi.me());
  } catch {
    // keep what is already on screen; the server enforces access on every request anyway
  }
}

let booting = null;

/**
 * Restore the session on app boot from the refresh cookie.
 *
 * - One run at a time: React StrictMode starts effects twice in development, and two parallel boots would each
 *   spend the (single-use, rotating) refresh cookie, so the second one would be rejected as a reuse.
 * - The access token lives only in memory, so after a reload there is none. Asking `/auth/me` first is a
 *   guaranteed 401, so the cookie is exchanged for a token first and `/auth/me` is called once with it.
 *   (`apiRequest` also retries a 401 after a refresh, so no extra manual retry is needed here.)
 * - Logged out (no cookie) costs exactly one failed call, not five.
 */
export function bootstrapSession() {
  if (!booting) {
    booting = restoreSession().finally(() => {
      booting = null;
    });
  }
  return booting;
}

/** A failure that is about reaching the server, not about the session: no response (network), a server error, or a rate limit. */
export function isTemporaryFailure(error) {
  return error instanceof TypeError || error?.status === 429 || error?.status >= 500;
}

/** Retry button on the "cannot reach the server" screen: the same restore again (it skips the refresh if a token is held). */
export function retryRestoreSession() {
  return bootstrapSession();
}

async function restoreSession() {
  // Never signed in on this browser (or already signed out / expired): no refresh call, no waiting, straight to the sign-in page.
  if (!getAccessToken() && !hasSessionHint()) {
    useAuthStore.getState().clearSession();
    return null;
  }
  useAuthStore.getState().setStatus('loading');
  try {
    if (!getAccessToken()) {
      const refreshed = await authApi.refresh();
      const token = refreshed?.data?.accessToken ?? refreshed?.accessToken;
      if (!token) throw new Error('No access token returned');
      setAccessToken(token);
    }
    return applySessionPayload(await authApi.me());
  } catch (error) {
    // The server could not be reached (offline, a sleeping free-tier instance, a 5xx, a rate limit): that says nothing about the
    // session. Keep the CSRF hint and any token, show a retry screen, and never treat the person as signed out.
    if (isTemporaryFailure(error)) {
      useAuthStore.getState().setUnavailable(error);
      return null;
    }
    clearAccessToken();
    if (error?.status === 401) forgetCsrf(); // refused for good: later loads skip the call
    // A cookie that still arrives (a restored browser session, a tab left open) but whose session the server has ended: say why.
    if (error?.code === 'SESSION_EXPIRED') useAuthStore.getState().markExpired(error.details?.reason);
    else useAuthStore.getState().clearSession();
    return null;
  }
}

/** Ask the backend to email a reset link (POST /auth/forgot-password). */
export async function requestPasswordReset(email) {
  return authApi.forgotPassword({ email });
}

/** Set a new password using the emailed token (POST /auth/reset-password). */
export async function resetPassword({ token, password }) {
  return authApi.resetPassword({ token, password });
}
