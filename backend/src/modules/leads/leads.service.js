import { hasPermission } from '../../helpers/permissions.helper.js';
import { Lead } from './lead.model.js';
import { LeadAssignment } from './lead-assignment.model.js';
import { LeadActivity } from './lead-activity.model.js';
import { LeadSource } from '../settings/lead-source.model.js';
import { nextSequence } from '../../db/counter.model.js';
import { User } from '../users/user.model.js';
import { Team } from '../teams/team.model.js';
import { Project } from '../projects/project.model.js';
import { AppError } from '../../utils/AppError.js';
import { buildSort, escapeRegex, paginate } from '../../utils/pagination.js';
import { maskEmail, maskPhone, normalizePhone } from '../../utils/phone.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { AuditLog } from '../audit-logs/audit-log.model.js';
import { getSettingsDocument } from '../settings/company-settings.service.js';
import { assertRequiredCustomFields, cleanCustomFieldValues } from '../settings/crm-options.service.js';
import { emitAutomationEvent } from '../automation/automation.events.js';
import { notify } from '../notifications/notifications.service.js';
import { assertMayPlaceNewLead, autoAssignNewLead, notifyTeamLeader } from './lead-assignment.service.js';
import { mayAssignLeads } from '../teams/team-access.js';
import { resolveNewLeadAssignees } from './lead-assignees.service.js';
import { assertSourceDetails } from './lead-source-details.js';
import { LeadCampaign } from '../lead-campaigns/lead-campaign.model.js';
import { recordStageChange } from './lead-stage-history.service.js';
import { recordConsent } from './consent.service.js';
import { POPULATE, ctxOf, invalid, leadScopeFilter, loadLead, logActivity, notFound, serializeLead } from './lead.shared.js';
import { assertCan } from '../../helpers/permissions.helper.js';

export { leadScopeFilter, serializeLead };

const SORTABLE = ['createdAt', 'updatedAt', 'name', 'leadCode', 'stageEnteredAt', 'nextFollowUpAt', 'lastContactedAt', 'priority', 'email'];
const EDITABLE_AUDIT_FIELDS = [
  'name', 'phone', 'altPhone', 'email', 'location', 'requirement', 'sourceId', 'sourceDetail', 'sourcePlatform', 'campaignName', 'priority', 'tags', 'customFields',
];

/* ---------------------------------------------------------------- helpers */


async function findDuplicates(req, phoneNormalized, excludeId) {
  const filter = { companyId: req.companyId, mergedAt: null, phoneNormalized };
  if (excludeId) filter._id = { $ne: excludeId };
  return Lead.find(filter).sort({ createdAt: 1 }).limit(5);
}

function toWarnings(req, matches) {
  if (!matches.length) return [];
  return matches.map((match) => ({
    code: 'DUPLICATE_PHONE',
    message: 'A lead with this phone number already exists',
    leadId: match._id.toString(),
    leadCode: match.leadCode,
    name: match.name,
  }));
}

function requiredFieldCheck(lead, stage) {
  const missing = (stage.requiredFields ?? []).filter((path) => {
    const value = path.split('.').reduce((acc, key) => (acc == null ? undefined : acc[key]), lead.toObject());
    return value == null || value === '' || (Array.isArray(value) && value.length === 0);
  });
  if (missing.length) {
    throw new AppError(`Stage "${stage.name}" needs: ${missing.join(', ')}`, {
      status: 422,
      code: 'STAGE_REQUIRES_FIELDS',
      details: missing.map((path) => ({ in: 'body', path, message: 'Required for this stage' })),
    });
  }
}

/** An acquisition campaign must belong to the company, still be running, and match the chosen source. */
async function resolveCampaign(req, campaignId, source) {
  if (!campaignId) return null;
  const campaign = await LeadCampaign.findOne({ _id: campaignId, companyId: req.companyId });
  if (!campaign) throw invalid('campaignId', 'Unknown campaign');
  if (campaign.status === 'ended') throw invalid('campaignId', 'This campaign has ended');
  if (String(campaign.sourceId) !== String(source._id)) throw invalid('campaignId', 'This campaign belongs to a different lead source');
  return campaign;
}

