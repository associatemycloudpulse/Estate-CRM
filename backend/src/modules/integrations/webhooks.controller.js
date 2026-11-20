// Thin HTTP layer for provider webhooks. There is no login here: authentication happens in webhooks.service.js.
import { asyncHandler } from '../../utils/asyncHandler.js';
import { captureWebsiteEnquiry } from '../leads/lead-capture.service.js';
import * as hooks from './webhooks.service.js';

/** GET: the subscription handshake some providers (Meta) use to confirm the URL is ours. */
export const verify = asyncHandler(async (req, res) => {
  const found = await hooks.resolve(req.params.provider, req.params.key);
  res.type('text/plain').send(hooks.verifyHandshake(found, req.query));
});

/** POST: an event from the provider. Answers 200 once handled so the provider does not retry a processed event. */
export const receive = asyncHandler(async (req, res) => {
  const { provider, key } = req.params;
  const found = await hooks.resolve(provider, key);
  const result = await hooks.processWebhook({
    found,
    provider,
    rawBody: req.rawBody,
    headers: req.headers,
    body: req.body,
  });
  res.json(result);
});

/** POST: a visitor's enquiry from the public website form. Creates (or adds to) a lead; no login. */
export const submitEnquiry = asyncHandler(async (req, res) => {
  const result = await captureWebsiteEnquiry({ slug: req.params.slug, body: req.body, ip: req.ip });
  res.status(202).json(result);
});
