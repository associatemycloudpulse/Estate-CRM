// Sends running campaigns in small controlled batches. Each pass:
//   - starts scheduled campaigns whose time has come,
//   - frees recipients that a crashed process left half-done,
//   - sends at most `budget` messages per channel per company (the provider rate limit, shared by every campaign),
//     never past the daily limit, a few at a time.
// A lead is claimed (pending -> processing) atomically before anything is sent, and the database allows one message per
// lead per campaign, so overlapping passes, restarts and resumes can never send the same lead twice.
import { env } from '../../config/env.js';
import { Company } from '../companies/company.model.js';
import { Communication } from '../communications/communication.model.js';
import { announceConversation } from '../communications/communications.realtime.js';
import { attemptDelivery } from '../communications/delivery.service.js';
import { approvalBlock, loadTemplate } from '../communications/templates.service.js';
import { campaignRateOf, remainingToday } from '../communications/usage.service.js';
import { notify } from '../notifications/notifications.service.js';
import { getConnected } from '../integrations/integrations.service.js';
import { Lead } from '../leads/lead.model.js';
import { User } from '../users/user.model.js';
import { Campaign } from './campaign.model.js';
import { CampaignRecipient } from './campaign-recipient.model.js';
import { linkFor, placeholdersOfCampaign, renderEmail, renderWhatsapp, varsForLead } from './campaign-render.service.js';

const STALE_MS = 5 * 60_000;
/** After this many refusals in a row the provider is clearly not accepting our messages: stop and tell a person. */
const FAILURE_STREAK_LIMIT = 5;
const TEXT_LIMIT = 3900;

const clip = (text) => (text.length > TEXT_LIMIT ? `${text.slice(0, TEXT_LIMIT)}…` : text);

async function skip(recipient, reason, detail) {
  await CampaignRecipient.updateOne({ _id: recipient._id }, { $set: { status: 'skipped', skipReason: reason, detail: detail?.slice(0, 300) }, $unset: { processingAt: 1 } });
  return 'skipped';
}

async function finish(recipient, communicationId) {
  await CampaignRecipient.updateOne({ _id: recipient._id }, { $set: { status: 'done', communicationId }, $unset: { processingAt: 1 } });
}

/** Sends to one claimed recipient. Resolves with 'skipped', 'sent', 'simulated', 'retry' or 'failed'. */
async function processRecipient(recipient, ctx) {
  const { campaign, connection, template, company, creator, needed } = ctx;
  const lead = await Lead.findOne({ _id: recipient.leadId, companyId: campaign.companyId });
  if (!lead || lead.archivedAt || lead.mergedAt) return skip(recipient, 'lead_unavailable', 'The lead was archived or merged');
  // Checked again now, not only when the audience was frozen: someone may have opted out since.
  if (lead.consent?.[campaign.channel]?.status === 'withdrawn') return skip(recipient, 'opted_out');
  const to = campaign.channel === 'whatsapp' ? lead.phoneNormalized : lead.email;
  if (!to) return skip(recipient, 'no_address');

  // Already messaged (a crash after the message was created): link it, never send again.
  const existing = await Communication.findOne({ campaignId: campaign._id, leadId: lead._id }).select('_id status');
  if (existing) {
    await finish(recipient, existing._id);
    return existing.status;
  }

  const { vars, missing } = await varsForLead({ companyId: campaign.companyId, lead, agentName: creator?.name, companyName: company?.name, needed });
  if (missing.length) return skip(recipient, 'missing_data', missing.map((m) => `{{${m.key}}} needs ${m.need}`).join('; '));

  // nextRetryAt is a safety net: if this process dies mid-send, the retry pass picks the message up two minutes later.
  const fields = { companyId: campaign.companyId, leadId: lead._id, channel: campaign.channel, direction: 'out', status: 'queued', sentBy: campaign.createdBy, campaignId: campaign._id, nextRetryAt: new Date(Date.now() + 2 * 60_000) };
  let extras = {};
  if (campaign.channel === 'whatsapp') {
    const rendered = renderWhatsapp({ template, vars });
    Object.assign(fields, {
      body: clip(rendered.text),
      templateId: template._id,
      delivery: { template: { name: template.whatsappTemplateName, language: template.language, params: rendered.params } },
    });
  } else {
    const mail = renderEmail({ campaign, vars, link: linkFor(campaign.companyId, lead._id) });
    // The stored text is a readable record; the HTML and headers are rebuilt from the campaign on every attempt.
    Object.assign(fields, { body: clip(mail.text), subject: mail.subject });
    extras = { html: mail.html, headers: mail.headers };
  }

  let record;
  try {
    record = await Communication.create(fields);
  } catch (error) {
    if (error?.code !== 11000) throw error;
    const twin = await Communication.findOne({ campaignId: campaign._id, leadId: lead._id }).select('_id status'); // another process just did it
    await finish(recipient, twin?._id);
    return twin?.status ?? 'sent';
  }
  await finish(recipient, record._id);
  const outcome = await attemptDelivery({ record, connection, to, subject: record.subject, extras });
  if (outcome === 'sent') await Lead.updateOne({ _id: lead._id }, { $set: { lastContactedAt: new Date() } });
  announceConversation(campaign.companyId, lead._id, outcome === 'failed' ? 'failed' : 'sent');
  return { outcome, code: record.errorCode };
}

