import mongoose from 'mongoose';
import { ACTION_RESULT_STATUSES, ACTION_TYPES, EXECUTION_MODES, EXECUTION_STATUSES, TRIGGER_EVENTS } from './automation.constants.js';

const { ObjectId } = mongoose.Schema.Types;

const actionResultSchema = new mongoose.Schema(
  {
    index: { type: Number, required: true },
    type: { type: String, enum: ACTION_TYPES, required: true },
    status: { type: String, enum: ACTION_RESULT_STATUSES, required: true },
    // A reference to what the action made (follow-up, message, notification): never a copy of it.
    resultRef: { kind: String, id: String },
    message: { type: String, maxlength: 300 },
    error: { type: String, maxlength: 300 },
  },
  { _id: false },
);

/**
 * One run of one rule for one lead and one occurrence of an event. It is the work queue and the history in one document,
 * the same shape as the follow-up reminder engine:
 *  - No duplicates: `dedupeKey` (rule + event + lead + occurrence) is unique, so an event reported twice, or a pass
 *    that runs on two servers, still produces one execution.
 *  - Retries: a transient failure goes back to `queued` with a later `nextAttemptAt`. Actions that already finished are
 *    kept in `actionResults` and are never repeated.
 *  - Test runs (`mode: test`) change nothing: they record what WOULD happen.
 */
const automationExecutionSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    ruleId: { type: ObjectId, ref: 'AutomationRule', required: true },
    ruleVersion: { type: Number, required: true },
    event: { type: String, enum: TRIGGER_EVENTS, required: true },
    leadId: { type: ObjectId, ref: 'Lead', required: true },
    // The record the event came from (follow-up, site visit, booking, payment), used to re-check it before acting.
    source: { kind: String, id: String },
    // Small facts of the event that conditions read (for example the stage moved to).
    eventData: { type: mongoose.Schema.Types.Mixed },
    dedupeKey: { type: String, required: true },
    mode: { type: String, enum: EXECUTION_MODES, default: 'live' },
    status: { type: String, enum: EXECUTION_STATUSES, default: 'queued' },
    skipReason: { type: String, maxlength: 60 },
    actionResults: { type: [actionResultSchema], default: [] },
    attempts: { type: Number, default: 0 },
    nextAttemptAt: { type: Date, default: Date.now },
    lockedUntil: Date,
    lastError: { type: String, maxlength: 300 },
    startedAt: Date,
    finishedAt: Date,
    requestedBy: { type: ObjectId, ref: 'User' }, // test runs only
  },
  { timestamps: true },
);

automationExecutionSchema.index({ companyId: 1, dedupeKey: 1 }, { unique: true });
automationExecutionSchema.index({ status: 1, nextAttemptAt: 1 }); // the worker's claim query
automationExecutionSchema.index({ companyId: 1, ruleId: 1, createdAt: -1 });
automationExecutionSchema.index({ companyId: 1, leadId: 1, createdAt: -1 });
automationExecutionSchema.index({ companyId: 1, status: 1, createdAt: -1 });
automationExecutionSchema.index({ createdAt: 1 }, { expireAfterSeconds: 180 * 24 * 60 * 60 }); // keep six months

export const AutomationExecution = mongoose.model('AutomationExecution', automationExecutionSchema);
