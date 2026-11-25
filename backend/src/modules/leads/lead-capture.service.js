// Creates leads that arrive from outside the CRM (WhatsApp, Meta and Google lead forms) with no logged-in user.
// A synthetic "system" request stands in for the actor so the normal timeline, audit and auto-assignment code is reused.
import { env } from '../../config/env.js';
import { nextSequence } from '../../db/counter.model.js';
import { AppError } from '../../utils/AppError.js';
import { Company } from '../companies/company.model.js';
import { normalizePhone } from '../../utils/phone.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { DEFAULT_LEAD_PRIORITY } from '../../constants/lead.js';
import { ensureStandardSources, getSettingsDocument } from '../settings/company-settings.service.js';
import { LeadSource } from '../settings/lead-source.model.js';
import { emitAutomationEvent } from '../automation/automation.events.js';
import { autoAssignNewLead } from './lead-assignment.service.js';
import { Lead } from './lead.model.js';
import { recordConsent } from './consent.service.js';
import { logActivity } from './lead.shared.js';
import { recordStageChange } from './lead-stage-history.service.js';

/** What the shared lead code expects of `req`. There is no user id: history rows show the source name instead. */
export const systemRequest = (companyId, name) => ({
  companyId,
  user: { name },
  permissions: [],
  dataScope: 'company',
  restrictedFields: [],
});

const clip = (value, max) => (value == null ? undefined : String(value).trim().slice(0, max) || undefined);

/**
 * Finds the open lead for this phone number or creates one.
 * Returns `{ lead, created }`, or `{ lead: null, reason }` when the contact cannot be used (no valid phone, unknown source).
 * A repeat enquiry from the same number adds to the existing lead's timeline instead of creating a duplicate.
 */
export async function captureExternalLead({ companyId, sourceKey, createdVia = 'webhook', name, phone, email, note, attribution, campaignName, sourcePlatform, consent, actorName }) {
  const phoneNormalized = normalizePhone(phone);
  if (!phoneNormalized) return { lead: null, reason: 'invalid_phone' };
  let source = await LeadSource.findOne({ companyId, key: sourceKey, active: true });
  if (!source && (await ensureStandardSources(companyId, sourceKey))) source = await LeadSource.findOne({ companyId, key: sourceKey, active: true });
  if (!source) return { lead: null, reason: 'source_unavailable' };

  const req = systemRequest(companyId, actorName ?? source.name);

  const existing = await Lead.findOne({ companyId, phoneNormalized, stageCategory: 'open', archivedAt: null, mergedAt: null }).sort({ createdAt: -1 });
  if (existing) {
    await logActivity(req, existing._id, 'note', `Enquired again via ${source.name}${note ? `: ${note}` : ''}`, { sourceKey });
    return { lead: existing, created: false };
  }

  const settings = await getSettingsDocument(companyId);
  const stage = [...settings.pipelineStages].filter((s) => s.active && s.category === 'open').sort((a, b) => a.order - b.order)[0];
  if (!stage) return { lead: null, reason: 'no_open_stage' };

  const now = new Date();
  const seq = await nextSequence(companyId, 'lead');
  const lead = await Lead.create({
    companyId,
    leadCode: `LD-${String(seq).padStart(6, '0')}`,
    name: clip(name, 120)?.length >= 2 ? clip(name, 120) : phoneNormalized,
    phone: phone.trim(),
    phoneNormalized,
    email: clip(email, 160)?.toLowerCase(),
    sourceId: source._id,
    stageKey: stage.key,
    stageCategory: stage.category,
    stageEnteredAt: now,
    priority: DEFAULT_LEAD_PRIORITY,
    sourcePlatform,
    requirement: note ? { notes: clip(note, 2000) } : undefined,
    attribution,
    campaignName: clip(campaignName, 120),
    consent,
    createdVia,
  });
  for (const channel of ['whatsapp', 'email']) {
    if (consent?.[channel]?.status === 'granted') await recordConsent({ companyId, leadId: lead._id, channel, status: 'granted', source: consent[channel].source ?? 'capture' });
  }
  await logActivity(req, lead._id, 'created', `Lead created from ${source.name}`);
  await recordStageChange({ companyId, leadId: lead._id, to: stage, actor: req.user, via: 'capture', now });
  await autoAssignNewLead({ req, lead, settings });
  await writeAudit({ req, action: 'lead.create', entityType: 'Lead', entityId: lead._id, summary: `Created lead ${lead.leadCode} from ${source.name}`, meta: { sourceKey, createdVia } });
  emitAutomationEvent({ companyId, event: 'lead.created', leadId: lead._id, source: { kind: 'lead', id: lead._id.toString() }, occurrence: 'created' });
  return { lead, created: true };
}

/** Checks the Cloudflare Turnstile token. Skipped when no secret is configured (development). */
async function assertHuman(token, ip) {
  if (!env.turnstileSecret) return;
  if (!token) throw new AppError('Please complete the spam check and try again.', { status: 400, code: 'CAPTCHA_REQUIRED' });
  let result;
  try {
    const form = new URLSearchParams({ secret: env.turnstileSecret, response: token });
    if (ip) form.set('remoteip', ip);
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form, signal: AbortSignal.timeout(5000) });
    result = await res.json();
  } catch {
    throw new AppError('The spam check is unavailable right now. Please try again in a moment.', { status: 503, code: 'CAPTCHA_UNAVAILABLE' });
  }
  if (!result?.success) throw new AppError('The spam check failed. Please try again.', { status: 400, code: 'CAPTCHA_FAILED' });
}

/**
 * A visitor's enquiry from the public website form. The company is found by its slug (no login).
 * Bots that fill the hidden `companyWebsite` field get the same "accepted" answer but nothing is saved.
 * Nothing about the lead (code, owner) is returned: the visitor only learns that the enquiry was received.
 */
export async function captureWebsiteEnquiry({ slug, body, ip }) {
  const company = await Company.findOne({ slug, status: 'active' }).select('_id');
  if (!company) throw new AppError('This enquiry form is not available.', { status: 404, code: 'NOT_FOUND' });
  if (body.companyWebsite) return { accepted: true };
  await assertHuman(body.turnstileToken, ip);

  const now = new Date();
  const granted = (source) => ({ status: 'granted', updatedAt: now, source });
  const consent = {};
  if (body.consentWhatsapp) consent.whatsapp = granted('website_form');
  if (body.consentEmail && body.email) consent.email = granted('website_form');

  const result = await captureExternalLead({
    companyId: company._id,
    sourceKey: body.sourceKey,
    createdVia: 'website',
    name: body.name,
    phone: body.phone,
    email: body.email,
    note: body.message,
    campaignName: body.utmCampaign,
    consent: Object.keys(consent).length ? consent : undefined,
    attribution: {
      utmSource: clip(body.utmSource, 100),
      utmMedium: clip(body.utmMedium, 100),
      utmCampaign: clip(body.utmCampaign, 120),
      utmTerm: clip(body.utmTerm, 120),
      utmContent: clip(body.utmContent, 120),
      landingPage: clip(body.landingPage, 500),
      referrer: clip(body.referrer, 500),
    },
  });
  if (!result.lead) {
    // Bad phone is the visitor's to fix; anything else is a setup problem on our side, not theirs.
    if (result.reason === 'invalid_phone') throw new AppError('Please enter a valid phone number.', { status: 422, code: 'INVALID_PHONE' });
    throw new AppError('We could not take your enquiry right now. Please try again later.', { status: 503, code: 'ENQUIRY_UNAVAILABLE' });
  }
  return { accepted: true };
}
