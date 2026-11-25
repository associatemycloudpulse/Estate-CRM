import { hasPermission } from '../../helpers/permissions.helper.js';
import { FollowUp } from '../follow-ups/follow-up.model.js';
import { Lead } from '../leads/lead.model.js';
import { dayBounds } from '../../utils/timezone.js';
import { LEAD_PRIORITIES } from '../../constants/lead.js';
import { getSettingsDocument } from '../settings/company-settings.service.js';
import { followUpScopeFilter } from '../follow-ups/follow-ups.service.js';
import { POPULATE, ctxOf, leadScopeFilter, serializeLead } from '../leads/lead.shared.js';

const DAY = 24 * 60 * 60 * 1000;

/** Local-calendar YYYY-MM-DD keys for the last `days` days (oldest first). */
export function lastDayKeys(days, timeZone, now = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  return Array.from({ length: days }, (_, i) => fmt.format(new Date(now.getTime() - (days - 1 - i) * DAY)));
}

export async function groupCount(filter, field) {
  const rows = await Lead.aggregate([{ $match: filter }, { $group: { _id: `$${field}`, n: { $sum: 1 } } }]);
  return new Map(rows.map((r) => [r._id == null ? null : String(r._id), r.n]));
}

/** Leads created per local day, zero-filled. */
export async function dailyCreated(filter, timeZone, keys) {
  const rows = await Lead.aggregate([
    { $match: filter },
    { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: timeZone } }, n: { $sum: 1 } } },
  ]);
  const byDay = new Map(rows.map((r) => [r._id, r.n]));
  return keys.map((date) => ({ date, count: byDay.get(date) ?? 0 }));
}

export async function getDashboard({ req }) {
  const settings = await getSettingsDocument(req.companyId);
  const tz = settings.timezone;
  const now = new Date();
  const { end: endOfToday } = dayBounds(now, tz);
  const monthStart = new Date(`${new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit' }).format(now)}-01T00:00:00Z`);
  const scope = leadScopeFilter(req);
  const open = { $and: [scope, { stageCategory: 'open', archivedAt: null }] };
  const canAssign = hasPermission(req.permissions, 'lead:assign');
  const fuScope = followUpScopeFilter(req);
  const keys = lastDayKeys(14, tz, now);
  const trendFrom = new Date(now.getTime() - 15 * DAY);

  const [
    openLeads, newLast7, unassigned, wonThisMonth, dueToday, overdue,
    byStageRaw, bySourceRaw, byPriorityRaw, trend, recent, nextUp,
  ] = await Promise.all([
    Lead.countDocuments(open),
    Lead.countDocuments({ $and: [scope, { archivedAt: null, createdAt: { $gte: new Date(now.getTime() - 7 * DAY) } }] }),
    canAssign ? Lead.countDocuments({ $and: [open, { ownerId: null }] }) : Promise.resolve(null),
    Lead.countDocuments({ $and: [scope, { stageCategory: 'won', stageEnteredAt: { $gte: monthStart } }] }),
    FollowUp.countDocuments({ ...fuScope, status: 'pending', dueAt: { $lt: endOfToday } }),
    FollowUp.countDocuments({ ...fuScope, status: 'pending', dueAt: { $lt: now } }),
    groupCount(open, 'stageKey'),
    groupCount(open, 'sourceId'),
    groupCount(open, 'priority'),
    dailyCreated({ $and: [scope, { archivedAt: null, createdAt: { $gte: trendFrom } }] }, tz, keys),
    Lead.find({ $and: [scope, { archivedAt: null }] }).sort({ createdAt: -1 }).limit(5).populate(POPULATE),
    FollowUp.find({ ...fuScope, status: 'pending' }).sort({ dueAt: 1 }).limit(5).populate([
      { path: 'leadId', select: 'name leadCode' },
      { path: 'ownerId', select: 'name' },
    ]),
  ]);

  const stages = [...settings.pipelineStages].sort((a, b) => a.order - b.order).filter((s) => s.category === 'open');
  const sourceDocs = bySourceRaw.size
    ? await Lead.db.model('LeadSource').find({ _id: { $in: [...bySourceRaw.keys()].filter(Boolean) } }).select('name')
    : [];
  const sourceName = new Map(sourceDocs.map((s) => [s._id.toString(), s.name]));

  return {
    metrics: {
      openLeads,
      newLast7Days: newLast7,
      unassigned,
      wonThisMonth,
      followUpsDue: dueToday,
      followUpsOverdue: overdue,
    },
    byStage: stages.map((s) => ({ key: s.key, name: s.name, color: s.color, count: byStageRaw.get(s.key) ?? 0 })),
    bySource: [...bySourceRaw.entries()]
      .map(([id, count]) => ({ id, name: sourceName.get(id) ?? 'Unknown', count }))
      .sort((a, b) => b.count - a.count),
    byPriority: LEAD_PRIORITIES.map((p) => ({ key: p, count: byPriorityRaw.get(p) ?? 0 })),
    trend,
    recentLeads: recent.map((l) => serializeLead(l, ctxOf(req))),
    upcomingFollowUps: nextUp.map((f) => ({
      id: f._id.toString(),
      title: f.title,
      dueAt: f.dueAt,
      isOverdue: f.dueAt < now,
      leadId: f.leadId?._id?.toString() ?? null,
      leadName: f.leadId?.name ?? null,
      ownerName: f.ownerId?.name ?? null,
    })),
    generatedAt: now,
  };
}
