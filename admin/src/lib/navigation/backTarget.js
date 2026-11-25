import { ROUTES } from '@/constants/routePaths';

/** Paths that have a page of their own (no :params). Shared by the breadcrumbs and the Back button's fallback. */
export const STATIC_PAGES = new Set(Object.values(ROUTES).filter((path) => !path.includes(':') && path !== '*'));

/**
 * True when this browser tab has an earlier entry from this app to go back to. React Router stores the position of the
 * entry in `history.state.idx`: 0 means this is the first page of the tab (opened by URL, a bookmark or another site),
 * so going back would leave the app.
 */
export function hasInAppHistory() {
  if (typeof window === 'undefined') return false;
  return Number(window.history.state?.idx ?? 0) > 0;
}

/**
 * Where Back goes when there is no history to go back to: the nearest parent page of the current URL, such as
 * /leads/abc → /leads or /follow-ups/new → /follow-ups. A top-level page (or one with no parent page) goes to the dashboard.
 */
export function parentPagePath(pathname) {
  const segments = pathname.split('/').filter(Boolean);
  for (let length = segments.length - 1; length >= 1; length -= 1) {
    const path = `/${segments.slice(0, length).join('/')}`;
    if (STATIC_PAGES.has(path)) return path;
  }
  return ROUTES.dashboard;
}

/** The last URL (with its filters and page) seen on each page, so a fallback Back returns to the list as it was left. */
const lastSeen = new Map();

export function rememberLocation({ pathname, search }) {
  lastSeen.set(pathname, `${pathname}${search}`);
}

/** The fallback target for the current URL, keeping the parent page's last filters when they are known. */
export function fallbackBackPath(pathname) {
  const parent = parentPagePath(pathname);
  return lastSeen.get(parent) ?? parent;
}

/** Back is not offered on the dashboard itself: there is nowhere above it. */
export const hasBackTarget = (pathname) => pathname !== ROUTES.dashboard;
