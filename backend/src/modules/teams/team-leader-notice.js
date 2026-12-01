// Tells people when they start or stop leading a team. The `access_changed` type makes their open screens re-read the
// session, so "My Team" appears or disappears without a reload.
import { notify } from '../notifications/notifications.service.js';

/** `previous` / `next`: the team's `managerId` before and after (either may be empty). Never throws. */
export async function notifyLeaderChange({ companyId, teamName, previous, next, actorId }) {
  const before = String(previous ?? '');
  const after = String(next ?? '');
  if (before === after) return;
  const changes = [
    [after, `You are now the manager of ${teamName}`],
    [before, `You no longer manage ${teamName}`],
  ];
  for (const [userId, title] of changes) {
    if (userId && userId !== String(actorId)) await notify({ companyId, userId, type: 'access_changed', title: title.slice(0, 160) });
  }
}
