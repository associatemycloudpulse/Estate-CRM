// Ad spend for a report period. Each recorded entry is spread evenly over its own days, and a period gets the share that
// falls inside it (so a 30-day entry of 30,000 counts 10,000 in a 10-day report). Nothing is estimated: a source or
// campaign with no recorded entry has spend `null` ("not recorded"), never 0, and gets no cost per lead.
import { AdSpend } from '../ad-spend/ad-spend.model.js';
import { daysBetween } from '../ad-spend/ad-spend.service.js';
import { oid } from './report-base.js';

/** The company-local calendar date (YYYY-MM-DD) of an instant. */
export const dayKey = (date, timeZone) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);

/**
 * Spend inside one window. Spend cannot be split by agent, team or project, so when one of those filters is set the
 * result says it does not apply instead of showing a misleading number.
 */
export async function spendInWindow(ctx, window) {
  const { f, tz } = ctx;
  if (f.ownerId || f.teamId || f.projectId) return { applies: false, totalMinor: 0, entries: 0, bySource: new Map(), byCampaign: new Map() };
  const firstDay = dayKey(window.from, tz);
  const lastDay = dayKey(new Date(window.to.getTime() - 1), tz);
  const rows = await AdSpend.find({
    companyId: ctx.req.companyId,
    startDay: { $lte: lastDay },
    endDay: { $gte: firstDay },
    ...(f.sourceId ? { sourceId: oid(f.sourceId) } : {}),
    ...(f.campaign ? { campaign: f.campaign } : {}),
  }).lean();

  const bySource = new Map();
  const byCampaign = new Map();
  let total = 0;
  for (const e of rows) {
    const from = e.startDay > firstDay ? e.startDay : firstDay;
    const to = e.endDay < lastDay ? e.endDay : lastDay;
    const share = (e.amountMinor * daysBetween(from, to)) / daysBetween(e.startDay, e.endDay);
    total += share;
    const sid = String(e.sourceId);
    bySource.set(sid, (bySource.get(sid) ?? 0) + share);
    if (e.campaign) {
      const key = e.campaign.toLowerCase();
      byCampaign.set(key, (byCampaign.get(key) ?? 0) + share);
    }
  }
  const rounded = (m) => new Map([...m].map(([k, v]) => [k, Math.round(v)]));
  return { applies: true, totalMinor: Math.round(total), entries: rows.length, bySource: rounded(bySource), byCampaign: rounded(byCampaign) };
}
