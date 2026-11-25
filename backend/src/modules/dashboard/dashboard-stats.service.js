// Executive dashboard numbers. Every figure is a MongoDB aggregation or count that runs on the server over the caller's
// data scope; nothing is computed from records loaded in the browser. Booking, site-visit and inventory figures appear
// only for roles that may view those modules, and are `null` otherwise rather than invented.
import mongoose from 'mongoose';
import { hasPermission } from '../../helpers/permissions.helper.js';
import { Booking } from '../bookings/booking.model.js';
import { bookingScopeFilter } from '../bookings/booking.shared.js';
import { FollowUp } from '../follow-ups/follow-up.model.js';
import { followUpScopeFilter } from '../follow-ups/follow-ups.service.js';
import { Lead } from '../leads/lead.model.js';
import { leadScopeFilter } from '../leads/lead.shared.js';
import { LeadSource } from '../settings/lead-source.model.js';
import { LEAD_PRIORITIES } from '../../constants/lead.js';
import { getSettingsDocument } from '../settings/company-settings.service.js';
import { SiteVisit } from '../site-visits/site-visit.model.js';
import { visitScopeFilter } from '../site-visits/site-visits.service.js';
import { Team } from '../teams/team.model.js';
import { User } from '../users/user.model.js';
import { dayBounds } from '../../utils/timezone.js';
import { bucketFor, compare, resolvePeriod } from './dashboard-period.js';

const DAY = 24 * 60 * 60 * 1000;
const TOP_AGENTS = 10;
export const oid = (value) => new mongoose.Types.ObjectId(value);

/** Leads the caller may see, narrowed by the optional agent / team / source filters. Filters can only narrow, never widen. */
export function leadBase(req, f) {
  const and = [leadScopeFilter(req), { archivedAt: null }];
  if (f.ownerId) and.push({ ownerId: oid(f.ownerId) });
  if (f.teamId) and.push({ teamId: oid(f.teamId) });
  if (f.sourceId) and.push({ sourceId: oid(f.sourceId) });
  return and;
}

/** Adds agent / team filters to a scope filter built by another module (`ownerField` is `ownerId` or `agentId`). */
export function withPeople(scope, f, ownerField) {
  const and = [scope];
  if (f.ownerId) and.push({ [ownerField]: oid(f.ownerId) });
  if (f.teamId) and.push({ teamId: oid(f.teamId) });
  return { $and: and };
}

/** Keeps only documents whose lead came from `sourceId` (follow-ups, visits and bookings do not store the source). */
export const sourceStages = (sourceId) => [
  {
    $lookup: {
      from: Lead.collection.name,
      localField: 'leadId',
      foreignField: '_id',
      pipeline: [{ $match: { sourceId: oid(sourceId) } }, { $project: { _id: 1 } }],
      as: '_lead',
    },
  },
  { $match: { '_lead.0': { $exists: true } } },
];

async function countOf(Model, match, sourceId) {
  if (!sourceId) return Model.countDocuments(match);
  const rows = await Model.aggregate([{ $match: match }, ...sourceStages(sourceId), { $count: 'n' }]);
  return rows[0]?.n ?? 0;
}

async function bookedValue(match, sourceId) {
  const rows = await Booking.aggregate([
    { $match: match },
    ...(sourceId ? sourceStages(sourceId) : []),
    { $group: { _id: null, value: { $sum: '$agreedPriceMinor' }, count: { $sum: 1 } } },
  ]);
  return { valueMinor: rows[0]?.value ?? 0, count: rows[0]?.count ?? 0 };
}

async function groupCount(and, field) {
  const rows = await Lead.aggregate([{ $match: { $and: and } }, { $group: { _id: `$${field}`, n: { $sum: 1 } } }]);
  return new Map(rows.map((r) => [r._id == null ? null : String(r._id), r.n]));
}

