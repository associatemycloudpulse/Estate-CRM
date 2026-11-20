// Messages from people who are not leads (see unmatched.model.js): list them, link one to a lead, or dismiss it.
import { AppError } from '../../utils/AppError.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { Lead } from '../leads/lead.model.js';
import { loadLead, logActivity } from '../leads/lead.shared.js';
import { Communication } from './communication.model.js';
import { announceConversation } from './communications.realtime.js';
import { reopenConversation } from './conversations.service.js';
import { UnmatchedMessage } from './unmatched.model.js';

const serialize = (m) => ({
  id: m._id.toString(),
  channel: m.channel,
  fromAddress: m.fromAddress,
  fromName: m.fromName ?? null,
  subject: m.subject ?? null,
  body: m.body,
  attachments: (m.attachments ?? []).map((a) => ({ name: a.name, mime: a.mime, size: a.size ?? null, stored: Boolean(a.key) })),
  receivedAt: m.receivedAt,
});

export async function listUnmatched({ req }) {
  const rows = await UnmatchedMessage.find({ companyId: req.companyId, resolvedAt: null }).sort({ receivedAt: -1 }).limit(50);
  return rows.map(serialize);
}

async function load(req, id) {
  const message = await UnmatchedMessage.findOne({ _id: id, companyId: req.companyId, resolvedAt: null });
  if (!message) throw new AppError('This message was already handled, or does not exist.', { status: 404, code: 'NOT_FOUND' });
  return message;
}

/** Records the message on the chosen lead as if it had matched, and remembers the sender's address on the lead when it has none. */
export async function linkUnmatched({ req, id, leadId }) {
  const message = await load(req, id);
  const lead = await loadLead(req, leadId, { populate: false });
  if (lead.archivedAt) throw new AppError('Archived leads are read-only. Restore the lead first.', { status: 409, code: 'ARCHIVED' });

  await Communication.create({
    companyId: req.companyId,
    leadId: lead._id,
    channel: message.channel,
    direction: 'in',
    subject: message.subject,
    body: message.body,
    status: 'received',
    providerMessageId: message.providerMessageId,
    attachments: message.attachments,
    createdAt: message.receivedAt,
  });
  // The next email from this address then matches this lead by itself.
  if (!lead.email) await Lead.updateOne({ _id: lead._id }, { $set: { email: message.fromAddress } });
  message.resolution = 'linked';
  message.resolvedAt = new Date();
  message.resolvedBy = req.user._id;
  message.leadId = lead._id;
  await message.save();
  await reopenConversation(req.companyId, lead._id);
  await logActivity(req, lead._id, 'message', `Email from ${message.fromAddress} linked to this lead`, { channel: 'email' });
  await writeAudit({ req, action: 'communication.link_unmatched', entityType: 'Lead', entityId: lead._id, summary: `Linked an email from ${message.fromAddress} to ${lead.leadCode}` });
  announceConversation(req.companyId, lead._id, 'received');
  return { leadId: lead._id.toString() };
}

export async function dismissUnmatched({ req, id }) {
  const message = await load(req, id);
  message.resolution = 'dismissed';
  message.resolvedAt = new Date();
  message.resolvedBy = req.user._id;
  await message.save();
  await writeAudit({ req, action: 'communication.dismiss_unmatched', entityType: 'UnmatchedMessage', entityId: message._id, summary: `Dismissed an email from ${message.fromAddress}` });
  return { dismissed: true };
}
