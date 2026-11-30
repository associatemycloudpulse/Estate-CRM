// Agent and team reports: lead count, conversion, response time, follow-up completion and overdue, workload, site visits
// completed and booking performance. One row per agent and one per team (an agent's team rolls their numbers up).
// Conversion = won / leads created in the period, counted per lead owner, the same rule the Agent Performance page uses.
// Visit and booking figures are null for roles that may not view those modules, rather than a made-up zero.
import { Booking } from '../bookings/booking.model.js';
import { FollowUp } from '../follow-ups/follow-up.model.js';
import { Lead } from '../leads/lead.model.js';
import { SiteVisit } from '../site-visits/site-visit.model.js';
import { User } from '../users/user.model.js';
import { withoutSuperAdmin } from '../users/hidden-users.js';
import { bookingFilter, createdIn, describeContext, followUpFilter, leadFilter, leadLinkStages, measure, pageOf, pct, round1, visitFilter, windows } from './report-base.js';

const NO_TEAM = 'No team';

async function leadsByOwner(ctx, w) {
  return Lead.aggregate([
    { $match: leadFilter(ctx, [createdIn(w), { ownerId: { $ne: null } }]) },
    {
      $group: {
        _id: '$ownerId',
        leads: { $sum: 1 },
        contacted: { $sum: { $cond: [{ $gt: ['$firstContactedAt', null] }, 1, 0] } },
        won: { $sum: { $cond: [{ $eq: ['$stageCategory', 'won'] }, 1, 0] } },
        lost: { $sum: { $cond: [{ $eq: ['$stageCategory', 'lost'] }, 1, 0] } },
        responseMs: { $sum: { $cond: [{ $gt: ['$firstContactedAt', null] }, { $subtract: ['$firstContactedAt', '$createdAt'] }, 0] } },
        responded: { $sum: { $cond: [{ $gt: ['$firstContactedAt', null] }, 1, 0] } },
      },
    },
  ]);
}

const openByOwner = (ctx) =>
  Lead.aggregate([
    { $match: leadFilter(ctx, [{ stageCategory: 'open' }, { ownerId: { $ne: null } }]) },
    { $group: { _id: '$ownerId', open: { $sum: 1 }, hot: { $sum: { $cond: [{ $eq: ['$priority', 'hot'] }, 1, 0] } } } },
  ]);

const followUpsDue = (ctx, w) =>
  FollowUp.aggregate([
    { $match: followUpFilter(ctx, [{ dueAt: { $gte: w.from, $lt: w.to }, status: { $ne: 'cancelled' } }]) },
    ...leadLinkStages(ctx, { teamOnLead: false }),
    { $group: { _id: '$ownerId', due: { $sum: 1 }, done: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } } } },
  ]);

const followUpsOverdue = (ctx, now) =>
  FollowUp.aggregate([
    { $match: followUpFilter(ctx, [{ status: 'pending', dueAt: { $lt: now } }]) },
    ...leadLinkStages(ctx, { teamOnLead: false }),
    { $group: { _id: '$ownerId', n: { $sum: 1 } } },
  ]);

const visitsByAgent = (ctx, w) =>
  SiteVisit.aggregate([
    { $match: visitFilter(ctx, [{ scheduledAt: { $gte: w.from, $lt: w.to }, status: { $ne: 'cancelled' } }]) },
    ...leadLinkStages(ctx, { teamOnLead: false }),
    { $group: { _id: '$agentId', scheduled: { $sum: 1 }, completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } } } },
  ]);

const bookingsByAgent = (ctx, w) =>
  Booking.aggregate([
    { $match: bookingFilter(ctx, [{ status: 'confirmed', 'confirmation.confirmedAt': { $gte: w.from, $lt: w.to } }]) },
    ...leadLinkStages(ctx, { teamOnLead: false }),
    { $group: { _id: '$agentId', bookings: { $sum: 1 }, valueMinor: { $sum: '$agreedPriceMinor' } } },
  ]);

const toMap = (rows) => new Map(rows.map((r) => [String(r._id), r]));

