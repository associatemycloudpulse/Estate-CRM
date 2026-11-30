import { AppError } from '../../utils/AppError.js';
import { buildSearchFilter, buildSort, paginate } from '../../utils/pagination.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { FollowUp } from '../follow-ups/follow-up.model.js';
import { Lead } from '../leads/lead.model.js';
import { LeadAssignment } from '../leads/lead-assignment.model.js';
import { agentLoads, availabilityProblem } from '../leads/lead-assignment.service.js';
import { Team } from '../teams/team.model.js';
import { User } from '../users/user.model.js';
import { hiddenFrom, withoutSuperAdmin } from '../users/hidden-users.js';
import { serializeUser } from '../users/users.service.js';

const SORTABLE = ['name', 'email', 'status', 'createdAt', 'lastLoginAt'];
const POPULATE = [
  { path: 'roleId', select: 'name key dataScope' },
  { path: 'teamId', select: 'name' },
];
const DAY = 24 * 60 * 60 * 1000;

const notFound = () => new AppError('Agent not found', { status: 404, code: 'NOT_FOUND' });

/** Which users the caller may see: everyone (company scope), their own team (team / branch scope) or only themselves. */
export function agentScope(req) {
  const base = { companyId: req.companyId };
  if (req.dataScope === 'company') return base;
  if (req.dataScope === 'team' || req.dataScope === 'branch') {
    return req.user.teamId ? { ...base, $or: [{ _id: req.user._id }, { teamId: req.user.teamId }] } : { ...base, _id: req.user._id };
  }
  return { ...base, _id: req.user._id };
}

async function loadAgent(req, id) {
  const user = await User.findOne({ $and: [agentScope(req), { _id: id }, await hiddenFrom(req.companyId, req.roleKey)] }).populate(POPULATE);
  if (!user) throw notFound();
  return user;
}

/** Workload numbers for a set of users: open / hot / total leads and overdue follow-ups. */
export async function workloadFor(companyId, userIds) {
  const [open, totals, overdue] = await Promise.all([
    agentLoads(companyId, userIds),
    Lead.aggregate([
      { $match: { companyId, ownerId: { $in: userIds }, archivedAt: null, mergedAt: null } },
      {
        $group: {
          _id: '$ownerId',
          total: { $sum: 1 },
          hot: { $sum: { $cond: [{ $and: [{ $eq: ['$priority', 'hot'] }, { $eq: ['$stageCategory', 'open'] }] }, 1, 0] } },
        },
      },
    ]),
    FollowUp.aggregate([
      { $match: { companyId, ownerId: { $in: userIds }, status: 'pending', dueAt: { $lt: new Date() } } },
      { $group: { _id: '$ownerId', n: { $sum: 1 } } },
    ]),
  ]);
  const t = new Map(totals.map((r) => [String(r._id), r]));
  const o = new Map(overdue.map((r) => [String(r._id), r.n]));
  return new Map(
    userIds.map((id) => [
      String(id),
      {
        openLeads: open.get(String(id)) ?? 0,
        hotLeads: t.get(String(id))?.hot ?? 0,
        totalLeads: t.get(String(id))?.total ?? 0,
        overdueFollowUps: o.get(String(id)) ?? 0,
      },
    ]),
  );
}

function withWorkload(user, load) {
  const max = user.assignment?.maxOpenLeads ?? null;
  const problem = availabilityProblem(user, load.openLeads);
  return {
    ...serializeUser(user),
    workload: {
      ...load,
      capacity: max,
      utilization: max ? Math.round((load.openLeads / max) * 100) : null,
      canTakeLeads: !problem,
      blockedReason: problem?.code ?? null,
    },
  };
}

