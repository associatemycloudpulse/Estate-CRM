// Agent management reads. Creating and editing an agent uses the users API; this module adds workload, performance and history.
import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { objectId } from '../../helpers/common.validator.js';

const bool = z.preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), z.boolean());

export const listAgentsQuery = paginationQuerySchema.extend({
  status: z.enum(['invited', 'active', 'inactive']).optional(),
  teamId: objectId.optional(),
  roleId: objectId.optional(),
  available: bool.optional(),
});

/** Performance window in days; the profile and team pages default to the last 30. */
export const rangeDaysQuery = z.object({ days: z.coerce.number().int().min(1).max(365).default(30) });

export const historyQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const availabilityBody = z
  .object({
    available: z.boolean(),
    maxOpenLeads: z.union([z.number().int().min(0).max(10000), z.null()]),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
