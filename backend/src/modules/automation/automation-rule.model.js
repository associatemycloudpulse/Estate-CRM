import mongoose from 'mongoose';
import { ACTION_TYPES, CONDITION_OPERATORS, MAX_ACTIONS_PER_RULE, TRIGGER_EVENTS } from './automation.constants.js';

const { ObjectId } = mongoose.Schema.Types;

const conditionSchema = new mongoose.Schema(
  {
    field: { type: String, required: true },
    operator: { type: String, enum: CONDITION_OPERATORS, required: true },
    value: mongoose.Schema.Types.Mixed,
  },
  { _id: false },
);

const actionSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ACTION_TYPES, required: true },
    params: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { _id: false },
);

/**
 * A rule: "when EVENT happens and CONDITIONS hold, do ACTIONS". Only the definition lives here. What a rule did is in
 * AutomationExecution, and the records its actions created (follow-ups, messages, notifications) stay in their own
 * collections; nothing is copied between them.
 *  - A new rule starts disabled and cannot be switched on until its current version passed a test run.
 *  - `version` rises on every edit, so history shows which wording of the rule ran.
 *  - `limits` are loop protection: at most N runs per lead per day, and a cooldown after a run.
 */
const automationRuleSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
    description: { type: String, trim: true, maxlength: 500 },
    enabled: { type: Boolean, default: false },
    trigger: {
      event: { type: String, enum: TRIGGER_EVENTS, required: true },
      // lead.not_contacted: minutes after the lead was created with no contact. Other events take no parameters.
      params: { minutes: { type: Number, min: 5, max: 43200 } },
    },
    conditions: { type: [conditionSchema], default: [] },
    actions: {
      type: [actionSchema],
      validate: [(list) => list.length >= 1 && list.length <= MAX_ACTIONS_PER_RULE, `A rule needs 1 to ${MAX_ACTIONS_PER_RULE} actions`],
    },
    limits: {
      maxRunsPerLeadPerDay: { type: Number, default: 1, min: 1, max: 20 },
      cooldownMinutes: { type: Number, default: 60, min: 0, max: 10080 },
    },
    version: { type: Number, default: 1 },
    lastTestedAt: Date,
    lastTestedVersion: Number,
    enabledBy: { type: ObjectId, ref: 'User' },
    enabledAt: Date,
    createdBy: { type: ObjectId, ref: 'User' },
    updatedBy: { type: ObjectId, ref: 'User' },
    archivedAt: Date,
  },
  { timestamps: true },
);

automationRuleSchema.index({ companyId: 1, enabled: 1, 'trigger.event': 1 });
// A name is unique among live rules. `archivedAt` is part of the key: every live rule has none (so two of them collide),
// while an archived rule has its own time and frees its name. (MongoDB refuses a partial index on "field is missing".)
automationRuleSchema.index({ companyId: 1, name: 1, archivedAt: 1 }, { unique: true });

export const AutomationRule = mongoose.model('AutomationRule', automationRuleSchema);