export async function listAgents({ req, query }) {
  const filter = { $and: [agentScope(req), buildSearchFilter(query.search, ['name', 'email', 'phone']), await withoutSuperAdmin(req.companyId)] };
  for (const key of ['status', 'teamId', 'roleId']) if (query[key]) filter.$and.push({ [key]: query[key] });
  if (query.available === true) filter.$and.push({ 'assignment.available': { $ne: false } });
  if (query.available === false) filter.$and.push({ 'assignment.available': false });

  const result = await paginate(User, filter, {
    page: query.page,
    limit: query.limit,
    sort: buildSort(query.sort, SORTABLE, { name: 1 }),
    populate: POPULATE,
    lean: false,
  });
  const loads = await workloadFor(req.companyId, result.data.map((u) => u._id));
  return { data: result.data.map((u) => withWorkload(u, loads.get(u._id.toString()))), meta: result.meta };
}

/** Every active agent (no paging) with workload: feeds the workload view and the assignment pickers. */
export async function workloadOverview({ req }) {
  const users = await User.find({ $and: [agentScope(req), { status: 'active' }, await withoutSuperAdmin(req.companyId)] }).populate(POPULATE).sort({ name: 1 }).limit(500);
  const loads = await workloadFor(req.companyId, users.map((u) => u._id));
  const agents = users.map((u) => withWorkload(u, loads.get(u._id.toString())));
  return {
    agents,
    totals: {
      agents: agents.length,
      available: agents.filter((a) => a.workload.canTakeLeads).length,
      openLeads: agents.reduce((sum, a) => sum + a.workload.openLeads, 0),
    },
  };
}

/** Performance of the given users over the last `days` days. Shared by agent profiles and team pages. */
export async function performanceFor(companyId, userIds, days) {
  const since = new Date(Date.now() - days * DAY);
  const [assigned, owned, done] = await Promise.all([
    LeadAssignment.countDocuments({ companyId, toUserId: { $in: userIds }, createdAt: { $gte: since } }),
    Lead.aggregate([
      { $match: { companyId, ownerId: { $in: userIds }, archivedAt: null, mergedAt: null, assignedAt: { $gte: since } } },
      {
        $group: {
          _id: null,
          leads: { $sum: 1 },
          contacted: { $sum: { $cond: [{ $gt: ['$firstContactedAt', null] }, 1, 0] } },
          won: { $sum: { $cond: [{ $eq: ['$stageCategory', 'won'] }, 1, 0] } },
          lost: { $sum: { $cond: [{ $eq: ['$stageCategory', 'lost'] }, 1, 0] } },
          responseMs: {
            $avg: {
              $cond: [
                { $and: [{ $gt: ['$firstContactedAt', null] }, { $gte: ['$firstContactedAt', '$assignedAt'] }] },
                { $subtract: ['$firstContactedAt', '$assignedAt'] },
                null,
              ],
            },
          },
        },
      },
    ]),
    FollowUp.countDocuments({ companyId, ownerId: { $in: userIds }, status: 'completed', completedAt: { $gte: since } }),
  ]);
  const o = owned[0] ?? { leads: 0, contacted: 0, won: 0, lost: 0, responseMs: null };
  return {
    days,
    assigned,
    leads: o.leads,
    contacted: o.contacted,
    won: o.won,
    lost: o.lost,
    conversionRate: o.leads ? Math.round((o.won / o.leads) * 1000) / 10 : 0,
    avgFirstResponseMinutes: o.responseMs != null ? Math.round(o.responseMs / 60000) : null,
    followUpsCompleted: done,
  };
}

export async function getAgentProfile({ req, id, days }) {
  const user = await loadAgent(req, id);
  const loads = await workloadFor(req.companyId, [user._id]);
  const team = user.teamId?._id ? await Team.findById(user.teamId._id).populate({ path: 'managerId', select: 'name' }) : null;
  return {
    ...withWorkload(user, loads.get(user._id.toString())),
    teamLeaderName: team?.managerId?.name ?? null,
    performance: await performanceFor(req.companyId, [user._id], days),
  };
}

