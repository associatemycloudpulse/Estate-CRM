import { ROUTES } from '@/constants/routePaths';

/**
 * Where to go after signing in: the page the person was trying to reach, if it is an in-app path
 * ("/leads?priority=hot"), otherwise the dashboard. A full URL, "//host" or "/\host" is never followed, so a crafted
 * link cannot use the sign-in page to send someone to another site.
 */
export function safeReturnPath(from) {
  const inApp = typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') && !from.startsWith('/\\');
  return inApp ? from : ROUTES.dashboard;
}
