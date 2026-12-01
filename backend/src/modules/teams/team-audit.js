// One audit entry per person whose team changed, whichever screen did it. Audit logs are append-only.
import { writeAudit } from '../audit-logs/audit.service.js';

/** `from` / `to`: team ids before and after (either may be empty). Writes nothing when they are the same. */
export async function auditTeamChange({ req, user, from, to }) {
  const before = from ? String(from) : null;
  const after = to ? String(to) : null;
  if (before === after) return;
  const [action, summary] = before && after
    ? ['team.member_transferred', 'Transferred a member to another team']
    : after
      ? ['team.member_joined', 'A member joined a team']
      : ['team.member_left', 'A member left a team'];
  await writeAudit({
    req,
    action,
    entityType: 'User',
    entityId: user._id,
    summary: `${summary}: ${user.name ?? user._id}`,
    before: { teamId: before },
    after: { teamId: after },
    meta: { teamId: after ?? before },
  });
}
