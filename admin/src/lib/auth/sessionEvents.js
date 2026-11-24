/**
 * One hook between the HTTP layer and the auth store, so `http.js` can announce "the session has ended"
 * without importing the store (the store imports the token helpers, which would make a cycle).
 */
let handler = null;

/** The auth store registers what to do when the server stops accepting the session. */
export function setSessionExpiredHandler(fn) {
  handler = fn;
}

/**
 * Called by the HTTP layer when the server says the session is over. `reason` is what the server reported:
 * 'idle' (30 minutes without activity), 'absolute' (the 8-hour limit) or 'revoked' (signed out elsewhere, password changed...).
 */
export function notifySessionExpired(reason) {
  handler?.(reason);
}

/**
 * Right after a successful sign-in the server and the browser may still disagree for a moment (a cookie the browser has not
 * stored yet, a cross-site cookie that is blocked, a token that is still settling). A refused refresh in that short window must
 * not throw the person straight back to the sign-in page, so for SIGN_IN_GRACE_MS the session is treated as good.
 */
export const SIGN_IN_GRACE_MS = 15 * 1000;
let signedInAt = 0;

/** Called by the sign-in action once the server has accepted the credentials. */
export function markSignedIn() {
  signedInAt = Date.now();
}

/** True during the first SIGN_IN_GRACE_MS after a successful sign-in. */
export function inSignInGrace() {
  return signedInAt > 0 && Date.now() - signedInAt < SIGN_IN_GRACE_MS;
}

/** Forget the sign-in time (on sign out), so the next session starts without a grace period. */
export function clearSignedIn() {
  signedInAt = 0;
}
