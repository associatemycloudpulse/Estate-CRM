import { z } from 'zod';
import { endOfDay } from '../../helpers/common.validator.js';

/** Query for GET /reports/summary and /reports/agents: optional date range (max 1 year) + json/csv format. */
export const rangeQuery = z
  .object({
    from: z.coerce.date().optional(),
    to: endOfDay.optional(),
    format: z.enum(['json', 'csv']).default('json'),
  })
  .refine((v) => !v.from || !v.to || v.from < v.to, { message: 'The start date must be before the end date', path: ['from'] })
  .refine((v) => !v.from || !v.to || v.to - v.from <= 366 * 24 * 60 * 60 * 1000, {
    message: 'Choose a range of at most one year',
    path: ['to'],
  });
