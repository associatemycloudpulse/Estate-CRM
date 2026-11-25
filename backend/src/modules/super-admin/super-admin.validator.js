import { z } from 'zod';
import { PERMISSIONS, PERMISSION_GROUPS } from '../../constants/permissions.js';
import { blankToUndefined } from '../../helpers/common.validator.js';

const permissionKey = z.string().refine((key) => PERMISSIONS.includes(key), 'Unknown permission');
const moduleId = z.string().refine((id) => PERMISSION_GROUPS.some((g) => g.id === id), 'Unknown module');

/** What to take away from one person: specific permissions, and / or everything except viewing. */
export const restrictionsBody = z
  .object({
    deniedPermissions: z.array(permissionKey).max(PERMISSIONS.length).default([]),
    readOnly: z.boolean().default(false),
    reason: blankToUndefined(z.string().trim().max(300).optional()),
  })
  .refine((v) => v.readOnly || v.deniedPermissions.length > 0, {
    message: 'Choose at least one permission to deny, or turn on read-only. To remove restrictions, lift them instead.',
    path: ['deniedPermissions'],
  });

const phone = z.string().trim().min(7).max(20).regex(/^[+\d][\d\s()-]*$/, 'Invalid phone number');

export const updateCompanyBody = z
  .object({
    name: z.string().trim().min(2).max(120),
    legalName: z.union([z.string().trim().max(160), z.null()]),
    contact: z
      .object({
        email: z.union([z.string().trim().toLowerCase().email().max(160), z.null()]),
        phone: z.union([phone, z.null()]),
        website: z.union([z.string().trim().max(200), z.null()]),
      })
      .partial(),
    controls: z
      .object({
        disabledModules: z.array(moduleId).max(PERMISSION_GROUPS.length),
        maxUsers: z.union([z.number().int().min(1).max(100000), z.null()]),
        auditRetentionDays: z.union([z.number().int().min(90).max(3650), z.null()]),
        maxFileMb: z.union([z.number().int().min(1).max(25), z.null()]),
        storageQuotaMb: z.union([z.number().int().min(10).max(10_000_000), z.null()]),
        superAdminLeadEntry: z.boolean(),
        deletedFileRetentionDays: z.union([z.number().int().min(1).max(365), z.null()]),
      })
      .partial(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
