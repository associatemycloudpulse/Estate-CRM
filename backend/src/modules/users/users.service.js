import bcrypt from 'bcryptjs';
import { SYSTEM_ROLES } from '../../constants/roles.js';
import { Role } from '../roles/role.model.js';
import { Team } from '../teams/team.model.js';
import { canOnTeam, isTeamAdmin } from '../teams/team-access.js';
import { moveOpenWork } from '../teams/team-workload.js';
import { auditTeamChange } from '../teams/team-audit.js';
import { expandPermissions } from '../super-admin/effective-access.js';
import { User } from './user.model.js';
import { hiddenFrom } from './hidden-users.js';
import { AppError } from '../../utils/AppError.js';
import { buildSearchFilter, buildSort, paginate } from '../../utils/pagination.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { revokeAllUserSessions } from '../auth/refresh-token.service.js';
import * as sessions from '../auth/sessions.service.js';
import { sendVerificationEmail, sendVerificationInBackground } from '../auth/account-recovery.service.js';
import { assertCanGrant, assertCanGrantScope } from '../roles/roles.service.js';
import { assertUserLimit } from '../super-admin/super-admin.service.js';
import { handOverFollowUps, resolveHandOverTarget } from '../follow-ups/follow-up-assignees.service.js';
import { countOpenLeads, releaseLeadsOfUser, resolveReleaseTarget } from '../leads/lead-assignment.service.js';

const SORTABLE = ['name', 'email', 'status', 'createdAt', 'lastLoginAt'];
const POPULATE = [
  { path: 'roleId', select: 'name key dataScope permissions restrictedFields' }, // the last two feed assertCanManageTarget
  { path: 'teamId', select: 'name' },
];

