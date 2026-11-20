// One delivery attempt of one outgoing message, and the retry pass for messages that are waiting.
//
// The honest-state rules:
//  - "sent" means the provider accepted the message and gave us its id. "delivered" and "read" come only from the
//    provider's own reports (webhooks); nothing here ever sets them.
//  - Simulated mode records the message as "simulated": it went nowhere and never will.
//  - A failure worth retrying leaves the message "queued" with the reason and the time of the next try. A failure that
//    cannot be fixed by waiting, or the last allowed try, makes it "failed".
import { env } from '../../config/env.js';
import { getConnected } from '../integrations/integrations.service.js';
import { Lead } from '../leads/lead.model.js';
import { Communication } from './communication.model.js';
import { announceConversation } from './communications.realtime.js';
import { logDelivery } from './delivery-log.model.js';
import { deliveryExtras } from './email-extras.js';
import { deliver, providerKey } from './providers/senders.js';

/** Wait before the 2nd, 3rd, 4th... try. The last value repeats. */
export const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 15 * 60_000];
/** How long a WhatsApp message with no answer waits for WhatsApp's own report before it is sent again. */
export const CONFIRMATION_WINDOW_MS = 10 * 60_000;
/** A retry is leased this long while it runs, so two server processes never send the same message at once. */
const LEASE_MS = 2 * 60_000;

export const retryDelay = (attemptsSoFar) => RETRY_DELAYS_MS[Math.min(attemptsSoFar - 1, RETRY_DELAYS_MS.length - 1)];

/**
 * Tries to hand `record` to the provider once and saves what happened on it.
 * Resolves with 'sent' | 'simulated' | 'retry' | 'failed'.
 */
export async function attemptDelivery({ record, connection, to, subject, extras = {}, source = 'send' }) {
  const provider = providerKey(record.channel, connection);
  record.provider = provider;
  record.attempts = (record.attempts ?? 0) + 1;
  record.lastAttemptAt = new Date();
  const log = { companyId: record.companyId, communicationId: record._id, leadId: record.leadId, channel: record.channel, provider, source, attempt: record.attempts };

  try {
    const providerMessageId = await deliver(record.channel, {
      mode: connection.mode,
      config: connection.config,
      secrets: connection.secrets,
      to,
      text: record.body,
      subject,
      // Email only: the HTML part, headers (List-Unsubscribe) and attachments, when the message has them.
      html: extras.html,
      headers: extras.headers,
      attachments: extras.attachments,
      // WhatsApp echoes it in this message's status reports; Resend uses it as the Idempotency-Key (see senders.js).
      reference: record.channel === 'email' && record.resends ? `${record._id}-r${record.resends}` : String(record._id),
      template: record.delivery?.template?.name
        ? { name: record.delivery.template.name, language: record.delivery.template.language, params: [...(record.delivery.template.params ?? [])] }
        : null,
    });
    record.error = undefined;
    record.errorCode = undefined;
    record.unconfirmed = false;
    record.nextRetryAt = undefined;
    if (connection.mode === 'simulated') {
      record.status = 'simulated';
      record.simulated = true;
      await record.save();
      await logDelivery({ ...log, event: 'simulated' });
      return 'simulated';
    }
    record.status = 'sent';
    record.providerMessageId = providerMessageId;
    await record.save();
    await logDelivery({ ...log, event: 'sent', providerMessageId });
    return 'sent';
  } catch (error) {
    record.errorCode = error.code ? String(error.code).slice(0, 60) : undefined;
    const triesLeft = record.attempts < env.comms.maxAttempts;
    // Three outcomes:
    //  1. Provably not sent (or protected by an idempotency key): try again soon.
    //  2. No answer, on WhatsApp: it may have been sent. Wait for WhatsApp's own report about this message (matched by its
    //     reference) before trying again; if none comes, then try again.
    //  3. No answer anywhere else, or nothing left to try: fail, and say plainly when it may still have gone out.
    let wait = null;
    if (error.retryable && triesLeft) wait = retryDelay(record.attempts);
    else if (error.ambiguous && provider === 'whatsapp' && triesLeft) wait = CONFIRMATION_WINDOW_MS;
    const willRetry = wait !== null;
    record.unconfirmed = Boolean(error.ambiguous);
    const note = willRetry && error.ambiguous ? ` Waiting up to ${CONFIRMATION_WINDOW_MS / 60_000} minutes for WhatsApp to confirm before trying again.` : !willRetry && error.ambiguous ? ' It may have been sent. Check before sending again.' : '';
    record.error = `${error.message}${note}`.slice(0, 300);
    if (willRetry) {
      record.status = 'queued';
      record.nextRetryAt = new Date(Date.now() + wait);
    } else {
      record.status = 'failed';
      record.nextRetryAt = undefined;
    }
    await record.save();
    await logDelivery({ ...log, event: willRetry ? 'retry_scheduled' : 'failed', error: record.error, errorCode: record.errorCode });
    return willRetry ? 'retry' : 'failed';
  }
}