/** Project ids a lead is interested in must belong to the caller's company. */
async function assertProjects(req, ids) {
  if (!ids?.length) return;
  const found = await Project.countDocuments({ _id: { $in: ids }, companyId: req.companyId });
  if (found !== new Set(ids).size) throw invalid('interestedProjectIds', 'Unknown project');
}

function applyEditable(lead, body) {
  const plain = ['name', 'sourceDetail', 'sourcePlatform', 'campaignName', 'priority', 'tags', 'email'];
  for (const key of plain) if (body[key] !== undefined) lead[key] = body[key] ?? undefined;
  if (body.phone !== undefined) {
    lead.phone = body.phone;
    lead.phoneNormalized = normalizePhone(body.phone);
  }
  if (body.altPhone !== undefined) {
    lead.altPhone = body.altPhone ?? undefined;
    lead.altPhoneNormalized = body.altPhone ? normalizePhone(body.altPhone) : undefined;
  }
  if (body.interestedProjectIds !== undefined) lead.interestedProjectIds = body.interestedProjectIds;
  if (body.location) Object.assign(lead.location, body.location);
  if (body.requirement) Object.assign(lead.requirement, body.requirement);
}

/* ------------------------------------------------------------------ reads */

/** Mongo filter for the list / export queries: caller's scope plus every optional filter. */
export function buildLeadFilter(req, query) {
  const and = [leadScopeFilter(req)];
  const simple = ['stageKey', 'stageCategory', 'priority', 'sourceId', 'ownerId', 'teamId'];
  for (const key of simple) if (query[key]) and.push({ [key]: query[key] });
  if (query.unassigned === true) and.push({ ownerId: null });
  if (query.unassigned === false) and.push({ ownerId: { $ne: null } });
  if (query.tag) and.push({ tags: query.tag });
  if (query.hasFollowUp === true) and.push({ nextFollowUpAt: { $ne: null } });
  if (query.hasFollowUp === false) and.push({ nextFollowUpAt: null });
  if (query.createdFrom || query.createdTo) {
    and.push({
      createdAt: {
        ...(query.createdFrom ? { $gte: query.createdFrom } : {}),
        ...(query.createdTo ? { $lte: query.createdTo } : {}),
      },
    });
  }
  if (query.archived === 'exclude') and.push({ archivedAt: null });
  if (query.archived === 'only') and.push({ archivedAt: { $ne: null } });

  if (query.search) {
    const rx = new RegExp(escapeRegex(query.search), 'i');
    const or = [{ name: rx }, { leadCode: rx }, { email: rx }];
    const digits = query.search.replace(/\D/g, '');
    if (digits.length >= 3) or.push({ phoneNormalized: new RegExp(escapeRegex(digits)) });
    and.push({ $or: or });
  }
  return { $and: and };
}

export async function listLeads({ req, query }) {
  const result = await paginate(Lead, buildLeadFilter(req, query), {
    page: query.page,
    limit: query.limit,
    sort: buildSort(query.sort, SORTABLE, { createdAt: -1 }),
    populate: POPULATE,
    lean: false,
  });
  return { data: result.data.map((l) => serializeLead(l, ctxOf(req))), meta: result.meta };
}

export async function getLead({ req, id }) {
  const lead = await loadLead(req, id);
  await recordContactView(req, lead);
  return serializeLead(lead, ctxOf(req));
}

/**
 * Opening someone else's lead shows their phone and email, which is sensitive data, so it is recorded: who looked, at which
 * lead. A person opening their OWN lead is ordinary work and is not logged, and the same person re-opening the same lead
 * within the hour is one entry, so the trail stays readable.
 */
async function recordContactView(req, lead) {
  const restricted = req.restrictedFields ?? [];
  if (restricted.includes('lead.phone') && restricted.includes('lead.email')) return; // nothing sensitive was shown
  if (lead.ownerId && String(lead.ownerId._id ?? lead.ownerId) === String(req.user._id)) return;
  const since = new Date(Date.now() - 60 * 60 * 1000);
  const seen = await AuditLog.exists({ companyId: req.companyId, actorId: req.user._id, action: 'lead.view_contact', entityId: lead._id.toString(), createdAt: { $gte: since } });
  if (seen) return;
  await writeAudit({ req, action: 'lead.view_contact', entityType: 'Lead', entityId: lead._id, summary: `Viewed contact details of ${lead.leadCode}` });
}

