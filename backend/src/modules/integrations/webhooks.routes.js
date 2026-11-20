import { Router } from 'express';
import { z } from 'zod';
import { enquiryLimiter } from '../../middlewares/rate-limit.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { blankToUndefined } from '../../helpers/common.validator.js';
import { normalizePhone } from '../../utils/phone.js';
import * as controller from './webhooks.controller.js';

// Mounted at /api/v1/webhooks (see routes/index.js). Public on purpose: providers call these, not people.
// The long random key in the URL picks the company; the signature or shared key proves the caller.
const router = Router();

const params = z.object({
  provider: z.enum(['whatsapp', 'email', 'meta_leads', 'google_leads']),
  key: z.string().regex(/^[a-f0-9]{36}$/),
});

const opt = (max) => blankToUndefined(z.string().trim().max(max).optional());
const enquiryParams = z.object({ slug: z.string().regex(/^[a-z0-9-]{1,60}$/) });
const enquiryBody = z.object({
  name: opt(120),
  phone: z.string().trim().refine((v) => normalizePhone(v) !== null, 'Enter a valid phone number'),
  email: blankToUndefined(z.string().trim().toLowerCase().email().max(160).optional()),
  message: opt(2000),
  sourceKey: z.enum(['website', 'qr_form']).default('website'),
  utmSource: opt(100),
  utmMedium: opt(100),
  utmCampaign: opt(120),
  utmTerm: opt(120),
  utmContent: opt(120),
  landingPage: opt(500),
  referrer: opt(500),
  consentWhatsapp: z.boolean().optional(),
  consentEmail: z.boolean().optional(),
  turnstileToken: opt(2048),
  companyWebsite: opt(200), // honeypot: hidden on the page, so only bots fill it
});

// POST /api/v1/webhooks/website/:slug: public website enquiry form (declared first so ':provider' does not capture it)
router.post('/website/:slug', enquiryLimiter, validate({ params: enquiryParams, body: enquiryBody }), controller.submitEnquiry);

// GET  /api/v1/webhooks/:provider/:key: Meta subscription handshake (hub.verify_token / hub.challenge)
router.get('/:provider/:key', validate({ params }), controller.verify);
// POST /api/v1/webhooks/:provider/:key: WhatsApp statuses + messages, Meta lead events, Google lead forms
router.post('/:provider/:key', validate({ params }), controller.receive);

export default router;
