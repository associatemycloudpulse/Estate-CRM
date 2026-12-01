// The one place that decides what a person may do with a team. Leadership is not a role: whoever is a team's
// `managerId` leads that team, and only that team. Everything is read from the database and from what `requireAuth`
// put on `req`; nothing sent by the browser (role, managerId, ownership) is trusted.
import { SYSTEM_ROLES } from '../../constants/roles.js';
import { hasAnyPermission, hasPermission } from '../../helpers/permissions.helper.js';
import { AppError } from '../../utils/AppError.js';
import { moduleKeys } from '../super-admin/effective-access.js';
import { Team } from './team.model.js';

/**
 * `admin`: the permissions (any one) a Super Admin / Admin needs, so an Admin the Super Admin has restricted stays
 * restricted. `leader`: the permission that, when the Super Admin has taken it away from this person (denied, module
 * switched off, read-only), also takes the operation away from them as a leader. `null` means never for a leader.
 * `member`: permissions (any one) that let someone do it on the team they belong to, without leading it.
 */
export const TEAM_OPERATIONS = {
  view: { admin: ['team:view', 'team:manage'], leader: 'team:view', member: ['team:view', 'team:manage'] },
  viewWorkload: { admin: ['team:view', 'team:manage'], leader: 'team:view', member: ['team:view', 'team:manage'] },
  addMember: { admin: ['team:manage'], leader: 'team:manage' },
  removeMember: { admin: ['team:manage'], leader: 'team:manage' },
  assignLeads: { admin: ['lead:assign'], leader: 'lead:assign' },
  create: { admin: ['team:manage'], leader: null },
  update: { admin: ['team:manage'], leader: null },
  delete: { admin: ['team:manage'], leader: null },
  changeLeader: { admin: ['team:manage'], leader: null },
  transferMember: { admin: ['team:manage'], leader: null },
  approveRequest: { admin: ['team:manage'], leader: null },
};

export const isSuperAdmin = (roleKey) => roleKey === SYSTEM_ROLES.SUPER_ADMIN;

/** The two roles with company-wide authority over teams. Holding `team:manage` in another role does not count. */
export const isTeamAdmin = (roleKey) => isSuperAdmin(roleKey) || roleKey === SYSTEM_ROLES.COMPANY_ADMIN;

function leaderBlocked(access, key) {
  if (!access?.restricted) return false;
  if (access.readOnly && !key.endsWith(':view')) return true;
  return (access.deniedPermissions ?? []).includes(key) || moduleKeys(access.disabledModules).includes(key);
}

/** The active teams naming this person as leader, as stored (before any Super Admin control is applied). */
export const queryManagedTeams = (companyId, userId) =>
  Team.find({ companyId, managerId: userId, status: 'active' }).sort({ name: 1 }).select('name').lean();

/** What leadership gives them: nothing when the Super Admin has closed teams to this person. */
const asLedTeams = (rows, access) =>
  leaderBlocked(access, TEAM_OPERATIONS.view.leader) ? [] : rows.map((t) => ({ id: t._id.toString(), name: t.name }));

/** The active teams this person leads: `[{ id, name }]`. */
export async function findLedTeams({ companyId, userId, access }) {
  return asLedTeams(await queryManagedTeams(companyId, userId), access);
}

const perRequest = new WeakMap();

/**
 * Called by `requireAuth`, which reads the managed teams alongside the user, so no later check queries them again.
 * `managedTeamIds`: leader at all (limits whom they may assign to). `ledTeamIds`: teams whose data leadership opens.
 */
export function setLeadership(req, rows) {
  const led = asLedTeams(rows, req.access);
  req.managedTeamIds = rows.map((t) => t._id);
  req.ledTeamIds = led.length ? req.managedTeamIds : [];
  perRequest.set(req, Promise.resolve(led));
}

/** `findLedTeams` for the caller, read from the database at most once per request. */
export function ledTeamsOf(req) {
  let pending = perRequest.get(req);
  if (!pending) {
    pending = findLedTeams({ companyId: req.companyId, userId: req.user._id, access: req.access });
    perRequest.set(req, pending);
    pending.catch(() => perRequest.delete(req));
  }
  return pending;
}

const ruleOf = (operation) => (Object.hasOwn(TEAM_OPERATIONS, operation) ? TEAM_OPERATIONS[operation] : null);