export async function checkDuplicates({ req, phone, excludeId }) {
  const normalized = normalizePhone(phone);
  const matches = await Lead.find({
    $and: [leadScopeFilter(req), { phoneNormalized: normalized, ...(excludeId ? { _id: { $ne: excludeId } } : {}) }],
  })
    .limit(5)
    .select('leadCode name stageKey');
  const total = await Lead.countDocuments({
    companyId: req.companyId,
    mergedAt: null,
    phoneNormalized: normalized,
    ...(excludeId ? { _id: { $ne: excludeId } } : {}),
  });
  return {
    exists: total > 0,
    total,
    matches: matches.map((m) => ({ id: m._id.toString(), leadCode: m.leadCode, name: m.name, stageKey: m.stageKey })),
  };
}

export async function listActivities({ req, id, query }) {
  await loadLead(req, id, { populate: false });
  const filter = {
    companyId: req.companyId,
    leadId: id,
    deletedAt: null,
    $or: [{ visibility: 'team' }, { actorId: req.user._id }],
  };
  const result = await paginate(LeadActivity, filter, {
    page: query.page,
    limit: query.limit,
    sort: { occurredAt: -1 },
  });
  return {
    data: result.data.map((a) => ({
      id: a._id.toString(),
      type: a.type,
      summary: a.summary,
      actorName: a.actorName ?? null,
      visibility: a.visibility,
      isMine: a.actorId?.toString() === req.user._id.toString(),
      occurredAt: a.occurredAt,
      data: a.data ?? null,
    })),
    meta: result.meta,
  };
}

/* ----------------------------------------------------------------- writes */

