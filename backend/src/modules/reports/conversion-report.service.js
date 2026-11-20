// Conversion analytics: how many of the leads created in the period reached each pipeline stage, the conversion between
// each pair of neighbouring stages, and where the drop-off is.
//
// A lead "reached" a stage when it entered that stage OR any later one (a lead moved straight from Contacted to Qualified
// has still passed Interested only in the sense of being further along, so it counts as reaching Interested). The data
// comes from the stage history (every move is recorded) plus the lead's current stage. Lost and Cancelled are not steps
// in the ladder; a lead lost at Interested still counts as having reached Interested.
// Overall lead-to-booking = leads with a confirmed booking / leads created in the period (booking figures need booking:view).
import { Booking } from '../bookings/booking.model.js';
import { bookingScopeFilter } from '../bookings/booking.shared.js';
import { Lead } from '../leads/lead.model.js';
import { LeadStageHistory } from '../leads/lead-stage-history.model.js';
import { createdIn, describeContext, leadFilter, measure, pct, windows } from './report-base.js';

/** Stages of the happy path in pipeline order: every open stage, then Won. */
export function ladderOf(settings) {
  const stages = [...settings.pipelineStages].filter((s) => s.active !== false).sort((a, b) => a.order - b.order);
  const open = stages.filter((s) => s.category === 'open');
  const won = stages.find((s) => s.category === 'won');
  return [...open, ...(won ? [won] : [])].map((s) => ({ key: s.key, name: s.name }));
}

async function reachedCounts(ctx, w, ladder) {
  const keys = ladder.map((s) => s.key);
  const rows = await Lead.aggregate([
    { $match: leadFilter(ctx, [createdIn(w)]) },
    {
      $lookup: {
        from: LeadStageHistory.collection.name,
        localField: '_id',
        foreignField: 'leadId',
        pipeline: [{ $match: { companyId: ctx.req.companyId } }, { $project: { toStageKey: 1 } }],
        as: '_history',
      },
    },
    {
      $addFields: {
        reachedIndex: {
          $max: {
            $concatArrays: [
              { $map: { input: '$_history', as: 'h', in: { $indexOfArray: [keys, '$$h.toStageKey'] } } },
              [{ $indexOfArray: [keys, '$stageKey'] }],
              [0], // every lead starts in the first stage
            ],
          },
        },
      },
    },
    { $group: { _id: '$reachedIndex', count: { $sum: 1 } } },
  ]);
  const perIndex = new Array(keys.length).fill(0);
  for (const r of rows) if (r._id >= 0 && r._id < keys.length) perIndex[r._id] += r.count;
  // reached[i] = leads whose furthest stage is i or later.
  const reached = perIndex.map((_, i) => perIndex.slice(i).reduce((a, b) => a + b, 0));
  return { reached, cohort: reached[0] ?? 0 };
}

async function bookedLeads(ctx, w) {
  const rows = await Lead.aggregate([
    { $match: leadFilter(ctx, [createdIn(w)]) },
    {
      $lookup: {
        from: Booking.collection.name,
        localField: '_id',
        foreignField: 'leadId',
        pipeline: [{ $match: { $and: [bookingScopeFilter(ctx.req), { status: 'confirmed' }] } }, { $limit: 1 }, { $project: { _id: 1 } }],
        as: '_b',
      },
    },
    { $match: { '_b.0': { $exists: true } } },
    { $count: 'n' },
  ]);
  return rows[0]?.n ?? 0;
}

export async function getConversionReport(ctx) {
  const { current, previous } = windows(ctx);
  const ladder = ladderOf(ctx.settings);
  const canBook = ctx.can('booking:view');

  const [now, before, booked, bookedBefore] = await Promise.all([
    reachedCounts(ctx, current, ladder),
    ctx.compareOn ? reachedCounts(ctx, previous, ladder) : null,
    canBook ? bookedLeads(ctx, current) : null,
    canBook && ctx.compareOn ? bookedLeads(ctx, previous) : null,
  ]);

  const steps = [];
  for (let i = 0; i < ladder.length - 1; i += 1) {
    const entered = now.reached[i];
    const advanced = now.reached[i + 1];
    const prevRate = before && before.reached[i] > 0 ? pct(before.reached[i + 1], before.reached[i]) : null;
    const rate = pct(advanced, entered);
    steps.push({
      from: ladder[i].name,
      fromKey: ladder[i].key,
      to: ladder[i + 1].name,
      toKey: ladder[i + 1].key,
      reachedFrom: entered,
      reachedTo: advanced,
      conversionRate: rate,
      previousRate: prevRate,
      dropOff: entered - advanced,
      dropOffRate: entered > 0 ? Math.round((1 - advanced / entered) * 1000) / 10 : null,
    });
  }

  const funnel = ladder.map((s, i) => ({ key: s.key, name: s.name, reached: now.reached[i], shareOfLeads: pct(now.reached[i], now.cohort) }));
  const worst = [...steps].filter((s) => s.reachedFrom > 0).sort((a, b) => b.dropOffRate - a.dropOffRate)[0] ?? null;
  const won = now.reached[ladder.length - 1] ?? 0;

  return {
    kind: 'conversion',
    ...describeContext(ctx),
    cohort: measure(ctx, now.cohort, before?.cohort ?? null),
    funnel,
    steps,
    biggestDropOff: worst ? { from: worst.from, to: worst.to, dropOffRate: worst.dropOffRate, lost: worst.dropOff } : null,
    overall: {
      leads: now.cohort,
      reachedWon: won,
      leadToWonRate: pct(won, now.cohort),
      leadsBooked: canBook ? booked : null,
      leadToBookingRate: canBook ? pct(booked, now.cohort) : null,
      previousLeadToBookingRate: canBook && bookedBefore != null && before?.cohort ? pct(bookedBefore, before.cohort) : null,
    },
  };
}

export function conversionTables(r) {
  return [
    { title: 'Funnel', columns: ['Stage', 'Leads that reached it', '% of leads created'], rows: r.funnel.map((f) => [f.name, f.reached, f.shareOfLeads ?? '']) },
    {
      title: 'Stage-to-stage conversion',
      columns: ['From', 'To', 'Reached from', 'Reached to', 'Conversion %', 'Drop-off (leads)', 'Drop-off %'],
      rows: r.steps.map((s) => [s.from, s.to, s.reachedFrom, s.reachedTo, s.conversionRate ?? '', s.dropOff, s.dropOffRate ?? '']),
    },
    {
      title: 'Overall',
      columns: ['Measure', 'Value'],
      rows: [
        ['Leads created', r.overall.leads],
        ['Reached Won', r.overall.reachedWon],
        ['Lead to Won %', r.overall.leadToWonRate ?? ''],
        ['Leads with a confirmed booking', r.overall.leadsBooked ?? ''],
        ['Lead to booking %', r.overall.leadToBookingRate ?? ''],
      ],
    },
  ];
}
