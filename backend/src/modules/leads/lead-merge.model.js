import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

/**
 * One row per completed merge. The merged-away lead is never deleted (it keeps `mergedInto`), and this row keeps
 * a snapshot of both leads as they were, which fields were filled from the source, and how many records moved.
 */
const leadMergeSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    targetId: { type: ObjectId, ref: 'Lead', required: true },
    sourceId: { type: ObjectId, ref: 'Lead', required: true },
    targetCode: String,
    sourceCode: String,
    mergedBy: { type: ObjectId, ref: 'User' },
    mergedByName: String,
    reason: { type: String, maxlength: 300 },
    fieldsFilled: { type: [String], default: [] },
    moved: { type: Map, of: Number, default: {} }, // records re-pointed, by collection
    targetBefore: mongoose.Schema.Types.Mixed,
    sourceSnapshot: mongoose.Schema.Types.Mixed,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

leadMergeSchema.index({ companyId: 1, targetId: 1, createdAt: -1 });
leadMergeSchema.index({ companyId: 1, sourceId: 1 });

export const LeadMerge = mongoose.model('LeadMerge', leadMergeSchema);
