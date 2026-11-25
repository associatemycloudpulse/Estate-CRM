// Incoming provider calls: WhatsApp delivery statuses and customer messages, Meta Lead Ads, Google Ads lead forms.
// These endpoints have no login, so every call is authenticated here (signature or shared key) before anything is read.
// Providers retry on failure, so each event is claimed once (webhook-event.model.js) and given back if processing fails.
import { createHash, createHmac } from 'node:crypto';
import { AppError } from '../../utils/AppError.js';
import { safeEqual } from '../../utils/secrets.js';
import { Communication, STATUS_RANK } from '../communications/communication.model.js';
import { logDelivery } from '../communications/delivery-log.model.js';
import { announceConversation } from '../communications/communications.realtime.js';
import { reopenConversation } from '../communications/conversations.service.js';
import { applyTemplateStatusEvent } from '../communications/templates.service.js';
import { downloadWhatsappMedia, fetchEmailAttachment, fetchReceivedEmail, MAX_INBOUND_FILE_BYTES } from '../communications/providers/inbound.js';
import { UnmatchedMessage } from '../communications/unmatched.model.js';
import { htmlToText } from '../campaigns/email-html.js';
import { saveFile } from '../../helpers/storage.service.js';
import { recordConsent } from '../leads/consent.service.js';
import { hasPermission } from '../../helpers/permissions.helper.js';
import { User } from '../users/user.model.js';
import { Lead } from '../leads/lead.model.js';
import { captureExternalLead, systemRequest } from '../leads/lead-capture.service.js';
import { logActivity } from '../leads/lead.shared.js';
import { notify } from '../notifications/notifications.service.js';
import { findByWebhookKey } from './integrations.service.js';
import { claimEvent, completeEvent, recordRejected, releaseEvent } from './webhook-event.model.js';

const GRAPH = 'https://graph.facebook.com/v21.0';

const unauthorized = (message) => new AppError(message, { status: 401, code: 'INVALID_SIGNATURE' });

/** Looks up the integration named in the URL. An unknown key is a 404 so the URL reveals nothing. */
export async function resolve(provider, key) {
  const found = await findByWebhookKey(provider, key);
  if (!found) throw new AppError('Not found', { status: 404, code: 'NOT_FOUND' });
  return found;
}

/** Meta's subscription handshake: echo hub.challenge when the verify token matches. */
export function verifyHandshake(found, query) {
  if (query['hub.mode'] === 'subscribe' && safeEqual(query['hub.verify_token'], found.integration.verifyToken)) {
    return String(query['hub.challenge'] ?? '');
  }
  throw new AppError('Verification failed', { status: 403, code: 'FORBIDDEN' });
}

/** Meta signs the raw request body with the app secret: "X-Hub-Signature-256: sha256=<hex hmac>". */
export function assertSignature(rawBody, header, appSecret) {
  if (!appSecret) throw unauthorized('This integration has no app secret, so the request cannot be verified');
  if (!rawBody || !header) throw unauthorized('Missing signature');
  const expected = `sha256=${createHmac('sha256', appSecret).update(rawBody).digest('hex')}`;
  if (!safeEqual(header, expected)) throw unauthorized('Invalid signature');
}

const SVIX_TOLERANCE_SECONDS = 5 * 60;

/**
 * Resend signs webhooks with Svix: "svix-signature: v1,<base64 hmac>" over "<svix-id>.<svix-timestamp>.<body>", keyed with the
 * base64 part of the "whsec_..." secret. The timestamp must be recent, so a captured call cannot be replayed later.
 */
export function assertSvixSignature(rawBody, headers, secret, now = Date.now()) {
  if (!secret) throw unauthorized('This integration has no webhook signing secret, so the request cannot be verified');
  const id = headers['svix-id'];
  const timestamp = headers['svix-timestamp'];
  const signature = headers['svix-signature'];
  if (!rawBody || !id || !timestamp || !signature) throw unauthorized('Missing signature');
  if (!Number.isFinite(Number(timestamp)) || Math.abs(now / 1000 - Number(timestamp)) > SVIX_TOLERANCE_SECONDS) throw unauthorized('Stale or invalid timestamp');
  const key = Buffer.from(String(secret).replace(/^whsec_/, ''), 'base64');
  const expected = createHmac('sha256', key).update(`${id}.${timestamp}.`).update(rawBody).digest('base64');
  const ok = String(signature)
    .split(' ')
    .some((part) => {
      const [version, value] = part.split(',');
      return version === 'v1' && safeEqual(value, expected);
    });
  if (!ok) throw unauthorized('Invalid signature');
}

