import { z } from 'zod';

const DATA_SCOPES = ['own', 'team', 'branch', 'company'];

export const createRoleBody = z.object({
  name: z.string().trim().min(2).max(60),
  permissions: z.array(z.string().trim().min(1)).max(100).default([]),
  dataScope: z.enum(DATA_SCOPES).default('own'),
  restrictedFields: z.array(z.string().trim().min(1).max(60)).max(50).default([]),
});

export const updateRoleBody = z
  .object({
    name: z.string().trim().min(2).max(60),
    permissions: z.array(z.string().trim().min(1)).max(100),
    dataScope: z.enum(DATA_SCOPES),
    restrictedFields: z.array(z.string().trim().min(1).max(60)).max(50),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
