import { z } from 'zod';

export const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');

export const idParams = z.object({ id: objectId });

/** Empty string -> undefined so optional form fields can be left blank. */
export const blankToUndefined = (schema) =>
  z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), schema);

/** The single password rule: 8+ characters with a letter and a number. At most 72 bytes, because bcrypt ignores everything after that. */
export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'Password must be at most 72 characters')
  .regex(/[A-Za-z]/, 'Password needs a letter')
  .regex(/\d/, 'Password needs a number');

/** `to` given as a bare date (YYYY-MM-DD) means "through the end of that day". Shared by reports + audit-logs filters. */
export const endOfDay = z.preprocess((v) => {
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return new Date(new Date(`${v}T00:00:00Z`).getTime() + 24 * 60 * 60 * 1000);
  return v;
}, z.coerce.date());