export function assertConnected(found) {
  if (found.integration.status !== 'connected') {
    throw new AppError('This integration is not connected', { status: 403, code: 'NOT_CONNECTED' });
  }
}

/* ------------------------------------------------------------------ WhatsApp */

const MEDIA_TYPES = ['image', 'document', 'audio', 'video', 'sticker'];
const EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'video/mp4': 'mp4', 'text/plain': 'txt' };
/** Types that are safe to show as they are; anything else is always served as a plain download. */
export const SAFE_INBOUND_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain', 'text/csv', 'audio/ogg', 'audio/mpeg', 'video/mp4']);

const mediaOf = (m) => (MEDIA_TYPES.includes(m.type) && m[m.type]?.id ? { type: m.type, id: m[m.type].id, filename: m[m.type].filename, mime: m[m.type].mime_type } : null);

const textOf = (m) => {
  if (m.type === 'text') return m.text?.body ?? '';
  if (MEDIA_TYPES.includes(m.type) && m[m.type]?.caption) return m[m.type].caption;
  if (m.type === 'button') return m.button?.text ?? '';
  if (m.type === 'interactive') return m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? '';
  return `[${m.type ?? 'unknown'} message]`;
};

// Replay protection. Meta stamps every message and status with a unix time. An event older than the longest period
// Meta keeps retrying (7 days), or stamped in the future, is not something the provider is delivering now: it is
// refused and recorded. (Exact repeats of a recent event are caught by the claims below.)
const MAX_EVENT_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_CLOCK_SKEW_MS = 10 * 60 * 1000;

/** True when the event has no usable timestamp, or the timestamp is within the accepted window. */
export function isFreshEvent(timestamp, now = Date.now()) {
  const seconds = Number(timestamp);
  if (!timestamp || !Number.isFinite(seconds)) return true;
  const age = now - seconds * 1000;
  return age <= MAX_EVENT_AGE_MS && age >= -MAX_CLOCK_SKEW_MS;
}

const TRACKED_STATUSES = ['sent', 'delivered', 'read', 'failed'];

/**
 * A delivery report for a message we sent. Status only moves forward, and a late "sent" never undoes "read".
 * Every report is also written to the delivery log (even for a message we do not know, e.g. a connection-test message),
 * so what the provider said is always on record.
 */
