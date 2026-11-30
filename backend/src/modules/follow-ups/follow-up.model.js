import mongoose from 'mongoose';
import { FOLLOW_UP_OUTCOME_CODES, FOLLOW_UP_PRIORITIES, FOLLOW_UP_STATUSES, FOLLOW_UP_TYPES } from './follow-up.constants.js';

export { FOLLOW_UP_PRIORITIES, FOLLOW_UP_STATUSES, FOLLOW_UP_TYPES };

const { ObjectId } = mongoose.Schema.Types;

/**
 * A follow-up / task. It can be linked to a lead, to a customer, to both, or to neither (a general task).
 * "In progress" is not a status of its own: a pending task with `startedAt` set is in progress, so every report that
 * counts open work by `status: 'pending'` keeps working.
 * Reminders are tracked in the ReminderExecution collection, not on this document.
 */
const followUpSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    leadId: { type: ObjectId, ref: 'Lead' },
    customerId: { type: ObjectId, ref: 'CustomerProfile' },
    ownerId: { type: ObjectId, ref: 'User', required: true },
    teamId: { type: ObjectId, ref: 'Team' },
    createdBy: { type: ObjectId, ref: 'User' },
    type: { type: String, enum: FOLLOW_UP_TYPES, default: 'call' },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    notes: { type: String, maxlength: 1000 }, // the task description (exposed as `description` by the API)
    priority: { type: String, enum: FOLLOW_UP_PRIORITIES, default: 'normal' },
    dueAt: { type: Date, required: true },
    reminderMinutesBefore: { type: Number, default: 30, min: 0, max: 10080 },
    status: { type: String, enum: FOLLOW_UP_STATUSES, default: 'pending' },
    startedAt: Date,
    startedBy: { type: ObjectId, ref: 'User' },
    completedAt: Date,
    completedBy: { type: ObjectId, ref: 'User' },
    outcomeCode: { type: String, enum: FOLLOW_UP_OUTCOME_CODES },
    outcome: { type: String, maxlength: 500 }, // free-text comment that goes with the outcome
    cancelledAt: Date,
    cancelledBy: { type: ObjectId, ref: 'User' },
    cancelReason: { type: String, maxlength: 300 },
    rescheduleCount: { type: Number, default: 0 },
    lastRescheduledAt: Date,
    // Set only on tasks an automation created: `<executionId>:<action index>`. Unique, so a retried action cannot create the task twice.
    automationKey: { type: String },
    // What makes two open tasks "the same one" (see follow-up.dedupe.js). Tasks saved before it existed have none.
    dedupeKey: { type: String },
  },
  { timestamps: true },
);

followUpSchema.index({ companyId: 1, ownerId: 1, status: 1, dueAt: 1 });
followUpSchema.index({ companyId: 1, leadId: 1, dueAt: -1 });
followUpSchema.index({ companyId: 1, customerId: 1, dueAt: -1 });
followUpSchema.index({ companyId: 1, status: 1, dueAt: 1 }); // reminder scan and calendar ranges
followUpSchema.index({ companyId: 1, teamId: 1, status: 1, dueAt: 1 });
followUpSchema.index({ companyId: 1, ownerId: 1, status: 1, priority: 1 });

followUpSchema.index({ automationKey: 1 }, { unique: true, partialFilterExpression: { automationKey: { $type: 'string' } } });
// No two OPEN tasks with the same key. Completed, cancelled and older tasks without a key are outside the index.
followUpSchema.index({ companyId: 1, dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' }, status: 'pending' } });

export const FollowUp =mongoose.model('FollowUp', followUpSchema);
