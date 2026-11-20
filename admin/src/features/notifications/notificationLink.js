import { ROUTES, campaignDetailPath, followUpDetailPath, leadDetailPath } from '@/constants/routePaths';

/** Where clicking a notification should go (null when it has no target). */
export function notificationTarget(notification) {
  const link = notification?.link;
  if (link?.kind === 'lead' && link.id) return leadDetailPath(link.id);
  if (link?.kind === 'follow_up' && link.id) return followUpDetailPath(link.id);
  if (link?.kind === 'campaign' && link.id) return campaignDetailPath(link.id);
  if (link?.kind === 'inbox') return ROUTES.inbox;
  return null;
}