async function applyStatus(companyId, st) {
  if (!st?.id || !TRACKED_STATUSES.includes(st.status)) return; // not a status we track
  if (!isFreshEvent(st.timestamp)) {
    await recordRejected({ provider: 'whatsapp', companyId, kind: 'status', reason: `Stale or future-dated status report for ${st.id}` });
    return;
  }
  const eventId = `status:${companyId}:${st.id}:${st.status}`; // tenant-scoped, so one company cannot pre-claim another's event ids
  if (!(await claimEvent('whatsapp', eventId, { companyId, kind: 'status' }))) return;
  try {
    // A message whose send ended without an answer (timeout...) is now reported by WhatsApp: it was accepted after all.
    // Link it to this report so it is neither sent again nor shown as failed. The report carries the reference we gave it.
    const reference = st.biz_opaque_callback_data;
    if (typeof reference === 'string' && /^[a-f0-9]{24}$/.test(reference)) {
      const adopted = await Communication.findOneAndUpdate(
        { _id: reference, companyId, direction: 'out', channel: 'whatsapp', unconfirmed: true, status: { $in: ['queued', 'failed'] }, providerMessageId: { $exists: false } },
        { $set: { providerMessageId: st.id, status: 'sent', unconfirmed: false }, $unset: { nextRetryAt: 1, error: 1, errorCode: 1 } },
      );
      if (adopted) {
        await logDelivery({ companyId, communicationId: adopted._id, leadId: adopted.leadId, channel: 'whatsapp', provider: 'whatsapp', event: 'sent', source: 'webhook', providerMessageId: st.id });
        announceConversation(companyId, adopted.leadId, 'status');
      }
    }
    const known = await Communication.findOne({ companyId, providerMessageId: st.id, direction: 'out' }).select('_id leadId channel');
    const filter = { companyId, providerMessageId: st.id, direction: 'out' };
    const reason = st.errors?.[0]?.title ?? st.errors?.[0]?.message;
    const errorCode = st.errors?.[0]?.code != null ? String(st.errors[0].code) : undefined;

    let changed = null;
    if (st.status === 'failed') {
      changed = await Communication.findOneAndUpdate(
        { ...filter, status: { $in: ['queued', 'sent'] } },
        { $set: { status: 'failed', error: String(reason ?? 'Delivery failed').slice(0, 300), errorCode } },
      );
    } else {
      const rank = STATUS_RANK[st.status];
      const lower = Object.keys(STATUS_RANK).filter((s) => STATUS_RANK[s] < rank);
      changed = await Communication.findOneAndUpdate({ ...filter, status: { $in: lower } }, { $set: { status: st.status } });
    }
    if (changed) announceConversation(companyId, changed.leadId, 'status'); // the tick marks change on open screens

    await logDelivery({
      companyId,
      communicationId: known?._id,
      leadId: known?.leadId,
      channel: 'whatsapp',
      provider: 'whatsapp',
      event: st.status,
      source: 'webhook',
      providerMessageId: st.id,
      error: st.status === 'failed' ? String(reason ?? 'Delivery failed') : undefined,
      errorCode,
    });
    await completeEvent('whatsapp', eventId);
  } catch (error) {
    await releaseEvent('whatsapp', eventId, error.message);
    throw error;
  }
}

/** People who can assign leads: told about a message on a lead nobody owns yet, so it is not missed. */
async function assignersOf(companyId) {
  const users = await User.find({ companyId, status: 'active' }).limit(200).populate({ path: 'roleId', select: 'permissions' });
  return users.filter((u) => hasPermission(u.roleId?.permissions ?? [], 'lead:assign')).slice(0, 20).map((u) => u._id);
}

/** Prefers an active lead for the number; falls back to an archived one so the message is still kept. */
async function findLeadForPhone(companyId, phoneNormalized) {
  const matches = await Lead.find({ companyId, phoneNormalized, mergedAt: null }).sort({ createdAt: -1 }).limit(5);
  return matches.find((l) => !l.archivedAt) ?? matches[0] ?? null;
}

/** Downloads a file the customer sent and keeps it. Returns the attachment list, or undefined when there is nothing (or it could not be fetched). */
async function keepWhatsappMedia(companyId, message, accessToken) {
  const media = mediaOf(message);
  if (!media || !accessToken) return undefined;
  try {
    const { buffer, mime } = await downloadWhatsappMedia({ mediaId: media.id, accessToken });
    const type = mime ?? media.mime ?? 'application/octet-stream';
    const name = media.filename ?? `${media.type}.${EXTENSIONS[type] ?? 'bin'}`;
    return [{ name: name.slice(0, 160), mime: type, size: buffer.length, key: await saveFile(companyId, buffer) }];
  } catch (error) {
    console.error('[webhooks] could not keep a WhatsApp file', error.message);
    return undefined; // the message itself is still recorded
  }
}

