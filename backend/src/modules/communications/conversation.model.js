// The working state of one lead's conversation in the inbox. A conversation with no row here is "open".
// The status is about the team's work (still to answer / waiting on the customer / done), not about delivery.
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

export const CONVERSATION_STATUSES = ['open', 'pending', 'resolved'];

const conversationSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    leadId: { type: ObjectId, ref: 'Lead', required: true },
    status: { type: String, enum: CONVERSATION_STATUSES, default: 'open', required: true },
    statusChangedAt: { type: Date, default: Date.now },
    statusChangedBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

conversationSchema.index({ companyId: 1, leadId: 1 }, { unique: true });
conversationSchema.index({ companyId: 1, status: 1 });

export const Conversation = mongoose.model('Conversation', conversationSchema);