export async function createLead({ req, body, createdVia = 'manual' }) {
  const settings = await getSettingsDocument(req.companyId);
  const source = await LeadSource.findOne({ _id: body.sourceId, companyId: req.companyId, active: true });
  if (!source) throw invalid('sourceId', 'Unknown or inactive lead source');

  // Every new lead starts in the pipeline's first open stage (the order and names come from the company's settings).
  // The stage is never taken from the request; moving a lead is a separate, audited action.
  const stage = [...settings.pipelineStages].filter((s) => s.active && s.category === 'open').sort((a, b) => a.order - b.order)[0];
  if (!stage) throw invalid('stageKey', 'The pipeline has no active open stage');

  assertSourceDetails(source, body);
  const campaign = await resolveCampaign(req, body.campaignId, source);

  const canAssign = hasPermission(req.permissions, 'lead:assign');
  if ((body.ownerId || body.teamId) && !mayAssignLeads(req)) {
    throw new AppError('You do not have permission to assign leads', { status: 403, code: 'FORBIDDEN', details: { required: ['lead:assign'] } });
  }
  const chosen = await resolveNewLeadAssignees({ companyId: req.companyId, ownerId: body.ownerId, teamId: body.teamId });
  const team = chosen.team;
  assertMayPlaceNewLead(req, chosen);
  // Agents keep the leads they create. A leader queueing one for their team (checked above) leaves it without an owner.
  const owner = chosen.owner ?? (!canAssign && !team ? req.user : null);

  await assertProjects(req, body.interestedProjectIds);
  // Required custom fields apply to a lead typed in by a person; imports and web enquiries cannot be expected to carry them.
  const customFields = await cleanCustomFieldValues({ companyId: req.companyId, values: body.customFields, requireAll: createdVia === 'manual' });
  const phoneNormalized = normalizePhone(body.phone);
  const duplicates = await findDuplicates(req, phoneNormalized);

  const seq = await nextSequence(req.companyId, 'lead');
  const now = new Date();
  const lead = await Lead.create({
    companyId: req.companyId,
    leadCode: `LD-${String(seq).padStart(6, '0')}`,
    name: body.name,
    phone: body.phone,
    phoneNormalized,
    altPhone: body.altPhone,
    altPhoneNormalized: body.altPhone ? normalizePhone(body.altPhone) : undefined,
    email: body.email,
    location: body.location,
    requirement: body.requirement,
    sourceId: source._id,
    sourceDetail: body.sourceDetail,
    sourcePlatform: body.sourcePlatform ?? (source.key === 'meta_ads' ? campaign?.platform : undefined),
    campaignId: campaign?._id,
    campaignName: campaign?.name ?? body.campaignName,
    interestedProjectIds: body.interestedProjectIds,
    stageKey: stage.key,
    stageCategory: stage.category,
    stageEnteredAt: now,
    priority: body.priority,
    ownerId: owner?._id,
    teamId: owner?.teamId ?? team?._id, // an explicit team applies only when no owner decides it
    assignedAt: owner ? now : undefined,
    assignedBy: owner ? req.user._id : undefined,
    tags: body.tags,
    customFields: Object.keys(customFields).length ? customFields : undefined,
    duplicateOf: duplicates[0]?._id,
    createdBy: req.user._id,
    createdVia,
  });

  await logActivity(req, lead._id, 'created', `Lead created from ${source.name}`);
  await recordStageChange({ companyId: req.companyId, leadId: lead._id, to: stage, actor: req.user, via: 'created', now });
  if (body.notes) await LeadActivity.create({ companyId: req.companyId, leadId: lead._id, type: 'note', summary: body.notes, visibility: 'team', actorId: req.user._id, actorName: req.user.name });
  if (owner) {
    // The first owner belongs to the assignment history too (automatic assignment records its own row).
    await LeadAssignment.create({ companyId: req.companyId, leadId: lead._id, toUserId: owner._id, assignedById: req.user._id, kind: 'manual' });
    await logActivity(req, lead._id, 'assigned', `Assigned to ${owner.name}`, { ownerId: owner._id.toString() });
  }
  // A lead given to a team waits in that team's queue, unless automatic assignment is on with the "match team" rule, which
  // picks an agent inside that team. With no team either, automatic mode distributes it right away and manual mode leaves
  // it in the general unassigned queue.
  else if (team && !(settings.assignment.mode === 'automatic' && settings.assignment.rules?.matchTeam)) {
    await logActivity(req, lead._id, 'assigned', `Added to the ${team.name} team queue`, { teamId: team._id.toString() });
  } else await autoAssignNewLead({ req, lead, settings });

  // Whoever was chosen on the form is told at once. Automatic assignment sends its own notice, nobody is told about their
  // own action, and a file import stays quiet so one upload cannot flood a person with messages.
  if (owner && createdVia === 'manual' && !owner._id.equals(req.user._id)) {
    await notify({
      companyId: req.companyId,
      userId: owner._id,
      type: 'lead_assigned',
      title: `New lead assigned: ${lead.name}`,
      body: lead.leadCode,
      link: { kind: 'lead', id: lead._id.toString() },
    });
  }

  const saved = await Lead.findById(lead._id).populate(POPULATE);
  // A lead placed with a team or one of its agents: its leader hears about it (imports stay quiet here too).
  if (createdVia === 'manual' && (owner || team)) {
    await notifyTeamLeader({
      companyId: req.companyId,
      lead,
      teamId: saved.teamId?._id,
      ownerId: saved.ownerId?._id,
      ownerName: saved.ownerId?.name,
      actorId: req.user._id,
    });
  }
  const serialized = serializeLead(saved, ctxOf(req));
  await writeAudit({
    req,
    action: 'lead.create',
    entityType: 'Lead',
    entityId: lead._id,
    summary: `Created lead ${lead.leadCode}`,
    after: serialized,
  });
  emitAutomationEvent({ companyId: req.companyId, event: 'lead.created', leadId: lead._id, source: { kind: 'lead', id: lead._id.toString() }, occurrence: 'created' });
  return { lead: serialized, warnings: toWarnings(req, duplicates) };
}

