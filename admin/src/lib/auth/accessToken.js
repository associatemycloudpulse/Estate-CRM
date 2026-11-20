/**
 * In-memory access token only (never localStorage).
 * Used by `lib/api/http.js`. Map: `features/auth/README.md`
 */
let accessToken = null;

export function getAccessToken() {
  return accessToken;
}

export function setAccessToken(token) {
  accessToken = typeof token === 'string' && token ? token : null;
}

export function clearAccessToken() {
  accessToken = null;
}
