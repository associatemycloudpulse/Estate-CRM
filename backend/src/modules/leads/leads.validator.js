// Zod schemas for lead requests. Everything the API accepts is validated here first; unknown keys are stripped,
// so fields such as leadCode, ownerId or stageKey can never be changed through a plain edit.
import { z } from 'zod';
import { DEFAULT_LEAD_PRIORITY, LEAD_PLATFORMS, LEAD_PRIORITIES, LEAD_PURPOSES, LEAD_TIMELINES, STAGE_CATEGORIES } from '../../constants/lead.js';
import { normalizePhone } from '../../utils/phone.js';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { blankToUndefined, objectId } from '../../helpers/common.validator.js';

/** Accepts any phone that normalises to E.164 (bare 10-digit numbers are treated as Indian). Stored as typed; matched by the normalised form. */
const phoneField = z
  .string()
  .trim()
  .refine((v) => normalizePhone(v) !== null, 'Enter a valid phone number (include country code if not Indian)');

const text = (max) => blankToUndefined(z.string().trim().max(max).optional());
const nullableText = (max) => z.union([z.string().trim().max(max), z.null()]);
const stringList = (max, itemMax) => z.array(z.string().trim().min(1).max(itemMax)).max(max);

const location = z
  .object({
    city: nullableText(80),
    locality: nullableText(80),
    preferredLocations: stringList(10, 80),
  })
  .partial();

const requirement = z
  .object({
    purpose: z.union([z.enum(LEAD_PURPOSES), z.null()]),
    propertyTypes: stringList(10, 40),
    budgetMinMinor: z.union([z.number().int().min(0), z.null()]),
    budgetMaxMinor: z.union([z.number().int().min(0), z.null()]),
    bedrooms: z.union([z.number().int().min(0).max(50), z.null()]),
    minAreaSqFt: z.union([z.number().min(0), z.null()]),
    maxAreaSqFt: z.union([z.number().min(0), z.null()]),
    configuration: nullableText(60),
    features: stringList(20, 60),
    timeline: z.union([z.enum(LEAD_TIMELINES), z.null()]),
    notes: nullableText(2000),
  })
  .partial()
  .refine(
    (r) => r.budgetMinMinor == null || r.budgetMaxMinor == null || r.budgetMinMinor <= r.budgetMaxMinor,
    { message: 'Minimum budget cannot exceed maximum budget', path: ['budgetMinMinor'] },
  )
  .refine(
    (r) => r.minAreaSqFt == null || r.maxAreaSqFt == null || r.minAreaSqFt <= r.maxAreaSqFt,
    { message: 'Minimum area cannot exceed maximum area', path: ['minAreaSqFt'] },
  );

// Tags are trimmed and de-duplicated ignoring case, so "Hot" and "hot" cannot both be saved.
const tags = stringList(20, 40).transform((list) => list.filter((t, i) => list.findIndex((o) => o.toLowerCase() === t.toLowerCase()) === i));

export const createLeadBody = z.object({
  name: z.string().trim().min(2).max(120),
  phone: phoneField,
  altPhone: blankToUndefined(phoneField.optional()),
  email: blankToUndefined(z.string().trim().toLowerCase().email().max(160).optional()),
  location: location.optional(),
  requirement: requirement.optional(),
  sourceId: objectId,
  sourceDetail: text(120),
  sourcePlatform: blankToUndefined(z.enum(LEAD_PLATFORMS).optional()), // Meta Ads: facebook or instagram
  campaignId: blankToUndefined(objectId.optional()), // an acquisition campaign (modules/lead-campaigns)
  campaignName: text(120), // kept for imports and old clients; ignored when campaignId is given
  interestedProjectIds: z.array(objectId).max(10).optional(),
  // Lead temperature (the stored field is still called priority). The stage is never accepted here: a new lead always
  // starts in the pipeline's first open stage.
  priority: z.enum(LEAD_PRIORITIES).default(DEFAULT_LEAD_PRIORITY),
  ownerId: blankToUndefined(objectId.optional()),
  teamId: blankToUndefined(objectId.optional()),
  notes: text(2000), // saved as the first team note on the timeline
  tags: tags.optional(),
  customFields: z.record(z.string().max(40), z.unknown()).optional(),
});

