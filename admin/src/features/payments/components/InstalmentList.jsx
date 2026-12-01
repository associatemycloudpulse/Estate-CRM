import { useState } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState, ErrorState, LoadingSkeleton, Pagination, StatusBadge } from '@/components/ui';
import { bookingDetailPath } from '@/constants/routePaths';
import { usePayments } from '@/features/payments/hooks/usePayments';
import { formatDate } from '@/lib/utils/format';
import { formatMoney } from '@/lib/utils/money';
import './InstalmentList.css';

/**
 * Instalments across bookings, filtered on the server. Shared by the Payments overview (overdue only)
 * and the full Instalments page. `status="overdue"` is matched by due date on the server, so late
 * instalments show up even before the background job has flagged them.
 */
export function InstalmentList({ status, from, to, limit = 10, currency = 'INR', paginated = true, emptyTitle = 'No instalments', emptyText }) {
  const [page, setPage] = useState(1);
  const list = usePayments({ status, from, to, page, limit });

  if (list.isLoading) return <LoadingSkeleton variant="table" count={4} columns={5} label="Loading instalments" />;
  if (list.isError) {
    return <ErrorState kind={list.error?.status === 403 ? 'forbidden' : 'error'} onRetry={() => list.refetch()} retrying={list.isFetching} />;
  }
  if (!list.data.data.length) return <EmptyState title={emptyTitle} description={emptyText} />;

  return (
    <>
      <ol className="crm-due-list" aria-label="Instalments">
        {list.data.data.map((p) => (
          <li key={p.id} className="crm-due" data-status={p.status}>
            <div className="crm-due__booking">
              <span className="crm-due__label">Booking ID</span>
              <Link to={bookingDetailPath(p.bookingId)} className="crm-strong crm-link">
                {p.bookingCode}
              </Link>
              <span className="crm-due__label">Address</span>
              <span className="crm-due__property crm-small crm-muted">{p.propertyTitle}</span>
            </div>
            <dl className="crm-due__facts">
              <div>
                <dt>Instalment</dt>
                <dd>{p.title}</dd>
              </div>
              <div>
                <dt>Due</dt>
                <dd className={p.status === 'overdue' ? 'crm-due__late' : undefined}>{formatDate(p.dueDate).split(',')[0]}</dd>
              </div>
              <div>
                <dt>Balance</dt>
                <dd>{formatMoney(p.balanceMinor, currency)}</dd>
              </div>
            </dl>
            <span className="crm-due__status">
              <span className="crm-due__label">Status</span>
              <StatusBadge domain="payment" value={p.status} size="sm" />
            </span>
          </li>
        ))}
      </ol>
      {paginated ? <Pagination meta={list.data.meta} onPageChange={setPage} className="crm-mt-3" /> : null}
      {!paginated && list.data.meta.total > list.data.data.length ? (
        <p className="crm-small crm-muted crm-mt-2 crm-flush">Showing {list.data.data.length} of {list.data.meta.total}.</p>
      ) : null}
    </>
  );
}
