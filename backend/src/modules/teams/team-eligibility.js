// Who a team leader may add to their team: an active person who works on leads, is not an Admin or Super Admin, and
// leads no team. One database filter, shared by the "add agent" picker and the check made when adding, so the two
// can never disagree. Whether they are free (in no team) is checked by the caller.
import { hasPermission } from '../../helpers/permissions.helper.js';
import { Company } from '../companies/company.model.js';
import { Role } from '../roles/role.model.js';
import { moduleKeys } from '../super-admin/effective-access.js';
import { isTeamAdmin } from './team-access.js';
import { Team } from './team.model.js';

const LEAD_WORK = ['lead:view', 'lead:update'];

/**
 * The roles whose people are operational CRM agents: they work on leads. Administrators (and any role with the `*`
 * wildcard) are not, and neither is a role such as Property Manager that never touches a lead. This is what separates
 * the Agents page from the Users page; leading a team changes neither.
 */
export async function agentRoleIds(companyId) {
  const roles = await Role.find({ companyId }).select('key permissions').lean();
  return roles
    .filter((r) => !isTeamAdmin(r.key) && !r.permissions.includes('*') && LEAD_WORK.every((key) => hasPermission(r.permissions, key)))
    .map((r) => r._id);
}

export async function eligibleAgentFilter(companyId) {
  const [agentRoles, leaderIds, company] = await Promise.all([
    agentRoleIds(companyId),
    Team.distinct('managerId', { companyId, managerId: { $ne: null } }),
    Company.findById(companyId).select('controls').lean(),
  ]);
  const leadsSwitchedOff = moduleKeys(company?.controls?.disabledModules).some((key) => LEAD_WORK.includes(key));
  return {
    companyId,
    status: 'active',
    roleId: { $in: leadsSwitchedOff ? [] : agentRoles },
    _id: { $nin: leaderIds },
    'restrictions.readOnly': { $ne: true },
    'restrictions.deniedPermissions': { $nin: LEAD_WORK },
  };
}
