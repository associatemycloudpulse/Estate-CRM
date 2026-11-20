import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { DELIVERY_EVENTS } from '../communications/delivery-log.model.js';
import { PROVIDERS } from './integration.model.js';
import { WEBHOOK_RESULTS } from './webhook-event.model.js';

export const providerParams = z.object({ provider: z.enum(PROVIDERS) });

const short = z.string().trim().max(200);
// Credentials may be long tokens; null clears one, a blank string keeps the saved value.
const secret = z.union([z.string().trim().max(1000), z.null()]);

export const updateIntegrationBody = z.object({
  mode: z.enum(['simulated', 'live']).optional(),
  config: z.record(z.string().max(60), short).optional(),
  credentials: z.record(z.string().max(60), secret).optional(),
});

export const sendTestBody = z.object({ to: z.string().trim().min(3).max(120) });

const bool = z.preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), z.boolean().optional());

export const deliveryLogsQuery = paginationQuerySchema.extend({
  channel: z.enum(['whatsapp', 'email']).optional(),
  event: z.enum(DELIVERY_EVENTS).optional(),
  failuresOnly: bool,
});

export const webhookEventsQuery = paginationQuerySchema.extend({
  provider: z.enum(['whatsapp', 'email', 'meta_leads', 'google_leads']).optional(),
  result: z.enum(WEBHOOK_RESULTS).optional(),
});