async function receiveWhatsapp(companyId, message, contactName, accessToken) {
  if (!message?.id || !message.from) return;
  if (!isFreshEvent(message.timestamp)) {
    await recordRejected({ provider: 'whatsapp', companyId, kind: 'message', reason: `Stale or future-dated message ${message.id}` });
    return;
  }
  const messageEventId = `msg:${companyId}:${message.id}`; // tenant-scoped
  if (!(await claimEvent('whatsapp', messageEventId, { companyId, kind: 'message' }))) return;
  try {
    const phone = `+${String(message.from).replace(/^\+/, '')}`;
    const body = textOf(message).slice(0, 4000) || '[empty message]';
    let lead = await findLeadForPhone(companyId, phone);
    if (!lead) {
      const captured = await captureExternalLead({ companyId, sourceKey: 'whatsapp', createdVia: 'whatsapp', name: contactName, phone, note: body.slice(0, 500) });
      lead = captured.lead;
    }
    if (!lead) {
      await completeEvent('whatsapp', messageEventId);
      return; // no usable lead (for example the WhatsApp source was switched off): nothing to attach it to
    }

    const attachments = await keepWhatsappMedia(companyId, message, accessToken);
    await Communication.create({ companyId, leadId: lead._id, channel: 'whatsapp', direction: 'in', body, status: 'received', providerMessageId: message.id, attachments });
    // "STOP" is the standard opt-out word; honouring it keeps later sends compliant.
    if (/^\s*(stop|unsubscribe)\s*$/i.test(body)) {
      await Lead.updateOne({ _id: lead._id }, { $set: { 'consent.whatsapp.status': 'withdrawn', 'consent.whatsapp.updatedAt': new Date(), 'consent.whatsapp.source': 'whatsapp_stop' } });
      await recordConsent({ companyId, leadId: lead._id, channel: 'whatsapp', status: 'withdrawn', source: 'whatsapp_stop' });
    }
    await logActivity(systemRequest(companyId, 'WhatsApp'), lead._id, 'message', `WhatsApp received: ${body.slice(0, 80)}${body.length > 80 ? '…' : ''}`, { channel: 'whatsapp' });
    await reopenConversation(companyId, lead._id);
    announceConversation(companyId, lead._id, 'received');
    // The owner hears about it; a lead nobody owns yet goes to the people who can assign it.
    const recipients = lead.ownerId ? [lead.ownerId] : await assignersOf(companyId);
    for (const userId of recipients) {
      await notify({ companyId, userId, type: 'message_received', title: `New WhatsApp message from ${lead.name}`, body: body.slice(0, 120), link: { kind: 'lead', id: lead._id.toString() } });
    }
    await completeEvent('whatsapp', messageEventId);
  } catch (error) {
    await releaseEvent('whatsapp', messageEventId, error.message);
    throw error;
  }
}

export async function handleWhatsapp(found, payload) {
  const companyId = found.integration.companyId;
  for (const entry of payload?.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value ?? {};
      // Meta approved, rejected or paused one of the company's message templates (setting a status is safe to repeat).
      if (change.field === 'message_template_status_update') {
        await applyTemplateStatusEvent(companyId, value);
        continue;
      }
      for (const st of value.statuses ?? []) await applyStatus(companyId, st);
      for (const message of value.messages ?? []) {
        const contact = (value.contacts ?? []).find((c) => c.wa_id === message.from);
        await receiveWhatsapp(companyId, message, contact?.profile?.name, found.secrets?.accessToken);
      }
    }
  }
}

/* ----------------------------------------------------------------- Meta leads */

const field = (data, ...names) => {
  for (const name of names) {
    const hit = data.find((f) => f.name?.toLowerCase() === name);
    if (hit?.values?.[0]) return String(hit.values[0]);
  }
  return undefined;
};

async function fetchMetaLead(leadgenId, accessToken) {
  const url = `${GRAPH}/${encodeURIComponent(leadgenId)}?fields=field_data,ad_id,adset_id,form_id,platform,created_time&access_token=${encodeURIComponent(accessToken)}`;
  let response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  } catch (error) {
    throw new Error(`Could not reach Meta (${error.message})`);
  }
  if (!response.ok) throw new Error(`Meta refused the lead lookup (${response.status})`);
  return response.json();
}

