import { z } from 'zod';
import { objectId } from '../../helpers/common.validator.js';
import { MAX_CUSTOM_DAYS, PERIODS } from './dashboard-period.js';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the date format YYYY-MM-DD');
const asTime = (text) => Date.parse(`${text}T00:00:00Z`);
/** JavaScript rolls 31 February over to March, so a real date must survive a round trip. */
const isRealDate = (text) => {
  const t = asTime(text);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === text;
};

/** `GET /dashboard/overview`: a period (custom needs both dates) and optional agent / team / source filters. */
export const overviewQuery = z
  .object({
    period: z.enum(PERIODS).default('month'),
    from: day.optional(),
    to: day.optional(),
    ownerId: objectId.optional(),
    teamId: objectId.optional(),
    sourceId: objectId.optional(),
  })
  .superRefine((q, ctx) => {
    if (q.period !== 'custom') return;
    if (!q.from) ctx.addIssue({ code: 'custom', path: ['from'], message: 'Choose a start date' });
    if (!q.to) ctx.addIssue({ code: 'custom', path: ['to'], message: 'Choose an end date' });
    if (!q.from || !q.to) return;
    if (!isRealDate(q.from) || !isRealDate(q.to)) {
      ctx.addIssue({ code: 'custom', path: ['from'], message: 'Enter a real calendar date' });
      return;
    }
    if (asTime(q.from) > asTime(q.to)) ctx.addIssue({ code: 'custom', path: ['from'], message: 'The start date must not be after the end date' });
    else if ((asTime(q.to) - asTime(q.from)) / 86_400_000 + 1 > MAX_CUSTOM_DAYS) {
      ctx.addIssue({ code: 'custom', path: ['to'], message: `Choose a range of at most ${MAX_CUSTOM_DAYS} days` });
    }
  });