/** Editable lead fields only. Stage, owner and lead code have their own endpoints so each change is audited and rule-checked. */
export const updateLeadBody = z
  .object({
    name: z.string().trim().min(2).max(120),
    phone: phoneField,
    altPhone: z.union([phoneField, z.null()]),
    email: z.union([z.string().trim().toLowerCase().email().max(160), z.null()]),
    location,
    requirement,
    sourceId: objectId,
    sourceDetail: nullableText(120),
    sourcePlatform: z.union([z.enum(LEAD_PLATFORMS), z.null()]),
    campaignId: z.union([objectId, z.null()]),
    campaignName: nullableText(120),
    interestedProjectIds: z.array(objectId).max(10),
    priority: z.enum(LEAD_PRIORITIES),
    tags,
    customFields: z.record(z.string().max(40), z.unknown()),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export const changeStageBody = z.object({
  stageKey: z.string().trim().min(1).max(60),
  lostReasonKey: blankToUndefined(z.string().trim().max(60).optional()),
  lostNote: text(500),
});

const bool = z.preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), z.boolean());

export const listLeadsQuery = paginationQuerySchema.extend({
  stageKey: z.string().trim().max(60).optional(),
  stageCategory: z.enum(STAGE_CATEGORIES).optional(),
  priority: z.enum(LEAD_PRIORITIES).optional(),
  sourceId: objectId.optional(),
  ownerId: objectId.optional(),
  teamId: objectId.optional(),
  unassigned: bool.optional(),
  tag: z.string().trim().max(40).optional(),
  hasFollowUp: bool.optional(),
  createdFrom: z.coerce.date().optional(),
  createdTo: z.coerce.date().optional(),
  archived: z.enum(['exclude', 'only', 'include']).default('exclude'),
});

export const duplicateQuery = z.object({ phone: phoneField, excludeId: objectId.optional() });

export const activitiesQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const noteBody = z.object({
  text: z.string().trim().min(1, 'Write something').max(2000),
  visibility: z.enum(['team', 'private']).default('team'),
});

export const updateNoteBody = noteBody.pick({ text: true });
export const noteParams = z.object({ id: objectId, noteId: objectId });

export const assignBody = z.object({
  ownerId: objectId,
  allowUnavailable: z.boolean().optional(), // confirm assigning to someone who is unavailable or at capacity
  reason: blankToUndefined(z.string().trim().max(300).optional()),
});

export const bulkAssignBody = z.object({
  leadIds: z.array(objectId).min(1).max(100),
  ownerId: objectId,
  allowUnavailable: z.boolean().optional(),
  reason: blankToUndefined(z.string().trim().max(300).optional()),
});

export const BULK_ACTIONS = ['archive', 'restore', 'stage', 'priority'];

/** One body for every bulk action; the fields each action needs are checked here, permissions in the service. */
export const bulkBody = z
  .object({
    action: z.enum(BULK_ACTIONS),
    leadIds: z.array(objectId).min(1).max(100),
    stageKey: blankToUndefined(z.string().trim().max(60).optional()),
    lostReasonKey: blankToUndefined(z.string().trim().max(60).optional()),
    lostNote: text(500),
    priority: z.enum(LEAD_PRIORITIES).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.action === 'stage' && !v.stageKey) ctx.addIssue({ code: 'custom', path: ['stageKey'], message: 'Choose a stage' });
    if (v.action === 'priority' && !v.priority) ctx.addIssue({ code: 'custom', path: ['priority'], message: 'Choose a priority' });
  });

export const mergeBody = z.object({ sourceId: objectId, reason: blankToUndefined(z.string().trim().max(300).optional()) });

export const pipelineQuery = z.object({
  priority: z.enum(LEAD_PRIORITIES).optional(),
  ownerId: objectId.optional(),
  teamId: objectId.optional(),
  stalled: bool.optional(),
  sourceId: objectId.optional(),
  unassigned: bool.optional(),
  search: z.string().trim().max(100).optional(),
  perColumn: z.coerce.number().int().min(1).max(50).default(20),
});

/** Multipart text fields sent with the CSV. `dryRun` defaults to true so nothing is saved unless the caller opts in. */
export const importFieldsBody = z.object({
  dryRun: z.preprocess((v) => v === 'true' || v === true, z.boolean()).default(true),
  duplicates: z.enum(['skip', 'create']).default('skip'),
});

export const attachmentParams = z.object({ id: objectId, attachmentId: objectId });

/** Staff records a customer's consent decision for one channel. Re-granting after an opt-out needs a written reason. */
export const consentBody = z.object({
  channel: z.enum(['whatsapp', 'email']),
  status: z.enum(['granted', 'withdrawn']),
  source: z.enum(['verbal', 'written', 'form', 'whatsapp', 'email', 'other']).default('other'),
  note: text(300),
});
