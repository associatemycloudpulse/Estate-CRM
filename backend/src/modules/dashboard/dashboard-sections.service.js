// Dashboard lists: recent activity, follow-ups, recent and unassigned leads, agent performance, bookings and inventory.
// Same filters and data scope as the figures in dashboard-stats.service.js; sections a role may not see come back as null.
import { hasPermission } from '../../helpers/permissions.helper.js';
import { Booking } from '../bookings/booking.model.js';
import { bookingScopeFilter } from '../bookings/booking.shared.js';
import { FollowUp } from '../follow-ups/follow-up.model.js';
import { followUpScopeFilter } from '../follow-ups/follow-ups.service.js';
import { Lead } from '../leads/lead.model.js';
import { LeadActivity } from '../leads/lead-activity.model.js';
import { POPULATE, ctxOf, serializeLead } from '../leads/lead.shared.js';
import { Property } from '../properties/property.model.js';
import { getSettingsDocument } from '../settings/company-settings.service.js';
import { User } from '../users/user.model.js';
import { superAdminUserIds } from '../users/hidden-users.js';
import { resolvePeriod } from './dashboard-period.js';
import { leadBase, oid, withPeople } from './dashboard-stats.service.js';

const LIST = 8;
const ACTIVITY = 10;
const AGENTS = 10;
const pct = (part, whole) => (whole ? Math.round((part / whole) * 1000) / 10 : 0);

/** Joins the lead (name, code, source) onto follow-ups / activities / bookings and, with a source filter, keeps only that source. */
const withLead = (sourceId) => [
  {
    $lookup: {
      from: Lead.collection.name,
      localField: 'leadId',
      foreignField: '_id',
      pipeline: [{ $project: { name: 1, leadCode: 1, sourceId: 1 } }],
      as: '_lead',
    },
  },
  { $set: { _lead: { $first: '$_lead' } } },
  ...(sourceId ? [{ $match: { '_lead.sourceId': oid(sourceId) } }] : []),
];

function followUpRow(f, now) {
  return {
    id: f._id.toString(),
    title: f.title,
    type: f.type ?? null,
    dueAt: f.dueAt,
    overdueMinutes: f.dueAt < now ? Math.round((now - f.dueAt) / 60000) : 0,
    leadId: f._lead?._id?.toString() ?? null,
    leadName: f._lead?.name ?? null,
    leadCode: f._lead?.leadCode ?? null,
    ownerName: f._owner?.name ?? null,
  };
}

async function followUps({ base, now, sourceId, overdue }) {
  const match = { $and: [base, { status: 'pending', dueAt: overdue ? { $lt: now } : { $gte: now } }] };
  const rows = await FollowUp.aggregate([
    { $match: match },
    { $sort: { dueAt: 1 } },
    ...withLead(sourceId),
    { $limit: LIST },
    { $lookup: { from: User.collection.name, localField: 'ownerId', foreignField: '_id', pipeline: [{ $project: { name: 1 } }], as: '_owner' } },
    { $set: { _owner: { $first: '$_owner' } } },
  ]);
  const total = sourceId
    ? (await FollowUp.aggregate([{ $match: match }, ...withLead(sourceId), { $count: 'n' }]))[0]?.n ?? 0
    : await FollowUp.countDocuments(match);
  return { total, items: rows.map((r) => followUpRow(r, now)) };
}

/** Newest events across the leads the caller may see. Private notes are only ever shown to their author. */
async function recentActivity({ req, f }) {
  const mine = req.user._id;
  const rows = await LeadActivity.aggregate([
    { $match: { companyId: req.companyId, deletedAt: null, $or: [{ visibility: 'team' }, { actorId: mine }] } },
    { $sort: { occurredAt: -1 } },
    {
      $lookup: {
        from: Lead.collection.name,
        localField: 'leadId',
        foreignField: '_id',
        pipeline: [{ $match: { $and: leadBase(req, f) } }, { $project: { name: 1, leadCode: 1 } }],
        as: '_lead',
      },
    },
    { $match: { '_lead.0': { $exists: true } } },
    { $limit: ACTIVITY },
  ]);
  return rows.map((a) => ({
    id: a._id.toString(),
    type: a.type,
    summary: a.summary,
    actorName: a.actorName ?? null,
    occurredAt: a.occurredAt,
    leadId: a._lead[0]._id.toString(),
    leadName: a._lead[0].name,
    leadCode: a._lead[0].leadCode,
  }));
}