/** Ends a waiting message without trying again, with the reason on it (consent withdrawn, provider disconnected...). */
async function giveUp(record, reason, code) {
  record.status = 'failed';
  record.error = reason;
  record.errorCode = code;
  record.nextRetryAt = undefined;
  await record.save();
  await logDelivery({
    companyId: record.companyId,
    communicationId: record._id,
    leadId: record.leadId,
    channel: record.channel,
    provider: record.provider ?? record.channel,
    source: 'retry',
    attempt: record.attempts,
    event: 'failed',
    error: reason,
    errorCode: code,
  });
  announceConversation(record.companyId, record.leadId, 'failed');
}

/**
 * Retries every queued message whose time has come. Each message is leased (its next-retry time is pushed back)
 * before it is tried, so overlapping passes never send it twice. Consent and the provider connection are checked
 * again: a message is never sent to someone who has opted out since it was queued.
 */
export async function runRetryPass(now = new Date()) {
  const stats = { tried: 0, sent: 0, retrying: 0, failed: 0 };
  const due = await Communication.find({ direction: 'out', status: 'queued', nextRetryAt: { $lte: now } }).sort({ nextRetryAt: 1 }).limit(50);
  for (const candidate of due) {
    const record = await Communication.findOneAndUpdate(
      { _id: candidate._id, status: 'queued', nextRetryAt: { $lte: now } },
      { $set: { nextRetryAt: new Date(now.getTime() + LEASE_MS) } },
      { new: true },
    );
    if (!record) continue; // another process took it
    stats.tried += 1;

    const lead = await Lead.findOne({ _id: record.leadId, companyId: record.companyId });
    if (!lead || lead.archivedAt) {
      await giveUp(record, 'The lead is no longer available', 'LEAD_GONE');
      stats.failed += 1;
      continue;
    }
    if (lead.consent?.[record.channel]?.status === 'withdrawn') {
      await giveUp(record, 'The lead withdrew consent before the message could be sent', 'CONSENT_WITHDRAWN');
      stats.failed += 1;
      continue;
    }
    const connection = await getConnected(record.companyId, record.channel);
    const to = record.channel === 'whatsapp' ? lead.phoneNormalized : lead.email;
    if (!connection || !to) {
      await giveUp(record, !connection ? 'The provider is no longer connected' : 'The lead has no address to send to', !connection ? 'NOT_CONNECTED' : 'NO_ADDRESS');
      stats.failed += 1;
      continue;
    }

    const extras = await deliveryExtras(record, lead);
    const outcome = await attemptDelivery({ record, connection, to, subject: record.subject, extras, source: 'retry' });
    announceConversation(record.companyId, record.leadId, outcome === 'failed' ? 'failed' : 'sent');
    if (outcome === 'retry') stats.retrying += 1;
    else if (outcome === 'failed') stats.failed += 1;
    else stats.sent += 1;
  }
  return stats;
}
