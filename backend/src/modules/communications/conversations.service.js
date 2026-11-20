// Conversation status (open / pending / resolved). A customer's new message always puts the conversation back to open,
// so a resolved thread can never hide a reply nobody has seen.
import { writeAudit } from '../audit-logs/audit.service.js';
import { loadLead } from '../leads/lead.shared.js';
import { announceConversation } from './communications.realtime.js';
import { Conversation } from './conversation.model.js';

/** Map of leadId -> status for the leads that have a stored status. Leads missing from it are open. */
export async function statusMap(companyId, leadIds) {
  const rows = await Conversation.find({ companyId, leadId: { $in: leadIds } }).select('leadId status').lean();
  return new Map(rows.map((r) => [r.leadId.toString(), r.status]));
}

/** Lead ids whose conversation is not open (so "open" can be answered as everything except these). */
export async function leadIdsWithStatusOtherThanOpen(companyId, leadIds) {
  const rows = await Conversation.find({ companyId, leadId: { $in: leadIds }, status: { $ne: 'open' } }).select('leadId').lean();
  return rows.map((r) => r.leadId);
}

export async function reopenConversation(companyId, leadId) {
  await Conversation.updateOne({ companyId, leadId, status: { $ne: 'open' } }, { $set: { status: 'open', statusChangedAt: new Date() }, $unset: { statusChangedBy: 1 } });
}

export async function setConversationStatus({ req, leadId, status }) {
  const lead = await loadLead(req, leadId, { populate: false });
  await Conversation.findOneAndUpdate(
    { companyId: req.companyId, leadId: lead._id },
    { $set: { status, statusChangedAt: new Date(), statusChangedBy: req.user._id } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
  await writeAudit({ req, action: 'communication.status', entityType: 'Lead', entityId: lead._id, summary: `Marked the conversation with ${lead.leadCode} as ${status}`, meta: { status } });
  announceConversation(req.companyId, lead._id, 'status');
  return { leadId: lead._id.toString(), status };
}
