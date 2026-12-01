import { assertCan, hasPermission } from '../../helpers/permissions.helper.js';
import { Lead } from './lead.model.js';
import { LeadAssignment } from './lead-assignment.model.js';
import { User } from '../users/user.model.js';
import { Team } from '../teams/team.model.js';
import { AppError } from '../../utils/AppError.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { emitAutomationEvent } from '../automation/automation.events.js';
import { notify } from '../notifications/notifications.service.js';
import { ctxOf, invalid, leadScopeFilter, loadLead, logActivity, serializeLead } from './lead.shared.js';
import { canHandleLeads } from './lead-assignees.service.js';
import { Company } from '../companies/company.model.js';
import { Role } from '../roles/role.model.js';
import { assignmentLimit, canMoveLead, canReceive, mayReassign } from '../teams/team-access.js';

const MAX_BULK = 100;
const MAX_RELEASE = 1000;
const OPEN = { stageCategory: 'open', archivedAt: null, mergedAt: null };

async function activeUser(companyId, userId, path = 'ownerId') {
  const user = await User.findOne({ _id: userId, companyId, status: 'active' });
  if (!user) throw invalid(path, 'Choose an active user from your company');
  return user;
}

/* ------------------------------------------------------------- team limits */

const outsideTeam = (message) => new AppError(message, { status: 403, code: 'OUTSIDE_TEAM' });

/** Someone limited to a team may only give work to a member of it who works on leads. */
async function assertMayReceive(req, toUser) {
  const limit = assignmentLimit(req);
  if (!limit) return;
  if (!canReceive(req, limit, toUser)) throw outsideTeam('You can only assign leads to agents in your team');
  if (toUser._id.equals(req.user._id)) return;
  const [role, company] = await Promise.all([
    Role.findById(toUser.roleId).select('name key permissions').lean(),
    Company.findById(req.companyId).select('controls').lean(),
  ]);
  const candidate = { roleId: role, restrictions: toUser.restrictions };
  if (!canHandleLeads(candidate, company?.controls?.disabledModules)) {
    throw new AppError(`${toUser.name} does not have permission to handle leads`, { status: 403, code: 'NOT_ELIGIBLE' });
  }
}

/** The owner and team chosen for a new lead. Naming yourself on a lead you create is always allowed. */
export function assertMayPlaceNewLead(req, { owner, team }) {
  const limit = assignmentLimit(req);
  if (!limit) return;
  if (owner && !owner._id.equals(req.user._id) && !canReceive(req, limit, owner)) {
    throw outsideTeam('You can only assign leads to agents in your team');
  }
  if (team && !limit.teams.has(String(team._id))) throw outsideTeam('You can only add leads to your own team');
}

/* ---------------------------------------------------------------- workload */

