import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

export const ASSIGNMENT_KINDS = ['manual', 'bulk', 'auto', 'fallback', 'transfer', 'release'];

/** One row per (re)assignment, so the full ownership history of a lead is kept. */
const leadAssignmentSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    leadId: { type: ObjectId, ref: 'Lead', required: true },
    fromUserId: { type: ObjectId, ref: 'User' },
    toUserId: { type: ObjectId, ref: 'User' }, // empty when the lead is released back to the unassigned queue
    assignedById: { type: ObjectId, ref: 'User' },
    kind: { type: String, enum: ASSIGNMENT_KINDS, required: true },
    reason: { type: String, maxlength: 300 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

leadAssignmentSchema.index({ companyId: 1, leadId: 1, createdAt: -1 });
leadAssignmentSchema.index({ companyId: 1, toUserId: 1, createdAt: -1 });

export const LeadAssignment = mongoose.model('LeadAssignment', leadAssignmentSchema);
