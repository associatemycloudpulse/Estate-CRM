// Who can be given a new lead, and the rules that tie a team and an agent together. The form's pickers and the
// create-lead validation both use this file, so what the browser offers is exactly what the API accepts.
import { hasPermission } from '../../helpers/permissions.helper.js';
import { Company } from '../companies/company.model.js';
import { Team } from '../teams/team.model.js';
import { User } from '../users/user.model.js';
import { effectivePermissions } from '../super-admin/effective-access.js';
import { invalid } from './lead.shared.js';

/**
 * A lead handler holds lead:view and lead:update (after any Super Admin restrictions). The API accepts anyone who holds
 * them; the picker (`offered: true`) leaves out roles with the `*` wildcard (Super Admin, Admin by default), the same
 * rule automatic assignment uses, so they are never a default choice.
 */
export function canHandleLeads(user, disabledModules, { offered = false } = {}) {
  const role = user.roleId;
  const rolePermissions = role?.permissions ?? [];
  if (offered && rolePermissions.includes('*')) return false;
  const permissions = effectivePermissions({ roleKey: role?.key, rolePermissions, restrictions: user.restrictions, disabledModules });
  return hasPermission(permissions, 'lead:view') && hasPermission(permissions, 'lead:update');
}

async function disabledModulesOf(companyId) {
  const company = await Company.findById(companyId).select('controls').lean();
  return company?.controls?.disabledModules;
}

const loadActiveUsers = (companyId, filter = {}) =>
  User.find({ companyId, status: 'active', ...filter }).populate({ path: 'roleId', select: 'name key permissions' });

/**
 * Active teams, and the active people who can handle leads (offline or unavailable people are shown, flagged). With a
 * `limit` (see assignmentLimit) only the caller's teams and the people in them, plus `selfId` when they lead none.
 */
export async function assignmentOptions({ companyId, limit = null, selfId = null }) {
  const teamIds = limit ? [...limit.teams] : null;
  const people = limit ? { $or: [{ teamId: { $in: teamIds } }, ...(limit.leader ? [] : [{ _id: selfId }])] } : {};
  const [teams, users, disabledModules] = await Promise.all([
    Team.find({ companyId, status: 'active', ...(limit ? { _id: { $in: teamIds } } : {}) }).sort({ name: 1 }).select('name').lean(),
    loadActiveUsers(companyId, people).sort({ name: 1 }).limit(500),
    disabledModulesOf(companyId),
  ]);
  const teamName = new Map(teams.map((t) => [String(t._id), t.name]));
  const agents = users
    .filter((u) => canHandleLeads(u, disabledModules, { offered: true }))
    .map((u) => ({
      id: u._id.toString(),
      name: u.name,
      designation: u.roleId?.name ?? null,
      teamId: u.teamId && teamName.has(String(u.teamId)) ? u.teamId.toString() : null,
      teamName: teamName.get(String(u.teamId)) ?? null,
      available: u.assignment?.available !== false,
    }));
  return { teams: teams.map((t) => ({ id: t._id.toString(), name: t.name })), agents };
}

/**
 * Validates the owner / team the caller chose for a new lead and returns the people involved. Throws field errors:
 * the agent must be active and able to handle leads, the team must be active, and when both are given the agent must
 * belong to that team. An agent decides the team on their own.
 */
export async function resolveNewLeadAssignees({ companyId, ownerId, teamId }) {
  let owner = null;
  let team = null;
  if (ownerId) {
    owner = await User.findOne({ _id: ownerId, companyId, status: 'active' }).populate({ path: 'roleId', select: 'name key permissions' });
    if (!owner) throw invalid('ownerId', 'Owner must be an active user in your company');
    if (!canHandleLeads(owner, await disabledModulesOf(companyId))) {
      throw invalid('ownerId', `${owner.name} does not have permission to handle leads`);
    }
  }
  if (teamId) {
    team = await Team.findOne({ _id: teamId, companyId, status: 'active' });
    if (!team) throw invalid('teamId', 'Choose an active team');
    if (owner && String(owner.teamId ?? '') !== String(team._id)) {
      throw invalid('teamId', `${owner.name} does not belong to ${team.name}`);
    }
  }
  return { owner, team };
}
