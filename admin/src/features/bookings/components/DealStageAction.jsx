import { Button } from '@/components/ui';
import { dealStageLabel } from '@/features/bookings/bookingFormat';
import { useBookingPayments } from '@/features/bookings/hooks/useBookings';

/** What the API will refuse to close a deal over, in the person's words. `instalments` is undefined while loading. */
function closingBlockers(booking, instalments) {
  const out = [];
  if (instalments) {
    const unpaid = instalments.filter((i) => !(i.status === 'paid' || i.waived)).length;
    if (!instalments.length) out.push('Add and settle the payment plan.');
    else if (unpaid) out.push(`Pay or waive ${unpaid} unpaid instalment${unpaid === 1 ? '' : 's'}.`);
  }
  if (booking.verification.agreementStatus !== 'verified') out.push('Set the agreement to Verified in the Verification card.');
  if (booking.verification.documentsStatus !== 'verified') out.push('Set the documents to Verified in the Verification card.');
  return out;
}

/**
 * The "Move to next stage" button. It stays busy until the booking has been read again, so a second click cannot ask for
 * the same step twice, and closing stays disabled (with the reasons) while the API would refuse it.
 */
export function DealStageAction({ booking, next, busy, onMove }) {
  const closing = next === 'closed';
  // The payment panel's query, shared. Closing is the only step that depends on it.
  const plan = useBookingPayments(booking.id, { enabled: closing });
  const blockers = closing ? closingBlockers(booking, plan.data?.data) : [];
  return (
    <div className="crm-stage-next">
      {blockers.length ? (
        <div className="crm-stage-next__missing">
          <strong>Before closing</strong>
          <ul aria-label="Before closing">
            {blockers.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <Button variant="primary" size="sm" loading={busy} disabled={blockers.length > 0} onClick={onMove}>
        Move to “{dealStageLabel(next)}”
      </Button>
    </div>
  );
}
