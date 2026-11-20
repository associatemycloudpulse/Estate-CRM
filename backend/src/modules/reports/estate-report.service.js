// Real-estate reports: enquiries, site visits and bookings per project, inventory status, booking value, payment
// collections, pending and overdue instalments. A section the role may not view (inventory, visits, bookings, payments) is
// `null`, never zero. Instalment rules, so the numbers can be checked against the Payments screen:
//   outstanding = instalment amount - (paid - refunded), never below 0; waived instalments are left out;
//   overdue     = outstanding > 0 and the due date has passed;  pending = outstanding > 0 and not yet due.
import { Booking } from '../bookings/booking.model.js';
import { Lead } from '../leads/lead.model.js';
import { Payment } from '../payments/payment.model.js';
import { bookingScopeFilter } from '../bookings/booking.shared.js';
import { Project } from '../projects/project.model.js';
import { Property, PROPERTY_STATUSES } from '../properties/property.model.js';
import { SiteVisit } from '../site-visits/site-visit.model.js';
import { bookingFilter, createdIn, describeContext, leadFilter, leadLinkStages, measure, oid, ownedFilter, pageOf, visitFilter, windows } from './report-base.js';

const confirmedIn = (w) => ({ status: 'confirmed', 'confirmation.confirmedAt': { $gte: w.from, $lt: w.to } });

const outstandingExpr = {
  $max: [0, { $subtract: ['$amountMinor', { $subtract: ['$paidMinor', '$refundedMinor'] }] }],
};

/** Payment documents narrowed by agent / team / source / campaign (they hold `leadId`) and by project (via the booking). */
function paymentStages(ctx) {
  const stages = [...leadLinkStages(ctx, { teamOnLead: false })];
  if (ctx.f.projectId) {
    stages.push(
      {
        $lookup: {
          from: Booking.collection.name,
          localField: 'bookingId',
          foreignField: '_id',
          pipeline: [{ $match: { projectId: oid(ctx.f.projectId) } }, { $project: { _id: 1 } }],
          as: '_booking',
        },
      },
      { $match: { '_booking.0': { $exists: true } } },
      { $project: { _booking: 0 } },
    );
  }
  return stages;
}

const paymentMatch = (ctx, extra = {}) => ({ $and: [ownedFilter(ctx, bookingScopeFilter(ctx.req), 'agentId'), { 'waived.at': { $exists: false } }, extra] });

async function collections(ctx, w) {
  const rows = await Payment.aggregate([
    { $match: paymentMatch(ctx) },
    ...paymentStages(ctx),
    { $unwind: '$transactions' },
    { $match: { 'transactions.voided': { $ne: true }, 'transactions.paidAt': { $gte: w.from, $lt: w.to } } },
    { $group: { _id: '$transactions.kind', amountMinor: { $sum: '$transactions.amountMinor' }, count: { $sum: 1 } } },
  ]);
  const paid = rows.find((r) => r._id !== 'refund');
  const refunded = rows.find((r) => r._id === 'refund');
  return { paymentsMinor: paid?.amountMinor ?? 0, refundsMinor: refunded?.amountMinor ?? 0, netMinor: (paid?.amountMinor ?? 0) - (refunded?.amountMinor ?? 0), transactions: (paid?.count ?? 0) + (refunded?.count ?? 0) };
}

async function instalments(ctx, now) {
  const rows = await Payment.aggregate([
    { $match: paymentMatch(ctx, { status: { $ne: 'refunded' } }) },
    ...paymentStages(ctx),
    { $addFields: { outstanding: outstandingExpr } },
    { $match: { outstanding: { $gt: 0 } } },
    { $group: { _id: { $cond: [{ $lt: ['$dueDate', now] }, 'overdue', 'pending'] }, count: { $sum: 1 }, outstandingMinor: { $sum: '$outstanding' }, oldest: { $min: '$dueDate' } } },
  ]);
  const pick = (k) => rows.find((r) => r._id === k);
  const shape = (r) => ({ count: r?.count ?? 0, outstandingMinor: r?.outstandingMinor ?? 0, oldestDueDate: r?.oldest ?? null });
  return { pending: shape(pick('pending')), overdue: shape(pick('overdue')) };
}

