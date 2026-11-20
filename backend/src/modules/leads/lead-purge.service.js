import { assertCan } from '../../helpers/permissions.helper.js';
import { AppError } from '../../utils/AppError.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { Booking } from '../bookings/booking.model.js';
import { FollowUp } from '../follow-ups/follow-up.model.js';
import { getSettingsDocument } from '../settings/company-settings.service.js';
import { Lead } from './lead.model.js';
import { LeadActivity } from './lead-activity.model.js';
import { loadLead, serializeLead } from './lead.shared.js';

/** Used when the company has not configured `retention.archivedLeadPurgeDays`. */
export const DEFAULT_PURGE_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;

const refuse = (message, code) => new AppError(message, { status: 409, code });

/**
 * Permanently deletes a lead. Allowed only for `lead:delete` holders, only for leads that are archived for at least the
 * company's retention period, and never when a booking exists. The lead's timeline (LeadActivity) is kept as history,
 * and the audit log stores a snapshot of what was removed.
 */
export async function purgeLead({ req, id }) {
  assertCan(req, 'lead:delete');
  const lead = await loadLead(req, id);

  if (!lead.archivedAt) throw refuse('Archive the lead first. Only archived leads can be deleted permanently.', 'NOT_ARCHIVED');

  const settings = await getSettingsDocument(req.companyId);
  const days = settings.retention?.archivedLeadPurgeDays ?? DEFAULT_PURGE_DAYS;
  const eligibleAt = new Date(lead.archivedAt.getTime() + days * DAY);
  if (eligibleAt > new Date()) {
    throw new AppError(`This lead must stay archived for ${days} days before it can be deleted permanently.`, {
      status: 409,
      code: 'RETENTION_PERIOD',
      details: { retentionDays: days, eligibleAt: eligibleAt.toISOString() },
    });
  }
  if (await Booking.exists({ companyId: req.companyId, leadId: lead._id })) {
    throw refuse('This lead has bookings and cannot be deleted. Keep it archived instead.', 'HAS_BOOKINGS');
  }

  const snapshot = serializeLead(lead);
  await LeadActivity.create({
    companyId: req.companyId,
    leadId: lead._id,
    type: 'purged',
    summary: `Lead ${lead.leadCode} deleted permanently`,
    actorId: req.user._id,
    actorName: req.user.name,
  });
  await FollowUp.deleteMany({ companyId: req.companyId, leadId: lead._id, status: 'pending' });
  await Lead.deleteOne({ _id: lead._id, companyId: req.companyId });
  await writeAudit({
    req,
    action: 'lead.purge',
    entityType: 'Lead',
    entityId: lead._id,
    summary: `Permanently deleted lead ${lead.leadCode}`,
    before: snapshot,
  });
  return { id: snapshot.id, leadCode: snapshot.leadCode, deleted: true };
}
