import { Team } from './team.model.js';
import { hasTeamAdminRights, isTeamAdmin } from './team-access.js';
import { eligibleAgentFilter } from './team-eligibility.js';
import { moveOpenWork } from './team-workload.js';
import { notifyLeaderChange } from './team-leader-notice.js';
import { auditTeamChange } from './team-audit.js';
import { Branch } from '../settings/branch.model.js';
import { Project } from '../projects/project.model.js';
import { User } from '../users/user.model.js';
import { hiddenFrom } from '../users/hidden-users.js';
import { AppError } from '../../utils/AppError.js';
import { buildSearchFilter, buildSort, paginate } from '../../utils/pagination.js';
import { writeAudit } from '../audit-logs/audit.service.js';

const SORTABLE = ['name', 'status', 'createdAt'];

const notFound = () => new AppError('Team not found', { status: 404, code: 'NOT_FOUND' });

function serializeTeam(team, extra = {}) {
  const manager = team.managerId && typeof team.managerId === 'object' && team.managerId.name ? team.managerId : null;
  return {
    id: team._id.toString(),
    name: team.name,
    description: team.description ?? null,
    status: team.status,
    managerId: (manager?._id ?? team.managerId)?.toString() ?? null,
    managerName: manager?.name ?? null,
    branchId: team.branchId?.toString() ?? null,
    territories: team.territories ?? [],
    projectIds: (team.projectIds ?? []).map(String),
    createdAt: team.createdAt,
    updatedAt: team.updatedAt,
    ...extra,
  };
}

function duplicateOr(error) {
  if (error.code === 11000) {
    return new AppError('A team with this name already exists', { status: 409, code: 'DUPLICATE' });
  }
  return error;
}

async function assertManager(companyId, managerId, viewerRoleKey) {
  const hidden = await hiddenFrom(companyId, viewerRoleKey); // only a Super Admin can make a Super Admin the leader
  const manager = await User.findOne({ $and: [{ _id: managerId, companyId, status: 'active' }, hidden] });
  if (!manager) {
    throw new AppError('Manager must be an active user in your company', {
      status: 422,
      code: 'VALIDATION_ERROR',
      details: [{ in: 'body', path: 'managerId', message: 'Unknown or inactive user' }],
    });
  }
}

