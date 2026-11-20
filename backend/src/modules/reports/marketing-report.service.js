// Marketing reports: leads by source and by campaign, how many of those leads became a confirmed booking, and the booked
// value that follows them. Nothing is invented:
//   * Ad spend is not stored anywhere in the CRM, so cost per lead is reported as "not available" (null) until it is.
//   * "Revenue" is the agreed price of confirmed bookings of leads that came from the source / campaign. The link is the
//     lead's own source and campaign tag plus the booking's lead id, so a lead with no tag is shown as unattributed.
// The cohort is the leads CREATED in the period; their bookings are counted whenever they were confirmed.
import { Booking } from '../bookings/booking.model.js';
import { bookingScopeFilter } from '../bookings/booking.shared.js';
import { Lead } from '../leads/lead.model.js';
import { LeadSource } from '../settings/lead-source.model.js';
import { createdIn, describeContext, leadFilter, measure, pct, windows } from './report-base.js';
import { spendInWindow } from './spend.js';

const CAMPAIGN_LIMIT = 50;

/** Adds `leadBooked` (0/1) and `bookedValueMinor` to each cohort lead from its confirmed bookings. */
const bookingStages = (ctx, canBook) =>
  canBook
    ? [
        {
          $lookup: {
            from: Booking.collection.name,
            localField: '_id',
            foreignField: 'leadId',
            pipeline: [{ $match: { $and: [bookingScopeFilter(ctx.req), { status: 'confirmed' }] } }, { $project: { agreedPriceMinor: 1 } }],
            as: '_bookings',
          },
        },
        { $addFields: { leadBooked: { $cond: [{ $gt: [{ $size: '$_bookings' }, 0] }, 1, 0] }, bookedValueMinor: { $sum: '$_bookings.agreedPriceMinor' } } },
      ]
    : [{ $addFields: { leadBooked: 0, bookedValueMinor: 0 } }];

const groupStage = (idExpr) => ({
  $group: {
    _id: idExpr,
    leads: { $sum: 1 },
    won: { $sum: { $cond: [{ $eq: ['$stageCategory', 'won'] }, 1, 0] } },
    booked: { $sum: '$leadBooked' },
    valueMinor: { $sum: '$bookedValueMinor' },
  },
});

/** `spendMinor` is what was recorded for this row in the period, or undefined when nothing was recorded (then no cost is shown). */
const row = (name, r, spendMinor) => {
  const recorded = spendMinor != null && spendMinor > 0;
  return {
    name,
    leads: r.leads,
    won: r.won,
    booked: r.booked,
    bookingConversion: pct(r.booked, r.leads),
    bookedValueMinor: r.valueMinor,
    spendMinor: recorded ? spendMinor : null, // null = no spend recorded, never 0
    costPerLeadMinor: recorded && r.leads > 0 ? Math.round(spendMinor / r.leads) : null,
    costPerBookingMinor: recorded && r.booked > 0 ? Math.round(spendMinor / r.booked) : null,
  };
};

async function cohortTotals(ctx, w, canBook) {
  const rows = await Lead.aggregate([
    { $match: leadFilter(ctx, [createdIn(w)]) },
    ...bookingStages(ctx, canBook),
    { $group: { _id: null, leads: { $sum: 1 }, booked: { $sum: '$leadBooked' }, valueMinor: { $sum: '$bookedValueMinor' }, tagged: { $sum: { $cond: [{ $gt: [{ $strLenCP: { $ifNull: [{ $ifNull: ['$campaignName', '$attribution.utmCampaign'] }, ''] } }, 0] }, 1, 0] } } } },
  ]);
  return rows[0] ?? { leads: 0, booked: 0, valueMinor: 0, tagged: 0 };
}

