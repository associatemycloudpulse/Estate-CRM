import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

const attachmentSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    leadId: { type: ObjectId, ref: 'Lead', required: true },
    uploadedBy: { type: ObjectId, ref: 'User', required: true },
    originalName: { type: String, required: true, maxlength: 160 },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    storageKey: { type: String, required: true },
    sha256: { type: String, required: true },
    deletedAt: Date,
    deletedBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

attachmentSchema.index({ companyId: 1, leadId: 1, createdAt: -1 });
attachmentSchema.index({ storageKey: 1 }, { unique: true });

export const Attachment = mongoose.model('Attachment', attachmentSchema);
