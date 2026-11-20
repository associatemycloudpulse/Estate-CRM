// One lead in a campaign's frozen audience. The unique (campaign, lead) index is the duplicate-send guard: a lead can
// appear once per campaign, however many times the campaign is started, resumed or the server restarts.
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

/** pending -> processing -> done (a message was created for them) | skipped (and why). */
export const RECIPIENT_STATUSES = ['pending', 'processing', 'done', 'skipped'];
export const SKIP_REASONS = ['opted_out', 'no_address', 'missing_data', 'lead_unavailable', 'campaign_cancelled'];

const recipientSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    campaignId: { type: ObjectId, ref: 'Campaign', required: true },
    leadId: { type: ObjectId, ref: 'Lead', required: true },
    status: { type: String, enum: RECIPIENT_STATUSES, default: 'pending', required: true },
    skipReason: { type: String, enum: SKIP_REASONS },
    detail: { type: String, maxlength: 300 },
    communicationId: { type: ObjectId, ref: 'Communication' },
    processingAt: Date,
  },
  { timestamps: true },
);

recipientSchema.index({ campaignId: 1, leadId: 1 }, { unique: true });
recipientSchema.index({ campaignId: 1, status: 1 });

export const CampaignRecipient = mongoose.model('CampaignRecipient', recipientSchema);