export async function handleMetaLeads(found, payload) {
  const { integration, config, secrets } = found;
  const companyId = integration.companyId;
  for (const entry of payload?.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field !== 'leadgen') continue;
      const value = change.value ?? {};
      const leadgenId = value.leadgen_id;
      if (!leadgenId) continue;
      if (config.pageId && value.page_id && String(value.page_id) !== String(config.pageId)) continue; // another page's lead
      const leadEventId = `${companyId}:${leadgenId}`; // tenant-scoped
      if (!(await claimEvent('meta_leads', leadEventId, { companyId, kind: 'lead' }))) continue;
      try {
        const lead = await fetchMetaLead(leadgenId, secrets.pageAccessToken);
        const data = lead.field_data ?? [];
        const name = field(data, 'full_name', 'name') ?? [field(data, 'first_name'), field(data, 'last_name')].filter(Boolean).join(' ');
        const used = new Set(['full_name', 'name', 'first_name', 'last_name', 'phone_number', 'phone', 'email']);
        const extra = data.filter((f) => !used.has(f.name?.toLowerCase()) && f.values?.[0]).map((f) => `${f.name}: ${f.values[0]}`).join('; ');
        const instagram = lead.platform === 'ig';
        await captureExternalLead({
          companyId,
          sourceKey: 'meta_ads', // standard source; the platform is stored beside it
          sourcePlatform: instagram ? 'instagram' : 'facebook',
          name,
          phone: field(data, 'phone_number', 'phone'),
          email: field(data, 'email'),
          note: extra || undefined,
          attribution: {
            utmSource: instagram ? 'instagram' : 'facebook',
            utmMedium: 'paid_social',
            externalLeadId: String(leadgenId),
            formId: lead.form_id ? String(lead.form_id) : value.form_id ? String(value.form_id) : undefined,
            adId: lead.ad_id ? String(lead.ad_id) : value.ad_id ? String(value.ad_id) : undefined,
            adSetId: lead.adset_id ? String(lead.adset_id) : undefined,
          },
        });
        await completeEvent('meta_leads', leadEventId);
      } catch (error) {
        await releaseEvent('meta_leads', leadEventId, error.message); // Meta will deliver it again
        throw error;
      }
    }
  }
}

/* ---------------------------------------------------------------- Google leads */

const column = (columns, id) => columns.find((c) => c.column_id === id)?.string_value;

/** Google Ads lead-form webhooks carry a shared key in the body (no signature), set when the webhook is created. */
export async function handleGoogleLeads(found, payload) {
  if (!safeEqual(payload?.google_key, found.secrets.webhookKey)) throw unauthorized('Invalid key');
  if (payload.is_test) return { test: true }; // Google's "send test data" button: acknowledge, create nothing
  const leadId = payload.lead_id;
  if (!leadId) return { skipped: true };
  const companyId = found.integration.companyId;
  const leadEventId = `${companyId}:${leadId}`; // tenant-scoped
  if (!(await claimEvent('google_leads', leadEventId, { companyId, kind: 'lead' }))) return { duplicate: true };
  try {
    const columns = payload.user_column_data ?? [];
    const name = column(columns, 'FULL_NAME') ?? [column(columns, 'FIRST_NAME'), column(columns, 'LAST_NAME')].filter(Boolean).join(' ');
    const city = column(columns, 'CITY');
    await captureExternalLead({
      companyId,
      sourceKey: 'google_ads',
      name,
      phone: column(columns, 'PHONE_NUMBER'),
      email: column(columns, 'EMAIL'),
      note: city ? `City: ${city}` : undefined,
      attribution: {
        utmSource: 'google',
        utmMedium: 'cpc',
        utmCampaign: payload.campaign_id ? String(payload.campaign_id) : undefined,
        externalLeadId: String(leadId),
        formId: payload.form_id ? String(payload.form_id) : undefined,
        adId: payload.creative_id ? String(payload.creative_id) : undefined,
        adSetId: payload.adgroup_id ? String(payload.adgroup_id) : undefined,
      },
    });
    await completeEvent('google_leads', leadEventId);
    return { created: true };
  } catch (error) {
    await releaseEvent('google_leads', leadEventId, error.message);
    throw error;
  }
}

/* ----------------------------------------------------------------------- Email */

// Resend event -> what we record. Events not listed here (sent, opened, clicked, delivery_delayed) change nothing.
const EMAIL_EVENTS = { 'email.delivered': 'delivered', 'email.bounced': 'bounced', 'email.complained': 'complained', 'email.failed': 'failed' };

