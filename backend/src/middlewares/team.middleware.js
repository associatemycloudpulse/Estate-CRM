// Route guards for team endpoints. The rules themselves live in modules/teams/team-access.js.
import { hasAnyPermission } from '../helpers/permissions.helper.js';
import { writeAudit } from '../modules/audit-logs/audit.service.js';
import { canOnTeam,hasTeamAdminRights, ledTeamsOf, mayAssignLeads, mayRequestTeam } from '../modules/teams/team-access.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const forbidden = () => new AppError('You do not have permission to perform this action', { status: 403, code: 'FORBIDDEN' });

/** A refused attempt to CHANGE a team is kept in the audit trail; refused reads are only in the server log. */
async function recordDenied(req, operation) {
  if (req.method === 'GET') return;
  await writeAudit({
    req,
    action: 'security.team_access_denied',
    entityType: 'Team',
    entityId: req.params.id,
    summary: `Refused: ${operation} on a team`,
    meta: { operation, teamId: req.params.id, method: req.method },
  });
}

/**
 * Must run after `requireAuth` and `validate`. Allows the caller to do `operation` on the team in `:id` (without an id,
 * as for `create`, only team admins pass). An unknown team and someone else's team answer the same.
 */
export const requireTeamOperation = (operation) =>
  asyncHandler(async (req, res, next) => {
    if (!(await canOnTeam(req, operation, req.params.id))) {
      await recordDenied(req, operation);
      throw forbidden();
    }
    next();
  });

/**
 * For lead assignment endpoints: `lead:assign`, or leading a team. Which leads and which people is then checked by the
 * service. `permissions` is read by the route-matrix test (which uses people who lead no team).
 */
export function requireLeadAssigner(req, res, next) {
  next(mayAssignLeads(req) ? undefined : forbidden());
}
requireLeadAssigner.permissions = { mode: 'all', keys: ['lead:assign'] };

/** Asking for a new team is for people who lead one. */
export function requireTeamRequester(req, res, next) {
  next(mayRequestTeam(req) ? undefined : forbidden());
}

/**
 * For endpoints that then narrow the data to the teams the caller may see: refuses people who have nothing to do with
 * teams (not a team admin, none of the listed permissions, leads no team).
 */
export const requireTeamReach = (...permissions) =>
  asyncHandler(async (req, res, next) => {
    const allowed = hasTeamAdminRights(req, 'view') || hasAnyPermission(req.permissions, permissions) || (await ledTeamsOf(req)).length > 0;
    if (!allowed) throw forbidden();
    next();
  });
