import mongoose from 'mongoose';
import { STAGE_CATEGORIES, STAGE_CHANGE_VIA } from '../../constants/lead.js';

const { ObjectId } = mongoose.Schema.Types;

/**
 * One row per stage change of a lead: where it came from, where it went, who did it, when, why (lost reason, note)
 * and how long it had been in the stage it left. Append-only. Names are copied so history still reads correctly after
 * a stage is renamed or removed.
 */
const leadStageHistorySchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    leadId: { type: ObjectId, ref: 'Lead', required: true },
    fromStageKey: String,
    fromStageName: String,
    fromCategory: { type: String, enum: STAGE_CATEGORIES },
    toStageKey: { type: String, required: true },
    toStageName: { type: String, required: true },
    toCategory: { type: String, enum: STAGE_CATEGORIES, required: true },
    lostReasonKey: String,
    note: { type: String, maxlength: 500 },
    via: { type: String, enum: STAGE_CHANGE_VIA, default: 'manual' },
    // Milliseconds the lead spent in the stage it just left (null for the first entry).
    durationMs: { type: Number, min: 0 },
    actorId: { type: ObjectId, ref: 'User' },
    actorName: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

leadStageHistorySchema.index({ companyId: 1, leadId: 1, createdAt: -1 });
leadStageHistorySchema.index({ companyId: 1, toStageKey: 1, createdAt: -1 });
leadStageHistorySchema.index({ leadId: 1, toStageKey: 1 }); // reports: furthest stage a lead reached

export const LeadStageHistory = mongoose.model('LeadStageHistory', leadStageHistorySchema);
