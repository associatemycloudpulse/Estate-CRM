import { z } from 'zod';
import { LEAD_PRIORITIES } from '../../constants/lead.js';
import { blankToUndefined, objectId } from '../../helpers/common.validator.js';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { CAMPAIGN_CHANNELS, CAMPAIGN_STATUSES, EDITORS } from './campaign.model.js';

const list = (item) => z.array(item).max(50).optional();

export const audienceSchema = z.object({
  stageKeys: list(z.string().trim().min(1).max(60)),
  sourceIds: list(objectId),
  priorities: list(z.enum(LEAD_PRIORITIES)),
  ownerIds: list(objectId),
  cities: list(z.string().trim().min(1).max(80)),
  createdFrom: z.coerce.date().optional(),
  createdTo: z.coerce.date().optional(),
});

const content = {
  templateId: blankToUndefined(objectId.optional()),
  subject: blankToUndefined(z.string().trim().max(200).optional()),
  bodyText: z.string().max(4000).optional(),
  bodyHtml: z.string().max(200_000).optional(),
  // What the block editor saved; it is only read back by that editor, so it is checked for size, not shape.
  blocks: z.any().refine((v) => v === undefined || v === null || JSON.stringify(v).length <= 200_000, 'The design is too large').optional(),
  editor: z.enum(EDITORS).optional(),
  audience: audienceSchema.optional(),
};

export const createCampaignBody = z.object({ name: z.string().trim().min(2).max(120), channel: z.enum(CAMPAIGN_CHANNELS), ...content });
export const updateCampaignBody = z.object({ name: z.string().trim().min(2).max(120).optional(), channel: z.enum(CAMPAIGN_CHANNELS).optional(), ...content });

export const audiencePreviewBody = z.object({ channel: z.enum(CAMPAIGN_CHANNELS), audience: audienceSchema.optional() });
export const scheduleBody = z.object({ scheduledAt: z.coerce.date() });
export const testSendBody = z.object({ to: z.string().trim().min(3).max(120) });

export const listCampaignsQuery = paginationQuerySchema.extend({
  status: blankToUndefined(z.enum(CAMPAIGN_STATUSES).optional()),
  channel: blankToUndefined(z.enum(CAMPAIGN_CHANNELS).optional()),
});
export const outcomesQuery = paginationQuerySchema.extend({ kind: z.enum(['skipped', 'failed']).default('failed') });
export const capacityQuery = z.object({ channel: z.enum(CAMPAIGN_CHANNELS) });
export const tokenParams = z.object({ token: z.string().min(10).max(400) });