/** Totals for one window, used for the period-over-period comparison. */
async function windowTotals(ctx, w, { canVisit, canBook }) {
  const [leadRows, doneRows, visitRows, bookRows] = await Promise.all([
    leadsByOwner(ctx, w),
    followUpsDue(ctx, w),
    canVisit ? visitsByAgent(ctx, w) : [],
    canBook ? bookingsByAgent(ctx, w) : [],
  ]);
  const sum = (rows, key) => rows.reduce((s, r) => s + (r[key] ?? 0), 0);
  const leads = sum(leadRows, 'leads');
  const won = sum(leadRows, 'won');
  return {
    leads,
    won,
    conversionRate: pct(won, leads) ?? 0,
    followUpsDue: sum(doneRows, 'due'),
    followUpsDone: sum(doneRows, 'done'),
    visitsCompleted: sum(visitRows, 'completed'),
    bookings: sum(bookRows, 'bookings'),
    bookingValueMinor: sum(bookRows, 'valueMinor'),
  };
}

export async function getTeamReport(ctx) {
  const { current, previous } = windows(ctx);
  const canVisit = ctx.can('sitevisit:view');
  const canBook = ctx.can('booking:view');
  const now = new Date();

  const [leadRows, openRows, dueRows, overdueRows, visitRows, bookRows, nowTotals, beforeTotals] = await Promise.all([
    leadsByOwner(ctx, current),
    openByOwner(ctx),
    followUpsDue(ctx, current),
    followUpsOverdue(ctx, now),
    canVisit ? visitsByAgent(ctx, current) : [],
    canBook ? bookingsByAgent(ctx, current) : [],
    windowTotals(ctx, current, { canVisit, canBook }),
    ctx.compareOn ? windowTotals(ctx, previous, { canVisit, canBook }) : null,
  ]);

  const byLead = toMap(leadRows);
  const byOpen = toMap(openRows);
  const byDue = toMap(dueRows);
  const byOverdue = toMap(overdueRows);
  const byVisit = toMap(visitRows);
  const byBook = toMap(bookRows);
  const ids = new Set([...leadRows, ...openRows, ...dueRows, ...overdueRows, ...visitRows, ...bookRows].map((r) => String(r._id)));

  const users = await User.find({ _id: { $in: [...ids] }, companyId: ctx.req.companyId, ...(await withoutSuperAdmin(ctx.req.companyId)) })
    .select('name teamId assignment')
    .populate({ path: 'teamId', select: 'name' })
    .lean();

  const agents = users
    .map((u) => {
      const id = String(u._id);
      const l = byLead.get(id);
      const o = byOpen.get(id);
      const d = byDue.get(id);
      const v = byVisit.get(id);
      const b = byBook.get(id);
      const leads = l?.leads ?? 0;
      const capacity = u.assignment?.maxOpenLeads ?? null;
      const open = o?.open ?? 0;
      return {
        userId: id,
        name: u.name,
        teamId: u.teamId?._id ? String(u.teamId._id) : null,
        teamName: u.teamId?.name ?? NO_TEAM,
        leads,
        contacted: l?.contacted ?? 0,
        won: l?.won ?? 0,
        lost: l?.lost ?? 0,
        conversionRate: pct(l?.won ?? 0, leads) ?? 0,
        avgResponseMinutes: l?.responded ? Math.round(l.responseMs / l.responded / 60000) : null,
        followUpsDue: d?.due ?? 0,
        followUpsDone: d?.done ?? 0,
        followUpCompletionRate: pct(d?.done ?? 0, d?.due ?? 0),
        followUpsOverdue: byOverdue.get(id)?.n ?? 0,
        openLeads: open,
        hotLeads: o?.hot ?? 0,
        capacity,
        utilization: capacity ? Math.min(Math.round((open / capacity) * 100), 100) : null,
        visitsCompleted: canVisit ? (v?.completed ?? 0) : null,
        visitsScheduled: canVisit ? (v?.scheduled ?? 0) : null,
        bookings: canBook ? (b?.bookings ?? 0) : null,
        bookingValueMinor: canBook ? (b?.valueMinor ?? 0) : null,
      };
    })
    .sort((a, b) => b.won - a.won || b.leads - a.leads || a.name.localeCompare(b.name));

  // A team is the sum of its agents (an agent with no team falls under "No team").
  const teams = new Map();
  for (const a of agents) {
    const key = a.teamId ?? NO_TEAM;
    const t = teams.get(key) ?? { teamId: a.teamId, name: a.teamName, agents: 0, leads: 0, won: 0, lost: 0, followUpsDue: 0, followUpsDone: 0, followUpsOverdue: 0, openLeads: 0, visitsCompleted: canVisit ? 0 : null, bookings: canBook ? 0 : null, bookingValueMinor: canBook ? 0 : null };
    t.agents += 1;
    for (const k of ['leads', 'won', 'lost', 'followUpsDue', 'followUpsDone', 'followUpsOverdue', 'openLeads']) t[k] += a[k];
    if (canVisit) t.visitsCompleted += a.visitsCompleted;
    if (canBook) {
      t.bookings += a.bookings;
      t.bookingValueMinor += a.bookingValueMinor;
    }
    teams.set(key, t);
  }
  const teamRows = [...teams.values()]
    .map((t) => ({ ...t, conversionRate: pct(t.won, t.leads) ?? 0, followUpCompletionRate: pct(t.followUpsDone, t.followUpsDue) }))
    .sort((a, b) => b.won - a.won || b.leads - a.leads || a.name.localeCompare(b.name));

  const agentPage = pageOf(ctx, agents); // team rows and totals above were built from every agent; only the table is paged
  const m = (k) => measure(ctx, nowTotals[k], beforeTotals ? beforeTotals[k] : null);
  const responded = leadRows.reduce((s, r) => s + r.responded, 0);
  const responseMs = leadRows.reduce((s, r) => s + r.responseMs, 0);
  return {
    kind: 'team',
    ...describeContext(ctx),
    totals: {
      leads: m('leads'),
      won: m('won'),
      conversionRate: m('conversionRate'),
      followUpsDue: m('followUpsDue'),
      followUpsDone: m('followUpsDone'),
      followUpCompletionRate: pct(nowTotals.followUpsDone, nowTotals.followUpsDue),
      followUpsOverdue: overdueRows.reduce((s, r) => s + r.n, 0), // pending and past due right now
      avgResponseMinutes: responded ? round1(responseMs / responded / 60000) : null,
      visitsCompleted: canVisit ? m('visitsCompleted') : null,
      bookings: canBook ? m('bookings') : null,
      bookingValueMinor: canBook ? m('bookingValueMinor') : null,
    },
    agents: agentPage.rows,
    agentsMeta: agentPage.meta,
    teams: teamRows,
  };
}

