import mongoose from 'mongoose';
import { FOLLOW_UP_EVENT_TYPES } from './follow-up.constants.js';

const { ObjectId } = mongoose.Schema.Types;

/**
 * The history of one task: who created, changed, rescheduled, started, completed or cancelled it, and the notes
 * people added. Append-only, except notes: their author may edit one or delete it (soft delete).
 */
const followUpEventSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    followUpId: { type: ObjectId, ref: 'FollowUp', required: true },
    leadId: { type: ObjectId, ref: 'Lead' },
    type: { type: String, enum: FOLLOW_UP_EVENT_TYPES, required: true },
    actorId: { type: ObjectId, ref: 'User' },
    actorName: String,
    text: { type: String, maxlength: 1000 }, // a note, a reason, or a short summary
    data: mongoose.Schema.Types.Mixed, // small structured detail: { from, to } for a reschedule, the outcome code...
    editedAt: Date, // notes only
    deletedAt: Date, // notes only
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

followUpEventSchema.index({ companyId: 1, followUpId: 1, createdAt: -1 });

export const FollowUpEvent = mongoose.model('FollowUpEvent', followUpEventSchema);