/**
 * A delivery report for an email we sent through Resend. A bounce or a failure ends the message visibly (status "bounced" /
 * "failed") and tells the person who sent it. A spam complaint withdraws the lead's email consent, so nobody writes to them again.
 */
/* ------------------------------------------------------------ inbound email */

/** "Riya Sharma <riya@example.com>", { email, name } or a bare address. */
function parseSender(from) {
  if (from && typeof from === 'object') return { address: String(from.email ?? from.address ?? '').trim().toLowerCase(), name: from.name?.trim() };
  const text = String(from ?? '');
  const match = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(text);
  return match ? { address: match[2].trim().toLowerCase(), name: match[1].trim() || undefined } : { address: text.trim().toLowerCase(), name: undefined };
}

/** The new part of a reply: everything above the quoted earlier message. */
export function stripQuotedReply(text) {
  const source = String(text ?? '').replace(/\r\n/g, '\n');
  const cut = /^(On\s[\s\S]{0,200}?wrote:\s*$|-{2,}\s*Original Message\s*-{2,}|_{5,}\s*$|From:\s.+<.+@.+>)/im.exec(source);
  const kept = (cut ? source.slice(0, cut.index) : source)
    .split('\n')
    .filter((line, i, all) => !(line.startsWith('>') && all.slice(i).every((l) => l.startsWith('>') || !l.trim())))
    .join('\n')
    .trim();
  return kept || source.trim();
}

