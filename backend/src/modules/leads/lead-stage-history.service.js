import { emitAutomationEvent } from '../automation/automation.events.js';
import { LeadActivity } from './lead-activity.model.js';
import { LeadStageHistory } from './lead-stage-history.model.js';
import { getSettingsDocument } from '../settings/company-settings.service.js';
import { loadLead } from './lead.shared.js';

const idOf = (v) => v?.toString() ?? null;

/**
 * Appends one history row. `from` is the stage the lead leaves ({key, name, category}, or null for a new lead);
 * `enteredAt` is when the lead entered it, so the row records how long it stayed.
 */
export async function recordStageChange({ companyId, leadId, from, to, enteredAt, actor, via = 'manual', lostReasonKey, note, now = new Date() }) {
  const row = await LeadStageHistory.create({
    companyId,
    leadId,
    fromStageKey: from?.key,
    fromStageName: from?.name,
    fromCategory: from?.category,
    toStageKey: to.key,
    toStageName: to.name,
    toCategory: to.category,
    lostReasonKey,
    note,
    via,
    durationMs: from && enteredAt ? Math.max(0, now.getTime() - new Date(enteredAt).getTime()) : undefined,
    actorId: actor?._id,
    actorName: actor?.name,
  });
  // A first stage (new lead) is not a change. Every real move, whoever made it, reaches the automation rules from here.
  if (from?.key) {
    emitAutomationEvent({ companyId, event: 'lead.stage_changed', leadId, source: { kind: 'lead', id: String(leadId) }, occurrence: String(now.getTime()), data: { fromStageKey: from.key, toStageKey: to.key } });
  }
  return row;
}

export function serializeHistory(row) {
  return {
    id: row._id.toString(),
    fromStageKey: row.fromStageKey ?? null,
    fromStageName: row.fromStageName ?? null,
    fromCategory: row.fromCategory ?? null,
    toStageKey: row.toStageKey,
    toStageName: row.toStageName,
    toCategory: row.toCategory,
    lostReasonKey: row.lostReasonKey ?? null,
    note: row.note ?? null,
    via: row.via,
    durationMs: row.durationMs ?? null,
    actorId: idOf(row.actorId),
    actorName: row.actorName ?? null,
    at: row.createdAt,
  };
}

/**
 * Stage history of a lead, newest first. Leads that changed stage before history was kept have their older moves
 * rebuilt from the timeline (marked `legacy`).
 */
export async function stageHistoryOf({ req, id }) {
  const lead = await loadLead(req, id, { populate: false });
  const settings = await getSettingsDocument(req.companyId);
  const nameOf = (key) => settings.pipelineStages.find((s) => s.key === key)?.name ?? key;
  const categoryOf = (key) => settings.pipelineStages.find((s) => s.key === key)?.category;

  const rows = await LeadStageHistory.find({ companyId: req.companyId, leadId: lead._id }).sort({ createdAt: -1, _id: -1 });
  const data = rows.map(serializeHistory);

  // Moves made before history was kept are rebuilt from the timeline: only those older than the first real row, so
  // nothing is listed twice. A lead with no creation row also gets one, from its first known stage.
  const oldest = rows.length ? rows[rows.length - 1].createdAt : null;
  const legacyFilter = { companyId: req.companyId, leadId: lead._id, type: 'stage_changed', ...(oldest ? { createdAt: { $lt: oldest } } : {}) };
  const legacy = await LeadActivity.find(legacyFilter).sort({ createdAt: -1 });
  for (const a of legacy) {
    const to = a.data?.to;
    if (!to) continue;
    data.push({
      id: a._id.toString(),
      fromStageKey: a.data?.from ?? null,
      fromStageName: a.data?.from ? nameOf(a.data.from) : null,
      fromCategory: a.data?.from ? (categoryOf(a.data.from) ?? null) : null,
      toStageKey: to,
      toStageName: nameOf(to),
      toCategory: categoryOf(to) ?? 'open',
      lostReasonKey: a.data?.lostReasonKey ?? null,
      note: null,
      via: a.data?.viaBooking ? 'booking' : 'manual',
      durationMs: null,
      actorId: idOf(a.actorId),
      actorName: a.actorName ?? null,
      at: a.createdAt,
      legacy: true,
    });
  }
  if (!data.some((row) => row.fromStageKey == null)) {
    const first = data[data.length - 1];
    const initialKey = first?.fromStageKey ?? lead.stageKey;
    const created = await LeadActivity.findOne({ companyId: req.companyId, leadId: lead._id, type: 'created' });
    data.push({
      id: `created-${lead._id}`,
      fromStageKey: null,
      fromStageName: null,
      fromCategory: null,
      toStageKey: initialKey,
      toStageName: nameOf(initialKey),
      toCategory: categoryOf(initialKey) ?? 'open',
      lostReasonKey: null,
      note: null,
      via: 'created',
      durationMs: null,
      actorId: idOf(created?.actorId ?? lead.createdBy),
      actorName: created?.actorName ?? null,
      at: lead.createdAt,
      legacy: true,
    });
  }
  data.sort((x, y) => new Date(y.at) - new Date(x.at));
  return {
    current: {
      stageKey: lead.stageKey,
      stageName: nameOf(lead.stageKey),
      stageCategory: lead.stageCategory,
      enteredAt: lead.stageEnteredAt,
    },
    history: data,
  };
}

