// Sending messages to leads, message history per lead, and the inbox of conversations.
// Lead visibility rules apply everywhere: you can only message or read threads of leads you can see.
import { AppError } from '../../utils/AppError.js';
import { paginate } from '../../utils/pagination.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { Company } from '../companies/company.model.js';
import { getConnected } from '../integrations/integrations.service.js';
import { Lead } from '../leads/lead.model.js';
import { leadScopeFilter, loadLead, logActivity } from '../leads/lead.shared.js';
import { Communication } from './communication.model.js';
import { Conversation } from './conversation.model.js';
import { announceConversation } from './communications.realtime.js';
import { leadIdsWithStatusOtherThanOpen, reopenConversation, statusMap } from './conversations.service.js';
import { attemptDelivery } from './delivery.service.js';
import { placeholdersIn } from './providers/senders.js';
import { remainingToday } from './usage.service.js';
import { approvalBlock, leadVars, loadTemplate, renderText } from './templates.service.js';
import { contextVars, missingMessage } from './template-context.service.js';
import { deliveryExtras } from './email-extras.js';
import { readStream } from '../../helpers/storage.service.js';
import { SAFE_INBOUND_TYPES } from '../integrations/webhooks.service.js';
import { Attachment } from '../leads/attachment.model.js';
import { renderHtml, sanitizeEmailHtml } from '../campaigns/email-html.js';

const WINDOW_MS = 24 * 60 * 60 * 1000;
const CHANNEL_LABEL = { whatsapp: 'WhatsApp', email: 'Email' };

const invalid = (path, message) =>
  new AppError('Validation failed', { status: 422, code: 'VALIDATION_ERROR', details: [{ in: 'body', path, message }] });

export function serializeCommunication(c) {
  return {
    id: c._id.toString(),
    leadId: c.leadId.toString(),
    channel: c.channel,
    direction: c.direction,
    subject: c.subject ?? null,
    body: c.body,
    status: c.status,
    error: c.error ?? null,
    simulated: Boolean(c.simulated),
    attempts: c.attempts ?? 0,
    unconfirmed: Boolean(c.unconfirmed),
    nextRetryAt: c.nextRetryAt ?? null,
    templateId: c.templateId?.toString() ?? null,
    campaignId: c.campaignId?.toString() ?? null,
    attachments: (c.attachments ?? []).map((a) => ({ name: a.name, mime: a.mime, size: a.size ?? null, stored: Boolean(a.key) })),
    hasHtml: Boolean(c.html),
    sentByName: c.sentBy?.name ?? null,
    read: c.direction === 'out' ? true : Boolean(c.readAt),
    createdAt: c.createdAt,
  };
}

/** Free text on WhatsApp is allowed only within 24 hours of the customer's last message. */
async function assertWindowOpen(companyId, leadId) {
  const lastInbound = await Communication.findOne({ companyId, leadId, channel: 'whatsapp', direction: 'in' }).sort({ createdAt: -1 }).select('createdAt');
  if (!lastInbound || Date.now() - lastInbound.createdAt.getTime() > WINDOW_MS) {
    throw new AppError('WhatsApp allows free text only within 24 hours of the customer’s last message. Send an approved template instead.', {
      status: 409,
      code: 'WINDOW_CLOSED',
    });
  }
}

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
// What WhatsApp accepts as a message file: images up to 5 MB, documents up to 100 MB (our own 10 MB cap is lower).
const WHATSAPP_IMAGE = /^image\/(jpeg|png)$/;
const WHATSAPP_DOCUMENT = /^(application\/pdf|application\/vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet)|text\/plain|text\/csv)$/;
const WHATSAPP_IMAGE_LIMIT = 5 * 1024 * 1024;