async function bookedValue(ctx, w) {
  const rows = await Booking.aggregate([
    { $match: bookingFilter(ctx, [confirmedIn(w)]) },
    ...leadLinkStages(ctx, { teamOnLead: false }),
    { $group: { _id: null, count: { $sum: 1 }, valueMinor: { $sum: '$agreedPriceMinor' } } },
  ]);
  return { count: rows[0]?.count ?? 0, valueMinor: rows[0]?.valueMinor ?? 0 };
}

export async function getEstateReport(ctx) {
  const { current, previous } = windows(ctx);
  const canBook = ctx.can('booking:view');
  const canVisit = ctx.can('sitevisit:view');
  const canPay = ctx.can('payment:view');
  const canInventory = ctx.can('property:view') || ctx.can('project:view');
  const now = new Date();
  const projectIdFilter = ctx.f.projectId ? { _id: oid(ctx.f.projectId) } : {};

  const [projects, enquiryRows, visitRows, bookingRows, inventoryRows, booked, bookedBefore, collected, collectedBefore, due] = await Promise.all([
    Project.find({ companyId: ctx.req.companyId, ...projectIdFilter }).select('name').sort({ name: 1 }).limit(1000).lean(),
    Lead.aggregate([
      { $match: leadFilter(ctx, [createdIn(current)]) },
      { $unwind: '$interestedProjectIds' },
      ...(ctx.f.projectId ? [{ $match: { interestedProjectIds: oid(ctx.f.projectId) } }] : []),
      { $group: { _id: '$interestedProjectIds', count: { $sum: 1 } } },
    ]),
    canVisit
      ? SiteVisit.aggregate([
          { $match: visitFilter(ctx, [{ scheduledAt: { $gte: current.from, $lt: current.to }, status: { $ne: 'cancelled' } }, ...(ctx.f.projectId ? [{ projectId: oid(ctx.f.projectId) }] : [])]) },
          ...leadLinkStages(ctx, { teamOnLead: false }),
          { $group: { _id: '$projectId', scheduled: { $sum: 1 }, completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } } } },
        ])
      : [],
    canBook
      ? Booking.aggregate([
          { $match: bookingFilter(ctx, [confirmedIn(current)]) },
          ...leadLinkStages(ctx, { teamOnLead: false }),
          { $group: { _id: '$projectId', count: { $sum: 1 }, valueMinor: { $sum: '$agreedPriceMinor' } } },
        ])
      : [],
    canInventory
      ? Property.aggregate([
          { $match: { companyId: ctx.req.companyId, archivedAt: null, ...(ctx.f.projectId ? { projectId: oid(ctx.f.projectId) } : {}) } },
          { $group: { _id: { projectId: '$projectId', status: '$status' }, units: { $sum: 1 }, valueMinor: { $sum: '$priceMinor' } } },
        ])
      : [],
    canBook ? bookedValue(ctx, current) : null,
    canBook && ctx.compareOn ? bookedValue(ctx, previous) : null,
    canPay ? collections(ctx, current) : null,
    canPay && ctx.compareOn ? collections(ctx, previous) : null,
    canPay ? instalments(ctx, now) : null,
  ]);

  const byEnq = new Map(enquiryRows.map((r) => [String(r._id), r.count]));
  const byVisit = new Map(visitRows.map((r) => [String(r._id), r]));
  const byBook = new Map(bookingRows.map((r) => [String(r._id), r]));
  const inv = new Map();
  for (const r of inventoryRows) {
    const key = String(r._id.projectId ?? 'none');
    const o = inv.get(key) ?? Object.fromEntries(PROPERTY_STATUSES.map((s) => [s, 0]));
    o[r._id.status] = r.units;
    o.total = (o.total ?? 0) + r.units;
    o.valueMinor = (o.valueMinor ?? 0) + r.valueMinor;
    inv.set(key, o);
  }

  const rowsOf = [...projects.map((p) => ({ id: String(p._id), name: p.name }))];
  const known = new Set(rowsOf.map((r) => r.id));
  if (!ctx.f.projectId && [...byBook.keys(), ...byVisit.keys()].some((k) => k !== 'null' && !known.has(k))) {
    // A booking or visit whose project is missing from the list (for example archived) still shows up, so totals reconcile.
    for (const k of new Set([...byBook.keys(), ...byVisit.keys()])) if (k !== 'null' && !known.has(k)) rowsOf.push({ id: k, name: 'Archived project' });
  }
  if (!ctx.f.projectId && (byBook.has('null') || byVisit.has('null'))) rowsOf.push({ id: 'null', name: 'No project' });

  const projectRows = rowsOf.map((p) => {
    const v = byVisit.get(p.id);
    const b = byBook.get(p.id);
    const i = inv.get(p.id);
    return {
      projectId: p.id === 'null' ? null : p.id,
      name: p.name,
      enquiries: byEnq.get(p.id) ?? 0,
      visitsScheduled: canVisit ? (v?.scheduled ?? 0) : null,
      visitsCompleted: canVisit ? (v?.completed ?? 0) : null,
      bookings: canBook ? (b?.count ?? 0) : null,
      bookingValueMinor: canBook ? (b?.valueMinor ?? 0) : null,
      inventory: canInventory ? (i ?? { ...Object.fromEntries(PROPERTY_STATUSES.map((s) => [s, 0])), total: 0, valueMinor: 0 }) : null,
    };
  });

  const inventoryTotals = canInventory
    ? PROPERTY_STATUSES.reduce((acc, s) => ({ ...acc, [s]: projectRows.reduce((n, p) => n + (p.inventory?.[s] ?? 0), 0) }), { total: projectRows.reduce((n, p) => n + (p.inventory?.total ?? 0), 0) })
    : null;

  const projectPage = pageOf(ctx, projectRows); // totals and inventory use every project; only the table is paged
  return {
    kind: 'estate',
    ...describeContext(ctx),
    totals: {
      enquiries: projectRows.reduce((n, p) => n + p.enquiries, 0),
      visitsCompleted: canVisit ? projectRows.reduce((n, p) => n + p.visitsCompleted, 0) : null,
      bookings: canBook ? measure(ctx, booked.count, bookedBefore?.count ?? null) : null,
      bookingValueMinor: canBook ? measure(ctx, booked.valueMinor, bookedBefore?.valueMinor ?? null) : null,
      collectedMinor: canPay ? measure(ctx, collected.netMinor, collectedBefore?.netMinor ?? null) : null,
    },
    inventory: inventoryTotals,
    payments: canPay ? { collected, pending: due.pending, overdue: due.overdue } : null,
    projects: projectPage.rows,
    projectsMeta: projectPage.meta,
  };
}