/** Leads created in the period per owner, with outcomes and follow-up discipline. */
async function agentPerformance({ req, f, from, to, now }) {
  const rows = await Lead.aggregate([
    { $match: { $and: [...leadBase(req, f), { ownerId: { $ne: null }, createdAt: { $gte: from, $lt: to } }] } },
    {
      $group: {
        _id: '$ownerId',
        leads: { $sum: 1 },
        contacted: { $sum: { $cond: [{ $gt: ['$firstContactedAt', null] }, 1, 0] } },
        won: { $sum: { $cond: [{ $eq: ['$stageCategory', 'won'] }, 1, 0] } },
        lost: { $sum: { $cond: [{ $eq: ['$stageCategory', 'lost'] }, 1, 0] } },
        open: { $sum: { $cond: [{ $eq: ['$stageCategory', 'open'] }, 1, 0] } },
        responseMs: {
          $avg: {
            $cond: [
              { $and: [{ $gt: ['$firstContactedAt', null] }, { $gte: ['$firstContactedAt', '$createdAt'] }] },
              { $subtract: ['$firstContactedAt', '$createdAt'] },
              null,
            ],
          },
        },
      },
    },
    // Dropped before the limit, so the table still fills up with real agents.
    { $match: { _id: { $nin: await superAdminUserIds(req.companyId) } } },
    { $sort: { won: -1, leads: -1 } },
    { $limit: AGENTS },
  ]);
  const ids = rows.map((r) => r._id);
  const fuScope = withPeople(followUpScopeFilter(req), f, 'ownerId');
  const [users, done, late] = await Promise.all([
    User.find({ _id: { $in: ids } }).select('name teamId').populate({ path: 'teamId', select: 'name' }),
    FollowUp.aggregate([
      { $match: { $and: [fuScope, { ownerId: { $in: ids }, status: 'completed', completedAt: { $gte: from, $lt: to } }] } },
      { $group: { _id: '$ownerId', n: { $sum: 1 } } },
    ]),
    FollowUp.aggregate([
      { $match: { $and: [fuScope, { ownerId: { $in: ids }, status: 'pending', dueAt: { $lt: now } }] } },
      { $group: { _id: '$ownerId', n: { $sum: 1 } } },
    ]),
  ]);
  const user = new Map(users.map((u) => [u._id.toString(), u]));
  const completed = new Map(done.map((r) => [String(r._id), r.n]));
  const overdue = new Map(late.map((r) => [String(r._id), r.n]));
  return rows.map((r) => {
    const id = r._id.toString();
    return {
      userId: id,
      name: user.get(id)?.name ?? 'Unknown',
      teamName: user.get(id)?.teamId?.name ?? null,
      leads: r.leads,
      contacted: r.contacted,
      open: r.open,
      won: r.won,
      lost: r.lost,
      conversionRate: pct(r.won, r.leads),
      avgFirstResponseMinutes: r.responseMs != null ? Math.round(r.responseMs / 60000) : null,
      followUpsCompleted: completed.get(id) ?? 0,
      followUpsOverdue: overdue.get(id) ?? 0,
    };
  });
}