/** Open (not won / lost / archived / merged) leads per user: the number capacity is measured against. */
export async function agentLoads(companyId, userIds) {
  const rows = await Lead.aggregate([
    { $match: { companyId, ownerId: { $in: userIds }, ...OPEN } },
    { $group: { _id: '$ownerId', n: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.n]));
}

export async function countOpenLeads(companyId, userId) {
  return Lead.countDocuments({ companyId, ownerId: userId, ...OPEN });
}

/**
 * Why this person should not get another lead right now, or null. Manual assignment turns a problem into a
 * confirmation step, automatic assignment skips the person: nobody is given leads silently while unavailable.
 */
export function availabilityProblem(user, openLeads) {
  if (user.status !== 'active') return { code: 'inactive', message: `${user.name} is not active` };
  if (user.assignment?.available === false) return { code: 'unavailable', message: `${user.name} is marked unavailable` };
  const max = user.assignment?.maxOpenLeads;
  if (max != null && openLeads >= max) {
    return { code: 'at_capacity', message: `${user.name} already has ${openLeads} open leads (limit ${max})` };
  }
  return null;
}

function unavailable(problem) {
  return new AppError(`${problem.message}. Confirm to assign anyway.`, {
    status: 409,
    code: 'AGENT_UNAVAILABLE',
    details: { reason: problem.code },
  });
}

/* -------------------------------------------------------------- assignment */

const conflict = () =>
  new AppError('This lead was just assigned by someone else. Refresh and try again.', { status: 409, code: 'ASSIGNMENT_CONFLICT' });

/**
 * Atomically moves the lead from its current owner to `toUser`. The update only matches while the owner is still the one
 * we read, so two people assigning the same lead at once cannot both win: the loser gets ASSIGNMENT_CONFLICT.
 */
async function moveLead({ req, lead, toUser }) {
  const fromUserId = lead.ownerId?._id ?? lead.ownerId ?? null;
  const now = new Date();
  const set = { ownerId: toUser._id, assignedAt: now };
  const update = toUser.teamId ? { $set: { ...set, teamId: toUser.teamId } } : { $set: set, $unset: { teamId: 1 } };
  const result = await Lead.updateOne({ _id: lead._id, companyId: req.companyId, ownerId: fromUserId }, update);
  if (!result.matchedCount) throw conflict();
  lead.ownerId = toUser._id;
  lead.teamId = toUser.teamId ?? undefined;
  lead.assignedAt = now;
  return fromUserId ?? undefined;
}

/**
 * Tells the team's current leader that a lead has arrived in their team, so they can hand it to one of their agents.
 * Nobody is told about their own action, and a leader who owns the lead already has the "assigned to you" notice.
 * Never throws: a notice must not undo the assignment.
 */
export async function notifyTeamLeader({ companyId, lead, teamId, ownerId, ownerName, actorId, count = 1 }) {
  if (!teamId) return;
  try {
    const team = await Team.findOne({ _id: teamId, companyId, status: 'active' }).select('name managerId').lean();
    const leaderId = team?.managerId;
    if (!leaderId || String(leaderId) === String(actorId) || String(leaderId) === String(ownerId)) return;
    if (!(await User.exists({ _id: leaderId, companyId, status: 'active' }))) return;
    const single = {
      title: clipTitle(ownerId ? `New lead in ${team.name}: ${lead.name}` : `Lead waiting for an agent: ${lead.name}`),
      body: ownerId ? `${lead.leadCode} · with ${ownerName}` : `${lead.leadCode} · assign it to an agent in ${team.name}`,
      link: { kind: 'lead', id: lead._id.toString() },
    };
    // Many leads at once send one summary, so a bulk assignment cannot flood the leader.
    const summary = { title: clipTitle(`${count} new leads in ${team.name}`), body: `With ${ownerName}` };
    await notify({ companyId, userId: leaderId, type: 'lead_assigned', ...(count > 1 ? summary : single) });
  } catch (error) {
    console.error('[notify] team leader notice failed', error.message);
  }
}

const clipTitle = (title) => (title.length > 160 ? `${title.slice(0, 157)}...` : title);

/** Records one (re)assignment: owner/team on the lead, history row, timeline entry and audit entry. */
async function applyAssignment({ req, lead, toUser, kind, reason, tellLeader = true }) {
  const previousTeamId = lead.teamId?._id ?? lead.teamId;
  const fromUserId = await moveLead({ req, lead, toUser });
  const enteredTeam = String(toUser.teamId ?? '') !== String(previousTeamId ?? '');
  if (enteredTeam && tellLeader) await notifyTeamLeader(leaderNotice(req, lead, toUser));
  const teams = { teamId: toUser.teamId?.toString() ?? null, previousTeamId: previousTeamId?.toString() ?? null };

  await LeadAssignment.create({
    companyId: req.companyId,
    leadId: lead._id,
    fromUserId,
    toUserId: toUser._id,
    assignedById: req.user._id,
    kind,
    reason,
  });
  const verb = fromUserId ? 'Reassigned' : 'Assigned';
  await logActivity(req, lead._id, 'assigned', `${verb} to ${toUser.name}${kind === 'auto' ? ' (automatic)' : ''}`, {
    from: fromUserId?.toString() ?? null,
    to: toUser._id.toString(),
    kind,
    reason,
  });
  if (!toUser._id.equals(req.user._id)) {
    await notify({
      companyId: req.companyId,
      userId: toUser._id,
      type: 'lead_assigned',
      title: `New lead assigned: ${lead.name}`,
      body: `${lead.leadCode}${kind === 'auto' ? ' (automatic assignment)' : ''}`,
      link: { kind: 'lead', id: lead._id.toString() },
    });
  }
  await writeAudit({
    req,
    action: fromUserId ? 'lead.reassign' : 'lead.assign',
    entityType: 'Lead',
    entityId: lead._id,
    summary: `${verb} ${lead.leadCode} to ${toUser.name}`,
    before: { ownerId: fromUserId?.toString() ?? null },
    after: { ownerId: toUser._id.toString() },
    meta: { kind, reason, ...teams },
  });
  emitAutomationEvent({
    companyId: req.companyId,
    event: 'lead.assigned',
    leadId: lead._id,
    source: { kind: 'lead', id: lead._id.toString() },
    occurrence: String(lead.assignedAt?.getTime?.() ?? Date.now()),
    data: { ownerId: toUser._id.toString() },
  });
  return { enteredTeam };
}

const leaderNotice = (req, lead, toUser) => ({
  companyId: req.companyId,
  lead,
  teamId: toUser.teamId,
  ownerId: toUser._id,
  ownerName: toUser.name,
  actorId: req.user._id,
});

export async function assignLead({ req, id, body }) {
  const lead = await loadLead(req, id, { populate: false });
  if (lead.archivedAt) throw new AppError('Archived leads are read-only. Restore the lead first.', { status: 409, code: 'ARCHIVED' });
  if (!canMoveLead(req, assignmentLimit(req), lead)) throw outsideTeam('This lead is not in your team');
  const toUser = await activeUser(req.companyId, body.ownerId);
  await assertMayReceive(req, toUser);
  if (lead.ownerId?.toString() === toUser._id.toString()) {
    return serializeLead(await loadLead(req, id), ctxOf(req));
  }
  // Taking a lead from its current owner is a separate permission, which a leader has inside their own team.
  if (lead.ownerId && !mayReassign(req, lead)) assertCan(req, 'lead:reassign');
  if (!body.allowUnavailable) {
    const problem = availabilityProblem(toUser, await countOpenLeads(req.companyId, toUser._id));
    if (problem) throw unavailable(problem);
  }
  await applyAssignment({ req, lead, toUser, kind: 'manual', reason: body.reason });
  return serializeLead(await loadLead(req, id), ctxOf(req));
}

/** Assigns many leads to one user. Leads that cannot be assigned are reported, not failed. */
export async function bulkAssign({ req, body }) {
  const toUser = await activeUser(req.companyId, body.ownerId);
  await assertMayReceive(req, toUser);
  const limit = assignmentLimit(req);
  const ids = [...new Set(body.leadIds)].slice(0, MAX_BULK);
  const leads = await Lead.find({ $and: [leadScopeFilter(req), { _id: { $in: ids } }] });
  const found = new Map(leads.map((l) => [l._id.toString(), l]));

  // Availability and capacity are checked once, then capacity is counted down as leads are given out.
  let room = Infinity;
  if (!body.allowUnavailable) {
    const open = await countOpenLeads(req.companyId, toUser._id);
    const problem = availabilityProblem(toUser, open);
    if (problem && problem.code !== 'at_capacity') throw unavailable(problem);
    const max = toUser.assignment?.maxOpenLeads;
    if (max != null) room = Math.max(0, max - open);
  }

  const skipped = [];
  const entered = []; // leads that moved into the target's team: their leader gets one notice for all of them
  let assigned = 0;
  for (const id of ids) {
    const lead = found.get(id);
    if (!lead) skipped.push({ id, reason: 'not_found' });
    else if (lead.archivedAt) skipped.push({ id, reason: 'archived' });
    else if (!canMoveLead(req, limit, lead)) skipped.push({ id, reason: 'outside_team' });
    else if (lead.ownerId?.toString() === toUser._id.toString()) skipped.push({ id, reason: 'already_assigned' });
    else if (lead.ownerId && !mayReassign(req, lead)) skipped.push({ id, reason: 'reassign_forbidden' });
    else if (room <= 0) skipped.push({ id, reason: 'at_capacity' });
    else {
      try {
        const { enteredTeam } = await applyAssignment({ req, lead, toUser, kind: 'bulk', reason: body.reason, tellLeader: false });
        if (enteredTeam) entered.push(lead);
        assigned += 1;
        room -= 1;
      } catch (error) {
        if (error.code !== 'ASSIGNMENT_CONFLICT') throw error;
        skipped.push({ id, reason: 'conflict' });
      }
    }
  }
  if (entered.length) await notifyTeamLeader({ ...leaderNotice(req, entered[0], toUser), count: entered.length });
  return { assigned, skipped };
}

export async function listAssignments({ req, id }) {
  await loadLead(req, id, { populate: false });
  const rows = await LeadAssignment.find({ companyId: req.companyId, leadId: id })
    .sort({ createdAt: -1 })
    .limit(100)
    .populate([
      { path: 'fromUserId', select: 'name' },
      { path: 'toUserId', select: 'name' },
      { path: 'assignedById', select: 'name' },
    ]);
  return rows.map((r) => ({
    id: r._id.toString(),
    kind: r.kind,
    reason: r.reason ?? null,
    from: r.fromUserId?.name ?? null,
    to: r.toUserId?.name ?? null,
    by: r.assignedById?.name ?? null,
    createdAt: r.createdAt,
  }));
}

/** Checks who will take over a deactivated agent's leads. Runs before the agent is deactivated, so a bad choice changes nothing. */
export async function resolveReleaseTarget({ req, user, mode, reassignToId }) {
  if (mode !== 'reassign') return null;
  const target = await activeUser(req.companyId, reassignToId, 'reassignToId');
  if (target._id.equals(user._id)) throw invalid('reassignToId', 'Choose someone else');
  await assertMayReceive(req, target);
  return target;
}

/**
 * Called when an agent is deactivated: their open leads are either returned to the unassigned queue or moved to another
 * user. Every lead gets a history row (previous owner, new owner or none), a timeline entry and, for a transfer, a notification.
 */
export async function releaseLeadsOfUser({ req, user, mode, reassignToId }) {
  const leads = await Lead.find({ companyId: req.companyId, ownerId: user._id, ...OPEN }).limit(MAX_RELEASE);
  const target = await resolveReleaseTarget({ req, user, mode, reassignToId });

  let moved = 0;
  let failed = 0;
  for (const lead of leads) {
    try {
      if (target) {
        await applyAssignment({ req, lead, toUser: target, kind: 'transfer', reason: `${user.name} was deactivated` });
      } else {
        const result = await Lead.updateOne(
          { _id: lead._id, companyId: req.companyId, ownerId: user._id },
          { $unset: { ownerId: 1, teamId: 1, assignedAt: 1 } },
        );
        if (!result.matchedCount) throw conflict();
        await LeadAssignment.create({
          companyId: req.companyId,
          leadId: lead._id,
          fromUserId: user._id,
          assignedById: req.user._id,
          kind: 'release',
          reason: `${user.name} was deactivated`,
        });
        await logActivity(req, lead._id, 'assigned', `Returned to the unassigned queue (${user.name} was deactivated)`, {
          from: user._id.toString(),
          to: null,
          kind: 'release',
        });
      }
      moved += 1;
    } catch (error) {
      if (error.code !== 'ASSIGNMENT_CONFLICT') throw error;
      failed += 1; // someone else moved it in the meantime: it is no longer this agent's lead anyway
    }
  }
  return { moved, failed, remaining: await countOpenLeads(req.companyId, user._id) };
}

/* ----------------------------------------------------------- automatic mode */

const norm = (v) => String(v ?? '').trim().toLowerCase();
const overlaps = (a, b) => a.some((x) => b.includes(x));

/** Places a lead is about: its city, locality and preferred locations, lower-cased. */
/** An agent's own list wins; with none of their own they work inside their team's (the team's list is written once, on the team). */
function coverageOf(user, key) {
  const own = user.profile?.[key] ?? [];
  return own.length ? own : (user.teamCoverage?.[key] ?? []);
}

function leadPlaces(lead) {
  return [lead.location?.city, lead.location?.locality, ...(lead.location?.preferredLocations ?? [])].map(norm).filter(Boolean);
}

/**
 * Narrows eligible agents by the company's assignment rules. A rule never excludes an agent who has no restriction
 * set (no territories / no projects), and a rule that would leave nobody is applied only to the extent it can be.
 */
export function applyRules(candidates, lead, rules = {}) {
  let pool = candidates;
  if (rules.matchTeam && lead.teamId) {
    pool = pool.filter((u) => u.teamId && u.teamId.toString() === lead.teamId.toString());
  }
  if (rules.matchTerritory) {
    const places = leadPlaces(lead);
    if (places.length) {
      pool = pool.filter((u) => {
        const territories = coverageOf(u, 'territories').map(norm);
        return !territories.length || overlaps(territories, places);
      });
    }
  }
  if (rules.matchProject && lead.interestedProjectIds?.length) {
    const wanted = lead.interestedProjectIds.map(String);
    const specialists = pool.filter((u) => overlaps(coverageOf(u, 'projectIds').map(String), wanted));
    pool = specialists.length ? specialists : pool.filter((u) => !coverageOf(u, 'projectIds').length);
  }
  return pool;
}

/**
 * Picks the next agent for automatic assignment: active, available, holding lead permissions
 * (admins with `*` are never auto-assigned), under their open-lead capacity, inside the company's
 * team / territory / project rules, and least-recently assigned first (fair round-robin).
 */
async function claimNextAgent(companyId, lead, rules) {
  const users = await User.find({ companyId, status: 'active', 'assignment.available': { $ne: false } }).populate({
    path: 'roleId',
    select: 'permissions',
  });
  const eligible = users.filter((u) => {
    const perms = u.roleId?.permissions ?? [];
    return !perms.includes('*') && hasPermission(perms, 'lead:view') && hasPermission(perms, 'lead:update');
  });
  if (!eligible.length) return null;
  const teams = new Map((await Team.find({ companyId, _id: { $in: [...new Set(eligible.map((u) => u.teamId).filter(Boolean).map(String))] } }).select('territories projectIds').lean()).map((t) => [String(t._id), t]));
  for (const u of eligible) u.teamCoverage = teams.get(String(u.teamId));

  const open = await agentLoads(companyId, eligible.map((u) => u._id));
  const withRoom = eligible.filter((u) => u.assignment?.maxOpenLeads == null || (open.get(u._id.toString()) ?? 0) < u.assignment.maxOpenLeads);
  const candidates = applyRules(withRoom, lead, rules).sort(
    (a, b) => (a.assignment?.lastAssignedAt?.getTime() ?? 0) - (b.assignment?.lastAssignedAt?.getTime() ?? 0),
  );

  // Compare-and-set on lastAssignedAt so two simultaneous leads never pick the same agent.
  for (const user of candidates.slice(0, 5)) {
    const previous = user.assignment?.lastAssignedAt ?? null;
    const claimed = await User.findOneAndUpdate(
      { _id: user._id, 'assignment.lastAssignedAt': previous },
      { $set: { 'assignment.lastAssignedAt': new Date() } },
      { new: true },
    );
    if (claimed) return claimed;
  }
  return null;
}

/**
 * Runs when a lead is created without an owner and the company is in automatic mode.
 * Falls back to the configured fallback user, otherwise leaves the lead in the unassigned queue.
 */
export async function autoAssignNewLead({ req, lead, settings }) {
  if (settings.assignment.mode !== 'automatic') return null;
  return assignToEligibleAgent({ req, lead, settings });
}

/**
 * Picks an eligible agent with the company's assignment rules and assigns the lead (also used by automation rules, which
 * choose WHEN to assign but never WHO: eligibility, capacity and availability stay with this one function).
 */
export async function assignToEligibleAgent({ req, lead, settings }) {
  let toUser = await claimNextAgent(req.companyId, lead, settings.assignment.rules);
  let kind = 'auto';
  if (!toUser && settings.assignment.fallbackUserId) {
    toUser = await User.findOne({ _id: settings.assignment.fallbackUserId, companyId: req.companyId, status: 'active' });
    kind = 'fallback';
  }
  if (!toUser) return null;
  await applyAssignment({ req, lead, toUser, kind, reason: kind === 'fallback' ? 'No eligible agent available' : undefined });
  return toUser;
}
