export const CHANNEL_LABELS = { whatsapp: 'WhatsApp', email: 'Email' };

export const SKIP_LABELS = {
  opted_out: 'Opted out',
  no_address: 'No phone or email for this channel',
  missing_data: 'Missing data for a placeholder',
  lead_unavailable: 'Lead archived or merged',
  campaign_cancelled: 'Campaign was cancelled',
};

/** Percent of `part` in `whole`, as a whole number (0 when there is nothing to divide by). */
export const percent = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/** How far a run has got: recipients handled out of those that were going to be messaged. */
export function progressOf(campaign) {
  const p = campaign.progress ?? {};
  const eligible = campaign.totals?.eligible ?? 0;
  // "done" counts recipients that got a message; skipped ones were never going to be messaged beyond the frozen eligible count.
  const handled = Math.min(p.done ?? 0, eligible);
  return { handled, eligible, pending: (p.pending ?? 0) + (p.processing ?? 0), percent: percent(handled, eligible) };
}

export const EMPTY_AUDIENCE = { stageKeys: [], sourceIds: [], priorities: [], ownerIds: [], cities: [], createdFrom: '', createdTo: '' };

/** The audience as the API takes it: empty filters left out. */
export function audiencePayload(audience) {
  const out = {};
  for (const key of ['stageKeys', 'sourceIds', 'priorities', 'ownerIds', 'cities']) if (audience[key]?.length) out[key] = audience[key];
  if (audience.createdFrom) out.createdFrom = new Date(`${audience.createdFrom}T00:00:00`).toISOString();
  if (audience.createdTo) out.createdTo = new Date(`${audience.createdTo}T23:59:59`).toISOString();
  return out;
}

export const toDateInput = (iso) => (iso ? new Date(iso).toISOString().slice(0, 10) : '');

/**
 * How long a send will take at the channel's speed, and over how many days when the daily limit is lower than the
 * audience. remainingToday and dailyLimit are null in simulated mode (no provider limits).
 */
export function sendEstimate({ eligible, ratePerMinute, remainingToday, dailyLimit }) {
  if (!eligible || !ratePerMinute) return { minutes: 0, days: 1 };
  const minutes = Math.ceil(eligible / ratePerMinute);
  if (dailyLimit == null) return { minutes, days: 1 };
  const afterToday = Math.max(eligible - (remainingToday ?? dailyLimit), 0);
  return { minutes, days: 1 + Math.ceil(afterToday / dailyLimit) };
}

export function formatMinutes(minutes) {
  if (minutes < 1) return 'under a minute';
  if (minutes < 60) return `about ${minutes} minute${minutes === 1 ? '' : 's'}`;
  const hours = Math.round((minutes / 60) * 10) / 10;
  return `about ${hours} hour${hours === 1 ? '' : 's'}`;
}
