// Team validation. A user belongs to at most one team, so adding a member moves them from their previous team.
import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { blankToUndefined, objectId } from '../../helpers/common.validator.js';

export const listTeamsQuery = paginationQuerySchema.extend({
  status: z.enum(['active', 'inactive']).optional(),
});

export const createTeamBody = z.object({
  name: z.string().trim().min(2).max(80),
  description: blankToUndefined(z.string().trim().max(300).optional()),
  managerId: blankToUndefined(objectId.optional()),
  branchId: blankToUndefined(objectId.optional()),
  territories: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
  projectIds: z.array(objectId).max(50).optional(),
  status: z.enum(['active', 'inactive']).default('active'),
});

export const updateTeamBody = z
  .object({
    name: z.string().trim().min(2).max(80),
    description: z.union([z.string().trim().max(300), z.null()]),
    managerId: z.union([objectId, z.null()]),
    branchId: z.union([objectId, z.null()]),
    territories: z.array(z.string().trim().min(1).max(80)).max(30),
    projectIds: z.array(objectId).max(50),
    status: z.enum(['active', 'inactive']),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export const membersBody = z.object({ userIds: z.array(objectId).min(1).max(200) });

export const memberParams = z.object({ id: objectId, userId: objectId });

/* New-team requests. Only these fields are read: who asks and the status are set by the server. */
export const listTeamRequestsQuery = paginationQuerySchema.extend({
  status: z.enum(['pending', 'approved', 'rejected']).optional(),
});

export const teamRequestBody = z.object({
  name: z.string().trim().min(2).max(80),
  description: blankToUndefined(z.string().trim().max(300).optional()),
});

export const teamDecisionBody = z.object({ note: blankToUndefined(z.string().trim().max(300).optional()) });