const AUTO_SUBJECT = /^\s*(automatic reply|auto(matic)?[- ]?reply|autoreply|out of office|delivery status notification|undeliverable)/i;
const headerMap = (headers) => {
  if (Array.isArray(headers)) return Object.fromEntries(headers.map((h) => [String(h.name ?? h.key ?? '').toLowerCase(), String(h.value ?? '')]));
  return Object.fromEntries(Object.entries(headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
};
/** Out-of-office and other machine replies are kept but never reopen a conversation or ping anyone. */
function isAutoReply(subject, headers) {
  const h = headerMap(headers);
  const auto = h['auto-submitted'];
  return AUTO_SUBJECT.test(subject ?? '') || Boolean(auto && auto.toLowerCase() !== 'no') || Boolean(h['x-autoreply'] || h['x-autorespond']) || /^(bulk|auto_reply|junk)$/i.test(h.precedence ?? '');
}

async function findLeadForEmail(companyId, address) {
  const matches = await Lead.find({ companyId, email: address, mergedAt: null }).sort({ createdAt: -1 }).limit(5);
  return matches.find((l) => !l.archivedAt) ?? matches[0] ?? null;
}

/** Keeps the files of a received email (up to 5). One that cannot be fetched is listed by name only. */
async function keepEmailFiles(companyId, apiKey, emailId, list) {
  const out = [];
  for (const a of (list ?? []).slice(0, 5)) {
    const entry = { name: String(a.filename ?? a.name ?? 'attachment').slice(0, 160), mime: a.content_type ?? a.mime ?? 'application/octet-stream', size: Number(a.size) || undefined };
    if (apiKey && a.id && !(entry.size > MAX_INBOUND_FILE_BYTES)) {
      try {
        const { buffer } = await fetchEmailAttachment(apiKey, emailId, a.id);
        entry.key = await saveFile(companyId, buffer);
        entry.size = buffer.length;
      } catch (error) {
        console.error('[webhooks] could not keep an email attachment', error.message);
      }
    }
    out.push(entry);
  }
  return out.length ? out : undefined;
}

/**
 * A customer's email arriving through Resend's inbound webhook. It is matched to a lead by the sender's address and
 * recorded as a received message. A sender who is not a lead goes to the "unmatched" list for a person to link, because an
 * email carries no phone number to create a lead from. Replying "unsubscribe" or "stop" withdraws email consent.
 */
async function receiveEmail(found, data) {
  const companyId = found.integration.companyId;
  const emailId = data.email_id ?? data.id;
  if (!emailId) return;
  if (!(await claimEvent('email', `in:${companyId}:${emailId}`, { companyId, kind: 'message' }))) return; // the same email, delivered twice
  try {
    const apiKey = found.secrets?.apiKey;
    let full = {};
    if (apiKey) {
      try {
        full = await fetchReceivedEmail(apiKey, emailId);
      } catch (error) {
        console.error('[webhooks] could not read a received email', error.message);
      }
    }
    const sender = parseSender(full.from ?? data.from);
    if (!sender.address) {
      await completeEvent('email', `in:${companyId}:${emailId}`);
      return;
    }
    const subject = String(full.subject ?? data.subject ?? '').slice(0, 200);
    const raw = full.text || (full.html ? htmlToText(full.html) : '') || data.text || (data.html ? htmlToText(data.html) : '');
    const body = stripQuotedReply(raw).slice(0, 4000) || '(no text; see the attachments, if any)';
    const auto = isAutoReply(subject, full.headers ?? data.headers);
    const attachments = await keepEmailFiles(companyId, apiKey, emailId, full.attachments ?? data.attachments);

    const lead = await findLeadForEmail(companyId, sender.address);
    if (!lead) {
      try {
        await UnmatchedMessage.create({ companyId, fromAddress: sender.address, fromName: sender.name, subject, body, providerMessageId: emailId, attachments });
      } catch (error) {
        if (error?.code !== 11000) throw error;
      }
      if (!auto) {
        for (const userId of await assignersOf(companyId)) {
          await notify({ companyId, userId, type: 'message_received', title: `Email from ${sender.name ?? sender.address} (not a lead yet)`, body: subject || body.slice(0, 120), link: { kind: 'inbox' } });
        }
      }
      await completeEvent('email', `in:${companyId}:${emailId}`);
      return;
    }

    await Communication.create({ companyId, leadId: lead._id, channel: 'email', direction: 'in', subject, body, status: 'received', providerMessageId: emailId, attachments, readAt: auto ? new Date() : undefined });
    if (/^\s*(stop|unsubscribe|remove me)\s*[.!]?\s*$/i.test(body)) {
      await Lead.updateOne({ _id: lead._id }, { $set: { 'consent.email.status': 'withdrawn', 'consent.email.updatedAt': new Date(), 'consent.email.source': 'email_reply' } });
      await recordConsent({ companyId, leadId: lead._id, channel: 'email', status: 'withdrawn', source: 'email_reply' });
    }
    await logActivity(systemRequest(companyId, 'Email'), lead._id, 'message', `Email received${subject ? `: ${subject.slice(0, 60)}` : ''}`, { channel: 'email' });
    if (!auto) {
      await reopenConversation(companyId, lead._id);
      const recipients = lead.ownerId ? [lead.ownerId] : await assignersOf(companyId);
      for (const userId of recipients) {
        await notify({ companyId, userId, type: 'message_received', title: `New email from ${lead.name}`, body: (subject || body).slice(0, 120), link: { kind: 'lead', id: lead._id.toString() } });
      }
    }
    announceConversation(companyId, lead._id, 'received');
    await completeEvent('email', `in:${companyId}:${emailId}`);
  } catch (error) {
    await releaseEvent('email', `in:${companyId}:${emailId}`, error.message);
    throw error;
  }
}

export async function handleEmail(found, payload) {
  const companyId = found.integration.companyId;
  if (payload?.type === 'email.received') return receiveEmail(found, payload.data ?? {});
  const event = EMAIL_EVENTS[payload?.type];
  const providerMessageId = payload?.data?.email_id;
  if (!event || !providerMessageId) return;

  const known = await Communication.findOne({ companyId, providerMessageId, direction: 'out' });
  const bounce = payload.data.bounce;
  const reason = event === 'bounced' ? [bounce?.type, bounce?.message].filter(Boolean).join(': ') || 'The email bounced' : event === 'failed' ? (payload.data.reason ?? 'The email could not be sent') : undefined;

  let changed = null;
  if (event === 'delivered') {
    changed = await Communication.findOneAndUpdate({ companyId, providerMessageId, direction: 'out', status: { $in: ['queued', 'sent'] } }, { $set: { status: 'delivered' } });
  } else if (event === 'bounced' || event === 'failed') {
    changed = await Communication.findOneAndUpdate(
      { companyId, providerMessageId, direction: 'out', status: { $in: ['queued', 'sent', 'delivered'] } },
      { $set: { status: event, error: String(reason).slice(0, 300) } },
    );
  }
  if (changed) announceConversation(companyId, changed.leadId, 'status');

  await logDelivery({
    companyId,
    communicationId: known?._id,
    leadId: known?.leadId,
    channel: 'email',
    provider: 'resend',
    event,
    source: 'webhook',
    providerMessageId,
    error: reason,
  });

  if (!known || event === 'delivered') return;
  const lead = await Lead.findOne({ _id: known.leadId, companyId }).select('name ownerId');
  if (event === 'complained') {
    await Lead.updateOne({ _id: known.leadId, companyId }, { $set: { 'consent.email.status': 'withdrawn', 'consent.email.updatedAt': new Date(), 'consent.email.source': 'email_complaint' } });
    await recordConsent({ companyId, leadId: known.leadId, channel: 'email', status: 'withdrawn', source: 'email_complaint' });
  }
  const recipient = known.sentBy ?? lead?.ownerId;
  if (recipient && lead) {
    await notify({
      companyId,
      userId: recipient,
      type: 'message_failed',
      title: event === 'complained' ? `${lead.name} marked your email as spam` : `Email to ${lead.name} ${event === 'bounced' ? 'bounced' : 'failed'}`,
      body: event === 'complained' ? 'No more emails will be sent to this lead.' : String(reason).slice(0, 120),
      link: { kind: 'lead', id: known.leadId.toString() },
    });
  }
}

/* ------------------------------------------------------------- request entry */

/**
 * One authenticated provider call, start to finish: check the integration is on, verify the signature (or key),
 * refuse an exact repeat of a call that was already processed, then hand the payload to the right handler.
 * Refused calls are written to the webhook log so an admin can see them; a call that fails while being processed is
 * marked failed (visibly) and accepted again when the provider retries it.
 */
export async function processWebhook({ found, provider, rawBody, headers = {}, body }) {
  const companyId = found.integration.companyId;
  const refuse = async (error) => {
    await recordRejected({ provider, companyId, reason: error.message });
    throw error;
  };

  try {
    assertConnected(found);
    if (provider === 'email') assertSvixSignature(rawBody, headers, found.secrets.webhookSecret);
    else if (provider !== 'google_leads') assertSignature(rawBody, headers['x-hub-signature-256'], found.secrets.appSecret);
  } catch (error) {
    return refuse(error);
  }

  if (provider === 'email') {
    // Every Resend delivery has its own id; seeing it again (Resend retries) changes nothing.
    const eventId = `svix:${companyId}:${headers['svix-id']}`;
    if (!(await claimEvent('email', eventId, { companyId, kind: 'status' }))) return { ok: true, duplicate: true };
    try {
      await handleEmail(found, body);
      await completeEvent('email', eventId);
    } catch (error) {
      await releaseEvent('email', eventId, error.message);
      throw error;
    }
    return { ok: true };
  }

  if (provider === 'google_leads') {
    try {
      await handleGoogleLeads(found, body);
    } catch (error) {
      if (error.status === 401) return refuse(error);
      throw error;
    }
    return { ok: true };
  }

  // The same signed bytes arriving again (a replay, or the provider retrying a call we already answered) change nothing.
  const hash = createHash('sha256').update(rawBody).digest('hex');
  const callId = `body:${companyId}:${hash}`;
  if (!(await claimEvent(provider, callId, { companyId, kind: 'request', payloadHash: hash }))) return { ok: true, duplicate: true };
  try {
    if (provider === 'whatsapp') await handleWhatsapp(found, body);
    else await handleMetaLeads(found, body);
    await completeEvent(provider, callId);
  } catch (error) {
    await releaseEvent(provider, callId, error.message);
    throw error;
  }
  return { ok: true };
}
