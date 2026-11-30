import { Lead } from './lead.model.js';
import { LeadActivity } from './lead-activity.model.js';
import { LeadStageHistory } from './lead-stage-history.model.js';
import { LeadMerge } from './lead-merge.model.js';
import { LeadAssignment } from './lead-assignment.model.js';
import { Attachment } from './attachment.model.js';
import { countClashes, keyedTaskIds, rekeyTasks } from '../follow-ups/follow-up.dedupe.js';
import { FollowUp } from '../follow-ups/follow-up.model.js';
import { FollowUpEvent } from '../follow-ups/follow-up-event.model.js';
import { syncNextFollowUp } from '../follow-ups/follow-ups.service.js';
import { Communication } from '../communications/communication.model.js';
import { SiteVisit } from '../site-visits/site-visit.model.js';
import { Booking } from '../bookings/booking.model.js';
import { CustomerProfile } from '../bookings/customer-profile.model.js';
import { Payment } from '../payments/payment.model.js';
import { AppError } from '../../utils/AppError.js';
import { assertCan } from '../../helpers/permissions.helper.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { POPULATE, ctxOf, leadScopeFilter, loadLead, logActivity, serializeLead } from './lead.shared.js';

const PRIORITY_RANK = { cold: 0, warm: 1, hot: 2 };

/** Other leads that share a phone number or email with this one, with the reason for each match. */
export async function getDuplicates({ req, id }) {
  const lead = await loadLead(req, id, { populate: false });
  const phones = [lead.phoneNormalized, lead.altPhoneNormalized].filter(Boolean);
  const or = [];
  if (phones.length) or.push({ phoneNormalized: { $in: phones } }, { altPhoneNormalized: { $in: phones } });
  if (lead.email) or.push({ email: lead.email });
  if (!or.length) return [];

  const matches = await Lead.find({ $and: [leadScopeFilter(req), { _id: { $ne: lead._id } }, { $or: or }] })
    .populate(POPULATE)
    .sort({ createdAt: 1 })
    .limit(20);

  return matches.map((m) => {
    const matchedOn = [];
    if (phones.includes(m.phoneNormalized) || phones.includes(m.altPhoneNormalized)) matchedOn.push('phone');
    if (lead.email && m.email === lead.email) matchedOn.push('email');
    return { ...serializeLead(m, ctxOf(req)), matchedOn };
  });
}

/** Marks the lead as "not a duplicate" so it stops being flagged. */
export async function dismissDuplicate({ req, id }) {
  const lead = await loadLead(req, id, { populate: false });
  if (!lead.duplicateOf) return serializeLead(await loadLead(req, id), ctxOf(req));
  const previous = lead.duplicateOf.toString();
  lead.duplicateOf = undefined;
  await lead.save();
  await logActivity(req, lead._id, 'updated', 'Duplicate flag dismissed', { duplicateOf: previous });
  await writeAudit({
    req,
    action: 'lead.duplicate_dismissed',
    entityType: 'Lead',
    entityId: lead._id,
    summary: `Dismissed duplicate flag on ${lead.leadCode}`,
    meta: { duplicateOf: previous },
  });
  return serializeLead(await loadLead(req, id), ctxOf(req));
}

const blank = (v) => v == null || v === '' || (Array.isArray(v) && v.length === 0);
const earliest = (a, b) => (a && b ? (a < b ? a : b) : (a ?? b));
const latest = (a, b) => (a && b ? (a > b ? a : b) : (a ?? b));

/** Every collection that points at a lead through `leadId`. All of it must follow the lead when it is merged. */
const LEAD_LINKED = [
  ['activities', LeadActivity],
  ['stageHistory', LeadStageHistory],
  ['followUps', FollowUp],
  ['followUpEvents', FollowUpEvent],
  ['communications', Communication],
  ['siteVisits', SiteVisit],
  ['bookings', Booking],
  ['payments', Payment],
  ['attachments', Attachment],
  ['assignments', LeadAssignment],
];

