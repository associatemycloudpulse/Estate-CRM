// Extra Insights figures: revenue over time, follow-up activity by weekday and time, target achievement, and leads by
// location. Every figure is a MongoDB aggregation over the caller's data scope. A section whose module the role may not
// view (payments, site visits) is `null` rather than invented, the same rule the dashboard follows.
//
// "Target achievement" uses what was actually scheduled or due in the period as the target (instalments due, follow-ups
// due, visits scheduled). There is no separate target setting, so nothing here is a made-up goal.
import { hasPermission } from '../../helpers/permissions.helper.js';
import { bookingScopeFilter } from '../bookings/booking.shared.js';
import { FollowUp } from '../follow-ups/follow-up.model.js';
import { followUpScopeFilter } from '../follow-ups/follow-ups.service.js';
import { Lead } from '../leads/lead.model.js';
import { leadScopeFilter } from '../leads/lead.shared.js';
import { Payment } from '../payments/payment.model.js';
import { getSettingsDocument } from '../settings/company-settings.service.js';
import { SiteVisit } from '../site-visits/site-visit.model.js';
import { visitScopeFilter } from '../site-visits/site-visits.service.js';
import { lastDayKeys } from '../dashboard/dashboard.service.js';
import { resolveRange } from './reports.service.js';

const DAY = 24 * 60 * 60 * 1000;
/** Up to this many days the revenue chart shows one point per day; beyond it, one per month. */
const DAILY_LIMIT_DAYS = 62;
/** Follow-up activity is grouped in 3-hour slots: 00-03, 03-06, ... 21-24. */
const SLOT_HOURS = 3;
const TOP_LOCATIONS = 12;

/** Local YYYY-MM keys from the month of `from` to the month of the last instant before `to`. */
function monthKeys(from, to, timeZone) {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit' });
  const [startYear, startMonth] = fmt.format(from).split('-').map(Number);
  const [endYear, endMonth] = fmt.format(new Date(to.getTime() - 1)).split('-').map(Number);
  const keys = [];
  for (let y = startYear, m = startMonth; y < endYear || (y === endYear && m <= endMonth); m += 1) {
    if (m > 12) {
      y += 1;
      m = 1;
    }
    keys.push(`${y}-${String(m).padStart(2, '0')}`);
  }
  return keys;
}

const percent = (achieved, target) => (target > 0 ? Math.min(Math.round((achieved / target) * 1000) / 10, 100) : null);

async function revenueSection({ req, from, to, timeZone, bucket, keys }) {
  const rows = await Payment.aggregate([
    { $match: bookingScopeFilter(req) },
    { $unwind: '$transactions' },
    { $match: { 'transactions.voided': { $ne: true }, 'transactions.paidAt': { $gte: from, $lt: to } } },
    {
      $group: {
        _id: {
          key: { $dateToString: { format: bucket === 'month' ? '%Y-%m' : '%Y-%m-%d', date: '$transactions.paidAt', timezone: timeZone } },
          kind: '$transactions.kind',
        },
        amountMinor: { $sum: '$transactions.amountMinor' },
        count: { $sum: 1 },
      },
    },
  ]);
  const byKey = new Map(keys.map((key) => [key, { key, paymentsMinor: 0, refundsMinor: 0, count: 0 }]));
  for (const r of rows) {
    const point = byKey.get(r._id.key);
    if (!point) continue;
    if (r._id.kind === 'refund') point.refundsMinor += r.amountMinor;
    else point.paymentsMinor += r.amountMinor;
    point.count += r.count;
  }
  const series = keys.map((key) => {
    const p = byKey.get(key);
    return { ...p, amountMinor: p.paymentsMinor - p.refundsMinor };
  });
  return { bucket, series, totalMinor: series.reduce((s, p) => s + p.amountMinor, 0), transactions: series.reduce((s, p) => s + p.count, 0) };
}

async function followUpSection({ req, from, to, timeZone }) {
  const rows = await FollowUp.aggregate([
    { $match: { $and: [followUpScopeFilter(req), { dueAt: { $gte: from, $lt: to }, status: { $ne: 'cancelled' } }] } },
    {
      $group: {
        _id: {
          day: { $dayOfWeek: { date: '$dueAt', timezone: timeZone } }, // 1 = Sunday ... 7 = Saturday
          slot: { $floor: { $divide: [{ $hour: { date: '$dueAt', timezone: timeZone } }, SLOT_HOURS] } },
        },
        total: { $sum: 1 },
        completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
      },
    },
  ]);
  // Monday first. `day` is 0 = Monday ... 6 = Sunday.
  const cells = rows.map((r) => ({ day: (r._id.day + 5) % 7, slot: r._id.slot, total: r.total, completed: r.completed }));
  return {
    slotHours: SLOT_HOURS,
    total: cells.reduce((s, c) => s + c.total, 0),
    completed: cells.reduce((s, c) => s + c.completed, 0),
    cells,
  };
}