/** One file with the message as its caption, in free text only (a template message cannot carry a file). */
async function resolveWhatsappAttachment({ req, lead, ids, templateId, text }) {
  if (ids.length > 1) throw invalid('attachmentIds', 'WhatsApp sends one file per message. Send the others as separate messages.');
  if (templateId) throw invalid('attachmentIds', 'A template message cannot carry a file. Send the file as a normal message instead.');
  if (!text) throw invalid('text', 'Write a short message to go with the file');
  if (text.length > 1024) throw invalid('text', 'A message sent with a file can be at most 1024 characters (WhatsApp limit for captions)');
  const file = await Attachment.findOne({ _id: ids[0], companyId: req.companyId, leadId: lead._id, deletedAt: null });
  if (!file) throw invalid('attachmentIds', 'The file does not belong to this lead, or was deleted');
  const image = WHATSAPP_IMAGE.test(file.mimeType);
  if (!image && !WHATSAPP_DOCUMENT.test(file.mimeType)) throw invalid('attachmentIds', 'WhatsApp accepts JPG and PNG images, and PDF, Word, Excel, text and CSV documents');
  if (image && file.size > WHATSAPP_IMAGE_LIMIT) throw invalid('attachmentIds', 'WhatsApp images can be at most 5 MB');
  return [{ name: file.originalName, mime: file.mimeType, size: file.size, key: file.storageKey }];
}

/** Files from the lead's own file list, to go with an email. Email only; the total stays under what mail servers accept. */
async function resolveAttachments({ req, lead, channel, ids, templateId, text }) {
  if (!ids?.length) return undefined;
  if (channel === 'whatsapp') return resolveWhatsappAttachment({ req, lead, ids, templateId, text });
  const files = await Attachment.find({ _id: { $in: ids }, companyId: req.companyId, leadId: lead._id, deletedAt: null });
  if (files.length !== new Set(ids).size) throw invalid('attachmentIds', 'One of the files does not belong to this lead, or was deleted');
  if (files.reduce((n, f) => n + f.size, 0) > MAX_ATTACHMENT_BYTES) throw invalid('attachmentIds', 'The files add up to more than 10 MB. Send fewer or smaller files.');
  return files.map((f) => ({ name: f.originalName, mime: f.mimeType, size: f.size, key: f.storageKey }));
}

