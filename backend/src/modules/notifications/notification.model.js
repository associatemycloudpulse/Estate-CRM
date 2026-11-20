import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

export const NOTIFICATION_TYPES = [
  'lead_assigned',
  'followup_assigned',
  'followup_reminder',
  'followup_overdue',
  'followup_escalated',
  'visit_assigned',
  'visit_reminder',
  'visit_changed',
  'message_received',
  'message_failed',
  'campaign_update',
  'booking_event',
  'payment_overdue',
  'access_changed',
  'automation',
  'system',
];

/**
 * What a person can switch off, grouped the way they think about it. Every notification type belongs to exactly one
 * group; a group marked `locked` is always delivered (access changes and system notices must not be missed).
 */
export const PREFERENCE_GROUPS = [
  { key: 'lead_assignment', label: 'Lead assigned or reassigned', types: ['lead_assigned'] },
  { key: 'follow_up_due', label: 'Follow-up due', types: ['followup_assigned', 'followup_reminder'] },
  { key: 'follow_up_overdue', label: 'Follow-up overdue', types: ['followup_overdue', 'followup_escalated'] },
  { key: 'site_visits', label: 'Site visit updates', types: ['visit_assigned', 'visit_reminder', 'visit_changed'] },
  { key: 'bookings', label: 'Booking updates', types: ['booking_event'] },
  { key: 'payment_overdue', label: 'Payment overdue', types: ['payment_overdue'] },
  { key: 'incoming_messages', label: 'Incoming messages (WhatsApp and email)', types: ['message_received'] },
  { key: 'message_problems', label: 'Messages that bounced or failed', types: ['message_failed'] },
  { key: 'campaigns', label: 'Campaign paused or finished', types: ['campaign_update'] },
  { key: 'automation', label: 'Automation alerts', types: ['automation'] },
  { key: 'account', label: 'Access and system notices', types: ['access_changed', 'system'], locked: true },
];

export const groupOfType = (type) => PREFERENCE_GROUPS.find((g) => g.types.includes(type));

const notificationSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    userId: { type: ObjectId, ref: 'User', required: true },
    type: { type: String, enum: NOTIFICATION_TYPES, required: true },
    title: { type: String, required: true, maxlength: 160 },
    body: { type: String, maxlength: 400 },
    link: { kind: String, id: String },
    readAt: Date,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

notificationSchema.index({ companyId: 1, userId: 1, createdAt: -1 });
notificationSchema.index({ companyId: 1, userId: 1, readAt: 1 });
// Keep a rolling 90 days of notifications.
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

export const Notification = mongoose.model('Notification', notificationSchema);