/** Runs `worker` over `items` with at most `size` going at once. */
async function pool(items, size, worker) {
  const results = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const index = next;
        next += 1;
        results[index] = await worker(items[index]);
      }
    }),
  );
  return results;
}

/** A bell notification for the person who started the campaign (and the one who created it), so a problem is not found by chance. */
async function tell(campaign, title, body) {
  const people = new Set([campaign.launchedBy, campaign.createdBy].filter(Boolean).map(String));
  for (const userId of people) {
    await notify({ companyId: campaign.companyId, userId, type: 'campaign_update', title, body: body?.slice(0, 300), link: { kind: 'campaign', id: campaign._id.toString() } });
  }
}

async function pauseWith(campaign, reason) {
  campaign.status = 'paused';
  campaign.pausedReason = reason.slice(0, 300);
  campaign.waitingReason = undefined;
  campaign.holdUntil = undefined;
  await campaign.save();
  await tell(campaign, `Campaign "${campaign.name}" was paused`, reason);
}

/** The provider is asking us to slow down (or cannot be reached): wait before the next batch instead of adding to the pile. */
const BACKOFF_MS = 5 * 60_000;
const RETRY_STREAK_LIMIT = 2;

async function runCampaign(campaign, budgets, { passBudget, intervalMs, now }) {
  const stats = { sent: 0, skipped: 0 };
  if (campaign.holdUntil) {
    if (campaign.holdUntil > now) return stats;
    campaign.holdUntil = undefined;
    campaign.waitingReason = undefined;
    await campaign.save();
  }
  const connection = await getConnected(campaign.companyId, campaign.channel);
  if (!connection) {
    await pauseWith(campaign, `${campaign.channel === 'whatsapp' ? 'WhatsApp' : 'Email'} is no longer connected. Reconnect it, then resume the campaign.`);
    return stats;
  }
  let template = null;
  if (campaign.channel === 'whatsapp') {
    template = await loadTemplate({ companyId: campaign.companyId }, campaign.templateId).catch(() => null);
    const problem = !template ? 'The template was deleted.' : !template.active ? 'The template was switched off.' : connection.mode === 'live' ? approvalBlock(template) : null;
    if (problem) {
      await pauseWith(campaign, problem);
      return stats;
    }
  }

  // The speed is per company and channel, shared by every campaign on it: the admin's figure, or the server default.
  const key = `${campaign.companyId}:${campaign.channel}`;
  if (!budgets.has(key)) budgets.set(key, { value: passBudget ?? Math.max(Math.round((campaignRateOf(connection.config) * intervalMs) / 60_000), 1) });
  const budgetLeft = budgets.get(key);
  let allowed = budgetLeft.value;
  if (connection.mode === 'live') {
    const usage = await remainingToday(campaign.companyId, campaign.channel, connection.config);
    if (usage.remaining <= 0) {
      campaign.waitingReason = `The daily ${campaign.channel === 'whatsapp' ? 'WhatsApp' : 'email'} limit (${usage.limit}) is reached. Sending continues tomorrow.`;
      await campaign.save();
      return stats;
    }
    allowed = Math.min(allowed, usage.remaining);
  }
  if (allowed <= 0) return stats;
  if (campaign.waitingReason) {
    campaign.waitingReason = undefined;
    await campaign.save();
  }

  // Claim a batch. findOneAndUpdate makes each claim exclusive to this process.
  const claimed = [];
  while (claimed.length < allowed) {
    const recipient = await CampaignRecipient.findOneAndUpdate({ campaignId: campaign._id, status: 'pending' }, { $set: { status: 'processing', processingAt: new Date() } }, { sort: { _id: 1 }, new: true });
    if (!recipient) break;
    claimed.push(recipient);
  }
  if (claimed.length) {
    const [company, creator] = await Promise.all([Company.findById(campaign.companyId).select('name'), User.findById(campaign.createdBy).select('name')]);
    const ctx = { campaign, connection, template, company, creator, needed: placeholdersOfCampaign(campaign, template) };
    let streak = 0;
    let retries = 0;
    let stopped = false;
    await pool(claimed, env.comms.campaignConcurrency, async (recipient) => {
      if (stopped) {
        await CampaignRecipient.updateOne({ _id: recipient._id }, { $set: { status: 'pending' }, $unset: { processingAt: 1 } }); // give it back
        return;
      }
      let result;
      try {
        result = await processRecipient(recipient, ctx);
      } catch (error) {
        console.error('[campaigns] recipient failed', error);
        await CampaignRecipient.updateOne({ _id: recipient._id }, { $set: { status: 'pending' }, $unset: { processingAt: 1 } });
        return;
      }
      if (result === 'skipped') stats.skipped += 1;
      const outcome = typeof result === 'string' ? result : result.outcome;
      if (outcome === 'retry') retries += 1;
      if (outcome === 'failed') {
        streak += 1;
        if (streak >= FAILURE_STREAK_LIMIT) stopped = true;
      } else if (outcome !== 'skipped') {
        streak = 0;
        stats.sent += 1;
      }
    });
    budgetLeft.value -= claimed.length;
    if (retries >= RETRY_STREAK_LIMIT && !stopped) {
      campaign.holdUntil = new Date(now.getTime() + BACKOFF_MS);
      campaign.waitingReason = `The provider asked us to slow down or could not be reached. Sending resumes by itself at ${campaign.holdUntil.toISOString().slice(11, 16)} UTC.`;
      await campaign.save();
    }
    if (stopped) await pauseWith(campaign, `The provider refused ${FAILURE_STREAK_LIMIT} messages in a row, so the campaign was paused. Check the delivery log under Integrations, fix the cause, then resume.`);
  }

  if (campaign.status === 'running' && !(await CampaignRecipient.exists({ campaignId: campaign._id, status: { $in: ['pending', 'processing'] } }))) {
    campaign.status = 'completed';
    campaign.finishedAt = new Date();
    campaign.waitingReason = undefined;
    campaign.holdUntil = undefined;
    await campaign.save();
    await tell(campaign, `Campaign "${campaign.name}" finished sending`, `${campaign.totals?.eligible ?? 0} message(s) were handed to the provider. Open the campaign for the delivery and failure report.`);
  }
  return stats;
}

