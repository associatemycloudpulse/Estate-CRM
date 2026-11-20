import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

export const ACTIVITY_TYPES = [
  'created',
  'updated',
  'stage_changed',
  'priority_changed',
  'assigned',
  'note',
  'archived',
  'restored',
  'merged',
  'follow_up',
  'attachment',
  'site_visit',
  'booking',
  'payment',
  'message',
  'bulk_update',
  'purged',
];

/** Timeline entries for a lead. Append-only except soft-deleted notes. */
const leadActivitySchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    leadId: { type: ObjectId, ref: 'Lead', required: true },
    type: { type: String, enum: ACTIVITY_TYPES, required: true },
    actorId: { type: ObjectId, ref: 'User' },
    actorName: String,
    summary: { type: String, required: true },
    visibility: { type: String, enum: ['team', 'private'], default: 'team' },
    data: mongoose.Schema.Types.Mixed,
    occurredAt: { type: Date, default: Date.now },
    deletedAt: Date,
  },
  { timestamps: true },
);

leadActivitySchema.index({ companyId: 1, leadId: 1, occurredAt: -1 });
leadActivitySchema.index({ companyId: 1, actorId: 1, occurredAt: -1 });
leadActivitySchema.index({ companyId: 1, occurredAt: -1 }); // dashboard: recent activity
leadActivitySchema.index({ companyId: 1, type: 1, occurredAt: -1 });

export const LeadActivity = mongoose.model('LeadActivity', leadActivitySchema);