export async function updateLead({ req, id, body }) {
  const lead = await loadLead(req, id);
  if (lead.archivedAt) throw new AppError('Archived leads are read-only. Restore the lead first.', { status: 409, code: 'ARCHIVED' });
  const before = serializeLead(lead);

  let source = null;
  if (body.sourceId !== undefined && body.sourceId !== before.sourceId) {
    source = await LeadSource.findOne({ _id: body.sourceId, companyId: req.companyId, active: true });
    if (!source) throw invalid('sourceId', 'Unknown or inactive lead source');
    lead.sourceId = source._id;
    if (source.key !== 'meta_ads' && body.sourcePlatform === undefined) lead.sourcePlatform = undefined; // the platform belongs to Meta Ads only
  }
  if (body.sourcePlatform !== undefined || body.campaignId !== undefined) {
    source ??= await LeadSource.findOne({ _id: lead.sourceId, companyId: req.companyId });
    assertSourceDetails(source, { sourcePlatform: body.sourcePlatform });
    if (body.campaignId) {
      const campaign = await resolveCampaign(req, body.campaignId, source);
      lead.campaignId = campaign._id;
      lead.campaignName = campaign.name;
    } else if (body.campaignId === null) {
      lead.campaignId = undefined;
    }
  }
  await assertProjects(req, body.interestedProjectIds);
  if (body.customFields) {
    const cleaned = await cleanCustomFieldValues({ companyId: req.companyId, values: body.customFields });
    const next = lead.customFields ? Object.fromEntries(lead.customFields) : {};
    for (const key of Object.keys(body.customFields)) if (cleaned[key] === undefined) delete next[key]; // an empty value clears the field
    Object.assign(next, cleaned);
    await assertRequiredCustomFields({ companyId: req.companyId, values: next });
    lead.customFields = next;
  }
  const priorityBefore = lead.priority;
  const phoneBefore = lead.phoneNormalized;
  applyEditable(lead, body);

  let warnings = [];
  if (lead.phoneNormalized !== phoneBefore) {
    const duplicates = await findDuplicates(req, lead.phoneNormalized, lead._id);
    lead.duplicateOf = duplicates[0]?._id;
    warnings = toWarnings(req, duplicates);
  }
  await lead.save();

  const saved = await loadLead(req, id);
  const after = serializeLead(saved);
  const changed = EDITABLE_AUDIT_FIELDS.filter((f) => JSON.stringify(before[f]) !== JSON.stringify(after[f]));
  if (changed.length) await logActivity(req, lead._id, 'updated', `Updated ${changed.join(', ')}`, { fields: changed });
  if (lead.priority !== priorityBefore) {
    await logActivity(req, lead._id, 'priority_changed', `Priority changed from ${priorityBefore} to ${lead.priority}`);
  }
  await writeAudit({
    req,
    action: 'lead.update',
    entityType: 'Lead',
    entityId: lead._id,
    summary: `Updated lead ${lead.leadCode}`,
    before,
    after,
  });
  return { lead: serializeLead(saved, ctxOf(req)), warnings };
}

/** `via` is set by other services (bulk, site visits); the HTTP route always records a manual move. */
export async function changeStage({ req, id, body, via = 'manual' }) {
  const lead = await loadLead(req, id);
  if (lead.archivedAt) throw new AppError('Archived leads are read-only. Restore the lead first.', { status: 409, code: 'ARCHIVED' });

  const settings = await getSettingsDocument(req.companyId);
  const target = settings.pipelineStages.find((s) => s.key === body.stageKey && s.active);
  if (!target) throw invalid('stageKey', 'Unknown or inactive stage');
  if (target.key === lead.stageKey) return serializeLead(lead, ctxOf(req));

  if (target.category === 'won') {
    throw new AppError('A lead becomes Won only when its booking is confirmed', { status: 409, code: 'WON_REQUIRES_BOOKING' });
  }
  if (target.category === 'cancelled') {
    throw new AppError('A lead becomes Cancelled only when its confirmed booking is cancelled', { status: 409, code: 'CANCELLED_REQUIRES_BOOKING' });
  }
  if (lead.stageCategory === 'won') {
    throw new AppError('A Won lead changes only through its booking, not by moving the stage', { status: 409, code: 'WON_LOCKED' });
  }
  const current = settings.pipelineStages.find((s) => s.key === lead.stageKey);
  if (current?.allowedNext?.length && !current.allowedNext.includes(target.key)) {
    const names = current.allowedNext.map((k) => settings.pipelineStages.find((s) => s.key === k)?.name ?? k).join(', ');
    throw new AppError(`A lead in ${current.name} can only move to: ${names}`, {
      status: 409,
      code: 'STAGE_TRANSITION_NOT_ALLOWED',
      details: { from: current.key, to: target.key, allowed: current.allowedNext },
    });
  }

  let lostReasonKey;
  if (target.category === 'lost') {
    const reason = settings.lostReasons.find((r) => r.key === body.lostReasonKey && r.active);
    if (!reason) throw invalid('lostReasonKey', 'Choose a lost reason');
    lostReasonKey = reason.key;
  }
  requiredFieldCheck(lead, target);

  const from = lead.stageKey;
  const enteredAt = lead.stageEnteredAt;
  const now = new Date();
  lead.stageKey = target.key;
  lead.stageCategory = target.category;
  lead.stageEnteredAt = now;
  lead.lostReasonKey = lostReasonKey;
  lead.lostNote = target.category === 'lost' ? body.lostNote : undefined;
  await lead.save();
  const fromName = settings.pipelineStages.find((s) => s.key === from)?.name ?? from;
  // The history row, timeline entry and audit entry do not depend on each other, so they are written together instead of one after another.
  await Promise.all([
    recordStageChange({
      companyId: req.companyId,
      leadId: lead._id,
      from: current ?? { key: from, name: from, category: undefined },
      to: target,
      enteredAt,
      actor: req.user,
      via,
      lostReasonKey,
      note: target.category === 'lost' ? body.lostNote : undefined,
      now,
    }),
    logActivity(req, lead._id, 'stage_changed', `Stage changed from ${fromName} to ${target.name}`, {
      from,
      to: target.key,
      lostReasonKey,
    }),
    writeAudit({
      req,
      action: 'lead.stage_change',
      entityType: 'Lead',
      entityId: lead._id,
      summary: `Moved ${lead.leadCode} to ${target.name}`,
      before: { stageKey: from },
      after: { stageKey: target.key, lostReasonKey },
    }),
  ]);
  return serializeLead(lead, ctxOf(req));
}