async function memberCounts(companyId, teamIds, viewerRoleKey) {
  const hidden = await hiddenFrom(companyId, viewerRoleKey);
  const rows = await User.aggregate([
    { $match: { companyId, teamId: { $in: teamIds }, ...hidden } },
    { $group: { _id: '$teamId', n: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.n]));
}

async function loadTeam(companyId, id) {
  const team = await Team.findOne({ _id: id, companyId }).populate({ path: 'managerId', select: 'name' });
  if (!team) throw notFound();
  return team;
}

/** `onlyIds` limits the list to those teams (`null`: every team of the company). */
export async function listTeams({ companyId, query, viewerRoleKey, onlyIds = null }) {
  const filter = { companyId, ...buildSearchFilter(query.search, ['name', 'description']) };
  if (onlyIds) filter._id = { $in: onlyIds };
  if (query.status) filter.status = query.status;

  const result = await paginate(Team, filter, {
    page: query.page,
    limit: query.limit,
    sort: buildSort(query.sort, SORTABLE, { name: 1 }),
    populate: { path: 'managerId', select: 'name' },
    lean: false,
  });
  const counts = await memberCounts(companyId, result.data.map((t) => t._id), viewerRoleKey);
  return {
    data: result.data.map((t) => serializeTeam(t, { memberCount: counts.get(t._id.toString()) ?? 0 })),
    meta: result.meta,
  };
}

export async function getTeam({ companyId, id, viewerRoleKey }) {
  const team = await loadTeam(companyId, id);
  const members = await User.find({ companyId, teamId: team._id, ...(await hiddenFrom(companyId, viewerRoleKey)) })
    .select('name email status roleId')
    .populate({ path: 'roleId', select: 'name' })
    .sort({ name: 1 });
  return serializeTeam(team, {
    memberCount: members.length,
    members: members.map((m) => ({
      id: m._id.toString(),
      name: m.name,
      email: m.email,
      status: m.status,
      roleName: m.roleId?.name ?? null,
    })),
  });
}

/** A team's branch and projects must belong to the same company (never taken on trust from the request). */
async function assertCoverage(companyId, body) {
  const invalid = (path, message) => new AppError('Validation failed', { status: 422, code: 'VALIDATION_ERROR', details: [{ in: 'body', path, message }] });
  if (body.branchId && !(await Branch.exists({ _id: body.branchId, companyId, status: 'active' }))) throw invalid('branchId', 'Choose an active branch of your company');
  if (body.projectIds?.length && (await Project.countDocuments({ _id: { $in: body.projectIds }, companyId })) !== new Set(body.projectIds).size) throw invalid('projectIds', 'One of the projects does not belong to your company');
}

export async function createTeam({ req, body }) {
  if (body.managerId) await assertManager(req.companyId, body.managerId, req.roleKey);
  await assertCoverage(req.companyId, body);
  let team;
  try {
    team = await Team.create({ ...body, companyId: req.companyId });
  } catch (error) {
    throw duplicateOr(error);
  }
  await writeAudit({
    req,
    action: 'team.create',
    entityType: 'Team',
    entityId: team._id,
    summary: `Created team ${team.name}`,
    after: serializeTeam(team),
  });
  await notifyLeaderChange({ companyId: req.companyId, teamName: team.name, next: team.managerId, actorId: req.user._id });
  return getTeam({ companyId: req.companyId, viewerRoleKey: req.roleKey, id: team._id });
}

export async function updateTeam({ req, id, body }) {
  const team = await loadTeam(req.companyId, id);
  const before = serializeTeam(team);

  // Saving a team without changing its leader must keep working even when the Admin cannot see that account.
  if (body.managerId && body.managerId !== before.managerId) await assertManager(req.companyId, body.managerId, req.roleKey);
  await assertCoverage(req.companyId, body);
  if (body.branchId !== undefined) team.branchId = body.branchId ?? undefined;
  if (body.territories !== undefined) team.territories = body.territories;
  if (body.projectIds !== undefined) team.projectIds = body.projectIds;
  if (body.name !== undefined) team.name = body.name;
  if (body.description !== undefined) team.description = body.description ?? undefined;
  if (body.managerId !== undefined) team.managerId = body.managerId ?? undefined;
  if (body.status !== undefined) team.status = body.status;

  try {
    await team.save();
  } catch (error) {
    throw duplicateOr(error);
  }
  await writeAudit({
    req,
    action: 'team.update',
    entityType: 'Team',
    entityId: team._id,
    summary: `Updated team ${team.name}`,
    before,
    after: serializeTeam(team),
  });
  const managerAfter = (team.managerId?._id ?? team.managerId)?.toString() ?? null;
  if (managerAfter !== before.managerId) {
    await writeAudit({
      req,
      action: 'team.manager_changed',
      entityType: 'Team',
      entityId: team._id,
      summary: `Changed the manager of ${team.name}`,
      before: { managerId: before.managerId },
      after: { managerId: managerAfter },
      meta: { teamId: team._id.toString() },
    });
  }
  await notifyLeaderChange({
    companyId: req.companyId,
    teamName: team.name,
    previous: before.managerId,
    next: team.managerId?._id ?? team.managerId,
    actorId: req.user._id,
  });
  return getTeam({ companyId: req.companyId, viewerRoleKey: req.roleKey, id });
}

/** Free agents a team can take on, searched and paged in the database. */
export async function listCandidates({ req, id, query }) {
  await loadTeam(req.companyId, id);
  const filter = {
    $and: [await eligibleAgentFilter(req.companyId), { teamId: null }, buildSearchFilter(query.search, ['name', 'email'])],
  };
  const result = await paginate(User, filter, {
    page: query.page,
    limit: query.limit,
    sort: buildSort(query.sort, ['name', 'email'], { name: 1 }),
    select: 'name email roleId',
    populate: { path: 'roleId', select: 'name' },
  });
  return {
    data: result.data.map((u) => ({ id: u._id.toString(), name: u.name, email: u.email, roleName: u.roleId?.name ?? null })),
    meta: result.meta,
  };
}

const refuse = (message, code = 'FORBIDDEN') => new AppError(message, { status: 403, code });

/**
 * A team leader may only take on free, eligible agents. Each one is claimed with "still in no team" in the write itself,
 * so two leaders adding the same person at once cannot both succeed; if any claim is lost, none of them stays.
 */
async function claimFreeAgents(req, team, users) {
  const joining = users.filter((u) => String(u.teamId ?? '') !== String(team._id));
  if (!joining.length) return;
  if (joining.some((u) => u.teamId)) {
    throw refuse('This agent is already in another team. Only an Admin can transfer them.', 'TRANSFER_FORBIDDEN');
  }
  const ids = joining.map((u) => u._id);
  const eligible = await User.countDocuments({ $and: [await eligibleAgentFilter(req.companyId), { _id: { $in: ids } }] });
  if (eligible !== ids.length) {
    throw refuse('You can only add active agents who work on leads and do not lead a team or administer the company.', 'NOT_ELIGIBLE');
  }
  const claims = await Promise.all(
    ids.map((_id) => User.updateOne({ _id, companyId: req.companyId, status: 'active', teamId: null }, { $set: { teamId: team._id } })),
  );
  const claimed = ids.filter((_, i) => claims[i].modifiedCount);
  if (claimed.length !== ids.length) {
    await User.updateMany({ _id: { $in: claimed }, companyId: req.companyId, teamId: team._id }, { $unset: { teamId: 1 } });
    throw new AppError('Someone else changed these agents. Refresh and try again.', { status: 409, code: 'CONFLICT' });
  }
}

/** Adds users to a team. A user belongs to one team: an Admin moves them from any previous team, a leader cannot. */
export async function addMembers({ req, id, userIds }) {
  const team = await loadTeam(req.companyId, id);
  const hidden = await hiddenFrom(req.companyId, req.roleKey);
  const users = await User.find({ $and: [{ _id: { $in: userIds }, companyId: req.companyId }, hidden] }).select('name teamId');
  if (users.length !== new Set(userIds).size) {
    throw new AppError('One or more users were not found in your company', { status: 422, code: 'VALIDATION_ERROR' });
  }
  if (hasTeamAdminRights(req, 'transferMember')) {
    await User.updateMany({ _id: { $in: users.map((u) => u._id) }, companyId: req.companyId }, { $set: { teamId: team._id } });
  } else {
    await claimFreeAgents(req, team, users);
  }
  const moved = await moveOpenWork(req.companyId, users.map((u) => u._id), team._id);
  await writeAudit({
    req,
    action: 'team.members_added',
    entityType: 'Team',
    entityId: team._id,
    summary: `Added ${users.length} member(s) to ${team.name}`,
    meta: { teamId: team._id.toString(), userIds, ...moved },
  });
  // `users` still holds the team each person had before this call.
  for (const user of users) await auditTeamChange({ req, user, from: user.teamId, to: team._id });
  return getTeam({ companyId: req.companyId, viewerRoleKey: req.roleKey, id });
}

export async function removeMember({ req, id, userId }) {
  const team = await loadTeam(req.companyId, id);
  const membership = { _id: userId, companyId: req.companyId, teamId: team._id };
  const notMember = () => new AppError('User is not a member of this team', { status: 404, code: 'NOT_FOUND' });
  const hidden = await hiddenFrom(req.companyId, req.roleKey);
  const member = await User.findOne({ $and: [membership, hidden] }).select('roleId').populate({ path: 'roleId', select: 'key' });
  if (!member) throw notMember();
  if (!hasTeamAdminRights(req, 'transferMember')) {
    if (String(team.managerId?._id ?? team.managerId) === String(member._id)) throw refuse('Only an Admin can remove or replace the team leader.');
    if (isTeamAdmin(member.roleId?.key)) throw refuse('Only an Admin can remove an administrator from a team.');
  }
  const result = await User.updateOne(membership, { $unset: { teamId: 1 } });
  if (!result.matchedCount) throw notMember();
  await writeAudit({
    req,
    action: 'team.member_removed',
    entityType: 'Team',
    entityId: team._id,
    summary: `Removed a member from ${team.name}`,
    meta: { teamId: team._id.toString(), userId },
  });
  return getTeam({ companyId: req.companyId, viewerRoleKey: req.roleKey, id });
}

export async function deleteTeam({ req, id }) {
  const team = await loadTeam(req.companyId, id);
  const members = await User.countDocuments({ companyId: req.companyId, teamId: team._id });
  if (members) {
    throw new AppError(`Team has ${members} member(s). Move or remove them first, or mark the team inactive.`, {
      status: 409,
      code: 'TEAM_NOT_EMPTY',
    });
  }
  await team.deleteOne();
  await writeAudit({
    req,
    action: 'team.delete',
    entityType: 'Team',
    entityId: team._id,
    summary: `Deleted team ${team.name}`,
    before: serializeTeam(team),
  });
  return { ok: true };
}