export async function sendMessage({ req, leadId, body }) {
  const lead = await loadLead(req, leadId, { populate: false });
  if (lead.archivedAt) throw new AppError('Archived leads are read-only. Restore the lead first.', { status: 409, code: 'ARCHIVED' });
  const { channel } = body;
  const label = CHANNEL_LABEL[channel];

  if (lead.consent?.[channel]?.status === 'withdrawn') {
    throw new AppError(`This lead has withdrawn ${label} consent, so no ${label} messages can be sent.`, { status: 409, code: 'CONSENT_WITHDRAWN' });
  }
  const to = channel === 'whatsapp' ? lead.phoneNormalized : lead.email;
  if (!to) throw invalid('channel', channel === 'email' ? 'This lead has no email address' : 'This lead has no valid phone number');

  const connection = await getConnected(req.companyId, channel);
  if (!connection) {
    throw new AppError(`${label} is not connected. Ask an admin to connect it under Integrations.`, { status: 409, code: 'NOT_CONNECTED' });
  }

  const company = await Company.findById(req.companyId).select('name');
  const vars = leadVars({ lead, agentName: req.user.name, companyName: company?.name });
  let template = null;
  let text = body.text;
  let subject = body.subject;
  let html;
  if (body.templateId) {
    template = await loadTemplate(req, body.templateId);
    if (!template.active) throw invalid('templateId', 'This template is switched off');
    if (template.channel !== channel) throw invalid('templateId', `This is a ${CHANNEL_LABEL[template.channel]} template, not ${label}`);
    // Visit, booking and payment placeholders come from the lead's records; with none to read, nothing is sent.
    const used = [...placeholdersIn(template.body), ...placeholdersIn(template.subject ?? ''), ...placeholdersIn(template.bodyHtml ?? '')];
    const context = await contextVars({ companyId: req.companyId, lead, needed: used });
    const unmet = missingMessage(context.missing);
    if (unmet) throw new AppError(unmet, { status: 409, code: 'MISSING_CONTEXT', details: context.missing });
    Object.assign(vars, context.vars);
    text = renderText(template.body, vars);
    subject = renderText(template.subject, vars);
    // A designed email template also carries HTML; values are escaped so a name can never inject markup.
    if (channel === 'email' && template.bodyHtml) html = renderHtml(sanitizeEmailHtml(template.bodyHtml), vars);
  }
  if (channel === 'email' && !subject) throw invalid('subject', 'Add a subject for the email');

  const attachments = await resolveAttachments({ req, lead, channel, ids: body.attachmentIds, templateId: body.templateId, text });

  // WhatsApp lets a business send free text only within 24 hours of the customer's last message; outside that
  // window only an approved template may start the conversation. Simulated mode skips the rule so demos work.
  const approvedTemplate = template?.whatsappTemplateName ? template : null;
  // A live send of a template WhatsApp has not approved would only be refused by Meta (and count against the account's
  // quality). Stop it here with the reason. Simulated mode sends nothing, so it is not held back.
  const blocked = connection.mode === 'live' && channel === 'whatsapp' ? approvalBlock(approvedTemplate) : null;
  if (blocked) throw new AppError(blocked, { status: 409, code: 'TEMPLATE_NOT_APPROVED' });
  if (channel === 'whatsapp' && connection.mode === 'live' && !approvedTemplate) await assertWindowOpen(req.companyId, lead._id);

  // Daily limit per channel. Failed and simulated messages do not count: the provider never took them.
  const usage = await remainingToday(req.companyId, channel, connection.config);
  if (connection.mode === 'live' && usage.remaining <= 0) {
    throw new AppError(`The daily ${label} limit (${usage.limit} messages) has been reached. It resets at midnight, or an admin can raise it under Integrations.`, {
      status: 429,
      code: 'LIMIT_REACHED',
    });
  }

  const record = await Communication.create({
    companyId: req.companyId,
    leadId: lead._id,
    channel,
    direction: 'out',
    subject: channel === 'email' ? subject : undefined,
    body: text,
    html,
    attachments,
    templateId: template?._id,
    status: 'queued',
    sentBy: req.user._id,
    delivery: approvedTemplate
      ? { template: { name: approvedTemplate.whatsappTemplateName, language: approvedTemplate.language, params: placeholdersIn(approvedTemplate.body).map((p) => vars[p] ?? '') } }
      : undefined,
  });

  const extras = await deliveryExtras(record, lead);
  const outcome = await attemptDelivery({ record, connection, to, subject, extras });
  if (outcome === 'failed') {
    announceConversation(req.companyId, lead._id, 'failed');
    await writeAudit({ req, action: 'communication.failed', entityType: 'Lead', entityId: lead._id, summary: `${label} to ${lead.leadCode} failed`, meta: { communicationId: record._id.toString(), error: record.error } });
    throw new AppError(`${label} message was not sent: ${record.error}`, { status: 502, code: 'SEND_FAILED', details: { communicationId: record._id.toString() } });
  }
  announceConversation(req.companyId, lead._id, 'sent');

  // Nothing went to the customer yet (simulated, or waiting for a retry), so the lead is not marked as contacted.
  const delivered = outcome === 'sent';
  if (delivered) await Lead.updateOne({ _id: lead._id }, { $set: { lastContactedAt: new Date() } });
  const note = outcome === 'sent' ? 'sent' : outcome === 'simulated' ? 'recorded as a simulation (not sent)' : 'queued to retry';
  await logActivity(req, lead._id, 'message', `${label} ${note}: ${text.slice(0, 80)}${text.length > 80 ? '…' : ''}`, { communicationId: record._id.toString(), channel });
  await writeAudit({
    req,
    action: 'communication.send',
    entityType: 'Lead',
    entityId: lead._id,
    summary: outcome === 'sent' ? `Sent ${label} to ${lead.leadCode}` : outcome === 'simulated' ? `Recorded simulated ${label} for ${lead.leadCode} (not sent)` : `Queued ${label} to ${lead.leadCode} for retry`,
    meta: { communicationId: record._id.toString(), channel, outcome, templateId: template?._id.toString() },
  });
  return serializeCommunication(await record.populate('sentBy', 'name'));
}

