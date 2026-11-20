// Public unsubscribe page and endpoint (no login: the signed token in the link is the proof).
//   GET  shows a confirmation page. It changes nothing, because mail scanners open links before the person does.
//   POST performs the opt-out. Mail apps call it directly for the one-click Unsubscribe button (RFC 8058).
import { Router } from 'express';
import { recordConsent } from '../leads/consent.service.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { Company } from '../companies/company.model.js';
import { Lead } from '../leads/lead.model.js';
import { escapeHtml } from './email-html.js';
import { readUnsubscribeToken } from './unsubscribe.js';
import { tokenParams } from './campaigns.validator.js';

const router = Router();

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)}</title>
<style>body{font-family:Arial,Helvetica,sans-serif;background:#f3f4f6;margin:0;padding:48px 16px;color:#111827}main{max-width:440px;margin:0 auto;background:#fff;border-radius:12px;padding:32px;box-shadow:0 1px 3px rgba(0,0,0,.1)}h1{font-size:20px;margin:0 0 12px}p{line-height:1.6;color:#4b5563}button{background:#1d4ed8;color:#fff;border:0;border-radius:8px;padding:10px 18px;font-size:15px;cursor:pointer}</style></head>
<body><main>${body}</main></body></html>`;

async function describe(token) {
  const data = readUnsubscribeToken(token);
  if (!data) return null;
  const [lead, company] = await Promise.all([Lead.findOne({ _id: data.leadId, companyId: data.companyId }).select('name'), Company.findById(data.companyId).select('name')]);
  return lead ? { ...data, lead, company } : null;
}

const invalidPage = page('Link not valid', '<h1>This link is not valid</h1><p>It may have been copied incompletely. Use the Unsubscribe link in the email again.</p>');

router.get(
  '/:token',
  validate({ params: tokenParams }),
  asyncHandler(async (req, res) => {
    const found = await describe(req.params.token);
    res.set('Cache-Control', 'no-store');
    if (!found) return res.status(404).type('html').send(invalidPage);
    res.type('html').send(
      page(
        'Unsubscribe',
        `<h1>Unsubscribe from ${escapeHtml(found.company?.name ?? 'these')} emails?</h1><p>You will stop receiving marketing emails from ${escapeHtml(found.company?.name ?? 'us')}. You can still be contacted about a booking or site visit you asked for.</p>
<form method="post" action=""><button type="submit">Yes, unsubscribe me</button></form>`,
      ),
    );
  }),
);

router.post(
  '/:token',
  validate({ params: tokenParams }),
  asyncHandler(async (req, res) => {
    const found = await describe(req.params.token);
    res.set('Cache-Control', 'no-store');
    if (!found) return res.status(404).type('html').send(invalidPage);
    // Withdrawn consent is what every send already checks, so this stops one-to-one messages and campaigns alike.
    await Lead.updateOne(
      { _id: found.lead._id },
      { $set: { [`consent.${found.channel}.status`]: 'withdrawn', [`consent.${found.channel}.updatedAt`]: new Date(), [`consent.${found.channel}.source`]: 'unsubscribe_link' } },
    );
    await recordConsent({ companyId: found.lead.companyId, leadId: found.lead._id, channel: found.channel, status: 'withdrawn', source: 'unsubscribe_link' });
    res.type('html').send(page('Unsubscribed', '<h1>You are unsubscribed</h1><p>You will not receive these emails any more. This takes effect straight away.</p>'));
  }),
);

export default router;
