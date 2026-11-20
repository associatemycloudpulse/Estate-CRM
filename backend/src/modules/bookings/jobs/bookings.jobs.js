import { writeAudit } from '../../audit-logs/audit.service.js';
import { notify } from '../../notifications/notifications.service.js';
import { Payment } from '../../payments/payment.model.js';
import { Booking } from '../booking.model.js';
import { releaseProperty } from '../bookings.service.js';

/**
 * Expires reservations whose hold has run out. Each booking is claimed with an atomic
 * reserved -> expired update, so re-running the job (or two instances) never expires twice, and a
 * booking that was confirmed in the meantime is left alone. The unit goes back on the market only if
 * this booking is still the one holding it.
 */
export async function runBookingJobs({ now = new Date() } = {}) {
  const stats = { expired: 0 };
  const due = await Booking.find({ status: 'reserved', reservedUntil: { $lt: now } }).limit(200);

  for (const b of due) {
    const expired = await Booking.findOneAndUpdate(
      { _id: b._id, status: 'reserved', reservedUntil: { $lt: now } },
      { $set: { status: 'expired', isActive: false }, $unset: { reservedUntil: 1 } },
      { new: true },
    );
    if (!expired) continue;

    await releaseProperty(b.companyId, b.propertyId, b._id, ['reserved'], { reason: 'Reservation expired' });
    // Money already taken for a lapsed hold is owed back.
    const rows = await Payment.find({ companyId: b.companyId, bookingId: b._id }).select('paidMinor refundedMinor');
    const owed = rows.reduce((s, r) => s + r.paidMinor - r.refundedMinor, 0);
    if (owed > 0) {
      await Booking.updateOne({ _id: b._id }, { $set: { cancellation: { reason: 'Reservation expired', refundDueMinor: owed, refundStatus: 'pending' } } });
    }
    await writeAudit({
      companyId: b.companyId,
      action: 'booking.expire',
      entityType: 'Booking',
      entityId: b._id,
      summary: `Reservation ${b.bookingCode} expired`,
      meta: { reservedUntil: b.reservedUntil, refundDueMinor: owed },
    });
    await notify({
      companyId: b.companyId,
      userId: b.agentId,
      type: 'booking_event',
      title: `Reservation expired: ${b.bookingCode}`,
      body: `${b.propertySnapshot?.title ?? 'The unit'} is available again`,
      link: { kind: 'lead', id: b.leadId.toString() },
    });
    stats.expired += 1;
  }
  return stats;
}

let timer = null;
let running = false;

export function startBookingScheduler(intervalMs = 60_000) {
  if (timer) return;
  timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await runBookingJobs();
    } catch (error) {
      console.error('[jobs] booking expiry failed', error);
    } finally {
      running = false;
    }
  }, intervalMs);
  timer.unref?.();
}

export function stopBookingScheduler() {
  if (timer) clearInterval(timer);
  timer = null;
}