/**
 * A person sends a failed message again. Same text, same lead, same checks as a new send (consent, connection, limit,
 * WhatsApp's 24-hour window, template approval), on the same record so the thread does not fill with duplicates.
 * A message that "may have been sent" (no answer from the provider) is allowed too: the person has been told to check first.
 */
export async function resendMessage({ req, id }) {
  const record = await Communication.findOne({ _id: id, companyId: req.companyId, direction: 'out' });
  if (!record) throw new AppError('Message not found', { status: 404, code: 'NOT_FOUND' });
  const lead = await loadLead(req, record.leadId, { populate: false });
  if (record.status !== 'failed') throw new AppError('Only a failed message can be sent again.', { status: 409, code: 'NOT_FAILED' });
  if (lead.archivedAt) throw new AppError('Archived leads are read-only. Restore the lead first.', { status: 409, code: 'ARCHIVED' });
  const channel = record.channel;
  const label = CHANNEL_LABEL[channel];
  if (lead.consent?.[channel]?.status === 'withdrawn') {
    throw new AppError(`This lead has withdrawn ${label} consent, so no ${label} messages can be sent.`, { status: 409, code: 'CONSENT_WITHDRAWN' });
  }
  const to = channel === 'whatsapp' ? lead.phoneNormalized : lead.email;
  if (!to) throw new AppError(channel === 'email' ? 'This lead has no email address' : 'This lead has no valid phone number', { status: 409, code: 'NO_ADDRESS' });
  const connection = await getConnected(req.companyId, channel);
  if (!connection) throw new AppError(`${label} is not connected. Ask an admin to connect it under Integrations.`, { status: 409, code: 'NOT_CONNECTED' });

  if (connection.mode === 'live' && channel === 'whatsapp') {
    if (record.delivery?.template?.name) {
      const template = record.templateId ? await loadTemplate(req, record.templateId).catch(() => null) : null;
      const blocked = template ? approvalBlock(template) : null;
      if (blocked) throw new AppError(blocked, { status: 409, code: 'TEMPLATE_NOT_APPROVED' });
    } else {
      await assertWindowOpen(req.companyId, lead._id);
    }
  }
  const usage = await remainingToday(req.companyId, channel, connection.config);
  if (connection.mode === 'live' && usage.remaining <= 0) {
    throw new AppError(`The daily ${label} limit (${usage.limit} messages) has been reached. It resets at midnight, or an admin can raise it under Integrations.`, { status: 429, code: 'LIMIT_REACHED' });
  }

  // Claim it: two people pressing Resend at once must not send it twice.
  const claimed = await Communication.findOneAndUpdate(
    { _id: record._id, status: 'failed' },
    { $set: { status: 'queued', attempts: 0, unconfirmed: false }, $unset: { nextRetryAt: 1 }, $inc: { resends: 1 } },
    { new: true },
  );
  if (!claimed) throw new AppError('Only a failed message can be sent again.', { status: 409, code: 'NOT_FAILED' });

  const extras = await deliveryExtras(claimed, lead);
  const outcome = await attemptDelivery({ record: claimed, connection, to, subject: claimed.subject, extras });
  announceConversation(req.companyId, lead._id, outcome === 'failed' ? 'failed' : 'sent');
  await writeAudit({
    req,
    action: 'communication.resend',
    entityType: 'Lead',
    entityId: lead._id,
    summary: `Sent ${label} again to ${lead.leadCode} (${outcome})`,
    meta: { communicationId: claimed._id.toString(), channel, outcome },
  });
  if (outcome === 'failed') {
    throw new AppError(`${label} message was not sent: ${claimed.error}`, { status: 502, code: 'SEND_FAILED', details: { communicationId: claimed._id.toString() } });
  }
  if (outcome === 'sent') await Lead.updateOne({ _id: lead._id }, { $set: { lastContactedAt: new Date() } });
  return serializeCommunication(await claimed.populate('sentBy', 'name'));
}

