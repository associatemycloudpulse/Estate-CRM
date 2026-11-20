import { dayBounds } from '../../../utils/timezone.js';
import { Booking } from '../../bookings/booking.model.js';
import { notify } from '../../notifications/notifications.service.js';
import { getSettingsDocument } from '../../settings/company-settings.service.js';
import { emitAutomationEvent } from '../../automation/automation.events.js';
import { Payment } from '../payment.model.js';
import { instalmentStatus, recalcBooking } from '../payments.service.js';

/**
 * Flags instalments whose due date has passed and that still have a balance. The status flip itself is the
 * claim (an atomic update from pending/partial), so each instalment is flagged and notified exactly once.
 * Instalments of cancelled or expired bookings, and waived ones, are ignored.
 */
export async function runPaymentJobs({ now = new Date() } = {}) {
  const stats = { overdue: 0 };
  const settingsCache = new Map();
  const todayStartFor = async (companyId) => {
    const key = companyId.toString();
    if (!settingsCache.has(key)) settingsCache.set(key, dayBounds(now, (await getSettingsDocument(companyId)).timezone).start);
    return settingsCache.get(key);
  };

  const candidates = await Payment.find({ status: { $in: ['pending', 'partial'] }, 'waived.at': { $exists: false }, dueDate: { $lt: new Date(now.getTime()) } }).limit(500);
  for (const p of candidates) {
    const todayStart = await todayStartFor(p.companyId);
    if (instalmentStatus(p, { checkOverdue: true, todayStart }) !== 'overdue') continue;
    const booking = await Booking.findOne({ _id: p.bookingId, status: { $in: ['reserved', 'confirmed'] } }).select('bookingCode agentId leadId');
    if (!booking) continue;

    const claimed = await Payment.findOneAndUpdate({ _id: p._id, status: { $in: ['pending', 'partial'] } }, { $set: { status: 'overdue' } });
    if (!claimed) continue;
    await recalcBooking(p.companyId, p.bookingId);
    await notify({
      companyId: p.companyId,
      userId: booking.agentId,
      type: 'payment_overdue',
      title: `Payment overdue: ${p.title}`,
      body: `${booking.bookingCode} · ${(p.amountMinor - (p.paidMinor - p.refundedMinor)) / 100} was due ${new Date(p.dueDate).toISOString().slice(0, 10)}`,
      link: { kind: 'lead', id: booking.leadId.toString() },
    });
    emitAutomationEvent({ companyId: p.companyId, event: 'payment.overdue', leadId: booking.leadId, source: { kind: 'payment', id: p._id.toString() }, occurrence: `${p._id}:${new Date(p.dueDate).getTime()}` });
    stats.overdue += 1;
  }
  return stats;
}

let timer = null;
let running = false;

export function startPaymentScheduler(intervalMs = 60_000) {
  if (timer) return;
  timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await runPaymentJobs();
    } catch (error) {
      console.error('[jobs] payment overdue run failed', error);
    } finally {
      running = false;
    }
  }, intervalMs);
  timer.unref?.();
}

export function stopPaymentScheduler() {
  if (timer) clearInterval(timer);
  timer = null;
}
