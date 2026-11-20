// A message from someone who is not a lead yet and cannot become one automatically (an email has no phone number, which
// every lead needs). It waits here until a person links it to a lead or dismisses it, so nothing a customer wrote is lost.
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

const unmatchedSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    channel: { type: String, enum: ['email'], default: 'email' },
    fromAddress: { type: String, required: true, lowercase: true, trim: true, maxlength: 200 },
    fromName: { type: String, trim: true, maxlength: 120 },
    subject: { type: String, maxlength: 200 },
    body: { type: String, required: true, maxlength: 4000 },
    providerMessageId: { type: String, required: true },
    attachments: { type: [{ _id: false, name: String, mime: String, size: Number, key: String }], default: undefined },
    receivedAt: { type: Date, default: Date.now },
    resolution: { type: String, enum: ['linked', 'dismissed'] },
    resolvedAt: Date,
    resolvedBy: { type: ObjectId, ref: 'User' },
    leadId: { type: ObjectId, ref: 'Lead' },
  },
  { timestamps: true },
);

unmatchedSchema.index({ companyId: 1, providerMessageId: 1 }, { unique: true });
unmatchedSchema.index({ companyId: 1, resolvedAt: 1, receivedAt: -1 });

export const UnmatchedMessage = mongoose.model('UnmatchedMessage', unmatchedSchema);
