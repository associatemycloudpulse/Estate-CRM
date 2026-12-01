import { useState } from 'react';
import Table from 'react-bootstrap/Table';
import { Link } from 'react-router-dom';
import { EmptyState, ErrorState, LoadingSkeleton, Pagination, StatusBadge } from '@/components/ui';
import { bookingDetailPath } from '@/constants/routePaths';
import { usePayments } from '@/features/payments/hooks/usePayments';
import { formatDate } from '@/lib/utils/format';
import { formatMoney } from '@/lib/utils/money';

/**
 * Instalments across bookings, filtered on the server, in the same table as bookings and payment history. Shared by the
 * Payments overview (overdue only) and the full Instalments page. `status="overdue"` is matched by due date on the
 * server, so late instalments show up even before the background job has flagged them.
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
      <div className="table-responsive">
        <Table hover className="crm-table crm-table--roomy" aria-label="Instalments">
          <thead>
            <tr>
              <th scope="col">Booking</th>
              <th scope="col">Instalment</th>
              <th scope="col">Due</th>
              <th scope="col" className="crm-end">
                Balance
              </th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {list.data.data.map((p) => (
              <tr key={p.id}>
                <td className="crm-card-labelled" data-card-label="Booking ID">
                  <Link to={bookingDetailPath(p.bookingId)} className="crm-strong crm-link">
                    {p.bookingCode}
                  </Link>
                  <div className="crm-small crm-muted" data-card-label="Address">
                    {p.propertyTitle}
                  </div>
                </td>
                <td>{p.title}</td>
                <td className={p.status === 'overdue' ? 'crm-danger' : undefined}>{formatDate(p.dueDate).split(',')[0]}</td>
                <td className="crm-end">{formatMoney(p.balanceMinor, currency)}</td>
                <td>
                  <StatusBadge domain="payment" value={p.status} size="sm" />
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
      {paginated ? <Pagination meta={list.data.meta} onPageChange={setPage} className="crm-mt-3" /> : null}
      {!paginated && list.data.meta.total > list.data.data.length ? (
        <p className="crm-small crm-muted crm-mt-2 crm-flush">Showing {list.data.data.length} of {list.data.meta.total}.</p>
      ) : null}
    </>
  );
}