export async function getMarketingReport(ctx) {
  const { current, previous } = windows(ctx);
  const canBook = ctx.can('booking:view');
  const cohort = leadFilter(ctx, [createdIn(current)]);
  const campaignOf = { $ifNull: ['$campaignName', '$attribution.utmCampaign'] };
  const page = ctx.query.page ?? 1;
  const limit = Math.min(ctx.query.limit ?? 20, CAMPAIGN_LIMIT);

  const campaignPipeline = [
    { $match: cohort },
    { $addFields: { campaign: campaignOf } },
    { $match: { campaign: { $type: 'string', $ne: '' } } },
    ...bookingStages(ctx, canBook),
    groupStage('$campaign'),
  ];

  const [now, before, sourceRows, sources, campaignRows, campaignCount, spendNow, spendBefore] = await Promise.all([
    cohortTotals(ctx, current, canBook),
    ctx.compareOn ? cohortTotals(ctx, previous, canBook) : null,
    Lead.aggregate([{ $match: cohort }, ...bookingStages(ctx, canBook), groupStage('$sourceId'), { $sort: { leads: -1 } }]),
    LeadSource.find({ companyId: ctx.req.companyId }).select('name').lean(),
    Lead.aggregate([...campaignPipeline, { $sort: { leads: -1, _id: 1 } }, { $skip: (page - 1) * limit }, { $limit: limit }]),
    Lead.aggregate([...campaignPipeline.slice(0, 3), { $group: { _id: '$campaign' } }, { $count: 'n' }]),
    spendInWindow(ctx, current),
    ctx.compareOn ? spendInWindow(ctx, previous) : null,
  ]);

  const sourceName = new Map(sources.map((s) => [String(s._id), s.name]));
  const total = campaignCount[0]?.n ?? 0;
  const unattributedBySource = sourceRows.find((r) => r._id == null)?.leads ?? 0;
  const bookingLinked = (value) => (canBook ? value : null);
  const bySource = sourceRows.map((r) => row(r._id == null ? 'No source' : (sourceName.get(String(r._id)) ?? 'Unknown source'), r, spendNow.bySource.get(String(r._id))));
  // Overall cost per lead divides by the leads of sources that HAVE recorded spend, so unfunded sources do not dilute it.
  const fundedLeads = bySource.filter((s) => s.spendMinor != null).reduce((n, s) => n + s.leads, 0);
  const campaignSpendOf = (name) => spendNow.byCampaign.get(String(name).toLowerCase());

  return {
    kind: 'marketing',
    ...describeContext(ctx),
    totals: {
      leads: measure(ctx, now.leads, before?.leads ?? null),
      leadsBooked: canBook ? measure(ctx, now.booked, before?.booked ?? null) : null,
      bookingConversion: bookingLinked(pct(now.booked, now.leads)),
      bookedValueMinor: canBook ? measure(ctx, now.valueMinor, before?.valueMinor ?? null) : null,
    },
    spend: {
      available: spendNow.applies && spendNow.totalMinor > 0,
      totalMinor: spendNow.applies ? measure(ctx, spendNow.totalMinor, spendBefore?.applies ? spendBefore.totalMinor : null) : null,
      costPerLeadMinor: spendNow.totalMinor > 0 && fundedLeads > 0 ? Math.round(spendNow.totalMinor / fundedLeads) : null,
      entries: spendNow.entries,
      note: !spendNow.applies
        ? 'Ad spend is recorded per source and campaign, so it cannot be split by agent, team or project: clear those filters to see cost per lead.'
        : spendNow.totalMinor > 0
          ? 'Cost per lead = recorded ad spend in the period / leads from the sources that have spend recorded. Each spend entry is spread evenly over its days.'
          : 'No ad spend is recorded for this period. Add it under Ad spend to see cost per lead.',
    },
    attribution: {
      leadsWithSource: now.leads - unattributedBySource,
      leadsWithoutSource: unattributedBySource,
      leadsWithCampaign: now.tagged,
      leadsWithoutCampaign: now.leads - now.tagged,
      note: 'Revenue is the agreed price of confirmed bookings of the leads in each row. Leads without a source or campaign tag cannot be attributed.',
    },
    bySource,
    campaigns: {
      data: campaignRows.map((r) => row(r._id, r, campaignSpendOf(r._id))),
      meta: { page, limit, total, totalPages: Math.max(Math.ceil(total / limit), 1), hasNext: page * limit < total, hasPrev: page > 1 },
    },
  };
}

const money = (minor) => (minor == null ? '' : Math.round(minor) / 100);
const cols = ['Leads', 'Won', 'Leads booked', 'Lead-to-booking %', 'Booked value', 'Ad spend', 'Cost per lead', 'Cost per booking'];
const cells = (r) => [r.leads, r.won, r.booked, r.bookingConversion ?? '', money(r.bookedValueMinor), r.spendMinor == null ? 'Not recorded' : money(r.spendMinor), r.costPerLeadMinor == null ? '' : money(r.costPerLeadMinor), r.costPerBookingMinor == null ? '' : money(r.costPerBookingMinor)];

export function marketingTables(r, { allCampaigns } = {}) {
  return [
    { title: 'Leads by source', columns: ['Source', ...cols], rows: r.bySource.map((s) => [s.name, ...cells(s)]) },
    { title: 'Leads by campaign', columns: ['Campaign', ...cols], rows: (allCampaigns ?? r.campaigns.data).map((c) => [c.name, ...cells(c)]) },
  ];
}

/** Every campaign row (no paging) for an export. */
export async function allCampaignRows(ctx) {
  const canBook = ctx.can('booking:view');
  const { current } = windows(ctx);
  const rows = await Lead.aggregate([
    { $match: leadFilter(ctx, [createdIn(current)]) },
    { $addFields: { campaign: { $ifNull: ['$campaignName', '$attribution.utmCampaign'] } } },
    { $match: { campaign: { $type: 'string', $ne: '' } } },
    ...bookingStages(ctx, canBook),
    groupStage('$campaign'),
    { $sort: { leads: -1, _id: 1 } },
    { $limit: 5000 },
  ]);
  const spend = await spendInWindow(ctx, current);
  return rows.map((r) => row(r._id, r, spend.byCampaign.get(String(r._id).toLowerCase())));
}
