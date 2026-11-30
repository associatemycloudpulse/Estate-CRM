import { FollowUp } from '../follow-ups/follow-up.model.js';
import { Lead } from '../leads/lead.model.js';
import { LeadSource } from '../settings/lead-source.model.js';
import { User } from '../users/user.model.js';
import { withoutSuperAdmin } from '../users/hidden-users.js';
import { toCsv } from '../../utils/csv.js';
import { DEFAULT_ROLES } from '../../constants/roles.js';
import { getSettingsDocument } from '../settings/company-settings.service.js';
import { dailyCreated, groupCount, lastDayKeys } from '../dashboard/dashboard.service.js';
import { followUpScopeFilter } from '../follow-ups/follow-ups.service.js';
import { leadScopeFilter } from '../leads/lead.shared.js';

const DAY = 24 * 60 * 60 * 1000;

/** Default range: the last 30 days. `to` is exclusive; a bare end date is made inclusive by the caller. */
export function resolveRange({ from, to }, now = new Date()) {
  const end = to ?? new Date(now.getTime() + 1);
  const start = from ?? new Date(end.getTime() - 30 * DAY);
  return { from: start, to: end };
}

export async function getSummary({ req, query }) {
  const settings = await getSettingsDocument(req.companyId);
  const { from, to } = resolveRange(query);
  const scope = leadScopeFilter(req);
  const created = { $and: [scope, { createdAt: { $gte: from, $lt: to } }] };
  const won = { $and: [scope, { stageCategory: 'won', stageEnteredAt: { $gte: from, $lt: to } }] };
  const lost = { $and: [scope, { stageCategory: 'lost', stageEnteredAt: { $gte: from, $lt: to } }] };

  const days = Math.min(Math.max(Math.ceil((to - from) / DAY), 1), 92);
  const keys = lastDayKeys(days, settings.timezone, new Date(to.getTime() - 1));

  const [createdCount, wonCount, lostCount, bySource, byStage, lostReasons, daily, response, sources] = await Promise.all([
    Lead.countDocuments(created),
    Lead.countDocuments(won),
    Lead.countDocuments(lost),
    groupCount(created, 'sourceId'),
    groupCount(created, 'stageKey'),
    groupCount(lost, 'lostReasonKey'),
    dailyCreated(created, settings.timezone, keys),
    Lead.aggregate([
      { $match: { $and: [created, { firstContactedAt: { $ne: null } }] } },
      { $group: { _id: null, avgMs: { $avg: { $subtract: ['$firstContactedAt', '$createdAt'] } }, n: { $sum: 1 } } },
    ]),
    LeadSource.find({ companyId: req.companyId }).select('name'),
  ]);
  // Leads per campaign (the campaign name, or the UTM campaign when no name was set), with how many were won.
  const byCampaign = await Lead.aggregate([
    { $match: created },
    { $addFields: { campaign: { $ifNull: ['$campaignName', '$attribution.utmCampaign'] } } },
    { $match: { campaign: { $type: 'string', $ne: '' } } },
    { $group: { _id: '$campaign', count: { $sum: 1 }, won: { $sum: { $cond: [{ $eq: ['$stageCategory', 'won'] }, 1, 0] } } } },
    { $sort: { count: -1 } },
    { $limit: 20 },
  ]);
  const sourceName = new Map(sources.map((s) => [s._id.toString(), s.name]));
  const stageName = new Map(settings.pipelineStages.map((s) => [s.key, s.name]));
  const reasonName = new Map(settings.lostReasons.map((r) => [r.key, r.label]));
  const rank = (map, names, fallback) =>
    [...map.entries()].map(([key, count]) => ({ key, name: names.get(key) ?? fallback, count })).sort((a, b) => b.count - a.count);

  return {
    range: { from, to },
    totals: {
      created: createdCount,
      won: wonCount,
      lost: lostCount,
      // Won in the period over leads created in it: a simple, explainable rate.
      conversionRate: createdCount ? Math.round((wonCount / createdCount) * 1000) / 10 : 0,
      avgFirstResponseMinutes: response[0] ? Math.round(response[0].avgMs / 60000) : null,
    },
    bySource: rank(bySource, sourceName, 'Unknown'),
    byCampaign: byCampaign.map((c) => ({ name: c._id, count: c.count, won: c.won })),
    byStage: rank(byStage, stageName, 'Unknown'),
    lostReasons: rank(lostReasons, reasonName, 'Not recorded'),
    daily,
  };
}

