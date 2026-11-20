// Reusable message text for WhatsApp and email. Placeholders look like {{name}} and are filled per lead when sending.
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

export const CHANNELS = ['whatsapp', 'email'];

const templateSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    channel: { type: String, enum: CHANNELS, required: true },
    subject: { type: String, trim: true, maxlength: 200 },
    body: { type: String, required: true, trim: true, maxlength: 2000 },
    // Email only: a designed version of the message. body stays as its plain-text twin; blocks is what the block editor saved.
    bodyHtml: { type: String, maxlength: 200_000 },
    blocks: { type: mongoose.Schema.Types.Mixed },
    editor: { type: String, enum: ['text', 'blocks', 'html'], default: 'text' },
    // WhatsApp only allows business-started messages through templates Meta has approved. This is that template's
    // name in the Meta account; when it is set, live sends use the approved template instead of free text.
    whatsappTemplateName: { type: String, trim: true, maxlength: 120 },
    language: { type: String, trim: true, default: 'en', maxlength: 10 },
    // What Meta says about the approved template named above. No row means "not checked yet" (shown as unverified).
    // A live send of an approved template is allowed only when this says "approved"; changing the name or language
    // clears it, because the new template has to be checked again.
    approval: {
      status: { type: String, enum: ['pending', 'approved', 'rejected', 'paused'] },
      reason: { type: String, maxlength: 300 },
      checkedAt: Date,
    },
    active: { type: Boolean, default: true },
    createdBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

templateSchema.index({ companyId: 1, channel: 1, name: 1 }, { unique: true });

export const MessageTemplate = mongoose.model('MessageTemplate', templateSchema);