export function serializeUser(user) {
  const role = user.roleId && typeof user.roleId === 'object' && user.roleId.key ? user.roleId : null;
  const team = user.teamId && typeof user.teamId === 'object' && user.teamId.name ? user.teamId : null;
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    phone: user.phone ?? null,
    status: user.status,
    roleId: (role?._id ?? user.roleId)?.toString(),
    roleName: role?.name ?? null,
    roleKey: role?.key ?? null,
    teamId: (team?._id ?? user.teamId)?.toString() ?? null,
    teamName: team?.name ?? null,
    // What the role grants, for the Users list. Null when the role was loaded without its permissions.
    permissionSummary: role?.permissions ? { all: role.permissions.includes('*'), count: expandPermissions(role.permissions).length } : null,
    available: user.assignment?.available !== false,
    maxOpenLeads: user.assignment?.maxOpenLeads ?? null,
    branch: user.profile?.branch ?? null,
    territories: user.profile?.territories ?? [],
    projectIds: (user.profile?.projectIds ?? []).map((p) => p.toString()),
    skills: user.profile?.skills ?? [],
    languages: user.profile?.languages ?? [],
    emailVerifiedAt: user.emailVerifiedAt ?? null,
    lastLoginAt: user.lastLoginAt ?? null,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

const notFound = () => new AppError('User not found', { status: 404, code: 'NOT_FOUND' });

async function loadUser(companyId, id) {
  const user = await User.findOne({ _id: id, companyId }).populate(POPULATE);
  if (!user) throw notFound();
  return user;
}

/** The account as a page may show it: a Super Admin does not exist for anyone else. */
async function loadVisibleUser(companyId, id, viewerRoleKey) {
  const user = await loadUser(companyId, id);
  if (user.roleId?.key === SYSTEM_ROLES.SUPER_ADMIN && viewerRoleKey !== SYSTEM_ROLES.SUPER_ADMIN) throw notFound();
  return user;
}

const protectedError = () => new AppError('Only a Super Admin can manage a Super Admin', { status: 403, code: 'SUPER_ADMIN_PROTECTED' });

/** A Super Admin's account (profile, status, password, sessions) can only be changed by another Super Admin. */
function assertCanManageTarget(req, user) {
  if (user.roleId?.key === SYSTEM_ROLES.SUPER_ADMIN && req.roleKey !== SYSTEM_ROLES.SUPER_ADMIN) throw protectedError();
  // Nobody may reset the password of, deactivate or otherwise act on a person who out-ranks them: that is a way to
  // sign in with permissions they do not hold. A person's own account is always theirs to manage.
  const isSelf = user._id.equals(req.user._id);
  const targetRole = user.roleId;
  if (!isSelf) {
    // Fail closed: if the role was not loaded with its permissions, refuse rather than skip the check.
    if (!targetRole?.permissions) throw new AppError('Could not verify the access of this account', { status: 403, code: 'PRIVILEGE_ESCALATION' });
    assertCanGrant(req.permissions, targetRole.permissions);
    assertCanGrantScope(req, targetRole.dataScope, targetRole.restrictedFields ?? []);
  }
}

async function resolveRole(companyId, roleId, actorRoleKey) {
  const role = await Role.findOne({ _id: roleId, companyId });
  if (!role) {
    throw new AppError('Role not found in your company', { status: 422, code: 'VALIDATION_ERROR', details: [{ in: 'body', path: 'roleId', message: 'Unknown role' }] });
  }
  if (role.key === SYSTEM_ROLES.SUPER_ADMIN && actorRoleKey !== SYSTEM_ROLES.SUPER_ADMIN) throw protectedError();
  return role;
}

/** Putting a person into a team, moving or removing them from the account screens is a transfer: team admins only. */
async function assertCanSetTeam(req) {
  if (!(await canOnTeam(req, 'transferMember'))) {
    throw new AppError('Only an Admin can change which team a user belongs to', { status: 403, code: 'TRANSFER_FORBIDDEN' });
  }
}

async function resolveTeam(companyId, teamId) {
  const team = await Team.findOne({ _id: teamId, companyId });
  if (!team) {
    throw new AppError('Team not found in your company', { status: 422, code: 'VALIDATION_ERROR', details: [{ in: 'body', path: 'teamId', message: 'Unknown team' }] });
  }
  return team;
}

/** Blocks removing the last active Company Admin or Super Admin (deactivate or role change). */
async function assertNotLastAdmin(companyId, user) {
  const role = user.roleId?.key ? user.roleId : await Role.findById(user.roleId);
  const guarded = [SYSTEM_ROLES.COMPANY_ADMIN, SYSTEM_ROLES.SUPER_ADMIN];
  if (!guarded.includes(role?.key) || user.status !== 'active') return;
  const adminRole = await Role.findOne({ companyId, key: role.key });
  const others = await User.countDocuments({
    companyId,
    roleId: adminRole._id,
    status: 'active',
    _id: { $ne: user._id },
  });
  if (!others) {
    throw new AppError(`A company must keep at least one active ${role.name}`, { status: 409, code: 'LAST_ADMIN' });
  }
}

const PROFILE_LISTS = ['territories', 'projectIds', 'skills', 'languages'];

function unique(list) {
  return [...new Set(list.map((v) => String(v).trim()).filter(Boolean))];
}

function profileFrom(body) {
  const profile = {};
  if (body.branch) profile.branch = body.branch;
  for (const key of PROFILE_LISTS) if (body[key]?.length) profile[key] = unique(body[key]);
  return profile;
}

function applyProfile(user, body) {
  if (body.branch !== undefined) user.set('profile.branch', body.branch ?? undefined);
  for (const key of PROFILE_LISTS) if (body[key] !== undefined) user.set(`profile.${key}`, unique(body[key]));
}

export async function listUsers({ companyId, query, viewerRoleKey }) {
  const filter = {
    companyId,
    ...buildSearchFilter(query.search, ['name', 'email', 'phone']),
    $and: [await hiddenFrom(companyId, viewerRoleKey)],
  };
  if (query.status) filter.status = query.status;
  if (query.roleId) filter.roleId = query.roleId;
  if (query.teamId) filter.teamId = query.teamId;

  const result = await paginate(User, filter, {
    page: query.page,
    limit: query.limit,
    sort: buildSort(query.sort, SORTABLE, { name: 1 }),
    populate: POPULATE,
    lean: false,
  });
  return { data: result.data.map(serializeUser), meta: result.meta };
}

export async function getUser({ companyId, id, viewerRoleKey }) {
  return serializeUser(await loadVisibleUser(companyId, id, viewerRoleKey));
}

export async function createUser({ req, body }) {
  const role = await resolveRole(req.companyId, body.roleId, req.roleKey);
  assertCanGrant(req.permissions, role.permissions);
  assertCanGrantScope(req, role.dataScope, role.restrictedFields ?? []);
  if (!isTeamAdmin(req.roleKey)) {
    throw new AppError('Only an Admin or Super Admin can create accounts', { status: 403, code: 'ADMIN_ONLY' });
  }
  if (body.teamId) {
    await assertCanSetTeam(req);
    await resolveTeam(req.companyId, body.teamId);
  }
  if (body.status !== 'inactive') await assertUserLimit(req.companyId);

  // Login looks users up by email alone, so an email must be unique across companies.
  if (await User.exists({ email: body.email })) {
    throw new AppError('A user with this email already exists', { status: 409, code: 'DUPLICATE' });
  }

  const user = await User.create({
    companyId: req.companyId,
    name: body.name,
    email: body.email,
    phone: body.phone,
    phoneNormalized: body.phone?.replace(/\D/g, ''),
    passwordHash: await bcrypt.hash(body.password, 12),
    roleId: role._id,
    teamId: body.teamId,
    status: body.status,
    profile: profileFrom(body),
    // Not verified yet: the new user gets a verification email. They can still sign in meanwhile (an admin vouched for them).
  });
  sendVerificationInBackground(user);
  const saved = await loadUser(req.companyId, user._id);
  await writeAudit({
    req,
    action: 'user.create',
    entityType: 'User',
    entityId: user._id,
    summary: `Created user ${user.email}`,
    after: serializeUser(saved),
  });
  return serializeUser(saved);
}

export async function updateUser({ req, id, body }) {
  const user = await loadUser(req.companyId, id);
  assertCanManageTarget(req, user);
  const before = serializeUser(user);
  const isSelf = user._id.equals(req.user._id);

  if (body.roleId !== undefined && body.roleId !== before.roleId) {
    if (isSelf) throw new AppError('You cannot change your own role', { status: 403, code: 'SELF_ACTION' });
    const role = await resolveRole(req.companyId, body.roleId, req.roleKey);
    assertCanGrant(req.permissions, role.permissions);
    assertCanGrantScope(req, role.dataScope, role.restrictedFields ?? []);
    await assertNotLastAdmin(req.companyId, user);
    user.roleId = role._id;
  }
  // The edit form sends the current team back unchanged, which is not a transfer.
  if (body.teamId !== undefined && (body.teamId ?? null) !== before.teamId) {
    await assertCanSetTeam(req);
    if (body.teamId) await resolveTeam(req.companyId, body.teamId);
    user.teamId = body.teamId ?? undefined;
  }
  applyProfile(user, body);
  if (body.available !== undefined) user.assignment.available = body.available;
  if (body.maxOpenLeads !== undefined) user.assignment.maxOpenLeads = body.maxOpenLeads;
  if (body.name !== undefined) user.name = body.name;
  if (body.phone !== undefined) {
    user.phone = body.phone ?? undefined;
    user.phoneNormalized = body.phone ? body.phone.replace(/\D/g, '') : undefined;
  }

  await user.save();
  if (user.teamId && String(user.teamId._id ?? user.teamId) !== before.teamId) {
    await moveOpenWork(req.companyId, [user._id], user.teamId._id ?? user.teamId);
  }
  const saved = await loadUser(req.companyId, id);
  const teamAfter = serializeUser(saved).teamId;
  if (teamAfter !== before.teamId) await auditTeamChange({ req, user, from: before.teamId, to: teamAfter });
  await writeAudit({
    req,
    action: 'user.update',
    entityType: 'User',
    entityId: user._id,
    summary: `Updated user ${user.email}`,
    before,
    after: serializeUser(saved),
  });
  return serializeUser(saved);
}

export async function setUserStatus({ req, id, status, leads = 'keep', reassignToId, followUps = 'keep', followUpAssigneeId }) {
  const user = await loadUser(req.companyId, id);
  assertCanManageTarget(req, user);
  if (user.status === status) return serializeUser(user);
  if (user._id.equals(req.user._id)) {
    throw new AppError('You cannot change your own status', { status: 403, code: 'SELF_ACTION' });
  }
  if (status === 'active' && user.status === 'inactive') await assertUserLimit(req.companyId);
  if (status === 'inactive') await assertNotLastAdmin(req.companyId, user);
  if (status === 'inactive') await resolveReleaseTarget({ req, user, mode: leads, reassignToId });
  const heir = status === 'inactive' && followUps === 'reassign' ? await resolveHandOverTarget({ req, user, assigneeId: followUpAssigneeId }) : null;

  const before = { status: user.status };
  user.status = status;
  await user.save();
  if (status === 'inactive') await revokeAllUserSessions(user._id, 'user_deactivated');
  let released = null;
  if (status === 'inactive' && leads !== 'keep') {
    released = await releaseLeadsOfUser({ req, user, mode: leads, reassignToId });
  }

  const { moved: movedFollowUps, clashes: followUpClashes } = heir ? await handOverFollowUps({ req, user, target: heir }) : { moved: 0, clashes: 0 };

  await writeAudit({
    req,
    action: status === 'active' ? 'user.activate' : 'user.deactivate',
    entityType: 'User',
    entityId: user._id,
    summary: `${status === 'active' ? 'Activated' : 'Deactivated'} user ${user.email}`,
    before,
    after: { status },
    meta: released || heir ? { ...(released ? { leads, ...released } : {}), ...(heir ? { movedFollowUps, followUpClashes, followUpAssigneeId: heir._id.toString() } : {}) } : undefined,
  });
  return { ...serializeUser(user), openLeads: await countOpenLeads(req.companyId, user._id), released, movedFollowUps, followUpClashes };
}

export async function resetUserPassword({ req, id, password }) {
  const user = await User.findOne({ _id: id, companyId: req.companyId }).select('+passwordHash').populate(POPULATE);
  if (!user) throw notFound();
  assertCanManageTarget(req, user);
  user.passwordHash = await bcrypt.hash(password, 12);
  user.passwordChangedAt = new Date();
  user.failedLoginCount = 0;
  user.lockedUntil = undefined;
  await user.save();
  await revokeAllUserSessions(user._id, 'password_reset_by_admin');
  await writeAudit({
    req,
    action: 'user.password_reset',
    entityType: 'User',
    entityId: user._id,
    summary: `Reset password for ${user.email}`,
  });
  return { ok: true };
}

/**
 * Slim list of active users for pickers (lead owner, task assignee, team manager).
 * The Super Admin is never offered: nobody can assign work to them, so they appear in no option list.
 */
export async function listUserOptions({ companyId }) {
  const users = await User.find({ companyId, status: 'active' })
    .select('name teamId roleId')
    .populate({ path: 'roleId', select: 'name key' })
    .sort({ name: 1 })
    .limit(500);
  return users.filter((u) => u.roleId?.key !== SYSTEM_ROLES.SUPER_ADMIN).map((u) => ({
    id: u._id.toString(),
    name: u.name,
    teamId: u.teamId?.toString() ?? null,
    roleName: u.roleId?.name ?? null,
  }));
}

/* ---------------------------------------------------------- sessions & sign-in history (admin) */

/** Active sessions of a user in the caller's company. */
export async function listUserSessions({ req, id }) {
  const user = await loadVisibleUser(req.companyId, id, req.roleKey);
  return sessions.listSessions({ companyId: req.companyId, userId: user._id, currentFamilyId: req.sessionId });
}

/** Signs one device of a user out. */
export async function revokeUserSession({ req, id, sessionId }) {
  const user = await loadUser(req.companyId, id);
  assertCanManageTarget(req, user);
  await sessions.revokeSession({ companyId: req.companyId, userId: user._id, sessionId, reason: 'revoked_by_admin' });
  await writeAudit({ req, action: 'user.session_revoke', entityType: 'User', entityId: user._id, summary: `Signed out a device of ${user.email}` });
  return { ok: true };
}

/** Signs a user out everywhere. */
export async function revokeAllUserSessionsAdmin({ req, id }) {
  const user = await loadUser(req.companyId, id);
  assertCanManageTarget(req, user);
  const ended = await sessions.revokeSessions({ companyId: req.companyId, userId: user._id, reason: 'revoked_by_admin' });
  await writeAudit({ req, action: 'user.session_revoke_all', entityType: 'User', entityId: user._id, summary: `Signed ${user.email} out of ${ended} device(s)` });
  return { ended };
}

/** Sign-in attempts of a user in the caller's company. */
export async function userLoginHistory({ req, id, limit }) {
  const user = await loadVisibleUser(req.companyId, id, req.roleKey);
  return sessions.listLoginHistory({ companyId: req.companyId, userId: user._id, limit });
}

/** Emails a verification link to a user who has not verified yet. */
export async function sendUserVerification({ req, id }) {
  const user = await loadUser(req.companyId, id);
  assertCanManageTarget(req, user);
  const result = await sendVerificationEmail(user);
  await writeAudit({ req, action: 'user.verification_sent', entityType: 'User', entityId: user._id, summary: `Sent a verification email to ${user.email}` });
  return result;
}
