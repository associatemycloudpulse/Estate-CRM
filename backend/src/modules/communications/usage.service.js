// Sending limits and the usage summary. A message counts toward the day's limit once it has been handed to the
// provider or is waiting to be (queued, sent, delivered, read). Failed and simulated messages cost nothing: the provider
// never took them. "Day" is the company's calendar day in its own time zone.
import { env } from '../../config/env.js';
import { dayBounds } from '../../utils/timezone.js';
import { Integration } from '../integrations/integration.model.js';
import { getSettingsDocument } from '../settings/company-settings.service.js';
import { Communication } from './communication.model.js';

const COUNTED = ['queued', 'sent', 'delivered', 'read'];
const CHANNELS = ['whatsapp', 'email'];

/** Messages per day allowed on a channel: the admin's figure, or the server default. */
export const dailyLimitOf = (config) => Number(config?.dailyLimit) || env.comms.dailyLimit;

/** How many campaign messages per minute the channel sends: the admin's figure, or the server default. */
export const campaignRateOf = (config) => Number(config?.campaignRate) || env.comms.campaignRatePerMinute;

async function todayStart(companyId) {
  return dayBounds(new Date(), (await getSettingsDocument(companyId)).timezone).start;
}

/** How many messages the channel may still send today (Infinity-safe number), given its connection config. */
export async function remainingToday(companyId, channel, config) {
  const used = await Communication.countDocuments({ companyId, channel, direction: 'out', status: { $in: COUNTED }, createdAt: { $gte: await todayStart(companyId) } });
  return { used, limit: dailyLimitOf(config), remaining: Math.max(dailyLimitOf(config) - used, 0) };
}

/** Per channel: today's usage against the limit, messages waiting for a retry, and the last 7 days by outcome. */
export async function usageSummary(companyId) {
  const start = await todayStart(companyId);
  const weekStart = new Date(start.getTime() - 6 * 24 * 60 * 60 * 1000);
  const integrations = await Integration.find({ companyId, provider: { $in: CHANNELS } }).select('provider config status');
  const rows = await Communication.aggregate([
    { $match: { companyId, direction: 'out', createdAt: { $gte: weekStart } } },
    { $group: { _id: { channel: '$channel', status: '$status', today: { $gte: ['$createdAt', start] } }, n: { $sum: 1 } } },
  ]);
  const retrying = await Communication.aggregate([
    { $match: { companyId, direction: 'out', status: 'queued', nextRetryAt: { $type: 'date' } } },
    { $group: { _id: '$channel', n: { $sum: 1 } } },
  ]);

  return CHANNELS.map((channel) => {
    const integration = integrations.find((i) => i.provider === channel);
    const mine = rows.filter((r) => r._id.channel === channel);
    const week = {};
    let usedToday = 0;
    let failedToday = 0;
    let simulatedToday = 0;
    for (const r of mine) {
      week[r._id.status] = (week[r._id.status] ?? 0) + r.n;
      if (!r._id.today) continue;
      if (COUNTED.includes(r._id.status)) usedToday += r.n;
      if (r._id.status === 'failed') failedToday += r.n;
      if (r._id.status === 'simulated') simulatedToday += r.n;
    }
    const limit = dailyLimitOf(integration?.config);
    return {
      channel,
      status: integration?.status ?? 'disconnected',
      mode: integration?.config?.mode ?? 'simulated',
      limit,
      usedToday,
      remainingToday: Math.max(limit - usedToday, 0),
      failedToday,
      simulatedToday,
      waitingForRetry: retrying.find((r) => r._id === channel)?.n ?? 0,
      last7Days: week,
    };
  });
}