/** Per-bucket counts of leads by a date field, as `Map<bucketKey, n>`. */
async function bucketCounts(and, dateField, format, timeZone) {
  const rows = await Lead.aggregate([
    { $match: { $and: and } },
    { $group: { _id: { $dateToString: { format, date: `$${dateField}`, timezone: timeZone } }, n: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [r._id, r.n]));
}

const pct = (part, whole) => (whole ? Math.round((part / whole) * 1000) / 10 : 0);

export async function getOverview({ req, query }) {
  const settings = await getSettingsDocument(req.companyId);
  const tz = settings.timezone;
  const now = new Date();
  const range = resolvePeriod(query, tz, now);
  const { from, to, previous } = range;
  const f = { ownerId: query.ownerId, teamId: query.teamId, sourceId: query.sourceId };
  const can = (permission) => hasPermission(req.permissions, permission);

  const base = leadBase(req, f);
  const inRange = (a, b, field = 'createdAt') => ({ [field]: { $gte: a, $lt: b } });
  const today = dayBounds(now, tz);
  const yesterday = dayBounds(new Date(today.start.getTime() - 1), tz);
  const nextWeek = new Date(now.getTime() + 7 * DAY);

  const fuBase = withPeople(followUpScopeFilter(req), f, 'ownerId');
  const visitBase = withPeople(visitScopeFilter(req), f, 'agentId');
  const bookingBase = withPeople(bookingScopeFilter(req), f, 'agentId');
  const showVisits = can('sitevisit:view');
  const showBookings = can('booking:view');

  const confirmedIn = (a, b) => ({ $and: [bookingBase, { status: 'confirmed', 'confirmation.confirmedAt': { $gte: a, $lt: b } }] });

  const [
    totalNow, totalPrev, newNow, newPrev, openNow, convertedNow, convertedPrev, leadsToday, leadsYesterday,
    pendingFu, overdueFu, visitsUpcoming, bookedNow, bookedPrev, pipeline,
  ] = await Promise.all([
    Lead.countDocuments({ $and: [...base, { createdAt: { $lt: to } }] }),
    Lead.countDocuments({ $and: [...base, { createdAt: { $lt: previous.to } }] }),
    Lead.countDocuments({ $and: [...base, inRange(from, to)] }),
    Lead.countDocuments({ $and: [...base, inRange(previous.from, previous.to)] }),
    Lead.countDocuments({ $and: [...base, { stageCategory: 'open' }] }),
    Lead.countDocuments({ $and: [...base, { stageCategory: 'won' }, inRange(from, to, 'stageEnteredAt')] }),
    Lead.countDocuments({ $and: [...base, { stageCategory: 'won' }, inRange(previous.from, previous.to, 'stageEnteredAt')] }),
    Lead.countDocuments({ $and: [...base, inRange(today.start, today.end)] }),
    Lead.countDocuments({ $and: [...base, inRange(yesterday.start, yesterday.end)] }),
    countOf(FollowUp, { $and: [fuBase, { status: 'pending' }] }, f.sourceId),
    countOf(FollowUp, { $and: [fuBase, { status: 'pending', dueAt: { $lt: now } }] }, f.sourceId),
    showVisits
      ? countOf(SiteVisit, { $and: [visitBase, { status: { $in: ['scheduled', 'confirmed'] }, scheduledAt: { $gte: now, $lt: nextWeek } }] }, f.sourceId)
      : null,
    showBookings ? bookedValue(confirmedIn(from, to), f.sourceId) : null,
    showBookings ? bookedValue(confirmedIn(previous.from, previous.to), f.sourceId) : null,
    Lead.aggregate([
      { $match: { $and: [...base, { stageCategory: 'open' }] } },
      // The upper end of the stated budget, or the lower end when only that was given.
      { $project: { budget: { $ifNull: ['$requirement.budgetMaxMinor', '$requirement.budgetMinMinor'] } } },
      { $match: { budget: { $gt: 0 } } },
      { $group: { _id: null, value: { $sum: '$budget' }, leads: { $sum: 1 } } },
    ]),
  ]);

  // Charts describe the leads created in the selected period.
  const cohort = [...base, inRange(from, to)];
  const bucket = bucketFor(range.days);
  const keys = bucket.keys(from, to, tz);
  const prevKeys = bucket.keys(previous.from, previous.to, tz);
  const [
    byStage, byPriority, bySource, byOwner, byTeam, createdByBucket, createdPrevByBucket, wonByBucket,
  ] = await Promise.all([
    groupCount(cohort, 'stageKey'),
    groupCount(cohort, 'priority'),
    groupCount(cohort, 'sourceId'),
    groupCount(cohort, 'ownerId'),
    groupCount(cohort, 'teamId'),
    bucketCounts(cohort, 'createdAt', bucket.format, tz),
    bucketCounts([...base, inRange(previous.from, previous.to)], 'createdAt', bucket.format, tz),
    bucketCounts([...base, { stageCategory: 'won' }, inRange(from, to, 'stageEnteredAt')], 'stageEnteredAt', bucket.format, tz),
  ]);

  const names = async (Model, ids) => {
    const clean = [...ids].filter(Boolean);
    const docs = clean.length ? await Model.find({ _id: { $in: clean } }).select('name') : [];
    return new Map(docs.map((d) => [d._id.toString(), d.name]));
  };
  const [sourceName, ownerName, teamName] = await Promise.all([
    names(LeadSource, bySource.keys()),
    names(User, byOwner.keys()),
    names(Team, byTeam.keys()),
  ]);

  const ranked = (map, nameOf, emptyLabel) =>
    [...map.entries()]
      .map(([id, count]) => ({ id, name: id ? (nameOf.get(id) ?? 'Unknown') : emptyLabel, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  const agents = ranked(byOwner, ownerName, 'Unassigned');
  const shownAgents = agents.slice(0, TOP_AGENTS);
  const otherAgents = agents.slice(TOP_AGENTS).reduce((sum, a) => sum + a.count, 0);
  if (otherAgents) shownAgents.push({ id: 'others', name: 'Other agents', count: otherAgents });

  const stageDefs = [...settings.pipelineStages].sort((a, b) => a.order - b.order);
  const pipelineRow = pipeline[0] ?? { value: 0, leads: 0 };
  const rateNow = pct(convertedNow, newNow);
  const ratePrev = pct(convertedPrev, newPrev);

  return {
    range: {
      period: range.period,
      label: range.label,
      from,
      to,
      timeZone: tz,
      unit: bucket.unit,
      previous: { from: previous.from, to: previous.to },
    },
    filters: { ownerId: f.ownerId ?? null, teamId: f.teamId ?? null, sourceId: f.sourceId ?? null },
    modules: { siteVisits: showVisits, bookings: showBookings },
    metrics: {
      totalLeads: compare(totalNow, totalPrev),
      newLeads: compare(newNow, newPrev),
      activePipeline: compare(openNow, null),
      converted: compare(convertedNow, convertedPrev),
      conversionRate: compare(rateNow, ratePrev),
      todaysLeads: compare(leadsToday, leadsYesterday),
      pendingFollowUps: compare(pendingFu, null),
      overdueFollowUps: compare(overdueFu, null),
      upcomingSiteVisits: showVisits ? compare(visitsUpcoming, null) : null,
      bookedValueMinor: showBookings ? compare(bookedNow.valueMinor, bookedPrev.valueMinor) : null,
      bookings: showBookings ? compare(bookedNow.count, bookedPrev.count) : null,
      pipelineValueMinor: compare(pipelineRow.value, null),
      pipelineLeadsWithBudget: pipelineRow.leads,
    },
    charts: {
      stage: stageDefs.map((s) => ({ key: s.key, name: s.name, color: s.color, category: s.category, count: byStage.get(s.key) ?? 0 })),
      priority: LEAD_PRIORITIES.map((p) => ({ key: p, count: byPriority.get(p) ?? 0 })),
      source: ranked(bySource, sourceName, 'No source'),
      agent: shownAgents,
      team: ranked(byTeam, teamName, 'No team'),
      creationTrend: keys.map((key, i) => ({ key, count: createdByBucket.get(key) ?? 0, previous: prevKeys[i] ? (createdPrevByBucket.get(prevKeys[i]) ?? 0) : null })),
      conversionTrend: keys.map((key) => {
        const created = createdByBucket.get(key) ?? 0;
        const converted = wonByBucket.get(key) ?? 0;
        return { key, created, converted, rate: created ? pct(converted, created) : null };
      }),
    },
    generatedAt: now,
  };
}
