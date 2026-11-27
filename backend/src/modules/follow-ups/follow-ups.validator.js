// Follow-up validation. `bucket` (overdue / today / upcoming / ...) is resolved on the server in the company timezone.
import { z } from 'zod';
import { FOLLOW_UP_OUTCOME_CODES, FOLLOW_UP_PRIORITIES, FOLLOW_UP_STATUSES, FOLLOW_UP_TYPES } from './follow-up.constants.js';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { blankToUndefined, objectId } from '../../helpers/common.validator.js';

export { FOLLOW_UP_TYPES };

const dueAt = z.coerce.date({ message: 'Enter a valid date and time' });
const text = (max) => blankToUndefined(z.string().trim().max(max).optional());
const outcomeCode = z.enum(FOLLOW_UP_OUTCOME_CODES);
const priority = z.enum(FOLLOW_UP_PRIORITIES);

/** A task may be linked to a lead, a customer, both, or neither (a general task). `notes` is the older name of `description`. */
export const createFollowUpBody = z.object({
  leadId: blankToUndefined(objectId.optional()),
  customerId: blankToUndefined(objectId.optional()),
  ownerId: blankToUndefined(objectId.optional()),
  type: z.enum(FOLLOW_UP_TYPES).default('call'),
  title: blankToUndefined(z.string().trim().min(2).max(120).optional()),
  description: text(1000),
  notes: text(1000),
  priority: priority.default('normal'),
  dueAt,
  reminderMinutesBefore: z.number().int().min(0).max(10080).optional(),
});

export const updateFollowUpBody = z
  .object({
    ownerId: objectId,
    type: z.enum(FOLLOW_UP_TYPES),
    title: z.string().trim().min(2).max(120),
    description: z.string().trim().max(1000),
    notes: z.string().trim().max(1000),
    priority,
    dueAt,
    reminderMinutesBefore: z.number().int().min(0).max(10080),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export const assigneesQuery = z.object({ leadId: objectId.optional() });

export const rescheduleBody = z.object({ dueAt, reason: text(300) });

export const completeFollowUpBody = z.object({
  outcomeCode: outcomeCode.optional(),
  outcome: text(500),
  next: z
    .object({
      type: z.enum(FOLLOW_UP_TYPES).default('call'),
      title: blankToUndefined(z.string().trim().min(2).max(120).optional()),
      description: text(1000),
      notes: text(1000),
      priority: priority.default('normal'),
      dueAt,
    })
    .optional(),
});

export const outcomeBody = z
  .object({ outcomeCode, outcome: z.string().trim().max(500) })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export const cancelBody = z.object({ reason: text(300) }).default({});

export const noteParams = z.object({ id: objectId, noteId: objectId });
export const noteBody = z.object({ text: z.string().trim().min(1, 'Write something').max(1000) });

export const listFollowUpsQuery = paginationQuerySchema.extend({
  bucket: z.enum(['today', 'upcoming', 'overdue', 'completed', 'cancelled', 'mine', 'all']).default('all'),
  status: z.enum(FOLLOW_UP_STATUSES).optional(),
  type: z.enum(FOLLOW_UP_TYPES).optional(),
  priority: priority.optional(),
  leadId: objectId.optional(),
  customerId: objectId.optional(),
  ownerId: objectId.optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

/** Calendar range: from (inclusive) to (exclusive), at most 62 days; the service checks the length. */
export const calendarQuery = z.object({
  from: z.coerce.date({ message: 'Enter a valid start date' }),
  to: z.coerce.date({ message: 'Enter a valid end date' }),
  type: z.enum(FOLLOW_UP_TYPES).optional(),
  priority: priority.optional(),
  ownerId: objectId.optional(),
  includeCancelled: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});
