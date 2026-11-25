import mongoose from 'mongoose';
import {
  DEFAULT_LEAD_PRIORITY,
  LEAD_CREATED_VIA,
  LEAD_PLATFORMS,
  LEAD_PRIORITIES,
  LEAD_PURPOSES,
  LEAD_TIMELINES,
  STAGE_CATEGORIES,
} from '../../constants/lead.js';

const { ObjectId } = mongoose.Schema.Types;

const consentSchema = new mongoose.Schema(
  {
    status: { type: String, enum: ['unknown', 'granted', 'withdrawn'], default: 'unknown' },
    updatedAt: Date,
    // How and by whom the status was last set, so a consent decision can always be traced.
    source: { type: String, trim: true, maxlength: 40 },
    updatedBy: { type: ObjectId, ref: 'User' },
    note: { type: String, trim: true, maxlength: 300 },
  },
  { _id: false },
);

const leadSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    leadCode: { type: String, required: true },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
    phone: { type: String, required: true, trim: true },
    phoneNormalized: { type: String, required: true },
    altPhone: { type: String, trim: true },
    altPhoneNormalized: String,
    email: { type: String, trim: true, lowercase: true },
    location: {
      city: { type: String, trim: true, maxlength: 80 },
      locality: { type: String, trim: true, maxlength: 80 },
      preferredLocations: { type: [String], default: undefined },
    },
    requirement: {
      purpose: { type: String, enum: LEAD_PURPOSES },
      propertyTypes: { type: [String], default: undefined },
      budgetMinMinor: { type: Number, min: 0 },
      budgetMaxMinor: { type: Number, min: 0 },
      bedrooms: { type: Number, min: 0, max: 50 },
      minAreaSqFt: { type: Number, min: 0 },
      maxAreaSqFt: { type: Number, min: 0 },
      configuration: { type: String, trim: true, maxlength: 60 }, // e.g. "3 BHK"
      features: { type: [String], default: undefined },
      timeline: { type: String, enum: LEAD_TIMELINES },
      notes: { type: String, maxlength: 2000 },
    },
    interestedProjectIds: { type: [ObjectId], default: undefined },
    interestedPropertyIds: { type: [ObjectId], default: undefined },
    sourceId: { type: ObjectId, ref: 'LeadSource', required: true },
    sourceDetail: { type: String, trim: true, maxlength: 120 },
    sourcePlatform: { type: String, enum: LEAD_PLATFORMS }, // Meta Ads only: facebook or instagram
    campaignId: { type: ObjectId, ref: 'LeadCampaign' },
    campaignName: { type: String, trim: true, maxlength: 120 },
    attribution: {
      utmSource: String,
      utmMedium: String,
      utmCampaign: String,
      utmTerm: String,
      utmContent: String,
      landingPage: String,
      referrer: String,
      externalLeadId: String,
      adSetId: String,
      adId: String,
      formId: String,
    },
    // Where leads merged into this one originally came from (source, campaign, UTM), so attribution is never lost.
    sourceHistory: {
      type: [
        new mongoose.Schema(
          {
            leadId: ObjectId,
            leadCode: String,
            sourceId: { type: ObjectId, ref: 'LeadSource' },
            sourceDetail: String,
            campaignName: String,
            attribution: mongoose.Schema.Types.Mixed,
            createdVia: String,
            leadCreatedAt: Date,
            mergedAt: Date,
          },
          { _id: false },
        ),
      ],
      default: undefined,
    },
    stageKey: { type: String, required: true },
    stageCategory: { type: String, enum: STAGE_CATEGORIES, required: true },
    stageEnteredAt: { type: Date, required: true },
    priority: { type: String, enum: LEAD_PRIORITIES, default: DEFAULT_LEAD_PRIORITY },
    lostReasonKey: String,
    lostNote: { type: String, maxlength: 500 },
    ownerId: { type: ObjectId, ref: 'User' },
    teamId: { type: ObjectId, ref: 'Team' },
    branchId: { type: ObjectId },
    sharedWith: { type: [ObjectId], default: undefined },
    assignedAt: Date,
    assignedBy: { type: ObjectId, ref: 'User' },
    firstContactedAt: Date,
    lastContactedAt: Date,
    nextFollowUpAt: Date,
    // Written by the follow-up module: the last try to reach the customer (even if nobody answered), what came of it,
    // and what the next planned action is.
    lastContactAttemptAt: Date,
    lastContactOutcome: String,
    nextActionType: String,
    nextActionTitle: String,
    tags: { type: [String], default: undefined },
    // Values of the company's custom fields (definitions live in companySettings.customFields), keyed by field key.
    customFields: { type: Map, of: mongoose.Schema.Types.Mixed },
    consent: {
      whatsapp: { type: consentSchema, default: () => ({}) },
      email: { type: consentSchema, default: () => ({}) },
    },
    // Advisory lead score (modules/scoring). It never changes the stage or the Hot/Warm/Cold priority. The score and its
    // factors live only here: there is no second copy elsewhere.
    score: {
      value: { type: Number, min: 0, max: 100 },
      category: { type: String, enum: ['high', 'medium', 'low'] },
      factors: {
        type: [
          new mongoose.Schema(
            { key: String, label: String, points: Number, max: Number, detail: String },
            { _id: false },
          ),
        ],
        default: undefined,
      },
      calculatedAt: Date,
    },
    customerProfileId: { type: ObjectId, ref: 'CustomerProfile' }, // set when the lead first books a unit
    duplicateOf: { type: ObjectId, ref: 'Lead' },
    mergedInto: { type: ObjectId, ref: 'Lead' },
    mergedAt: Date,
    archivedAt: Date,
    createdBy: { type: ObjectId, ref: 'User' },
    createdVia: { type: String, enum: LEAD_CREATED_VIA, default: 'manual' },
  },
  { timestamps: true },
);

