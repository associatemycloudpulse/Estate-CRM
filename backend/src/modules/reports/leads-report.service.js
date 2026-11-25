// Lead reports: totals, new leads, and leads by source, stage, priority, city, locality and project, unassigned and lost
// leads with their reasons. Every number is an aggregation over the caller's own data scope, so each figure can be traced
// to the lead list with the same filters (`listReportLeads` returns those records, paginated).
import { Lead } from '../leads/lead.model.js';
import { Project } from '../projects/project.model.js';
import { LeadSource } from '../settings/lead-source.model.js';
import { paginate } from '../../utils/pagination.js';
import { createdIn, describeContext, enteredIn, leadFilter, measure, pct, ranked, windows } from './report-base.js';

const TOP = 15;

const count = (filter) => Lead.countDocuments(filter);

async function grouped(filter, field, { unwind = false } = {}) {
  const pipeline = [{ $match: filter }];
  if (unwind) pipeline.push({ $unwind: `$${field}` });
  pipeline.push({ $group: { _id: `$${field}`, count: { $sum: 1 } } });
  return Lead.aggregate(pipeline);
}

/** Same city / locality written two ways ("pune", "Pune ") is one place. */
async function groupedPlace(filter, path) {
  const rows = await Lead.aggregate([
    { $match: filter },
    { $addFields: { place: { $trim: { input: { $ifNull: [`$${path}`, ''] } } } } },
    { $group: { _id: { $toLower: '$place' }, name: { $first: '$place' }, count: { $sum: 1 } } },
    { $sort: { count: -1 } },
  ]);
  const named = rows.filter((r) => r._id !== '');
  return {
    items: named.slice(0, TOP).map((r) => ({ name: r.name, count: r.count })),
    distinct: named.length,
    unspecified: rows.find((r) => r._id === '')?.count ?? 0,
  };
}

export async function getLeadsReport(ctx) {
  const { current, previous } = windows(ctx);
  const inCurrent = leadFilter(ctx, [createdIn(current)]);
  const inPrevious = leadFilter(ctx, [createdIn(previous)]);
  const lostIn = (w) => leadFilter(ctx, [{ stageCategory: 'lost' }, enteredIn(w)]);
  const wonIn = (w) => leadFilter(ctx, [{ stageCategory: 'won' }, enteredIn(w)]);

  const [total, newNow, newBefore, unassignedNow, unassignedAll, lostNow, lostBefore, wonNow, wonBefore] = await Promise.all([
    count(leadFilter(ctx)),
    count(inCurrent),
    ctx.compareOn ? count(inPrevious) : null,
    count(leadFilter(ctx, [{ ownerId: null }, createdIn(current)])),
    count(leadFilter(ctx, [{ ownerId: null }, { stageCategory: 'open' }])),
    count(lostIn(current)),
    ctx.compareOn ? count(lostIn(previous)) : null,
    count(wonIn(current)),
    ctx.compareOn ? count(wonIn(previous)) : null,
  ]);

  const [bySource, byStage, byPriority, byCity, byLocality, byProject, lostReasons, sources, projects] = await Promise.all([
    grouped(inCurrent, 'sourceId'),
    grouped(inCurrent, 'stageKey'),
    grouped(inCurrent, 'priority'),
    groupedPlace(inCurrent, 'location.city'),
    groupedPlace(inCurrent, 'location.locality'),
    grouped(inCurrent, 'interestedProjectIds', { unwind: true }),
    grouped(lostIn(current), 'lostReasonKey'),
    LeadSource.find({ companyId: ctx.req.companyId }).select('name').lean(),
    Project.find({ companyId: ctx.req.companyId }).select('name').lean(),
  ]);

  const sourceName = new Map(sources.map((s) => [String(s._id), s.name]));
  const projectName = new Map(projects.map((p) => [String(p._id), p.name]));
  const stageName = new Map(ctx.settings.pipelineStages.map((s) => [s.key, s.name]));
  const reasonName = new Map(ctx.settings.lostReasons.map((r) => [r.key, r.label]));
  const projectRows = ranked(byProject, projectName, 'Unknown project');
  const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : 'Not set');

  return {
    kind: 'leads',
    ...describeContext(ctx),
    totals: {
      total, // every active lead the caller can see, whatever its date
      new: measure(ctx, newNow, newBefore),
      won: measure(ctx, wonNow, wonBefore),
      lost: measure(ctx, lostNow, lostBefore),
      unassignedNew: unassignedNow, // created in the period and still without an owner
      unassignedOpen: unassignedAll, // all open leads without an owner right now
    },
    bySource: ranked(bySource, sourceName, 'No source'),
    byStage: ranked(byStage, stageName, 'Unknown'),
    byPriority: ranked(byPriority, new Map([['hot', 'Hot'], ['warm', 'Warm'], ['cold', 'Cold'], ['not_assessed', 'Not assessed']]), cap(null)),
    byCity,
    byLocality,
    byProject: { items: projectRows.slice(0, TOP), distinct: projectRows.length, note: 'A lead interested in several projects is counted once under each.' },
    lost: {
      total: lostNow,
      reasons: ranked(lostReasons, reasonName, 'Not recorded'),
      shareOfNew: pct(lostNow, newNow),
    },
  };
}