async function targetsSection({ req, from, to, canPay, canVisit }) {
  const dueFilter = { $and: [followUpScopeFilter(req), { dueAt: { $gte: from, $lt: to }, status: { $ne: 'cancelled' } }] };
  const [followUps, collection, visits] = await Promise.all([
    FollowUp.aggregate([{ $match: dueFilter }, { $group: { _id: null, target: { $sum: 1 }, achieved: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } } } }]),
    canPay
      ? Payment.aggregate([
          { $match: { ...bookingScopeFilter(req), dueDate: { $gte: from, $lt: to }, 'waived.at': { $exists: false } } },
          // Money still owed counts against the target; an instalment never counts for more than its own amount.
          {
            $group: {
              _id: null,
              target: { $sum: '$amountMinor' },
              achieved: { $sum: { $min: ['$amountMinor', { $max: [0, { $subtract: ['$paidMinor', '$refundedMinor'] }] }] } },
              count: { $sum: 1 },
            },
          },
        ])
      : [],
    canVisit
      ? SiteVisit.aggregate([
          { $match: { $and: [visitScopeFilter(req), { scheduledAt: { $gte: from, $lt: to }, status: { $ne: 'cancelled' } }] } },
          { $group: { _id: null, target: { $sum: 1 }, achieved: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } } } },
        ])
      : [],
  ]);
  const shape = (row) => ({ target: row?.target ?? 0, achieved: row?.achieved ?? 0, percent: percent(row?.achieved ?? 0, row?.target ?? 0) });
  return {
    followUps: shape(followUps[0]),
    collection: canPay ? { ...shape(collection[0]), count: collection[0]?.count ?? 0 } : null,
    siteVisits: canVisit ? shape(visits[0]) : null,
  };
}

async function locationSection({ req, from, to }) {
  const rows = await Lead.aggregate([
    { $match: { $and: [leadScopeFilter(req), { archivedAt: null }, { createdAt: { $gte: from, $lt: to } }] } },
    // Same city written two ways ("pune", "Pune ") is one place.
    { $addFields: { place: { $trim: { input: { $ifNull: ['$location.city', ''] } } } } },
    { $group: { _id: { $toLower: '$place' }, name: { $first: '$place' }, count: { $sum: 1 }, won: { $sum: { $cond: [{ $eq: ['$stageCategory', 'won'] }, 1, 0] } } } },
    { $sort: { count: -1 } },
  ]);
  const named = rows.filter((r) => r._id !== '');
  const unspecified = rows.find((r) => r._id === '')?.count ?? 0;
  const items = named.slice(0, TOP_LOCATIONS).map((r) => ({ name: r.name, count: r.count, won: r.won }));
  const rest = named.slice(TOP_LOCATIONS);
  return {
    items,
    otherLocations: rest.length,
    otherCount: rest.reduce((s, r) => s + r.count, 0),
    unspecified,
    total: rows.reduce((s, r) => s + r.count, 0),
  };
}

export async function getInsights({ req, query }) {
  const settings = await getSettingsDocument(req.companyId);
  const timeZone = settings.timezone;
  const { from, to } = resolveRange(query);
  const can = (permission) => hasPermission(req.permissions, permission);
  const canPay = can('payment:view');
  const canVisit = can('sitevisit:view');

  const days = Math.max(Math.ceil((to - from) / DAY), 1);
  const bucket = days > DAILY_LIMIT_DAYS ? 'month' : 'day';
  const keys = bucket === 'month' ? monthKeys(from, to, timeZone) : lastDayKeys(days, timeZone, new Date(to.getTime() - 1));

  const [revenue, followUpActivity, targets, locations] = await Promise.all([
    canPay ? revenueSection({ req, from, to, timeZone, bucket, keys }) : null,
    followUpSection({ req, from, to, timeZone }),
    targetsSection({ req, from, to, canPay, canVisit }),
    locationSection({ req, from, to }),
  ]);
  return { range: { from, to }, revenue, followUpActivity, targets, locations };
}
