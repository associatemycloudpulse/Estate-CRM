import { z } from 'zod';

/** Query for GET /notifications: pagination + optional unread-only filter. */
export const listNotificationsQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  unread: z.preprocess((v) => v === 'true' || v === true, z.boolean()).default(false),
  read: z.preprocess((v) => v === 'true' || v === true, z.boolean()).default(false), // only messages already read (the Read tab)
});

export const updatePreferencesBody = z.object({ groups: z.record(z.string().max(40), z.boolean()).refine((g) => Object.keys(g).length > 0, 'Send at least one group') });
