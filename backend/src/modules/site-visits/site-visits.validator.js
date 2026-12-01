// Site-visit validation. Completing a visit requires feedback, interest level and a next step so every visit leaves a usable record.
import { z } from 'zod';
import { blankToUndefined, objectId } from '../../helpers/common.validator.js';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { isTenDigitPhone } from '../../utils/phone.js';
import { FOLLOW_UP_TYPES } from '../follow-ups/follow-up.model.js';
import { INTEREST_LEVELS, VISIT_PURPOSES, VISIT_STATUSES } from './site-visit.model.js';

const when = z.coerce.date({ message: 'Enter a valid date and time' });
const text = (max) => blankToUndefined(z.string().trim().max(max).optional());

const tenDigitPhone = z
  .string()
  .trim()
  .max(20)
  .refine(isTenDigitPhone, 'Enter a 10-digit mobile number (country code like +91 is optional)');
const contactPhone = blankToUndefined(tenDigitPhone.optional());

export const createVisitBody = z
  .object({
    leadId: objectId,
    projectId: blankToUndefined(objectId.optional()),
    propertyId: blankToUndefined(objectId.optional()),
    agentId: blankToUndefined(objectId.optional()),
    scheduledAt: when,
    durationMinutes: z.number().int().min(15).max(720).default(60),
    meetingPoint: text(200),
    purpose: z.enum(VISIT_PURPOSES).default('first_visit'),
    notes: text(1000),
    contactName: text(120),
    contactPhone,
    force: z.boolean().default(false),
  })
  .refine((v) => v.projectId || v.propertyId, { message: 'Choose a project or a property to visit', path: ['projectId'] });

/** Edit the details of a visit that has not happened yet. Notes can still be corrected afterwards. */
export const updateVisitBody = z
  .object({
    projectId: blankToUndefined(objectId.optional()),
    propertyId: z.union([objectId, z.literal(''), z.null()]).optional(),
    agentId: blankToUndefined(objectId.optional()),
    meetingPoint: z.string().trim().max(200).optional(),
    purpose: z.enum(VISIT_PURPOSES).optional(),
    notes: z.string().trim().max(1000).optional(),
    contactName: z.string().trim().max(120).optional(),
    contactPhone: z.union([z.literal(''), tenDigitPhone]).optional(),
    force: z.boolean().default(false),
  })
  .refine((v) => Object.keys(v).some((k) => k !== 'force' && v[k] !== undefined), { message: 'Change at least one field' });

/** Feedback of a visit that took place; editing it later keeps the original in the visit history. */
export const feedbackBody = z.object({
  attendees: z.number().int().min(0).max(100).optional(),
  feedback: z.string().trim().min(2, 'Record the customer feedback').max(1000),
  objections: text(1000),
  interestLevel: z.enum(INTEREST_LEVELS, { message: 'Choose the interest level' }),
  nextStep: z.string().trim().min(2, 'Record the next step').max(500),
});

export const rescheduleBody = z.object({
  scheduledAt: when,
  reason: z.string().trim().min(2, 'Give a reason for rescheduling').max(300),
  force: z.boolean().default(false),
});

export const cancelBody = z.object({ reason: z.string().trim().min(2, 'Give a reason for cancelling').max(300) });

export const completeBody = z.object({
  outcome: z.object({
    attendees: z.number().int().min(0).max(100).optional(),
    feedback: z.string().trim().min(2, 'Record the customer feedback').max(1000),
    objections: text(1000),
    interestLevel: z.enum(INTEREST_LEVELS, { message: 'Choose the interest level' }),
    nextStep: z.string().trim().min(2, 'Record the next step').max(500),
  }),
  followUp: z.object({ dueAt: when, type: z.enum(FOLLOW_UP_TYPES).default('call') }).optional(),
  visitedAt: when.optional(), // required when completing before the scheduled time
});

/** Calendar and agent schedule: from (inclusive) to (exclusive), at most 62 days. */
export const rangeQuery = z.object({
  from: z.coerce.date({ message: 'Enter a valid start date' }),
  to: z.coerce.date({ message: 'Enter a valid end date' }),
  status: z.enum(VISIT_STATUSES).optional(),
  agentId: objectId.optional(),
  projectId: objectId.optional(),
  includeCancelled: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
});

export const listVisitsQuery = paginationQuerySchema.extend({
  status: z.enum(VISIT_STATUSES).optional(),
  bucket: z.enum(['today', 'upcoming', 'past', 'all']).default('all'),
  leadId: objectId.optional(),
  projectId: objectId.optional(),
  agentId: objectId.optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});