const money = (minor) => (minor == null ? '' : Math.round(minor) / 100);
const blank = (v) => (v == null ? '' : v);

export function estateTables(r) {
  const tables = [
    {
      title: 'Projects',
      columns: ['Project', 'Enquiries', 'Site visits scheduled', 'Site visits completed', 'Bookings', 'Booking value', 'Units', 'Available', 'Reserved', 'Booked', 'Sold', 'Unavailable'],
      rows: r.projects.map((p) => [p.name, p.enquiries, blank(p.visitsScheduled), blank(p.visitsCompleted), blank(p.bookings), money(p.bookingValueMinor), blank(p.inventory?.total), blank(p.inventory?.available), blank(p.inventory?.reserved), blank(p.inventory?.booked), blank(p.inventory?.sold), blank(p.inventory?.unavailable)]),
    },
  ];
  if (r.payments) {
    tables.push({
      title: 'Payments',
      columns: ['Measure', 'Count', 'Amount'],
      rows: [
        ['Collected in period (net of refunds)', r.payments.collected.transactions, money(r.payments.collected.netMinor)],
        ['Pending instalments (not yet due)', r.payments.pending.count, money(r.payments.pending.outstandingMinor)],
        ['Overdue instalments', r.payments.overdue.count, money(r.payments.overdue.outstandingMinor)],
      ],
    });
  }
  return tables;
}
