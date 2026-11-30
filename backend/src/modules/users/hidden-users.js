// The Super Admin is a system account, not a colleague: staff lists never show it. The one rule lives here so every
// list applies it the same way.
import { SYSTEM_ROLES } from '../../constants/roles.js';
import { Role } from '../roles/role.model.js';
import { User } from './user.model.js';

const superAdminRoleIds = (companyId) => Role.find({ companyId, key: SYSTEM_ROLES.SUPER_ADMIN }).distinct('_id');

/** User filter for work lists (agents, workload, performance): no Super Admin, whoever is looking. */
export async function withoutSuperAdmin(companyId) {
  return { roleId: { $nin: await superAdminRoleIds(companyId) } };
}

/** User filter for account pages (users, teams): hidden from everyone except a Super Admin, who manages the account. */
export async function hiddenFrom(companyId, viewerRoleKey) {
  return viewerRoleKey === SYSTEM_ROLES.SUPER_ADMIN ? {} : withoutSuperAdmin(companyId);
}

export async function superAdminUserIds(companyId) {
  return User.find({ companyId, roleId: { $in: await superAdminRoleIds(companyId) } }).distinct('_id');
}