/** True when the caller may do this on EVERY team of the company: an Admin / Super Admin who holds the permission. */
export function hasTeamAdminRights(req, operation) {
  const rule = ruleOf(operation);
  return Boolean(rule && req?.user && isTeamAdmin(req.roleKey) && hasAnyPermission(req.permissions, rule.admin));
}

/** The team the caller belongs to, when their role lets them see it; otherwise null. */
function ownTeamId(req, rule) {
  if (!rule.member || !req.user.teamId || !hasAnyPermission(req.permissions, rule.member)) return null;
  return String(req.user.teamId);
}

/**
 * May the caller do `operation` on this team? Unknown operations and unknown teams are refused. `teamId` is only the
 * thing being asked about: ownership comes from what the database says about the caller.
 */
export async function canOnTeam(req, operation, teamId) {
  const rule = ruleOf(operation);
  if (!rule || !req?.user) return false;
  if (hasTeamAdminRights(req, operation)) return true;
  if (!teamId) return false;
  if (ownTeamId(req, rule) === String(teamId)) return true;
  if (!rule.leader || leaderBlocked(req.access, rule.leader)) return false;
  return (await ledTeamsOf(req)).some((t) => t.id === String(teamId));
}

/** May the caller ask for a new team? They must lead one, and not be limited by the Super Admin from managing teams. */
export const mayRequestTeam = (req) => Boolean(req.ledTeamIds?.length) && !leaderBlocked(req.access, 'team:manage');

/* ------------------------------------------------------------ lead assignment */

const idOf = (value) => (value?._id ?? value)?.toString() ?? null;

/** Teams in which the caller may hand out leads because they lead them. */
function leaderAssignTeamIds(req) {
  if (leaderBlocked(req.access, TEAM_OPERATIONS.assignLeads.leader)) return [];
  return (req.ledTeamIds ?? []).map(String);
}

/** May the caller choose who gets a lead at all (anyone with `lead:assign`, or a team leader inside their team)? */
export const mayAssignLeads = (req) => hasPermission(req.permissions, 'lead:assign') || leaderAssignTeamIds(req).length > 0;

/**
 * Where the caller may hand out work. `null`: anywhere in the company (Admin, Super Admin, a company-wide role that
 * leads no team, and the system itself). Otherwise only inside `teams`; a leader is limited to the teams they lead.
 */
export function assignmentLimit(req) {
  if (isTeamAdmin(req.roleKey)) return null;
  if (req.managedTeamIds?.length) return { leader: true, teams: new Set(leaderAssignTeamIds(req)) };
  if (req.dataScope === 'company') return null;
  const ownTeam = req.dataScope === 'own' ? null : idOf(req.user.teamId);
  return { leader: false, teams: new Set(ownTeam ? [ownTeam] : []) };
}

/** May this person be given work by the caller? Someone who leads no team may always pick themselves. */
export function canReceive(req, limit, user) {
  if (!limit) return true;
  if (user.teamId && limit.teams.has(idOf(user.teamId))) return true;
  return !limit.leader && idOf(user) === idOf(req.user);
}

/** May the caller take this lead from where it is? Their teams' leads, or (with `lead:assign`) a lead of their own. */
export function canMoveLead(req, limit, lead) {
  if (!limit) return true;
  if (lead.teamId && limit.teams.has(idOf(lead.teamId))) return true;
  return hasPermission(req.permissions, 'lead:assign') && idOf(lead.ownerId) === idOf(req.user);
}

/**
 * For site visits and bookings: someone limited to a team may name a person outside it only when that is already the
 * lead's own agent. Throws 403 otherwise.
 */
export function assertMayGiveWork(req, user, lead) {
  if (idOf(user) === idOf(req.user) || (lead?.ownerId && idOf(lead.ownerId) === idOf(user))) return;
  if (!canReceive(req, assignmentLimit(req), user)) {
    throw new AppError('You can only choose agents in your team', { status: 403, code: 'OUTSIDE_TEAM' });
  }
}

/** Taking a lead from its current owner needs `lead:reassign`, which a leader has inside their own team. */
export const mayReassign = (req, lead) =>
  hasPermission(req.permissions, 'lead:reassign') || leaderAssignTeamIds(req).includes(idOf(lead.teamId));

/** The team ids a list may show the caller, to put in the database query. `null` means every team of the company. */
export async function visibleTeamIds(req) {
  if (hasTeamAdminRights(req, 'view')) return null;
  const led = (await ledTeamsOf(req)).map((t) => t.id);
  const own = ownTeamId(req, TEAM_OPERATIONS.view);
  return [...new Set(own ? [...led, own] : led)];
}
