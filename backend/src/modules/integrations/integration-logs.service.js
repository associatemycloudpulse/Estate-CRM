// What admins see on the "Failure logs" and "Webhook events" screens, and the webhook health shown on each provider card.
import { paginate } from '../../utils/pagination.js';
import { DeliveryLog } from '../communications/delivery-log.model.js';
import { WebhookEvent } from './webhook-event.model.js';

const DAY = 24 * 60 * 60 * 1000;

/**
 * Per provider: when the last real call arrived and how the last 24 hours went.
 * Rejected calls (bad signature, stale) are counted separately and never count as "last event received".
 */
export async function webhookStats(companyId) {
  const since = new Date(Date.now() - DAY);
  const recent = { $sum: { $cond: [{ $gte: ['$createdAt', since] }, 1, 0] } };
  const accepted = await WebhookEvent.aggregate([
    { $match: { companyId, kind: { $ne: 'request' }, result: { $ne: 'rejected' } } },
    { $group: { _id: { provider: '$provider', result: '$result' }, last: { $max: '$createdAt' }, recent } },
  ]);
  const rejected = await WebhookEvent.aggregate([
    { $match: { companyId, result: 'rejected' } },
    { $group: { _id: '$provider', last: { $max: '$createdAt' }, recent } },
  ]);

  const out = {};
  const slot = (provider) => (out[provider] ??= { lastEventAt: null, lastRejectedAt: null, processed24h: 0, failed24h: 0, rejected24h: 0 });
  for (const r of accepted) {
    const s = slot(r._id.provider);
    if (!s.lastEventAt || r.last > s.lastEventAt) s.lastEventAt = r.last;
    if (r._id.result === 'failed') s.failed24h += r.recent;
    else s.processed24h += r.recent;
  }
  for (const r of rejected) {
    const s = slot(r._id);
    s.rejected24h = r.recent;
    s.lastRejectedAt = r.last;
  }
  return out;
}

export async function listDeliveryLogs({ req, query }) {
  const filter = { companyId: req.companyId };
  if (query.channel) filter.channel = query.channel;
  if (query.failuresOnly) filter.event = { $in: ['failed', 'retry_scheduled', 'bounced', 'complained'] };
  else if (query.event) filter.event = query.event;
  const result = await paginate(DeliveryLog, filter, {
    page: query.page,
    limit: query.limit,
    sort: { createdAt: -1 },
    populate: { path: 'leadId', select: 'name leadCode' },
  });
  return {
    data: result.data.map((l) => ({
      id: l._id.toString(),
      at: l.createdAt,
      channel: l.channel,
      provider: l.provider,
      event: l.event,
      source: l.source,
      attempt: l.attempt ?? null,
      providerMessageId: l.providerMessageId ?? null,
      error: l.error ?? null,
      errorCode: l.errorCode ?? null,
      communicationId: l.communicationId?.toString() ?? null,
      lead: l.leadId?.name ? { id: l.leadId._id.toString(), name: l.leadId.name, code: l.leadId.leadCode } : null,
    })),
    meta: result.meta,
  };
}

export async function listWebhookEvents({ req, query }) {
  const filter = { companyId: req.companyId };
  if (query.provider) filter.provider = query.provider;
  if (query.result) filter.result = query.result;
  const result = await paginate(WebhookEvent, filter, { page: query.page, limit: query.limit, sort: { createdAt: -1 } });
  return {
    data: result.data.map((e) => ({
      id: e._id.toString(),
      at: e.createdAt,
      provider: e.provider,
      kind: e.kind,
      result: e.result,
      error: e.error ?? null,
      attempts: e.attempts ?? 1,
      duplicates: e.duplicates ?? 0,
      processedAt: e.processedAt ?? null,
    })),
    meta: result.meta,
  };
}
