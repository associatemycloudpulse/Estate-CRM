import { notify } from '../../notifications/notifications.service.js';
import { SiteVisit } from '../site-visit.model.js';

/** How long before a visit the agent is reminded. */
export const VISIT_REMINDER_MINUTES = 60;

const fmt = (date) => new Date(date).toISOString().slice(0, 16).replace('T', ' ');

/**
 * Tells the agent about visits starting within the next hour. Only scheduled/confirmed visits that have not
 * started yet are considered. The reminder is claimed with an atomic update on `reminderSentAt`, so running the
 * job twice (or on two servers) never sends the same reminder twice. Rescheduling clears the marker.
 */
export async function runSiteVisitJobs({ now = new Date() } = {}) {
  const stats = { reminders: 0 };
  const horizon = new Date(now.getTime() + VISIT_REMINDER_MINUTES * 60_000);
  const due = await SiteVisit.find({
    status: { $in: ['scheduled', 'confirmed'] },
    reminderSentAt: null,
    scheduledAt: { $gte: now, $lte: horizon },
  })
    .limit(500)
    .populate({ path: 'leadId', select: 'name' });

  for (const v of due) {
    const claimed = await SiteVisit.findOneAndUpdate(
      { _id: v._id, status: { $in: ['scheduled', 'confirmed'] }, reminderSentAt: null, scheduledAt: v.scheduledAt },
      { $set: { reminderSentAt: now } },
    );
    if (!claimed) continue;
    await notify({
      companyId: v.companyId,
      userId: v.agentId,
      type: 'visit_reminder',
      title: `Site visit soon: ${v.leadId?.name ?? 'Lead'}`,
      body: `${v.visitCode} · ${fmt(v.scheduledAt)}${v.meetingPoint ? ` · ${v.meetingPoint}` : ''}`,
      link: { kind: 'lead', id: (v.leadId?._id ?? v.leadId)?.toString() },
    });
    stats.reminders += 1;
  }
  return stats;
}

let timer = null;
let running = false;

export function startSiteVisitScheduler(intervalMs = 60_000) {
  if (timer) return;
  timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await runSiteVisitJobs();
    } catch (error) {
      console.error('[jobs] site-visit reminder run failed', error);
    } finally {
      running = false;
    }
  }, intervalMs);
  timer.unref?.();
}

export function stopSiteVisitScheduler() {
  if (timer) clearInterval(timer);
  timer = null;
}