/** One scheduler tick. Each company may send `budget` messages per channel in it (default: its channel's campaign speed for `intervalMs`). */
export async function runCampaignPass({ budget, intervalMs = 60_000, now = new Date() } = {}) {
  await Campaign.updateMany({ status: 'scheduled', scheduledAt: { $lte: now } }, { $set: { status: 'running', startedAt: now } });

  // A process that died mid-send leaves recipients "processing": finish those that have a message, free the rest.
  const stale = { status: 'processing', processingAt: { $lt: new Date(now.getTime() - STALE_MS) } };
  await CampaignRecipient.updateMany({ ...stale, communicationId: { $type: 'objectId' } }, { $set: { status: 'done' } });
  await CampaignRecipient.updateMany(stale, { $set: { status: 'pending' }, $unset: { processingAt: 1 } });

  const budgets = new Map(); // company + channel -> messages left in this pass
  const totals = { campaigns: 0, sent: 0, skipped: 0 };
  for (const campaign of await Campaign.find({ status: 'running' }).sort({ startedAt: 1 })) {
    totals.campaigns += 1;
    try {
      const stats = await runCampaign(campaign, budgets, { passBudget: budget, intervalMs, now });
      totals.sent += stats.sent;
      totals.skipped += stats.skipped;
    } catch (error) {
      console.error('[campaigns] run failed', error);
    }
  }
  return totals;
}
