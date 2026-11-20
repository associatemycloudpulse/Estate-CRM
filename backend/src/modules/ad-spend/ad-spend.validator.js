import { z } from 'zod';
import { blankToUndefined, objectId } from '../../helpers/common.validator.js';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the date format YYYY-MM-DD');
const asTime = (text) => Date.parse(`${text}T00:00:00Z`);
const isRealDate = (text) => {
  const t = asTime(text);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === text;
};
export const MAX_SPEND_DAYS = 366;
export const MAX_AMOUNT_MINOR = 100_000_000_000; // 1,000 crore in paise: a typing slip, not a real campaign

const rangeCheck = (v, ctx) => {
  if (!v.startDay || !v.endDay) return;
  if (!isRealDate(v.startDay) || !isRealDate(v.endDay)) {
    ctx.addIssue({ code: 'custom', path: ['startDay'], message: 'Enter a real calendar date' });
    return;
  }
  if (asTime(v.startDay) > asTime(v.endDay)) ctx.addIssue({ code: 'custom', path: ['startDay'], message: 'The start date must not be after the end date' });
  else if ((asTime(v.endDay) - asTime(v.startDay)) / 86_400_000 + 1 > MAX_SPEND_DAYS) {
    ctx.addIssue({ code: 'custom', path: ['endDay'], message: `One entry can cover at most ${MAX_SPEND_DAYS} days; split longer spends` });
  }
};

const fields = {
  sourceId: objectId,
  campaign: z.string().trim().max(120).default(''),
  startDay: day,
  endDay: day,
  amountMinor: z.number().int('Enter the amount in whole paise').min(1, 'The amount must be more than zero').max(MAX_AMOUNT_MINOR, 'That amount looks wrong'),
  notes: blankToUndefined(z.string().trim().max(500).optional()),
};

export const createSpendBody = z.object(fields).superRefine(rangeCheck);

export const updateSpendBody = z
  .object({ ...fields, notes: z.union([z.string().trim().max(500), z.null()]) })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update')
  .superRefine(rangeCheck);

export const listSpendQuery = z.object({
  sourceId: objectId.optional(),
  campaign: z.string().trim().max(120).optional(),
  from: day.optional(),
  to: day.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const campaignsQuery = z.object({ sourceId: objectId.optional() });
