/**
 * Auth UI state: user, permissions, status.
 * Updated by `lib/auth/session.js`. Map: `features/auth/README.md`
 */
import { create } from 'zustand';
import { clearAccessToken, setAccessToken } from '@/lib/auth/accessToken';
import { setSessionExpiredHandler } from '@/lib/auth/sessionEvents';

// Who last signed in on this tab, kept through a reload, so a page left behind is only reopened for that same person.
const LAST_USER_KEY = 'estate_last_user';
function readLastUser() {
  try {
    return sessionStorage.getItem(LAST_USER_KEY);
  } catch {
    return null;
  }
}
function rememberUser(id) {
  try {
    sessionStorage.setItem(LAST_USER_KEY, id);
  } catch {
    // storage can be blocked; the copy in memory still covers this visit
  }
}

export const useAuthStore = create((set) => ({
  user: null,
  permissions: [],
  // What the Super Admin has limited for this person: { restricted, readOnly, deniedPermissions, disabledModules, reason }.
  access: null,
  // Teams that name this person as their leader: [{ id, name }]. Not a role; it opens "My Team".
  ledTeams: [],
  status: 'idle',// idle | loading | authenticated | anonymous | expired (was signed in; the server ended the session) | unavailable (server unreachable while restoring: retry, not a sign-out)
  error: null,
  expiredReason: null, // why the server ended the session: idle | absolute | revoked
  signedOut: false, // the person chose to sign out, so the next sign-in here starts on the dashboard
  lastUserId: readLastUser(),
  switchedUser: false, // someone else signed in after the last person, so their page is not reopened

  setSession({ user, permissions = [], access = null, ledTeams, accessToken }) {
    if (accessToken) setAccessToken(accessToken);
    const id = user?.id ? String(user.id) : null;
    if (id) rememberUser(id);
    set((state) => ({
      lastUserId: id ?? state.lastUserId,
      switchedUser: Boolean(id && state.lastUserId && id !== state.lastUserId),
      user: user ?? null,
      permissions: permissions ?? [],
      access: access ?? null,
      // A caller that only edits the user (a new name) leaves this out; keep it, but never carry it to someone else.
      ledTeams: ledTeams ?? (id && state.user && String(state.user.id) === id ? state.ledTeams : []),
      status: user ? 'authenticated' : 'anonymous',
      error: null,
      signedOut: false,
    }));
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
    set({ user: null, permissions: [], access: null, ledTeams: [], status: 'unavailable', error: error?.message ?? 'Cannot reach the server' });
  },

  setError(error) {
    set({ error, status: 'anonymous' });
  },

  /** The server ended a session that was in use (revoked, expired, signed out elsewhere). Keeps nothing of the user. */
  markExpired(reason = null) {
    clearAccessToken();
    set({ user: null, permissions: [], access: null, ledTeams: [], status: 'expired', error: null, expiredReason: reason });
  },

  clearSession({ signedOut = false } = {}) {
    clearAccessToken();
    set({ user: null, permissions: [], access: null, ledTeams: [], status: 'anonymous', error: null, expiredReason: null, signedOut });
  },
}));

// A refused refresh while someone is signed in means the session is over: show the "session expired" screen once.
setSessionExpiredHandler((reason) => {
  if (useAuthStore.getState().status === 'authenticated') useAuthStore.getState().markExpired(reason);
});
