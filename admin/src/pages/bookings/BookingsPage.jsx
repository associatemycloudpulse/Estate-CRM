import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import Table from 'react-bootstrap/Table';
import { Link } from 'react-router-dom';
import { PlusLg } from 'react-bootstrap-icons';
import { Button, EmptyState, ErrorState, LoadingSkeleton, NoticeBanner, PageHeader, Pagination, SearchBar, StatCard, StatusBadge } from '@/components/ui';
import { bookingDetailPath } from '@/constants/routePaths';
import { dealStageLabel, holdRemaining } from '@/features/bookings/bookingFormat';
import { BookingFormModal } from '@/features/bookings/components/BookingFormModal';
import { useBookingSummary, useBookings, useCreateBooking } from '@/features/bookings/hooks/useBookings';
import { useLookups } from '@/features/settings/hooks/useSettings';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { formatDate } from '@/lib/utils/format';
import { compactMoney, exactMoney } from '@/lib/utils/money';
import { useAuthStore } from '@/store/auth.store';

const PAGE_SIZE = 10;
const EMPTY = { search: '', status: '', paymentStatus: '', pendingApproval: '' };

/** Bookings list with summary cards. Clicking a card applies that filter, so the cards double as shortcuts. */
export function BookingsPage() {
  const canCreate = can(useAuthStore((s) => s.permissions), 'booking:create');
  const [params, setParams] = useState({ page: 1, limit: PAGE_SIZE, ...EMPTY });
  const [creating, setCreating] = useState(false);
  const { notice, show, clear } = useNotice();
  const bookings = useBookings(params);
  const summary = useBookingSummary();
  const lookups = useLookups();
  const create = useCreateBooking();
  const currency = lookups.data?.data.currency ?? 'INR';
  const hasFilters = Boolean(params.search || params.status || params.paymentStatus || params.pendingApproval);
  const set = (key) => (e) => setParams((p) => ({ ...p, [key]: e.target.value, page: 1 }));
  const s = summary.data?.data;

  function applyCardFilter(patch) {
    setParams((p) => {
      const next = { ...p, ...EMPTY, page: 1, ...patch };
      // A card always shows its own list, however often it is pressed; pressing the one already shown changes nothing.
      return Object.keys(next).every((key) => next[key] === p[key]) ? p : next;
    });
  }

  async function handleCreate(body) {
    await create.mutateAsync(body);
    setCreating(false);
    show('Unit reserved.');
  }

  let body;
  if (bookings.isLoading) body = <LoadingSkeleton variant="table" count={6} columns={6} label="Loading bookings" />;
  else if (bookings.isError) {
    body = <ErrorState kind={bookings.error?.status === 403 ? 'forbidden' : 'error'} onRetry={() => bookings.refetch()} retrying={bookings.isFetching} />;
  } else if (!bookings.data.data.length) {
    body = (
      <EmptyState
        title={hasFilters ? 'No bookings match your filters' : 'No bookings yet'}
        description={hasFilters ? 'Try a different search or clear the filters.' : 'Reserve a unit for a lead to create the first booking.'}
        action={
          hasFilters ? (
            <Button onClick={() => setParams((p) => ({ ...p, ...EMPTY, page: 1 }))}>Clear filters</Button>
          ) : canCreate ? (
            <Button variant="primary" icon={<PlusLg />} onClick={() => setCreating(true)}>
              New booking
            </Button>
          ) : null
        }
      />
    );
  } else {
    body = (
      <Card body>
        <div className="table-responsive">
          <Table hover className="crm-table crm-table--roomy">
            <thead>
              <tr>
                <th scope="col">Booking</th>
                <th scope="col">Buyer</th>
                <th scope="col" className="crm-end">Agreed price</th>
                <th scope="col">Status</th>
                <th scope="col">Payments</th>
                <th scope="col">Date</th>
              </tr>
            </thead>
            <tbody>
              {bookings.data.data.map((b) => (
                <tr key={b.id}>
                  <td className="crm-card-labelled" data-card-label="Booking ID">
                    <Link to={bookingDetailPath(b.id)} className="crm-strong crm-link">
                      {b.bookingCode}
                    </Link>
                    <div className="crm-small crm-muted" data-card-label="Address">{b.property.title}</div>
                  </td>
                  <td>
                    {b.leadName}
                    <div className="crm-small crm-muted">{b.agentName}</div>
                  </td>
                  <td className="crm-end text-nowrap" title={exactMoney(b.agreedPriceMinor, currency)}>{compactMoney(b.agreedPriceMinor, currency)}</td>
                  <td>
                    <StatusBadge domain="booking" value={b.status} size="sm" />
                    {b.status === 'reserved' && b.reservedUntil ? <div className="crm-small crm-muted">Hold ends {holdRemaining(b.reservedUntil)}</div> : null}
                    {b.status === 'confirmed' ? <div className="crm-small crm-muted">{dealStageLabel(b.dealStage)}</div> : null}
                  </td>
                  <td>
                    <StatusBadge domain="payment" value={b.paymentStatus} size="sm" />
                  </td>
                  <td className="crm-muted">{formatDate(b.bookingDate).split(',')[0]}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
        <Pagination meta={bookings.data.meta} onPageChange={(page) => setParams((p) => ({ ...p, page }))} className="crm-mt-3" />
      </Card>
    );
  }

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title="Bookings"
        subtitle="Reserved and confirmed units, and where each deal stands."
        actions={
          canCreate ? (
            <Button variant="primary" icon={<PlusLg />} onClick={() => setCreating(true)}>
              New booking
            </Button>
          ) : null
        }
      />
      <NoticeBanner notice={notice} onClose={clear} />

      <div className="crm-kpi-grid">
        <StatCard
          label="Reserved"
          value={s?.counts.reserved ?? '—'}
          tone="info"
          loading={summary.isLoading}
          active={params.status === 'reserved' && !params.pendingApproval}
          hint={s ? `${s.expiringIn24h} hold(s) ending within 24 h` : 'Holds still open'}
          onClick={() => applyCardFilter({ status: 'reserved' })}
        />
        <StatCard
          label="Confirmed"
          value={s?.counts.confirmed ?? '—'}
          tone="success"
          loading={summary.isLoading}
          active={params.status === 'confirmed' && !params.pendingApproval}
          hint={s ? compactMoney(s.confirmedValueMinor, currency) : 'Agreed booking value'}
          onClick={() => applyCardFilter({ status: 'confirmed' })}
        />
        <StatCard
          label="Discounts to approve"
          value={s?.pendingDiscountApprovals ?? '—'}
          tone="warning"
          loading={summary.isLoading}
          active={params.pendingApproval === 'discount'}
          hint="Reserved units waiting on discount approval"
          onClick={() => applyCardFilter({ pendingApproval: 'discount' })}
        />
        <StatCard
          label="Cancellations to approve"
          value={s?.pendingCancellations ?? '—'}
          tone="danger"
          loading={summary.isLoading}
          active={params.pendingApproval === 'cancellation'}
          hint="Confirmed bookings with a cancel request"
          onClick={() => applyCardFilter({ pendingApproval: 'cancellation' })}
        />
      </div>

      <div className="crm-cluster">
        <SearchBar
          ariaLabel="Search bookings"
          placeholder="Search booking code or unit"
          value={params.search}
          onSearch={(search) => setParams((p) => ({ ...p, search, page: 1 }))}
          className="crm-grow"
        />
        <Form.Select aria-label="Filter by status" value={params.status} onChange={set('status')} className="crm-fit">
          <option value="">All statuses</option>
          <option value="reserved">Reserved</option>
          <option value="confirmed">Confirmed</option>
          <option value="cancelled">Cancelled</option>
          <option value="expired">Expired</option>
        </Form.Select>
        <Form.Select aria-label="Filter by payment status" value={params.paymentStatus} onChange={set('paymentStatus')} className="crm-fit">
          <option value="">All payment statuses</option>
          <option value="pending">Pending</option>
          <option value="partial">Partial</option>
          <option value="paid">Paid</option>
          <option value="overdue">Overdue</option>
          <option value="refunded">Refunded</option>
        </Form.Select>
        {hasFilters ? <Button onClick={() => setParams((p) => ({ ...p, ...EMPTY, page: 1 }))}>Clear filters</Button> : null}
      </div>
      {body}
      {creating ? <BookingFormModal currency={currency} onClose={() => setCreating(false)} onSubmit={handleCreate} /> : null}
    </div>
  );
}