export async function agentAssignments({ req, id, query }) {
  const user = await loadAgent(req, id);
  const result = await paginate(
    LeadAssignment,
    { companyId: req.companyId, $or: [{ toUserId: user._id }, { fromUserId: user._id }] },
    {
      page: query.page,
      limit: query.limit,
      sort: { createdAt: -1 },
      populate: [
        { path: 'leadId', select: 'leadCode name' },
        { path: 'fromUserId', select: 'name' },
        { path: 'toUserId', select: 'name' },
        { path: 'assignedById', select: 'name' },
      ],
      lean: false,
    },
  );
  return {
    data: result.data.map((r) => ({
      id: r._id.toString(),
      leadId: (r.leadId?._id ?? r.leadId)?.toString() ?? null,
      leadCode: r.leadId?.leadCode ?? null,
      leadName: r.leadId?.name ?? null,
      direction: r.toUserId?._id?.equals?.(user._id) ? 'received' : 'released',
      kind: r.kind,
      reason: r.reason ?? null,
      from: r.fromUserId?.name ?? null,
      to: r.toUserId?.name ?? null,
      by: r.assignedById?.name ?? null,
      createdAt: r.createdAt,
    })),
    meta: result.meta,
  };
}

export async function setAvailability({ req, id, body }) {
  const user = await loadAgent(req, id);
  const snapshot = () => ({ available: user.assignment?.available !== false, maxOpenLeads: user.assignment?.maxOpenLeads ?? null });
  const before = snapshot();
  if (body.available !== undefined) user.set('assignment.available', body.available);
  if (body.maxOpenLeads !== undefined) user.set('assignment.maxOpenLeads', body.maxOpenLeads);
  await user.save();
  await writeAudit({
    req,
    action: 'agent.availability',
    entityType: 'User',
    entityId: user._id,
    summary: `Changed availability of ${user.email}`,
    before,
    after: snapshot(),
  });
  const loads = await workloadFor(req.companyId, [user._id]);
  return withWorkload(user, loads.get(user._id.toString()));
}

/** Team page numbers: members with workload plus the team's combined workload and performance. */
export async function teamInsights({ req, id, days }) {
  const team = await Team.findOne({ _id: id, companyId: req.companyId }).populate({ path: 'managerId', select: 'name' });
  const mine = String(req.user.teamId ?? '');
  // Team and own scope users may open only their own team; company scope may open any.
  if (!team || (req.dataScope !== 'company' && mine !== team._id.toString())) {
    throw new AppError('Team not found', { status: 404, code: 'NOT_FOUND' });
  }
  const users = await User.find({ companyId: req.companyId, teamId: team._id, ...(await withoutSuperAdmin(req.companyId)) }).populate(POPULATE).sort({ name: 1 });
  const ids = users.map((u) => u._id);
  const loads = await workloadFor(req.companyId, ids);
  const members = users.map((u) => withWorkload(u, loads.get(u._id.toString())));
  const active = members.filter((m) => m.status === 'active');
  const sum = (key) => members.reduce((n, m) => n + m.workload[key], 0);
  const capacity = active.length && active.every((m) => m.workload.capacity != null) ? active.reduce((n, m) => n + m.workload.capacity, 0) : null;
  return {
    team: {
      id: team._id.toString(),
      name: team.name,
      description: team.description ?? null,
      status: team.status,
      managerId: (team.managerId?._id ?? team.managerId)?.toString() ?? null,
      managerName: team.managerId?.name ?? null,
      branchId: team.branchId?.toString() ?? null,
      territories: team.territories ?? [],
      projectIds: (team.projectIds ?? []).map(String),
    },
    workload: {
      members: members.length,
      activeMembers: active.length,
      availableMembers: members.filter((m) => m.workload.canTakeLeads).length,
      openLeads: sum('openLeads'),
      hotLeads: sum('hotLeads'),
      totalLeads: sum('totalLeads'),
      overdueFollowUps: sum('overdueFollowUps'),
      capacity,
    },
    performance: await performanceFor(req.companyId, ids, days),
    members,
  };
}
