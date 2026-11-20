// One message to or from a lead. The body is stored as sent (placeholders already filled), so history never
// changes when a template is edited or deleted later.
import mongoose from 'mongoose';
import { CHANNELS } from './message-template.model.js';

const { ObjectId } = mongoose.Schema.Types;

export const DIRECTIONS = ['out', 'in'];
/** "simulated" = recorded in simulated mode: it was NOT sent anywhere and will never be delivered. */
export const MESSAGE_STATUSES = ['queued', 'sent', 'delivered', 'read', 'failed', 'received', 'simulated', 'bounced'];
/** Delivery only moves forward: a late "sent" callback must not undo "delivered". */
export const STATUS_RANK = { queued: 0, sent: 1, delivered: 2, read: 3 };

const communicationSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    leadId: { type: ObjectId, ref: 'Lead', required: true },
    channel: { type: String, enum: CHANNELS, required: true },
    direction: { type: String, enum: DIRECTIONS, required: true },
    subject: { type: String, maxlength: 200 },
    body: { type: String, required: true, maxlength: 4000 },
    templateId: { type: ObjectId, ref: 'MessageTemplate' },
    status: { type: String, enum: MESSAGE_STATUSES, required: true },
    providerMessageId: { type: String },
    error: { type: String, maxlength: 300 },
    errorCode: { type: String, maxlength: 60 },
    // Who carried it: whatsapp, resend, smtp, or simulated.
    provider: { type: String },
    simulated: { type: Boolean, default: false },
    // Delivery attempts made so far, and (for a queued message that failed in a way worth retrying) when the next one is due.
    attempts: { type: Number, default: 0 },
    // True when the last try ended without an answer (timeout, dropped connection, server error): the provider may have
    // taken the message. It is never re-sent straight away; a delivery report that names it settles the question.
    unconfirmed: { type: Boolean, default: false },
    // How many times a person sent this failed message again. It is part of the email idempotency key, so a deliberate
    // resend is a new send while an automatic retry of the same try is not.
    resends: { type: Number, default: 0 },
    lastAttemptAt: Date,
    nextRetryAt: Date,
    // What a retry needs besides the stored text: the approved WhatsApp template and its filled parameters.
    delivery: { template: { name: String, language: String, params: { type: [String], default: undefined } } },
    sentBy: { type: ObjectId, ref: 'User' },
    // The campaign this message was sent for (null for a one-to-one message). With the lead it is unique: one message per lead per campaign.
    campaignId: { type: ObjectId, ref: 'Campaign' },
    // Email only. The HTML part of a one-to-one email, already filled in. Campaign emails are rebuilt from the campaign instead.
    html: { type: String, maxlength: 200_000 },
    // Email only: files sent with the message (stored privately, see helpers/storage.service.js).
    attachments: { type: [{ _id: false, name: String, mime: String, size: Number, key: String }], default: undefined },
    // Set only on messages an automation sent: `<executionId>:<action index>`. Unique, so a retry never sends twice.
    automationKey: { type: String },
    // Inbound only: when a CRM user opened the conversation. Null means unread (drives the inbox badge).
    readAt: Date,
  },
  { timestamps: true },
);

communicationSchema.index({ companyId: 1, leadId: 1, createdAt: -1 });
communicationSchema.index({ companyId: 1, direction: 1, readAt: 1 });
communicationSchema.index({ status: 1, nextRetryAt: 1 }, { partialFilterExpression: { status: 'queued', nextRetryAt: { $type: 'date' } } });
communicationSchema.index({ companyId: 1, channel: 1, direction: 1, createdAt: -1 });
// One message per lead per campaign, enforced by the database, so a campaign can never message the same lead twice.
communicationSchema.index({ campaignId: 1, leadId: 1 }, { unique: true, partialFilterExpression: { campaignId: { $type: 'objectId' } } });
communicationSchema.index({ automationKey: 1 }, { unique: true, partialFilterExpression: { automationKey: { $type: 'string' } } });
// Provider ids are unique per company; partial (not sparse) because failed sends have none.
communicationSchema.index(
  { companyId: 1, providerMessageId: 1 },
  { unique: true, partialFilterExpression: { providerMessageId: { $type: 'string' } } },
);

export const Communication = mongoose.model('Communication', communicationSchema);
