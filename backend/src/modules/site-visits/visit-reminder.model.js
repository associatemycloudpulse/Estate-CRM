// A WhatsApp / email reminder for the CUSTOMER, queued when a visit is scheduled or moved.
// Nothing sends these yet: Part 13 turns on the provider and a job reads `status: 'pending'` rows whose `sendAt` has
// passed. Until then they only wait, so scheduling a visit never depends on a provider being connected.
import mongoose from 'mongoose';
import { CHANNELS } from '../communications/message-template.model.js';

const { ObjectId } = mongoose.Schema.Types;

export const REMINDER_STATUSES = ['pending', 'sent', 'failed', 'cancelled'];

const visitReminderSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    visitId: { type: ObjectId, ref: 'SiteVisit', required: true },
    leadId: { type: ObjectId, ref: 'Lead', required: true },
    channel: { type: String, enum: CHANNELS, required: true },
    to: { type: String, required: true },
    subject: { type: String, maxlength: 200 },
    body: { type: String, required: true, maxlength: 2000 },
    sendAt: { type: Date, required: true },
    status: { type: String, enum: REMINDER_STATUSES, default: 'pending', required: true },
    providerMessageId: String,
    error: { type: String, maxlength: 300 },
  },
  { timestamps: true },
);

visitReminderSchema.index({ companyId: 1, visitId: 1, status: 1 });
visitReminderSchema.index({ status: 1, sendAt: 1 }); // the Part 13 sender scans this

export const VisitReminder = mongoose.model('VisitReminder', visitReminderSchema);