/** Built-in roles in their usual order (Super Admin first); custom roles follow, by name. */
function compareRoles(a, b) {
  const rank = (key) => {
    const i = DEFAULT_ROLES.findIndex((r) => r.key === key);
    return i === -1 ? DEFAULT_ROLES.length : i;
  };
  return rank(a.roleKey) - rank(b.roleKey) || (a.roleName ?? '').localeCompare(b.roleName ?? '');
}

/** Per-owner performance over the leads created in the period, plus follow-up discipline. */
export async function getAgentPerformance({ req, query }) {
  const { from, to } = resolveRange(query);
  const scope = leadScopeFilter(req);
  const created = { $and: [scope, { createdAt: { $gte: from, $lt: to } }, { ownerId: { $ne: null } }] };
  const now = new Date();

  const [leadRows, doneRows, overdueRows] = await Promise.all([
    Lead.aggregate([
      { $match: created },
      {
        $group: {
          _id: '$ownerId',
          leads: { $sum: 1 },
          contacted: { $sum: { $cond: [{ $gt: ['$firstContactedAt', null] }, 1, 0] } },
          won: { $sum: { $cond: [{ $eq: ['$stageCategory', 'won'] }, 1, 0] } },
          lost: { $sum: { $cond: [{ $eq: ['$stageCategory', 'lost'] }, 1, 0] } },
          open: { $sum: { $cond: [{ $eq: ['$stageCategory', 'open'] }, 1, 0] } },
          avgMs: { $avg: { $cond: [{ $gt: ['$firstContactedAt', null] }, { $subtract: ['$firstContactedAt', '$createdAt'] }, null] } },
        },
      },
    ]),
    FollowUp.aggregate([
      { $match: { ...followUpScopeFilter(req), status: 'completed', completedAt: { $gte: from, $lt: to } } },
      { $group: { _id: '$ownerId', n: { $sum: 1 } } },
    ]),
    FollowUp.aggregate([
      { $match: { ...followUpScopeFilter(req), status: 'pending', dueAt: { $lt: now } } },
      { $group: { _id: '$ownerId', n: { $sum: 1 } } },
    ]),
  ]);

  const ids = new Set([...leadRows, ...doneRows, ...overdueRows].map((r) => String(r._id)));
  const users = await User.find({ _id: { $in: [...ids] }, companyId: req.companyId, ...(await withoutSuperAdmin(req.companyId)) })
    .select('name')
    .populate({ path: 'teamId', select: 'name' })
    .populate({ path: 'roleId', select: 'key name' });
  const done = new Map(doneRows.map((r) => [String(r._id), r.n]));
  const overdue = new Map(overdueRows.map((r) => [String(r._id), r.n]));
  const byUser = new Map(leadRows.map((r) => [String(r._id), r]));

  const agents = users
    .map((u) => {
      const r = byUser.get(u._id.toString());
      const leads = r?.leads ?? 0;
      return {
        userId: u._id.toString(),
        name: u.name,
        roleKey: u.roleId?.key ?? null,
        roleName: u.roleId?.name ?? null,
        teamName: u.teamId?.name ?? null,
        leads,
        contacted: r?.contacted ?? 0,
        open: r?.open ?? 0,
        won: r?.won ?? 0,
        lost: r?.lost ?? 0,
        conversionRate: leads ? Math.round(((r?.won ?? 0) / leads) * 1000) / 10 : 0,
        avgFirstResponseMinutes: r?.avgMs != null ? Math.round(r.avgMs / 60000) : null,
        followUpsCompleted: done.get(u._id.toString()) ?? 0,
        followUpsOverdue: overdue.get(u._id.toString()) ?? 0,
      };
    })
    // Grouped by role, then the best results first inside each role.
    .sort((a, b) => compareRoles(a, b) || b.won - a.won || b.leads - a.leads || a.name.localeCompare(b.name));

  return { range: { from, to }, agents };
}

export function agentsToCsv(agents) {
  return toCsv([
    ['Agent', 'Role', 'Team', 'Leads', 'Contacted', 'Open', 'Won', 'Lost', 'Conversion %', 'Avg first response (min)', 'Follow-ups completed', 'Follow-ups overdue'],
    ...agents.map((a) => [a.name, a.roleName, a.teamName,a.leads, a.contacted, a.open, a.won, a.lost, a.conversionRate, a.avgFirstResponseMinutes, a.followUpsCompleted, a.followUpsOverdue]),
  ]);
}
