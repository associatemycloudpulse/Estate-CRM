import { z } from 'zod';
import { endOfDay, objectId } from '../../helpers/common.validator.js';

/** Query for GET /audit-logs: pagination + filters (action, entity, actor, search, date range). */
export const auditQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  action: z.string().trim().max(60).optional(),
  entityType: z.string().trim().max(40).optional(),
  entityId: z.string().trim().max(40).optional(),
  actorId: objectId.optional(),
  search: z.string().trim().max(100).optional(),
  from: z.coerce.date().optional(),
  to: endOfDay.optional(),
});
