import mongoose from 'mongoose';
import { LEAD_PLATFORMS } from '../../constants/lead.js';

const { ObjectId } = mongoose.Schema.Types;

export const LEAD_CAMPAIGN_STATUSES = ['active', 'paused', 'ended'];

/**
 * A marketing / acquisition campaign leads can be attributed to (a Meta ad set, a Google search push, a portal offer).
 * Not related to the WhatsApp / email broadcast `Campaign` model in modules/campaigns, which is a separate thing.
 */
const leadCampaignSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
    sourceId: { type: ObjectId, ref: 'LeadSource', required: true },
    platform: { type: String, enum: LEAD_PLATFORMS }, // Meta Ads campaigns only
    status: { type: String, enum: LEAD_CAMPAIGN_STATUSES, default: 'active' },
    startDate: Date,
    endDate: Date,
    createdBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

leadCampaignSchema.index({ companyId: 1, name: 1 }, { unique: true });
leadCampaignSchema.index({ companyId: 1, sourceId: 1, status: 1 });

export const LeadCampaign = mongoose.model('LeadCampaign', leadCampaignSchema);
