import { PlusLg } from 'react-bootstrap-icons';
import { Link } from 'react-router-dom';
import { Button, EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '@/components/ui';
import { bookingDetailPath } from '@/constants/routePaths';
import { useBookings } from '@/features/bookings/hooks/useBookings';
import { VisitTable } from '@/features/site-visits/components/VisitTable';
import { useVisitDialogs } from '@/features/site-visits/components/useVisitDialogs';
import { useSiteVisits } from '@/features/site-visits/hooks/useSiteVisits';
import { formatMoney } from '@/lib/utils/money';

/** A lead's site visits, with schedule / confirm / complete / reschedule / cancel. */
export function LeadSiteVisits({ lead, canManage, owners, onMessage }) {
  const list = useSiteVisits({ leadId: lead.id, limit: 20, page: 1, sort: '-scheduledAt' });
  const { open, dialogs } = useVisitDialogs({ owners, lead: { id: lead.id, name: lead.name, leadCode: lead.leadCode }, onMessage });
  const editable = canManage && !lead.archivedAt;

  let body;
  if (list.isLoading) body = <LoadingSkeleton count={2} label="Loading visits" />;
  else if (list.isError) body = <ErrorState compact onRetry={() => list.refetch()} />;
  else if (!list.data.data.length) body = <EmptyState compact title="No site visits" description="Schedule a visit when the lead wants to see a property." />;
  else body = <VisitTable items={list.data.data} canManage={editable} showLead={false} onAction={open} />;

  return (
    <div className="crm-stack">
      {editable ? (
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Button icon={<PlusLg />} onClick={() => open('create')}>
            Schedule visit
          </Button>
        </div>
      ) : null}
      {body}
      {dialogs}
    </div>
  );
}

/** A lead's bookings (read-only list; the booking page has the actions). */
export function LeadBookings({ leadId, currency = 'INR' }) {
  const list = useBookings({ leadId, limit: 10, page: 1 });
  if (list.isLoading) return <LoadingSkeleton count={2} label="Loading bookings" />;
  if (list.isError) return <ErrorState compact onRetry={() => list.refetch()} />;
  if (!list.data.data.length) return <EmptyState compact title="No bookings" description="Reserve a unit from the Bookings page or a property." />;
  return (
    <ul className="crm-list crm-stack crm-stack--sm">
      {list.data.data.map((b) => (
        <li key={b.id} className="crm-cluster crm-cluster--between crm-item">
          <div>
            <Link to={bookingDetailPath(b.id)} className="crm-strong crm-link">
              {b.bookingCode}
            </Link>
            <div className="crm-small crm-muted">
              {b.property.title} · {formatMoney(b.agreedPriceMinor, currency)}
            </div>
          </div>
          <span className="crm-cluster crm-cluster--nowrap">
            <StatusBadge domain="booking" value={b.status} size="sm" />
            <StatusBadge domain="payment" value={b.paymentStatus} size="sm" />
          </span>
        </li>
      ))}
    </ul>
  );
}
