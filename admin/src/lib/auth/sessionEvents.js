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
 * 'idle' (60 minutes without activity), 'absolute' (the 8-hour limit) or 'revoked' (signed out elsewhere, password changed...).
 */
export function notifySessionExpired(reason) {
  handler?.(reason);
}
