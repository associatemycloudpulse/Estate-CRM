import { hasPermission } from '../../helpers/permissions.helper.js';
import { Lead } from './lead.model.js';
import { LeadActivity } from './lead-activity.model.js';
import { AppError } from '../../utils/AppError.js';
import { emitToCompany } from '../../realtime/index.js';
import { LEAD_ACTIVITY_REASONS, announceLeadChange } from '../../realtime/dashboard-events.js';
import { maskEmail, maskPhone } from '../../utils/phone.js';

/** Helpers shared by the lead services (leads, notes, assignment, duplicates, pipeline). */

export const POPULATE = [
  { path: 'sourceId', select: 'name key channel' },
  { path: 'ownerId', select: 'name' },
  { path: 'teamId', select: 'name' },
  { path: 'createdBy', select: 'name' },
];

export const notFound = () => new AppError('Lead not found', { status: 404, code: 'NOT_FOUND' });
export const invalid = (path, message) =>
  new AppError('Validation failed', { status: 422, code: 'VALIDATION_ERROR', details: [{ in: 'body', path, message }] });

/* ------------------------------------------------------------------ scope */

/**
 * Mongo filter limiting leads to what the caller may see: company, not merged, role data scope plus the teams they
 * lead, and unassigned leads only for roles that can assign (a leader sees their own team's queue).
 */
export function leadScopeFilter(req) {
  const userId = req.user._id;
  const and = [{ companyId: req.companyId, mergedAt: null }];

  const ownOrShared = [{ ownerId: userId }, { sharedWith: userId }];
  const led = req.ledTeamIds ?? []; // ObjectIds, so the filter also works inside aggregations
  const ledQueue = led.length ? [{ teamId: { $in: led } }] : [];
  if (req.dataScope === 'own') {
    and.push({ $or: [...ownOrShared, ...ledQueue] });
  } else if (req.dataScope === 'team' || req.dataScope === 'branch') {
    and.push({ $or: [...ownOrShared, ...(req.user.teamId ? [{ teamId: req.user.teamId }] : []), ...ledQueue] });
  }
  if (!hasPermission(req.permissions, 'lead:assign')) {
    and.push({ $or: [{ ownerId: { $ne: null } }, { sharedWith: userId }, ...ledQueue] });
  }
  return { $and: and };
}

/* -------------------------------------------------------------- serialize */

const serializeConsent = (c) => ({
  status: c?.status ?? 'unknown',
  updatedAt: c?.updatedAt ?? null,
  source: c?.source ?? null,
  note: c?.note ?? null,
});