const rate = (v) => (v == null ? '' : v);
const money = (minor) => (minor == null ? '' : Math.round(minor) / 100);

export function teamTables(r) {
  return [
    {
      title: 'Agents',
      columns: ['Agent', 'Team', 'Leads', 'Won', 'Lost', 'Conversion %', 'Avg response (min)', 'Follow-ups due', 'Follow-ups done', 'Completion %', 'Overdue now', 'Open leads', 'Capacity', 'Site visits completed', 'Bookings', 'Booking value'],
      rows: r.agents.map((a) => [a.name, a.teamName, a.leads, a.won, a.lost, a.conversionRate, rate(a.avgResponseMinutes), a.followUpsDue, a.followUpsDone, rate(a.followUpCompletionRate), a.followUpsOverdue, a.openLeads, rate(a.capacity), rate(a.visitsCompleted), rate(a.bookings), money(a.bookingValueMinor)]),
    },
    {
      title: 'Teams',
      columns: ['Team', 'Agents', 'Leads', 'Won', 'Lost', 'Conversion %', 'Follow-ups due', 'Follow-ups done', 'Completion %', 'Overdue now', 'Open leads', 'Site visits completed', 'Bookings', 'Booking value'],
      rows: r.teams.map((t) => [t.name, t.agents, t.leads, t.won, t.lost, t.conversionRate, t.followUpsDue, t.followUpsDone, rate(t.followUpCompletionRate), t.followUpsOverdue, t.openLeads, rate(t.visitsCompleted), rate(t.bookings), money(t.bookingValueMinor)]),
    },
  ];
}

