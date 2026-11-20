import { authApi } from '@/features/auth/api/auth.api';

/** Initials for the fallback circle: the first letters of the first two words of the name (or the email). */
export function initialsOf(user) {
  const text = String(user?.name || user?.email || 'S').trim();
  return (
    text
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || 'S'
  );
}

/**
 * The photo is behind the login, so it is fetched with the access token and shown from a blob URL. The result is kept
 * per photo version: the header and the sidebar both show it but it is downloaded once, and a new version (a new
 * upload) replaces it. A failed load resolves to null, and the avatar falls back to initials.
 */
const cache = new Map(); // version -> Promise<string | null>
let latest = null;

export function loadAvatar(version) {
  if (!cache.has(version)) {
    // A newer photo makes the previous blob URL useless: free it.
    if (latest != null && latest !== version) {
      cache.get(latest)?.then((url) => url && URL.revokeObjectURL(url));
      cache.delete(latest);
    }
    latest = version;
    cache.set(
      version,
      authApi
        .avatarBlob(version)
        .then((blob) => URL.createObjectURL(blob))
        .catch(() => {
          cache.delete(version); // allow another try on the next mount
          return null;
        }),
    );
  }
  return cache.get(version);
}

/** For tests: forget every cached photo. */
export function resetAvatarCache() {
  cache.clear();
  latest = null;
}