export async function listMessages({ req, query }) {
  await loadLead(req, query.leadId, { populate: false });
  const result = await paginate(
    Communication,
    { companyId: req.companyId, leadId: query.leadId },
    { page: query.page, limit: query.limit, sort: { createdAt: -1 }, populate: { path: 'sentBy', select: 'name' }, lean: false },
  );
  return { data: result.data.map(serializeCommunication), meta: result.meta };
}

/** Opening a conversation marks its inbound messages as read. */
export async function markRead({ req, leadId }) {
  await loadLead(req, leadId, { populate: false });
  const result = await Communication.updateMany({ companyId: req.companyId, leadId, direction: 'in', readAt: null }, { $set: { readAt: new Date() } });
  if (result.modifiedCount > 0) announceConversation(req.companyId, leadId, 'read'); // other tabs drop their unread badge
  return { marked: result.modifiedCount };
}

const INBOX_LIMIT = 100;
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * One row per lead with messages: the latest message, unread count, owner, stage and conversation status. Newest first.
 * Filters (all optional): q (lead name, code or phone), channel (a message on that channel), unread, assignee
 * ("me", "unassigned" or a user id) and status (open / pending / resolved; no stored status means open).
 */
export async function inbox({ req, query = {} }) {
  const leadFilter = { ...leadScopeFilter(req) };
  const and = [];
  if (query.q) {
    const rx = new RegExp(escapeRegex(query.q), 'i');
    and.push({ $or: [{ name: rx }, { leadCode: rx }, { phone: rx }] });
  }
  if (query.assignee === 'me') leadFilter.ownerId = req.user._id;
  else if (query.assignee === 'unassigned') and.push({ $or: [{ ownerId: null }, { ownerId: { $exists: false } }] });
  else if (query.assignee) leadFilter.ownerId = query.assignee;
  const filter = and.length ? { $and: [leadFilter, ...and] } : leadFilter;

  let visible = await Lead.distinct('_id', filter);
  if (query.status) {
    const notOpen = await leadIdsWithStatusOtherThanOpen(req.companyId, visible);
    if (query.status === 'open') {
      const skip = new Set(notOpen.map(String));
      visible = visible.filter((id) => !skip.has(id.toString()));
    } else {
      const rows = await Conversation.find({ companyId: req.companyId, leadId: { $in: visible }, status: query.status }).select('leadId').lean();
      visible = rows.map((r) => r.leadId);
    }
  }
  if (!visible.length) return [];

  const match = { companyId: req.companyId, leadId: { $in: visible } };
  if (query.channel) match.channel = query.channel;
  const pipeline = [
    { $match: match },
    { $sort: { createdAt: -1 } },
    {
      $group: {
        _id: '$leadId',
        last: { $first: '$$ROOT' },
        unread: { $sum: { $cond: [{ $and: [{ $eq: ['$direction', 'in'] }, { $eq: [{ $ifNull: ['$readAt', null] }, null] }] }, 1, 0] } },
        channels: { $addToSet: '$channel' },
      },
    },
  ];
  if (query.unread) pipeline.push({ $match: { unread: { $gt: 0 } } });
  pipeline.push({ $sort: { 'last.createdAt': -1 } }, { $limit: INBOX_LIMIT });
  const rows = await Communication.aggregate(pipeline);

  const ids = rows.map((r) => r._id);
  const [leads, statuses] = await Promise.all([
    Lead.find({ _id: { $in: ids } }).select('name leadCode ownerId stageKey priority').populate('ownerId', 'name'),
    statusMap(req.companyId, ids),
  ]);
  const byId = new Map(leads.map((l) => [l._id.toString(), l]));
  return rows.map((r) => {
    const lead = byId.get(r._id.toString());
    return {
      leadId: r._id.toString(),
      leadName: lead?.name ?? 'Unknown lead',
      leadCode: lead?.leadCode ?? '',
      ownerId: lead?.ownerId?._id?.toString() ?? null,
      ownerName: lead?.ownerId?.name ?? null,
      stageKey: lead?.stageKey ?? null,
      priority: lead?.priority ?? null,
      status: statuses.get(r._id.toString()) ?? 'open',
      channels: r.channels,
      unread: r.unread,
      last: { channel: r.last.channel, direction: r.last.direction, body: r.last.body.slice(0, 140), status: r.last.status, at: r.last.createdAt },
    };
  });
}

