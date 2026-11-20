import { z } from 'zod';
import { blankToUndefined, objectId } from '../../helpers/common.validator.js';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { CONVERSATION_STATUSES } from './conversation.model.js';
import { CHANNELS } from './message-template.model.js';

const channel = z.enum(CHANNELS);

export const leadParams = z.object({ leadId: objectId });

export const sendMessageBody = z
  .object({
    channel,
    templateId: blankToUndefined(objectId.optional()),
    text: blankToUndefined(z.string().trim().min(1).max(2000).optional()),
    subject: blankToUndefined(z.string().trim().max(200).optional()),
    // Files already on the lead (Leads > Files), sent with an email.
    attachmentIds: z.array(objectId).max(5).optional(),
  })
  .refine((b) => Boolean(b.templateId) !== Boolean(b.text), {
    message: 'Send either a template or your own text, not both',
    path: ['text'],
  });

export const listMessagesQuery = paginationQuerySchema.extend({ leadId: objectId });

export const templateBody = z.object({
  name: z.string().trim().min(2).max(80),
  channel,
  subject: blankToUndefined(z.string().trim().max(200).optional()),
  body: z.string().trim().min(1).max(2000),
  bodyHtml: z.string().max(200_000).optional(),
  blocks: z.any().refine((x) => x === undefined || x === null || JSON.stringify(x).length <= 200_000, 'The design is too large').optional(),
  editor: z.enum(['text', 'blocks', 'html']).optional(),
  whatsappTemplateName: blankToUndefined(z.string().trim().max(120).optional()),
  language: blankToUndefined(z.string().trim().max(10).optional()),
  active: z.boolean().default(true),
});

export const updateTemplateBody = templateBody.partial();

export const listTemplatesQuery = z.object({
  channel: channel.optional(),
  active: z.preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), z.boolean().optional()),
});

const flag = z.enum(['true', 'false']).transform((v) => v === 'true');

export const inboxQuery = z.object({
  q: blankToUndefined(z.string().trim().max(80).optional()),
  channel: blankToUndefined(channel.optional()),
  unread: blankToUndefined(flag.optional()),
  // "me", "unassigned" or a user id
  assignee: blankToUndefined(z.union([z.enum(['me', 'unassigned']), objectId]).optional()),
  status: blankToUndefined(z.enum(CONVERSATION_STATUSES).optional()),
});

export const conversationStatusBody = z.object({ status: z.enum(CONVERSATION_STATUSES) });

export const linkUnmatchedBody = z.object({ leadId: objectId });
export const attachmentParams = z.object({ id: objectId, index: z.coerce.number().int().min(0).max(20) });

export const relinkBody = z.object({ targetLeadId: objectId });
