import mongoose from 'mongoose';
import { ASSIGNMENT_MODES, STAGE_CATEGORIES } from '../../constants/lead.js';

const stageSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    order: { type: Number, required: true },
    color: { type: String, default: '#64748b' },
    category: { type: String, enum: STAGE_CATEGORIES, required: true },
    requiredFields: { type: [String], default: [] },
    // Manual moves out of this stage may only go to these stages. Empty = any stage.
    allowedNext: { type: [String], default: [] },
    // An open stage: a lead sitting here this many days is flagged as stalled. null = never.
    stalledAfterDays: { type: Number, min: 1, max: 365, default: null },
    active: { type: Boolean, default: true },
  },
  { _id: false },
);

const lostReasonSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, trim: true },
    label: { type: String, required: true, trim: true, maxlength: 80 },
    active: { type: Boolean, default: true },
  },
  { _id: false },
);

/** Exactly one document per company. */
const companySettingsSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, unique: true },
    currency: { type: String, default: 'INR' },
    timezone: { type: String, default: 'Asia/Kolkata' },
    language: { type: String, default: 'en' },
    dateFormat: { type: String, enum: ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD', 'DD MMM YYYY'], default: 'DD MMM YYYY' },
    // Notification groups switched off for everyone who has not chosen for themselves (a person's own choice wins).
    notificationDefaults: { disabledGroups: { type: [String], default: [] } },
    pipelineStages: { type: [stageSchema], default: [] },
    lostReasons: { type: [lostReasonSchema], default: [] },
    assignment: {
      mode: { type: String, enum: ASSIGNMENT_MODES, default: 'manual' },
      fallbackUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      responseTargetMinutes: { type: Number, default: 60, min: 5, max: 10080 },
      acceptanceRequired: { type: Boolean, default: false },
      // Extra eligibility checks for automatic mode (agents with an empty list are never excluded by these).
      rules: {
        matchTeam: { type: Boolean, default: false }, // a lead that already has a team goes only to that team
        matchTerritory: { type: Boolean, default: false }, // lead city / locality must be in the agent's territories
        matchProject: { type: Boolean, default: false }, // leads interested in a project prefer its specialists
      },
    },
    followUp: {
      defaultReminderMinutesBefore: { type: Number, default: 30, min: 0, max: 10080 },
      escalationAfterOverdueCount: { type: Number, default: 3, min: 0, max: 100 },
    },
    booking: {
      wonTrigger: { type: String, enum: ['booking_confirmed'], default: 'booking_confirmed' },
      reservationHoldHours: { type: Number, default: 48, min: 1, max: 720 },
      discountApprovalThresholdPercent: { type: Number, default: 5, min: 0, max: 100 },
    },
    retention: {
      archivedLeadPurgeDays: { type: Number, default: null },
    },
    // Labels (and colour / on-off) the company chose for lead priorities, property types and follow-up task types. The keys
    // are fixed in code; see crm-options.service.js.
    crmOptions: {
      priorities: { type: [new mongoose.Schema({ key: String, label: String, color: String }, { _id: false })], default: undefined },
      propertyTypes: { type: [new mongoose.Schema({ key: String, label: String, active: Boolean }, { _id: false })], default: undefined },
      followUpTypes: { type: [new mongoose.Schema({ key: String, label: String, active: Boolean }, { _id: false })], default: undefined },
    },
    // Definitions of the lead custom fields. The values live on each lead (lead.customFields).
    customFields: {
      type: [new mongoose.Schema({ key: String, label: String, type: String, options: [String], required: Boolean, active: Boolean, order: Number }, { _id: false })],
      default: [],
    },
    // Lead-score settings (modules/scoring). `weights` are points per factor; a factor set to 0 is switched off.
    // Unset values fall back to the defaults in scoring.constants.js, so existing companies need no migration.
    scoring: {
      weights: { type: Map, of: Number },
      mediumMin: { type: Number, min: 1, max: 99 },
      highMin: { type: Number, min: 1, max: 100 },
    },
  },
  { timestamps: true },
);

export const CompanySettings = mongoose.model('CompanySettings', companySettingsSchema);