/** Moves every linked record from source to target and remembers exactly which ones, so a failure can undo it. */
async function moveLinkedRecords(companyId, sourceId, targetId, undo) {
  const moved = {};
  let followUpClashes = 0;
  for (const [name, Model] of LEAD_LINKED) {
    const ids = await Model.find({ companyId, leadId: sourceId }).distinct('_id');
    if (!ids.length) continue;
    // A follow-up's duplicate key names its lead, so it is rebuilt after the move, and again if the move is undone
    // (undo steps run in reverse order, which is why that step is registered first).
    const keyed = Model === FollowUp ? await keyedTaskIds(companyId, ids) : null;
    if (keyed) undo.push(() => rekeyTasks(companyId, keyed));
    undo.push(() => Model.updateMany({ _id: { $in: ids } }, { $set: { leadId: sourceId } }));
    await Model.updateMany({ _id: { $in: ids } }, { $set: { leadId: targetId } });
    if (keyed) {
      await rekeyTasks(companyId, keyed);
      followUpClashes = await countClashes(companyId, ids);
    }
    moved[name] = ids.length;
  }

  // Customer profiles list the leads behind them: swap the source for the target.
  const profileIds = await CustomerProfile.find({ companyId, leadIds: sourceId }).distinct('_id');
  if (profileIds.length) {
    undo.push(async () => {
      await CustomerProfile.updateMany({ _id: { $in: profileIds } }, { $addToSet: { leadIds: sourceId } });
      await CustomerProfile.updateMany({ _id: { $in: profileIds } }, { $pull: { leadIds: targetId } });
    });
    await CustomerProfile.updateMany({ _id: { $in: profileIds } }, { $addToSet: { leadIds: targetId } });
    await CustomerProfile.updateMany({ _id: { $in: profileIds } }, { $pull: { leadIds: sourceId } });
    moved.customerProfiles = profileIds.length;
  }

  // Leads that were flagged as duplicates of the source now point at the target.
  const flaggedIds = await Lead.find({ companyId, duplicateOf: sourceId }).distinct('_id');
  if (flaggedIds.length) {
    undo.push(() => Lead.updateMany({ _id: { $in: flaggedIds } }, { $set: { duplicateOf: sourceId } }));
    await Lead.updateMany({ _id: { $in: flaggedIds } }, { $set: { duplicateOf: targetId } });
    moved.duplicateFlags = flaggedIds.length;
  }
  return { moved, followUpClashes };
}

/**
 * Merges `sourceId` INTO `targetId`. Nothing is deleted: the source is hidden (mergedInto / mergedAt), and its
 * activities, follow-ups, notes, messages, visits, bookings, payments, documents and assignment history all move to
 * the target. The source's own source/campaign is kept in `sourceHistory`. If any step fails, every earlier step is
 * undone, so a lead is never left half merged.
 */