export async function setArchived({ req, id, archived }) {
  assertCan(req, 'lead:archive');
  const lead = await loadLead(req, id);
  if (Boolean(lead.archivedAt) === archived) return serializeLead(lead, ctxOf(req));
  lead.archivedAt = archived ? new Date() : undefined;
  await lead.save();
  await logActivity(req, lead._id, archived ? 'archived' : 'restored', archived ? 'Lead archived' : 'Lead restored');
  await writeAudit({
    req,
    action: archived ? 'lead.archive' : 'lead.restore',
    entityType: 'Lead',
    entityId: lead._id,
    summary: `${archived ? 'Archived' : 'Restored'} lead ${lead.leadCode}`,
  });
  return serializeLead(lead, ctxOf(req));
}

export const archiveLead = ({ req, id }) => setArchived({ req, id, archived: true });
export const restoreLead = ({ req, id }) => setArchived({ req, id, archived: false });

/**
 * Records consent (or its withdrawal) for WhatsApp or Email on a lead. Messages are blocked only for 'withdrawn'
 * (see communications.service and delivery.service). Turning consent back on after the customer opted out needs a
 * reason, because it overrides their own STOP / complaint.
 */
export async function updateConsent({ req, id, body }) {
  const lead = await loadLead(req, id);
  if (lead.archivedAt) throw new AppError('Archived leads are read-only. Restore the lead first.', { status: 409, code: 'ARCHIVED' });
  const current = lead.consent?.[body.channel]?.status ?? 'unknown';
  if (current === body.status) return serializeLead(lead, ctxOf(req));
  if (current === 'withdrawn' && body.status === 'granted' && !body.note) {
    throw invalid('note', 'Say why consent is being turned back on after the customer opted out');
  }
  const before = serializeLead(lead).consent;
  lead.consent[body.channel] = {
    status: body.status,
    updatedAt: new Date(),
    source: body.source,
    updatedBy: req.user._id,
    note: body.note,
  };
  await lead.save();
  await recordConsent({ companyId: req.companyId, leadId: lead._id, channel: body.channel, status: body.status, source: body.source, recordedBy: req.user._id, note: body.note });
  const label = body.channel === 'whatsapp' ? 'WhatsApp' : 'Email';
  const saved = await loadLead(req, id);
  const after = serializeLead(saved, ctxOf(req));
  await logActivity(req, lead._id, 'updated', `${label} consent ${body.status === 'granted' ? 'granted' : 'withdrawn'} (${body.source})`, { fields: ['consent'], channel: body.channel, status: body.status });
  await writeAudit({
    req,
    action: 'lead.consent',
    entityType: 'Lead',
    entityId: lead._id,
    summary: `${label} consent ${body.status} for lead ${lead.leadCode}`,
    before,
    after: after.consent,
    meta: { channel: body.channel, source: body.source, note: body.note },
  });
  return after;
}
