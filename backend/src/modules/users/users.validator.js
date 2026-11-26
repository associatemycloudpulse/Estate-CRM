// User validation. Passwords need 8+ characters with a letter and a number; email is lower-cased so logins are case-insensitive.
import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { blankToUndefined, objectId, passwordSchema } from '../../helpers/common.validator.js';

const STATUSES = ['invited', 'active', 'inactive'];
const phoneRule = z
  .string()
  .trim()
  .min(7)
  .max(20)
  .regex(/^[+\d][\d\s()-]*$/, 'Invalid phone number');

const label = (max) => z.string().trim().min(1).max(max);
const profileFields = {
  branch: z.union([label(80), z.null()]),
  territories: z.array(label(80)).max(30),
  projectIds: z.array(objectId).max(50),
  skills: z.array(label(40)).max(30),
  languages: z.array(label(40)).max(20),
};

export const listUsersQuery = paginationQuerySchema.extend({
  status: z.enum(STATUSES).optional(),
  roleId: objectId.optional(),
  teamId: objectId.optional(),
});

export const createUserBody = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().email().max(160),
  phone: blankToUndefined(phoneRule.optional()),
  password: passwordSchema,
  roleId: objectId,
  teamId: blankToUndefined(objectId.optional()),
  status: z.enum(['active', 'inactive']).default('active'),
  ...Object.fromEntries(Object.entries(profileFields).map(([k, v]) => [k, v.optional()])),
});

export const updateUserBody = z
  .object({
    name: z.string().trim().min(2).max(100),
    phone: z.union([phoneRule, z.null()]),
    roleId: objectId,
    teamId: z.union([objectId, z.null()]),
    available: z.boolean(),
    maxOpenLeads: z.union([z.number().int().min(0).max(10000), z.null()]),
    ...profileFields,
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

/** Deactivating an agent can also release their open leads: keep them, return them to the unassigned queue, or move them to someone else. */
export const setStatusBody = z
  .object({
    status: z.enum(['active', 'inactive']),
    leads: z.enum(['keep', 'unassign', 'reassign']).default('keep'),
    reassignToId: blankToUndefined(objectId.optional()),
    followUps: z.enum(['keep', 'reassign']).default('keep'),
    followUpAssigneeId: blankToUndefined(objectId.optional()),
  })
  .refine((v) => v.leads !== 'reassign' || v.reassignToId, { message: 'Choose who takes over the leads', path: ['reassignToId'] })
  .refine((v) => v.followUps !== 'reassign' || v.followUpAssigneeId, { message: 'Choose who takes over the follow-ups', path: ['followUpAssigneeId'] });

export const resetPasswordBody = z.object({ password: passwordSchema });
