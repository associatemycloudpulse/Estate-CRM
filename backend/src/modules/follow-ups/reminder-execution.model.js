import mongoose from 'mongoose';
import { REMINDER_KINDS, REMINDER_STATUSES } from './follow-up.constants.js';

const { ObjectId } = mongoose.Schema.Types;

export const MAX_REMINDER_ATTEMPTS = 5;

/**
 * One planned or finished reminder: "tell this person about this task at this due time". It is the work queue and the
 * record in one document.
 *  - Duplicates cannot happen: (followUpId, kind, dueAtKey) is unique, so the job can run twice, or on two servers,
 *    and still produce one execution per task, kind and due time. Moving the due time makes a new key, so a
 *    rescheduled task is reminded again at its new time.
 *  - Retries: a failed delivery goes back to `pending` with a later `nextAttemptAt` (exponential back-off) until
 *    MAX_REMINDER_ATTEMPTS, then it is `failed` and stays visible for support.
 *  - Channels already delivered (`deliveredTo`, `emailedTo`) are remembered, so a retry never repeats a delivery that worked.
 */
const reminderExecutionSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    followUpId: { type: ObjectId, ref: 'FollowUp', required: true },
    ownerId: { type: ObjectId, ref: 'User' },
    kind: { type: String, enum: REMINDER_KINDS, required: true },
    dueAt: { type: Date, required: true }, // the task's due time this execution is for
    dueAtKey: { type: Number, required: true }, // dueAt in milliseconds: part of the uniqueness key
    status: { type: String, enum: REMINDER_STATUSES, default: 'pending' },
    attempts: { type: Number, default: 0 },
    nextAttemptAt: { type: Date, default: Date.now },
    lockedUntil: Date, // a worker that died mid-run releases the claim when this passes
    lastError: { type: String, maxlength: 300 },
    skipReason: String,
    deliveredTo: { type: [ObjectId], default: [] }, // in-app notifications already created
    emailedTo: { type: [ObjectId], default: [] }, // emails already sent
    sentAt: Date,
    finishedAt: Date,
  },
  { timestamps: true },
);

reminderExecutionSchema.index({ followUpId: 1, kind: 1, dueAtKey: 1 }, { unique: true });
reminderExecutionSchema.index({ status: 1, nextAttemptAt: 1 }); // the worker's claim query
reminderExecutionSchema.index({ companyId: 1, followUpId: 1, createdAt: -1 });
reminderExecutionSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 }); // keep three months

export const ReminderExecution = mongoose.model('ReminderExecution', reminderExecutionSchema);