leadSchema.index({ companyId: 1, leadCode: 1 }, { unique: true });
leadSchema.index({ companyId: 1, phoneNormalized: 1 });
leadSchema.index({ companyId: 1, email: 1 }, { sparse: true });
leadSchema.index({ companyId: 1, altPhoneNormalized: 1 }, { sparse: true });
leadSchema.index({ companyId: 1, stageCategory: 1, stageKey: 1, updatedAt: -1 });
leadSchema.index({ companyId: 1, ownerId: 1, stageCategory: 1, nextFollowUpAt: 1 });
leadSchema.index({ companyId: 1, teamId: 1, stageCategory: 1 });
leadSchema.index({ companyId: 1, sourceId: 1, createdAt: -1 });
leadSchema.index({ companyId: 1, priority: 1, createdAt: -1 });
leadSchema.index({ companyId: 1, createdAt: -1 });
leadSchema.index({ companyId: 1, stageCategory: 1, stageEnteredAt: -1 }); // dashboard: conversions in a period
leadSchema.index({ companyId: 1, ownerId: 1, createdAt: -1 }); // dashboard: leads by agent
leadSchema.index({ companyId: 1, teamId: 1, createdAt: -1 }); // dashboard: leads by team
leadSchema.index({ companyId: 1, archivedAt: 1 });
leadSchema.index({ companyId: 1, sharedWith: 1 }); // data scope: leads shared with a person (the $or branch of leadScopeFilter)
leadSchema.index({ companyId: 1, interestedProjectIds: 1, createdAt: -1 }); // reports: enquiries per project
// Webhook idempotency: one lead per external id per company.
leadSchema.index(
  { companyId: 1, 'attribution.externalLeadId': 1 },
  { unique: true, partialFilterExpression: { 'attribution.externalLeadId': { $type: 'string' } } },
);

export const Lead = mongoose.model('Lead', leadSchema);
