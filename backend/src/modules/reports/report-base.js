// Shared pieces of the Reports module: the filter query, the period (with the previous equivalent period for
// comparison) and the filters every report applies. Nothing here reads data the caller may not see: every filter is
// added ON TOP of the caller's own data scope, so a filter can narrow a report but never widen it.
import mongoose from 'mongoose';
import { z } from 'zod';
import { objectId } from '../../helpers/common.validator.js';
import { hasPermission } from '../../helpers/permissions.helper.js';
import { bookingScopeFilter } from '../bookings/booking.shared.js';
import { compare, resolvePeriod } from '../dashboard/dashboard-period.js';
import { overviewQuery } from '../dashboard/dashboard.validator.js';
import { followUpScopeFilter } from '../follow-ups/follow-ups.service.js';
import { Lead } from '../leads/lead.model.js';
import { leadScopeFilter } from '../leads/lead.shared.js';
import { getSettingsDocument } from '../settings/company-settings.service.js';
import { visitScopeFilter } from '../site-visits/site-visits.service.js';

export const REPORT_KINDS = ['leads', 'team', 'estate', 'marketing', 'conversion'];

export const oid = (value) => new mongoose.Types.ObjectId(value);

/** Period (today / week / month / year / custom) + agent, team, project, source and campaign filters. */
export const reportQuery = overviewQuery.and(
  z.object({
    projectId: objectId.optional(),
    campaign: z.string().trim().min(1).max(120).optional(),
    compare: z
      .enum(['true', 'false'])
      .default('true')
      .transform((v) => v === 'true'),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }),
);

/** Query for the export endpoint: the same filters plus which report and which file type. */
export const exportQuery = overviewQuery.and(
  z.object({
    report: z.enum(REPORT_KINDS),
    format: z.enum(['csv', 'xlsx', 'pdf']),
    projectId: objectId.optional(),
    campaign: z.string().trim().min(1).max(120).optional(),
  }),
);

export async function buildContext({ req, query }) {
  const settings = await getSettingsDocument(req.companyId);
  const tz = settings.timezone;
  const period = resolvePeriod({ period: query.period, from: query.from, to: query.to }, tz);
  const f = {
    ownerId: query.ownerId,
    teamId: query.teamId,
    sourceId: query.sourceId,
    projectId: query.projectId,
    campaign: query.campaign,
  };
  return {
    req,
    settings,
    tz,
    period,
    f,
    query,
    compareOn: query.compare !== false,
    can: (permission) => hasPermission(req.permissions, permission),
  };
}

/** Echoes the period and filters in a report, so an export can say exactly what it covers. */
export const describeContext = (ctx) => ({
  period: ctx.period.period,
  label: ctx.period.label,
  from: ctx.period.from,
  to: ctx.period.to,
  previous: ctx.period.previous,
  filters: ctx.f,
});

const campaignClause = (campaign) => ({ $or: [{ campaignName: campaign }, { 'attribution.utmCampaign': campaign }] });

/** Leads the caller may see, narrowed by every report filter. `extra` adds conditions (for example a date window). */
export function leadFilter(ctx, extra = []) {
  const { req, f } = ctx;
  const and = [leadScopeFilter(req), { archivedAt: null }];
  if (f.ownerId) and.push({ ownerId: oid(f.ownerId) });
  if (f.teamId) and.push({ teamId: oid(f.teamId) });
  if (f.sourceId) and.push({ sourceId: oid(f.sourceId) });
  if (f.projectId) and.push({ interestedProjectIds: oid(f.projectId) });
  if (f.campaign) and.push(campaignClause(f.campaign));
  return { $and: [...and, ...extra] };
}

export const createdIn = (w) => ({ createdAt: { $gte: w.from, $lt: w.to } });
export const enteredIn = (w) => ({ stageEnteredAt: { $gte: w.from, $lt: w.to } });

/** The current window, or the previous equivalent one. */
export const windows = (ctx) => ({ current: { from: ctx.period.from, to: ctx.period.to }, previous: ctx.period.previous });

/**
 * Pipeline stages that filter documents which only hold a `leadId` (visits, bookings, follow-ups): keep those whose
 * lead matches the source / campaign / team / project filters. No stage is added when none of them is set.
 */
export function leadLinkStages(ctx, { teamOnLead = true } = {}) {
  const { f } = ctx;
  const match = [];
  if (f.sourceId) match.push({ sourceId: oid(f.sourceId) });
  if (f.campaign) match.push(campaignClause(f.campaign));
  if (f.projectId) match.push({ interestedProjectIds: oid(f.projectId) });
  if (f.teamId && teamOnLead) match.push({ teamId: oid(f.teamId) });
  if (!match.length) return [];
  return [
    {
      $lookup: {
        from: Lead.collection.name,
        localField: 'leadId',
        foreignField: '_id',
        pipeline: [{ $match: { $and: match } }, { $project: { _id: 1 } }],
        as: '_lead',
      },
    },
    { $match: { '_lead.0': { $exists: true } } },
    { $project: { _lead: 0 } },
  ];
}

/** Follow-ups, visits and bookings narrowed by agent / team, on top of the module's own scope filter. */
export function ownedFilter(ctx, scope, ownerField) {
  const and = [scope];
  if (ctx.f.ownerId) and.push({ [ownerField]: oid(ctx.f.ownerId) });
  if (ctx.f.teamId) and.push({ teamId: oid(ctx.f.teamId) });
  return { $and: and };
}

export const followUpFilter = (ctx, extra = []) => ({ $and: [ownedFilter(ctx, followUpScopeFilter(ctx.req), 'ownerId'), ...extra] });
export const visitFilter = (ctx, extra = []) => ({ $and: [ownedFilter(ctx, visitScopeFilter(ctx.req), 'agentId'), ...extra] });
export const bookingFilter = (ctx, extra = []) => {
  const and = [ownedFilter(ctx, bookingScopeFilter(ctx.req), 'agentId'), ...extra];
  if (ctx.f.projectId) and.push({ projectId: oid(ctx.f.projectId) });
  return { $and: and };
};

/**
 * One page of an already-computed list. The report's totals are always worked out from the WHOLE list first; only the
 * rows shown are sliced. An export has no page or limit in its query, so it gets every row.
 */
export function pageOf(ctx, rows) {
  const total = rows.length;
  const { page, limit } = ctx.query;
  if (!page || !limit) return { rows, meta: { page: 1, limit: total, total, totalPages: 1, hasNext: false, hasPrev: false } };
  return {
    rows: rows.slice((page - 1) * limit, page * limit),
    meta: { page, limit, total, totalPages: Math.max(Math.ceil(total / limit), 1), hasNext: page * limit < total, hasPrev: page > 1 },
  };
}

export const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);
export const round1 = (n) => Math.round(n * 10) / 10;

/** Figure for the current window next to the same figure for the previous equivalent one. */
export function measure(ctx, current, previous) {
  return ctx.compareOn ? compare(current, previous) : { value: current, previous: null, change: null, changePct: null, direction: null };
}

/** { key -> count } rows to a ranked list with display names. */
export function ranked(rows, names, fallback = 'Unknown') {
  return rows
    .map((r) => ({ key: r._id == null ? null : String(r._id), name: names.get(r._id == null ? null : String(r._id)) ?? fallback, count: r.count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