/**
 * Moves a conversation to the right lead. A WhatsApp number that was not known becomes a new lead on its first message;
 * when that person is really an existing lead, their messages are moved onto that lead. The emptied lead is left alone
 * (an agent can merge or archive it). A campaign message is never moved onto a lead that already has one for that campaign.
 */
export async function relinkConversation({ req, leadId, targetLeadId }) {
  if (String(leadId) === String(targetLeadId)) throw invalid('targetLeadId', 'Choose a different lead');
  const [source, target] = await Promise.all([loadLead(req, leadId, { populate: false }), loadLead(req, targetLeadId, { populate: false })]);
  if (target.archivedAt) throw new AppError('Archived leads are read-only. Restore the lead first.', { status: 409, code: 'ARCHIVED' });

  const campaigns = await Communication.distinct('campaignId', { companyId: req.companyId, leadId: target._id, campaignId: { $type: 'objectId' } });
  const result = await Communication.updateMany(
    { companyId: req.companyId, leadId: source._id, ...(campaigns.length ? { campaignId: { $nin: campaigns } } : {}) },
    { $set: { leadId: target._id } },
  );
  await Conversation.deleteOne({ companyId: req.companyId, leadId: source._id });
  await reopenConversation(req.companyId, target._id);

  const text = `${result.modifiedCount} message(s) moved from ${source.leadCode} to ${target.leadCode}`;
  await logActivity(req, target._id, 'message', text, { from: source._id.toString() });
  await logActivity(req, source._id, 'message', text, { to: target._id.toString() });
  await writeAudit({ req, action: 'communication.relink', entityType: 'Lead', entityId: target._id, summary: text, meta: { from: source._id.toString(), to: target._id.toString(), moved: result.modifiedCount } });
  announceConversation(req.companyId, source._id, 'status');
  announceConversation(req.companyId, target._id, 'received');
  return { moved: result.modifiedCount, fromLeadId: source._id.toString(), toLeadId: target._id.toString() };
}

/** Streams a file that went with a message (sent by us or received). The lead's visibility rules apply. */
export async function openMessageAttachment({ req, id, index }) {
  const record = await Communication.findOne({ _id: id, companyId: req.companyId });
  if (!record) throw new AppError('Message not found', { status: 404, code: 'NOT_FOUND' });
  await loadLead(req, record.leadId, { populate: false });
  const file = record.attachments?.[Number(index)];
  if (!file?.key) throw new AppError('This file was not kept.', { status: 404, code: 'NOT_FOUND' });
  // A received file is untrusted: only types that are safe on their own keep their type, everything else downloads as plain data.
  const mime = record.direction === 'in' && !SAFE_INBOUND_TYPES.has(file.mime) ? 'application/octet-stream' : file.mime;
  return { stream: await readStream(file.key), name: file.name, mimeType: mime, size: file.size };
}
