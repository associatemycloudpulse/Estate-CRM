import { z } from 'zod';
import { LEAD_PLATFORMS } from '../../constants/lead.js';
import { blankToUndefined, objectId } from '../../helpers/common.validator.js';
import { LEAD_CAMPAIGN_STATUSES } from './lead-campaign.model.js';

const date = z.union([z.null(), z.coerce.date()]); // null first: coerce.date() would read it as 1970-01-01
const ordered = (v) => !v.startDate || !v.endDate || v.startDate <= v.endDate;
const orderedMessage = { message: 'The end date cannot be before the start date', path: ['endDate'] };

export const listLeadCampaignsQuery = z.object({
  sourceId: blankToUndefined(objectId.optional()),
  status: blankToUndefined(z.enum(LEAD_CAMPAIGN_STATUSES).optional()),
  q: blankToUndefined(z.string().trim().max(80).optional()),
});

export const createLeadCampaignBody = z
  .object({
    name: z.string().trim().min(2).max(120),
    sourceId: objectId,
    platform: blankToUndefined(z.enum(LEAD_PLATFORMS).optional()),
    status: z.enum(LEAD_CAMPAIGN_STATUSES).default('active'),
    startDate: blankToUndefined(z.coerce.date().optional()),
    endDate: blankToUndefined(z.coerce.date().optional()),
  })
  .refine(ordered, orderedMessage);

export const updateLeadCampaignBody = z
  .object({
    name: z.string().trim().min(2).max(120),
    platform: z.union([z.enum(LEAD_PLATFORMS), z.null()]),
    status: z.enum(LEAD_CAMPAIGN_STATUSES),
    startDate: date,
    endDate: date,
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update')
  .refine(ordered, orderedMessage);
