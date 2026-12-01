// Zod schemas for automation requests. A rule can only be built from the vocabulary in automation.constants.js:
// anything else (an unknown event, a field outside the whitelist, a stage change action) is refused here.
import { z } from 'zod';
import { LEAD_PRIORITIES } from '../../constants/lead.js';
import { objectId } from '../../helpers/common.validator.js';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { FOLLOW_UP_TYPES } from '../follow-ups/follow-up.constants.js';
import { CONDITION_FIELDS, CONDITION_OPERATORS, EXECUTION_MODES, EXECUTION_STATUSES, MAX_ACTIONS_PER_RULE, TRIGGER_EVENTS } from './automation.constants.js';

const text = (max) => z.string().trim().max(max);
const minutes = z.number().int().min(5).max(43200);

const condition = z
  .object({
    field: z.enum(CONDITION_FIELDS),
    operator: z.enum(CONDITION_OPERATORS),
    value: z.union([z.string().max(120), z.boolean(), z.array(z.string().max(120)).max(20)]).optional(),
  })
  .strict();

const action = z.discriminatedUnion('type', [
  z.object({ type: z.literal('assign_agent'), params: z.object({}).strict().default({}) }),
  z.object({
    type: z.literal('create_follow_up'),
    params: z.object({ type: z.enum(FOLLOW_UP_TYPES).default('call'), title: text(120).optional(), description: text(1000).optional(), dueInMinutes: minutes.default(60), priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal') }).strict(),
  }),
  z.object({ type: z.literal('notify_agent'), params: z.object({ title: text(160).optional(), message: text(400).optional() }).strict().default({}) }),
  z.object({ type: z.literal('notify_manager'), params: z.object({ title: text(160).optional(), message: text(400).optional() }).strict().default({}) }),
  z.object({ type: z.literal('send_whatsapp_template'), params: z.object({ templateId: objectId }).strict() }),
  z.object({ type: z.literal('send_email_template'), params: z.object({ templateId: objectId }).strict() }),
  z.object({ type: z.literal('create_escalation_task'), params: z.object({ title: text(120).optional(), dueInMinutes: minutes.default(60) }).strict().default({ dueInMinutes: 60 }) }),
  z.object({
    type: z.literal('update_workflow_fields'),
    params: z.object({ priority: z.enum(LEAD_PRIORITIES).optional(), addTags: z.array(text(40).min(1)).max(10).optional() }).strict().refine((p) => p.priority || p.addTags?.length, 'Choose a priority or at least one tag'),
  }),
]);

const definition = {
  name: text(120).min(2),
  description: text(500).optional(),
  trigger: z.object({ event: z.enum(TRIGGER_EVENTS), params: z.object({ minutes: minutes.optional() }).strict().default({}) }).strict(),
  conditions: z.array(condition).max(10).default([]),
  actions: z.array(action).min(1).max(MAX_ACTIONS_PER_RULE),
  limits: z.object({ maxRunsPerLeadPerDay: z.number().int().min(1).max(20).default(1), cooldownMinutes: z.number().int().min(0).max(10080).default(60) }).strict().default({ maxRunsPerLeadPerDay: 1, cooldownMinutes: 60 }),
};

const needsMinutes = (v, ctx) => {
  if (v.trigger.event === 'lead.not_contacted' && !v.trigger.params.minutes) ctx.addIssue({ code: 'custom', path: ['trigger', 'params', 'minutes'], message: 'Say how many minutes without contact should trigger this rule' });
};

export const ruleBody = z.object(definition).strict().superRefine(needsMinutes);
export const testBody = z.object({ leadId: objectId, eventData: z.object({ toStageKey: z.string().max(60).optional(), fromStageKey: z.string().max(60).optional() }).strict().optional() }).strict();
export const listRulesQuery = z.object({ enabled: z.enum(['true', 'false']).optional(), event: z.enum(TRIGGER_EVENTS).optional() });
export const listExecutionsQuery = paginationQuerySchema.extend({
  ruleId: objectId.optional(),
  leadId: objectId.optional(),
  status: z.enum(EXECUTION_STATUSES).optional(),
  mode: z.enum(EXECUTION_MODES).optional(),
  failures: z.enum(['true', 'false']).optional(),
  days: z.coerce.number().int().min(1).max(90).optional(), // only runs from the last N days
});
