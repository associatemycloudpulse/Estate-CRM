import mongoose from 'mongoose';
import { Lead } from './lead.model.js';
import { buildSearchFilter } from '../../utils/pagination.js';
import { getSettingsDocument } from '../settings/company-settings.service.js';
import { POPULATE, ctxOf, leadScopeFilter, serializeLead } from './lead.shared.js';

const DAY_MS = 86_400_000;

// $match inside an aggregation does not cast strings to ObjectIds like find() does, so ids are cast up front.
const oid = (value) => new mongoose.Types.ObjectId(value);

/** What a lead is worth in the pipeline: its largest stated budget, else its smallest, else nothing (minor units). */
const VALUE_EXPR = { $ifNull: ['$requirement.budgetMaxMinor', { $ifNull: ['$requirement.budgetMinMinor', 0] }] };

/** True when a lead has sat in an open stage longer than that stage allows. */
export function isStalled(lead, stage, now = new Date()) {
  if (!stage?.stalledAfterDays || lead.stageCategory !== 'open' || !lead.stageEnteredAt) return false;
  return now.getTime() - new Date(lead.stageEnteredAt).getTime() > stage.stalledAfterDays * DAY_MS;
}

/** Mongo condition for "stalled in this stage". */
const stalledIn = (stage, now) => ({
  stageKey: stage.key,
  stageCategory: 'open',
  stageEnteredAt: { $lt: new Date(now.getTime() - stage.stalledAfterDays * DAY_MS) },
});

/**
 * Board data for the Kanban view: every active stage (plus any inactive stage that still holds leads)
 * with its total, pipeline value, stalled count and the most recently moved leads. Further pages come from
 * GET /leads?stageKey=. Filters: priority, owner, team, source, unassigned, search, stalled.
 * Pipeline value counts leads in open stages only (their budget), so Won / Lost / Cancelled never inflate it.
 */
export async function pipelineBoard({ req, query }) {
  const settings = await getSettingsDocument(req.companyId);
  const now = new Date();
  const ordered = [...settings.pipelineStages].sort((a, b) => a.order - b.order);

  const and = [leadScopeFilter(req), { archivedAt: null }];
  if (query.priority) and.push({ priority: query.priority });
  if (query.ownerId) and.push({ ownerId: oid(query.ownerId) });
  if (query.teamId) and.push({ teamId: oid(query.teamId) });
  if (query.sourceId) and.push({ sourceId: oid(query.sourceId) });
  if (query.unassigned) and.push({ ownerId: null });
  if (query.search) and.push(buildSearchFilter(query.search, ['name', 'leadCode', 'email', 'phone']));
  if (query.stalled) {
    const rules = ordered.filter((s) => s.category === 'open' && s.stalledAfterDays).map((s) => stalledIn(s, now));
    and.push(rules.length ? { $or: rules } : { _id: null });
  }
  const filter = { $and: and };

  // Totals, value and stalled leads of every stage come from ONE aggregation (it used to be one extra count per stage).
  // A lead is stalled when it is in an open stage that has a limit and entered it before that stage's cut-off date.
  const limited = ordered.filter((st) => st.category === 'open' && st.stalledAfterDays);
  const cutoff = limited.length
    ? { $switch: { branches: limited.map((st) => ({ case: { $eq: ['$stageKey', st.key] }, then: new Date(now.getTime() - st.stalledAfterDays * DAY_MS) })), default: null } }
    : null;
  const stalledExpr = cutoff ? { $cond: [{ $and: [{ $eq: ['$stageCategory', 'open'] }, { $ne: [cutoff, null] }, { $lt: ['$stageEnteredAt', cutoff] }] }, 1, 0] } : 0;
  const totalsRows = await Lead.aggregate([
    { $match: filter },
    { $group: { _id: '$stageKey', n: { $sum: 1 }, value: { $sum: VALUE_EXPR }, stalled: { $sum: stalledExpr } } },
  ]);
  const totals = new Map(totalsRows.map((c) => [c._id, c]));

  const stages = ordered.filter((s) => s.active || (totals.get(s.key)?.n ?? 0) > 0);

  const perStage = await Promise.all(
    stages.map((stage) =>
      Lead.find({ $and: [filter, { stageKey: stage.key }] })
        .sort({ stageEnteredAt: -1 })
        .limit(query.perColumn),
    ),
  );
  await Lead.populate(perStage.flat(), POPULATE); // one lookup per reference (source, owner, team, creator) for the whole board

  const columns = await Promise.all(
    stages.map(async (stage, index) => {
      const leads = perStage[index];
      const stalledCount = stage.category === 'open' && stage.stalledAfterDays ? (totals.get(stage.key)?.stalled ?? 0) : 0;
      const total = totals.get(stage.key);
      return {
        stage: {
          key: stage.key,
          name: stage.name,
          color: stage.color,
          category: stage.category,
          active: stage.active,
          allowedNext: stage.allowedNext ?? [],
          stalledAfterDays: stage.stalledAfterDays ?? null,
        },
        total: total?.n ?? 0,
        valueMinor: stage.category === 'open' ? (total?.value ?? 0) : 0,
        stalledCount,
        leads: leads.map((l) => ({
          ...serializeLead(l, ctxOf(req)),
          daysInStage: l.stageEnteredAt ? Math.floor((now.getTime() - l.stageEnteredAt.getTime()) / DAY_MS) : null,
          stalled: isStalled(l, stage, now),
        })),
      };
    }),
  );

  const open = columns.filter((c) => c.stage.category === 'open');
  return {
    columns,
    perColumn: query.perColumn,
    summary: {
      total: columns.reduce((sum, c) => sum + c.total, 0),
      openLeads: open.reduce((sum, c) => sum + c.total, 0),
      pipelineValueMinor: open.reduce((sum, c) => sum + c.valueMinor, 0),
      stalled: open.reduce((sum, c) => sum + c.stalledCount, 0),
    },
  };
}
