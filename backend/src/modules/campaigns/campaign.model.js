// A one-time bulk message to a set of leads, over WhatsApp or email. The audience is frozen when the campaign starts or
// is scheduled (see CampaignRecipient), so what was sent can always be explained afterwards.
import mongoose from 'mongoose';

const { ObjectId, Mixed } = mongoose.Schema.Types;

export const CAMPAIGN_CHANNELS = ['whatsapp', 'email'];
/** draft -> (scheduled) -> running <-> paused -> completed | cancelled. Only a draft can be edited. */
export const CAMPAIGN_STATUSES = ['draft', 'scheduled', 'running', 'paused', 'completed', 'cancelled'];
export const EDITORS = ['text', 'blocks', 'html'];

const campaignSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
    channel: { type: String, enum: CAMPAIGN_CHANNELS, required: true },
    status: { type: String, enum: CAMPAIGN_STATUSES, default: 'draft', required: true },

    // WhatsApp: an approved template (a business may start a chat only with one). Email: its own subject and body.
    templateId: { type: ObjectId, ref: 'MessageTemplate' },
    subject: { type: String, trim: true, maxlength: 200 },
    bodyText: { type: String, maxlength: 4000 },
    // Email HTML, already sanitised. `blocks` is what the block editor saved, so the campaign can be reopened in it.
    bodyHtml: { type: String, maxlength: 200_000 },
    blocks: { type: Mixed },
    editor: { type: String, enum: EDITORS, default: 'text' },

    // Who gets it: filters over leads (no tag field by design). Empty list = no restriction on that filter.
    audience: {
      stageKeys: { type: [String], default: [] },
      sourceIds: { type: [ObjectId], default: [] },
      priorities: { type: [String], default: [] },
      ownerIds: { type: [ObjectId], default: [] },
      cities: { type: [String], default: [] },
      createdFrom: Date,
      createdTo: Date,
    },

    scheduledAt: Date,
    startedAt: Date,
    finishedAt: Date,
    pausedReason: { type: String, maxlength: 300 },
    // Why the run is waiting right now (daily limit reached...). Cleared when it moves again.
    waitingReason: { type: String, maxlength: 300 },
    // The provider asked us to slow down (or could not be reached): nothing is sent until this time.
    holdUntil: Date,
    // Set when the audience was frozen: how many leads matched and how many of those will actually be messaged.
    totals: { matched: { type: Number, default: 0 }, eligible: { type: Number, default: 0 }, skipped: { type: Number, default: 0 } },

    createdBy: { type: ObjectId, ref: 'User' },
    launchedBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

campaignSchema.index({ companyId: 1, status: 1, createdAt: -1 });
campaignSchema.index({ status: 1, scheduledAt: 1 });

export const Campaign = mongoose.model('Campaign', campaignSchema);