/** The lead records behind the numbers: same filters, paginated, newest first. */
export async function listReportLeads(ctx) {
  const { current } = windows(ctx);
  const filter = leadFilter(ctx, [createdIn(current)]);
  const { page, limit } = ctx.query;
  const result = await paginate(Lead, filter, {
    page,
    limit,
    sort: { createdAt: -1, _id: -1 },
    select: 'leadCode name stageKey priority ownerId sourceId createdAt location.city',
    populate: [
      { path: 'ownerId', select: 'name' },
      { path: 'sourceId', select: 'name' },
    ],
  });
  return {
    data: result.data.map((l) => ({
      id: String(l._id),
      leadCode: l.leadCode,
      name: l.name,
      stageKey: l.stageKey,
      priority: l.priority,
      owner: l.ownerId?.name ?? null,
      source: l.sourceId?.name ?? null,
      city: l.location?.city ?? null,
      createdAt: l.createdAt,
    })),
    meta: result.meta,
  };
}

/** Flat tables for CSV / XLSX / PDF export. */
export function leadsTables(r) {
  const named = (rows) => rows.map((x) => [x.name, x.count]);
  return [
    {
      title: 'Lead summary',
      columns: ['Measure', 'Value', 'Previous period', 'Change %'],
      rows: [
        ['Total active leads (all time)', r.totals.total, '', ''],
        ['New leads', r.totals.new.value, r.totals.new.previous ?? '', r.totals.new.changePct ?? ''],
        ['Won', r.totals.won.value, r.totals.won.previous ?? '', r.totals.won.changePct ?? ''],
        ['Lost', r.totals.lost.value, r.totals.lost.previous ?? '', r.totals.lost.changePct ?? ''],
        ['New leads still unassigned', r.totals.unassignedNew, '', ''],
        ['Open leads without an owner (now)', r.totals.unassignedOpen, '', ''],
      ],
    },
    { title: 'Leads by source', columns: ['Source', 'Leads'], rows: named(r.bySource) },
    { title: 'Leads by stage', columns: ['Stage', 'Leads'], rows: named(r.byStage) },
    { title: 'Leads by priority', columns: ['Priority', 'Leads'], rows: named(r.byPriority) },
    { title: 'Leads by city', columns: ['City', 'Leads'], rows: [...named(r.byCity.items), ['Not specified', r.byCity.unspecified]] },
    { title: 'Leads by locality', columns: ['Locality', 'Leads'], rows: [...named(r.byLocality.items), ['Not specified', r.byLocality.unspecified]] },
    { title: 'Leads by project of interest', columns: ['Project', 'Leads'], rows: named(r.byProject.items) },
    { title: 'Lost leads by reason', columns: ['Reason', 'Leads'], rows: named(r.lost.reasons) },
  ];
}