export function serializeLead(lead, { restricted = [] } = {}) {
  const hidePhone = restricted.includes('lead.phone');
  const hideEmail = restricted.includes('lead.email');
  const id = (v) => (v?._id ?? v)?.toString() ?? null;
  const populated = (v) => (v && typeof v === 'object' && v.name ? v : null);

  return {
    id: lead._id.toString(),
    leadCode: lead.leadCode,
    name: lead.name,
    phone: hidePhone ? maskPhone(lead.phone) : lead.phone,
    altPhone: hidePhone ? maskPhone(lead.altPhone) ?? null : lead.altPhone ?? null,
    email: hideEmail ? maskEmail(lead.email) ?? null : lead.email ?? null,
    contactMasked: hidePhone || hideEmail,
    location: {
      city: lead.location?.city ?? null,
      locality: lead.location?.locality ?? null,
      preferredLocations: lead.location?.preferredLocations ?? [],
    },
    requirement: {
      purpose: lead.requirement?.purpose ?? null,
      propertyTypes: lead.requirement?.propertyTypes ?? [],
      budgetMinMinor: lead.requirement?.budgetMinMinor ?? null,
      budgetMaxMinor: lead.requirement?.budgetMaxMinor ?? null,
      bedrooms: lead.requirement?.bedrooms ?? null,
      minAreaSqFt: lead.requirement?.minAreaSqFt ?? null,
      maxAreaSqFt: lead.requirement?.maxAreaSqFt ?? null,
      configuration: lead.requirement?.configuration ?? null,
      features: lead.requirement?.features ?? [],
      timeline: lead.requirement?.timeline ?? null,
      notes: lead.requirement?.notes ?? null,
    },
    sourceId: id(lead.sourceId),
    sourceName: populated(lead.sourceId)?.name ?? null,
    sourceKey: populated(lead.sourceId)?.key ?? null,
    sourceChannel: populated(lead.sourceId)?.channel ?? null,
    sourceDetail: lead.sourceDetail ?? null,
    sourcePlatform: lead.sourcePlatform ?? null,
    campaignId: id(lead.campaignId),
    campaignName: lead.campaignName ?? null,
    interestedProjectIds: (lead.interestedProjectIds ?? []).map((p) => p.toString()),
    stageKey: lead.stageKey,
    stageCategory: lead.stageCategory,
    stageEnteredAt: lead.stageEnteredAt,
    priority: lead.priority,
    lostReasonKey: lead.lostReasonKey ?? null,
    lostNote: lead.lostNote ?? null,
    ownerId: id(lead.ownerId),
    ownerName: populated(lead.ownerId)?.name ?? null,
    teamId: id(lead.teamId),
    teamName: populated(lead.teamId)?.name ?? null,
    assignedAt: lead.assignedAt ?? null,
    assignedById: id(lead.assignedBy),
    firstContactedAt: lead.firstContactedAt ?? null,
    lastContactedAt: lead.lastContactedAt ?? null,
    nextFollowUpAt: lead.nextFollowUpAt ?? null,
    lastContactAttemptAt: lead.lastContactAttemptAt ?? null,
    lastContactOutcome: lead.lastContactOutcome ?? null,
    nextActionType: lead.nextActionType ?? null,
    nextActionTitle: lead.nextActionTitle ?? null,
    createdById: id(lead.createdBy),
    createdByName: populated(lead.createdBy)?.name ?? null,
    tags: lead.tags ?? [],
    customFields: lead.customFields ? Object.fromEntries(lead.customFields) : {},
    consent: {
      whatsapp: serializeConsent(lead.consent?.whatsapp),
      email: serializeConsent(lead.consent?.email),
    },
    duplicateOf: id(lead.duplicateOf),
    sourceHistory: (lead.sourceHistory ?? []).map((h) => ({
      leadCode: h.leadCode ?? null,
      sourceId: id(h.sourceId),
      sourceDetail: h.sourceDetail ?? null,
      campaignName: h.campaignName ?? null,
      createdVia: h.createdVia ?? null,
      leadCreatedAt: h.leadCreatedAt ?? null,
      mergedAt: h.mergedAt ?? null,
    })),
    archivedAt: lead.archivedAt ?? null,
    createdVia: lead.createdVia,
    createdAt: lead.createdAt,
    updatedAt: lead.updatedAt,
  };
}

export const ctxOf = (req) => ({ restricted: req.restrictedFields ?? [] });

export async function logActivity(req, leadId, type, summary, data) {
  await LeadActivity.create({
    companyId: req.companyId,
    leadId,
    type,
    summary,
    data,
    actorId: req.user._id,
    actorName: req.user.name,
  });
  // Lets open boards and lists refresh without a manual reload.
  emitToCompany(req.companyId.toString(), 'lead:changed', { id: leadId.toString(), type });
  // Dashboards refresh only for the people whose role and data scope cover this lead.
  const reason = LEAD_ACTIVITY_REASONS[type];
  // `from` / `to` are user ids only on assignments (stage changes use them for stage keys).
  if (reason) void announceLeadChange(req.companyId, leadId, reason, type === 'assigned' ? (data ?? {}) : {});
}

export async function loadLead(req, id, { populate = true } = {}) {
  let query = Lead.findOne({ _id: id, ...leadScopeFilter(req) });
  if (populate) query = query.populate(POPULATE);
  const lead = await query;
  if (!lead) throw notFound();
  return lead;
}