export async function mergeLeads({ req, targetId, sourceId, reason }) {
  assertCan(req, 'lead:merge');
  if (String(targetId) === String(sourceId)) {
    throw new AppError('A lead cannot be merged into itself', { status: 422, code: 'VALIDATION_ERROR' });
  }
  const target = await loadLead(req, targetId, { populate: false });
  const sourcePeek = await loadLead(req, sourceId, { populate: false });
  if (target.archivedAt) throw new AppError('Restore the archived lead before merging into it', { status: 409, code: 'ARCHIVED' });
  if (sourcePeek.stageCategory === 'won') {
    throw new AppError('A Won lead cannot be merged away', { status: 409, code: 'WON_LOCKED' });
  }

  // Claim the source atomically so two people cannot merge it twice.
  const now = new Date();
  const source = await Lead.findOneAndUpdate(
    { _id: sourceId, companyId: req.companyId, mergedAt: null },
    { $set: { mergedAt: now, mergedInto: target._id } },
    { new: true },
  );
  if (!source) throw new AppError('This lead was already merged', { status: 409, code: 'ALREADY_MERGED' });

  const undo = [];
  let mergeRecord;
  try {
    const before = serializeLead(target);
    const targetBefore = target.toObject();
    const s = source.toObject();
    const filled = [];
    const fill = (name, apply) => {
      apply();
      filled.push(name);
    };

    if (blank(target.altPhone)) {
      // Keep a number that would otherwise be lost: the source's alternate, else its main phone.
      const pick = [[s.altPhone, s.altPhoneNormalized], [s.phone, s.phoneNormalized]].find(
        ([phone, normalized]) => phone && normalized && normalized !== target.phoneNormalized,
      );
      if (pick) {
        fill('altPhone', () => {
          [target.altPhone, target.altPhoneNormalized] = pick;
        });
      }
    }
    if (blank(target.email) && s.email) fill('email', () => (target.email = s.email));
    if (blank(target.sourceDetail) && s.sourceDetail) fill('sourceDetail', () => (target.sourceDetail = s.sourceDetail));
    if (blank(target.campaignName) && s.campaignName) fill('campaignName', () => (target.campaignName = s.campaignName));
    for (const key of ['city', 'locality']) {
      if (blank(target.location?.[key]) && s.location?.[key]) fill(`location.${key}`, () => (target.location[key] = s.location[key]));
    }
    for (const key of ['purpose', 'budgetMinMinor', 'budgetMaxMinor', 'bedrooms', 'minAreaSqFt', 'timeline', 'notes']) {
      if (blank(target.requirement?.[key]) && !blank(s.requirement?.[key])) {
        fill(`requirement.${key}`, () => (target.requirement[key] = s.requirement[key]));
      }
    }
    const mergedTags = [...new Set([...(target.tags ?? []), ...(s.tags ?? [])])];
    if (mergedTags.length !== (target.tags ?? []).length) fill('tags', () => (target.tags = mergedTags));
    if ((PRIORITY_RANK[s.priority] ?? 0) > (PRIORITY_RANK[target.priority] ?? 0)) fill('priority', () => (target.priority = s.priority));
    if (!target.ownerId && s.ownerId) {
      fill('owner', () => {
        target.ownerId = s.ownerId;
        target.teamId = s.teamId;
        target.assignedAt = s.assignedAt;
      });
    }
    const projects = [...new Set([...(target.interestedProjectIds ?? []), ...(s.interestedProjectIds ?? [])].map(String))];
    if (projects.length !== (target.interestedProjectIds ?? []).length) {
      fill('interestedProjectIds', () => (target.interestedProjectIds = projects));
    }

    // Contact history: keep the earliest first contact and the latest touch from either lead.
    target.firstContactedAt = earliest(target.firstContactedAt, s.firstContactedAt);
    target.lastContactedAt = latest(target.lastContactedAt, s.lastContactedAt);
    target.lastContactAttemptAt = latest(target.lastContactAttemptAt, s.lastContactAttemptAt);

    // Source / campaign history: the source lead's own channel and campaign are never lost.
    target.sourceHistory = [
      ...(target.sourceHistory ?? []),
      ...(s.sourceHistory ?? []),
      {
        leadId: source._id,
        leadCode: s.leadCode,
        sourceId: s.sourceId,
        sourceDetail: s.sourceDetail,
        campaignName: s.campaignName,
        attribution: s.attribution,
        createdVia: s.createdVia,
        leadCreatedAt: s.createdAt,
        mergedAt: now,
      },
    ];
    if (target.duplicateOf?.toString() === source._id.toString()) target.duplicateOf = undefined;

    const { moved, followUpClashes } = await moveLinkedRecords(req.companyId, source._id, target._id, undo);
    mergeRecord = await LeadMerge.create({
      companyId: req.companyId,
      targetId: target._id,
      sourceId: source._id,
      targetCode: target.leadCode,
      sourceCode: source.leadCode,
      mergedBy: req.user._id,
      mergedByName: req.user.name,
      reason: reason || undefined,
      fieldsFilled: filled,
      moved,
      targetBefore,
      sourceSnapshot: s,
    });
    await target.save();
    await syncNextFollowUp(req.companyId, target._id);

    const counts = Object.entries(moved)
      .map(([k, n]) => `${n} ${k}`)
      .join(', ');
    await logActivity(req, target._id, 'merged', `Merged ${source.leadCode} (${source.name}) into this lead`, {
      sourceLeadId: source._id.toString(),
      sourceLeadCode: source.leadCode,
      mergeId: mergeRecord._id.toString(),
      moved,
      followUpClashes,
      fieldsFilled: filled,
    });
    const after = await loadLead(req, targetId);
    await writeAudit({
      req,
      action: 'lead.merge',
      entityType: 'Lead',
      entityId: target._id,
      summary: `Merged ${source.leadCode} into ${target.leadCode}${counts ? ` (moved ${counts})` : ''}`,
      before,
      after: serializeLead(after),
      meta: { sourceLeadId: source._id.toString(), sourceLeadCode: source.leadCode, mergeId: mergeRecord._id.toString(), moved, followUpClashes },
    });
    return { ...serializeLead(after, ctxOf(req)), followUpClashes };
  } catch (error) {
    // Undo in reverse order, then release the source. Each step is best-effort so one failure cannot block the rest.
    for (const step of undo.reverse()) await Promise.resolve(step()).catch(() => {});
    if (mergeRecord) await LeadMerge.deleteOne({ _id: mergeRecord._id }).catch(() => {});
    await Lead.updateOne({ _id: source._id }, { $unset: { mergedAt: 1, mergedInto: 1 } }).catch(() => {});
    throw error;
  }
}

/** Merge history of a lead: every lead that was merged into it, newest first. */
export async function listMerges({ req, id }) {
  const lead = await loadLead(req, id, { populate: false });
  const merges = await LeadMerge.find({ companyId: req.companyId, targetId: lead._id }).sort({ createdAt: -1 });
  return merges.map((m) => ({
    id: m._id.toString(),
    sourceLeadId: m.sourceId.toString(),
    sourceLeadCode: m.sourceCode,
    sourceName: m.sourceSnapshot?.name ?? null,
    mergedByName: m.mergedByName ?? null,
    reason: m.reason ?? null,
    fieldsFilled: m.fieldsFilled,
    moved: Object.fromEntries(m.moved ?? []),
    mergedAt: m.createdAt,
  }));
}