async function recentBookings({ req, f }) {
  const base = withPeople(bookingScopeFilter(req), f, 'agentId');
  const rows = await Booking.aggregate([
    { $match: base },
    { $sort: { bookingDate: -1 } },
    ...withLead(f.sourceId),
    { $limit: 5 },
    { $lookup: { from: Property.collection.name, localField: 'propertyId', foreignField: '_id', pipeline: [{ $project: { title: 1, unitNumber: 1 } }], as: '_property' } },
    { $lookup: { from: User.collection.name, localField: 'agentId', foreignField: '_id', pipeline: [{ $project: { name: 1 } }], as: '_agent' } },
  ]);
  return rows.map((b) => ({
    id: b._id.toString(),
    bookingCode: b.bookingCode,
    status: b.status,
    agreedPriceMinor: b.agreedPriceMinor,
    bookingDate: b.bookingDate,
    leadId: b._lead?._id?.toString() ?? null,
    leadName: b._lead?.name ?? null,
    propertyTitle: b._property[0]?.title ?? null,
    unitNumber: b._property[0]?.unitNumber ?? null,
    agentName: b._agent[0]?.name ?? null,
  }));
}

/** Units by status and the value still on sale. Inventory belongs to the company, so agent / team / source filters do not apply. */
async function inventorySummary(companyId) {
  const rows = await Property.aggregate([
    { $match: { companyId, archivedAt: null } },
    { $group: { _id: '$status', units: { $sum: 1 }, valueMinor: { $sum: '$priceMinor' } } },
  ]);
  const by = new Map(rows.map((r) => [r._id, r]));
  const statuses = ['available', 'reserved', 'booked', 'sold', 'unavailable'];
  const total = rows.reduce((n, r) => n + r.units, 0);
  return {
    total,
    byStatus: statuses.map((key) => ({ key, units: by.get(key)?.units ?? 0, valueMinor: by.get(key)?.valueMinor ?? 0 })),
    availableValueMinor: by.get('available')?.valueMinor ?? 0,
    soldOrBookedPercent: pct((by.get('sold')?.units ?? 0) + (by.get('booked')?.units ?? 0), total),
  };
}

export async function getSections({ req, query }) {
  const settings = await getSettingsDocument(req.companyId);
  const now = new Date();
  const { from, to } = resolvePeriod(query, settings.timezone, now);
  const f = { ownerId: query.ownerId, teamId: query.teamId, sourceId: query.sourceId };
  const can = (permission) => hasPermission(req.permissions, permission);
  const fuBase = withPeople(followUpScopeFilter(req), f, 'ownerId');

  // Unassigned leads only make sense for people who can assign them, and never together with an agent filter.
  const unassignedMatch = { $and: [...leadBase(req, { ...f, ownerId: undefined }), { stageCategory: 'open', ownerId: null }] };
  const showUnassigned = can('lead:assign') && !f.ownerId;

  const [recent, activity, upcoming, overdue, unassigned, unassignedTotal, agents, bookings, inventory] = await Promise.all([
    Lead.find({ $and: leadBase(req, f) }).sort({ createdAt: -1 }).limit(LIST).populate(POPULATE),
    recentActivity({ req, f }),
    followUps({ base: fuBase, now, sourceId: f.sourceId, overdue: false }),
    followUps({ base: fuBase, now, sourceId: f.sourceId, overdue: true }),
    showUnassigned ? Lead.find(unassignedMatch).sort({ createdAt: 1 }).limit(LIST).populate(POPULATE) : null,
    showUnassigned ? Lead.countDocuments(unassignedMatch) : null,
    can('report:view') ? agentPerformance({ req, f, from, to, now }) : null,
    can('booking:view') ? recentBookings({ req, f }) : null,
    can('property:view') ? inventorySummary(req.companyId) : null,
  ]);

  const ctx = ctxOf(req);
  return {
    recentLeads: recent.map((l) => serializeLead(l, ctx)),
    recentActivity: activity,
    upcomingFollowUps: upcoming,
    overdueFollowUps: overdue,
    unassignedLeads: showUnassigned ? { total: unassignedTotal, items: unassigned.map((l) => serializeLead(l, ctx)) } : null,
    agentPerformance: agents,
    recentBookings: bookings,
    inventory,
    generatedAt: now,
  };
}
