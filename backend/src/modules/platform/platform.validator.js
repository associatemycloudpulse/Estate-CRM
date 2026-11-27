import { z } from 'zod';

/** Allowed ranges of the "files and audit trail" limits; null clears one. Shared with the Super Admin company form. */
export const FILE_LIMITS = {
  auditRetentionDays: z.union([z.number().int().min(90).max(3650), z.null()]),
  maxFileMb: z.union([z.number().int().min(1).max(25), z.null()]),
  storageQuotaMb: z.union([z.number().int().min(10).max(10_000_000), z.null()]),
  deletedFileRetentionDays: z.union([z.number().int().min(1).max(365), z.null()]),
};

/** Strict: every other company control stays with the Super Admin, so sending one here is refused. */
export const updateLimitsBody = z
  .object(FILE_LIMITS)
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
