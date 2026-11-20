import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

/**
 * Evidence of every consent decision: who agreed to or opted out of WhatsApp or email, when, and through what.
 * It is append-only history. The CURRENT answer stays on the lead (`lead.consent.<channel>`, which every send checks);
 * this collection only keeps the trail behind it, so an opt-out can always be proved and is never overwritten.
 */
const consentRecordSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    leadId: { type: ObjectId, ref: 'Lead', required: true },
    channel: { type: String, enum: ['whatsapp', 'email'], required: true },
    status: { type: String, enum: ['granted', 'withdrawn'], required: true },
    // How it was captured: website_form, agent_recorded, whatsapp_stop, email_reply, email_complaint, unsubscribe_link, ...
    source: { type: String, trim: true, maxlength: 40, required: true },
    // The address the decision applies to, as it was then (a number or email can change later).
    address: { type: String, trim: true, maxlength: 160 },
    recordedBy: { type: ObjectId, ref: 'User' }, // empty when the customer did it themselves
    note: { type: String, trim: true, maxlength: 300 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

consentRecordSchema.index({ companyId: 1, leadId: 1, createdAt: -1 });
consentRecordSchema.index({ companyId: 1, channel: 1, createdAt: -1 });

// Append-only, like the audit trail: no update and no delete path exists in the application.
const immutable = () => {
  throw new Error('Consent records are immutable');
};
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'findOneAndReplace', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndDelete', 'bulkWrite']) {
  consentRecordSchema.pre(op, immutable);
}
consentRecordSchema.pre('save', function blockResave() {
  if (!this.isNew) throw new Error('Consent records are immutable');
});

export const ConsentRecord = mongoose.model('ConsentRecord', consentRecordSchema);
