/**
 * Auth UI state: user, permissions, status.
 * Updated by `lib/auth/session.js`. Map: `features/auth/README.md`
 */
import { create } from 'zustand';
import { clearAccessToken, setAccessToken } from '@/lib/auth/accessToken';
import { setSessionExpiredHandler } from '@/lib/auth/sessionEvents';

export const useAuthStore = create((set) => ({
  user: null,
  permissions: [],
  // What the Super Admin has limited for this person: { restricted, readOnly, deniedPermissions, disabledModules, reason }.
  access: null,
  status: 'idle', // idle | loading | authenticated | anonymous | expired (was signed in; the server ended the session) | unavailable (server unreachable while restoring: retry, not a sign-out)
  error: null,
  expiredReason: null, // why the server ended the session: idle | absolute | revoked

  setSession({ user, permissions = [], access = null, accessToken }) {
    if (accessToken) setAccessToken(accessToken);
    set({
      user: user ?? null,
      permissions: permissions ?? [],
      access: access ?? null,
      status: user ? 'authenticated' : 'anonymous',
      error: null,
    });
  },

  /** Merges changed fields (a new name, a new photo version) into the signed-in user without touching the session. */
  updateUser(patch) {
    set((state) => (state.user ? { user: { ...state.user, ...patch } } : state));
  },

  setStatus(status) {
    set({ status });
  },

  /** The server could not be reached while restoring the session. Not a sign-out: the route guard offers a retry. */
  setUnavailable(error) {
    set({ user: null, permissions: [], access: null, status: 'unavailable', error: error?.message ?? 'Cannot reach the server' });
  },

  setError(error) {
    set({ error, status: 'anonymous' });
  },

  /** The server ended a session that was in use (revoked, expired, signed out elsewhere). Keeps nothing of the user. */
  markExpired(reason = null) {
    clearAccessToken();
    set({ user: null, permissions: [], access: null, status: 'expired', error: null, expiredReason: reason });
  },

  clearSession() {
    clearAccessToken();
    set({ user: null, permissions: [], access: null, status: 'anonymous', error: null, expiredReason: null });
  },
}));

// A refused refresh while someone is signed in means the session is over: show the "session expired" screen once.
setSessionExpiredHandler((reason) => {
  if (useAuthStore.getState().status === 'authenticated') useAuthStore.getState().markExpired(reason);
});
