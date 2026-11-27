import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Table from 'react-bootstrap/Table';
import { Link, useParams } from 'react-router-dom';
import { Button, ErrorState, LoadingSkeleton, Modal, NoticeBanner, PageHeader, StackedWhen, StatusBadge } from '@/components/ui';
import { bookingDetailPath, projectDetailPath } from '@/constants/routePaths';
import { BookingFormModal } from '@/features/bookings/components/BookingFormModal';
import { useCreateBooking } from '@/features/bookings/hooks/useBookings';
import { useProjectOptions } from '@/features/projects/hooks/useProjects';
import { PhotoGallery } from '@/features/media/components/PhotoGallery';
import { ChangePriceModal } from '@/features/properties/components/ChangePriceModal';
import { PropertyInfoList } from '@/features/properties/components/PropertyInfoList';
import { PropertyFormModal } from '@/features/properties/components/PropertyFormModal';
import {
  useArchiveProperty,
  useChangePrice,
  useProperty,
  usePriceHistory,
  useRestoreProperty,
  useSetPropertyStatus,
  useStatusHistory,
  useUpdateProperty,
} from '@/features/properties/hooks/useProperties';
import { useLookups } from '@/features/settings/hooks/useSettings';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { formatMoney } from '@/lib/utils/money';
import { useAuthStore } from '@/store/auth.store';
import './PropertyDetailPage.css';

const statusLabel = (s) => s[0].toUpperCase() + s.slice(1);
const EVENT_LABEL = { created: 'Listed', manual: 'Changed by hand', reserved: 'Reserved by a booking', booked: 'Booking confirmed', sold: 'Deal closed', released: 'Released by a booking' };

/**
 * One property. A unit held by a booking (reserved / booked / sold) is locked: price, status, unit number and archive
 * are disabled here and refused by the API, because the booking service owns those states.
 */
export function PropertyDetailPage() {
  const { propertyId } = useParams();
  const permissions = useAuthStore((s) => s.permissions);
  const canManage = can(permissions, 'property:manage');
  const canPrice = can(permissions, 'property:price');
  const canViewBookings = can(permissions, 'booking:view');
  const canArchive = can(permissions, 'property:archive');
  const canBook = can(permissions, 'booking:create');
  const property = useProperty(propertyId);
  const statusHistory = useStatusHistory(propertyId);
  const priceHistory = usePriceHistory(propertyId);
  const projects = useProjectOptions(canManage);
  const lookups = useLookups();
  const update = useUpdateProperty();
  const changePrice = useChangePrice();
  const setStatus = useSetPropertyStatus();
  const archive = useArchiveProperty();
  const restore = useRestoreProperty();
  const createBooking = useCreateBooking();
  const [dialog, setDialog] = useState(null); // 'edit' | 'price' | 'status' | 'archive' | 'book'
  const { notice, show, clear } = useNotice();
  const currency = lookups.data?.data.currency ?? 'INR';

  if (property.isLoading) return <LoadingSkeleton count={6} label="Loading property" />;
  if (property.isError) {
    const notFound = property.error?.status === 404;
    return (
      <ErrorState
        kind={property.error?.status === 403 ? 'forbidden' : 'error'}
        title={notFound ? 'Property not found' : undefined}
        description={notFound ? 'This property does not exist or belongs to another company.' : undefined}
        onRetry={notFound ? undefined : () => property.refetch()}
      />
    );
  }

  const p = property.data.data;
  const held = ['reserved', 'booked', 'sold'].includes(p.status);
  const nextManual = p.status === 'unavailable' ? 'available' : 'unavailable';

  async function run(action, message) {
    try {
      await action();
      show(message);
    } catch (error) {
      show(error.message, 'danger');
    }
    setDialog(null);
  }

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title={p.title}
        subtitle={[p.projectName, p.unitNumber ? `Unit ${p.unitNumber}` : null].filter(Boolean).join(' · ') || 'Standalone listing'}
        titleExtra={
          <>
            <StatusBadge domain="property" value={p.status} />
            {p.archivedAt ? (
              <StatusBadge tone="neutral" dot={false}>
                Archived
              </StatusBadge>
            ) : null}
          </>
        }
        actions={
          <>
            {canBook && p.status === 'available' && !p.archivedAt ? (
              <Button variant="primary" onClick={() => setDialog('book')}>
                Reserve for a lead
              </Button>
            ) : null}
            {canManage && !p.archivedAt ? (
              <>
                <Button onClick={() => setDialog('edit')}>Edit</Button>
                {canPrice ? (
                  <Button onClick={() => setDialog('price')} disabled={held}>
                    Change price
                  </Button>
                ) : null}
                {!held ? <Button onClick={() => setDialog('status')}>Mark {nextManual}</Button> : null}
              </>
            ) : null}
            {canArchive ? (
              <Button variant={p.archivedAt ? 'default' : 'danger-outline'} onClick={() => setDialog('archive')} disabled={held && !p.archivedAt}>
                {p.archivedAt ? 'Restore' : 'Archive'}
              </Button>
            ) : null}
          </>
        }
      />
      <NoticeBanner notice={notice} onClose={clear} />
      {held ? (
        <div className="alert alert-info crm-flush" role="status">
          This unit is {p.status} through a booking, so its price, status and unit number are locked.{' '}
          {p.activeBookingId && can(permissions, 'booking:view') ? <Link to={bookingDetailPath(p.activeBookingId)}>Open the booking</Link> : null}
        </div>
      ) : null}

      {/* The two short boxes share the first row; photos and the histories each take the page's full width. */}
      <div className="crm-grid crm-grid--lg">
        <div className="crm-col-lg-8">
          <Card body className="h-100">
            <h2 className="crm-card-title crm-card-title--spaced">Details</h2>
            <PropertyInfoList property={p} currency={currency} variant="full" showTitle={false} />
            {p.projectId ? (
              <div className="crm-mt-3">
                <Link to={projectDetailPath(p.projectId)}>View project {p.projectName}</Link>
              </div>
            ) : null}
          </Card>
        </div>
        <div className="crm-col-lg-4">
          <Card body className="h-100">
            <h2 className="crm-card-title crm-card-title--spaced">Availability</h2>
            <div className="crm-propinfo crm-propinfo--full">
              <dl className="crm-propinfo__rows">
                <div className="crm-propinfo__row">
                  <dt>Status since</dt>
                  <dd>
                    <StackedWhen value={p.statusChangedAt} />
                  </dd>
                </div>
                <div className="crm-propinfo__row">
                  <dt>Website</dt>
                  <dd>{p.isPublished ? 'Published' : 'Not published'}</dd>
                </div>
              </dl>
            </div>
          </Card>
        </div>
        <div className="crm-col-12">
          <Card body>
            <h2 className="crm-card-title crm-card-title--spaced">Photos</h2>
            <PhotoGallery kind="properties" ownerId={p.id} canManage={canManage} readOnly={Boolean(p.archivedAt)} />
          </Card>
        </div>
        <div className="crm-col-12">
          <Card body>
            <h2 className="crm-card-title crm-card-title--spaced">Price history</h2>
            {priceHistory.isLoading ? (
              <LoadingSkeleton count={2} label="Loading price history" />
            ) : priceHistory.isError ? (
              <ErrorState compact onRetry={() => priceHistory.refetch()} />
            ) : (
              <div className="table-responsive">
                <Table size="sm" className="crm-flush crm-history-table">
                  <thead>
                    <tr>
                      <th scope="col">Date</th>
                      <th scope="col" className="crm-end">
                        Price
                      </th>
                      <th scope="col">Changed by</th>
                      <th scope="col">Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {priceHistory.data.data.map((h) => (
                      <tr key={h.id}>
                        <td><StackedWhen value={h.changedAt} /></td>
                        <td className="crm-end text-nowrap">
                          <span className="crm-strong">{formatMoney(h.toPriceMinor, currency)}</span>
                          {h.fromPriceMinor != null ? <div className="crm-small crm-muted">from {formatMoney(h.fromPriceMinor, currency)}</div> : null}
                        </td>
                        <td>{h.changedByName ?? '—'}</td>
                        <td>{h.reason ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </div>
            )}
          </Card>
        </div>
        <div className="crm-col-12">
          <Card body>
            <h2 className="crm-card-title crm-card-title--spaced">Availability history</h2>
            {statusHistory.isLoading ? (
              <LoadingSkeleton count={2} label="Loading availability history" />
            ) : statusHistory.isError ? (
              <ErrorState compact onRetry={() => statusHistory.refetch()} />
            ) : !statusHistory.data.data.length ? (
              <p className="crm-muted crm-flush">No changes recorded yet.</p>
            ) : (
              <div className="crm-hist-wrap">
                <Table className="crm-hist-table" aria-label="Availability history">
                  <thead>
                    <tr>
                      <th scope="col">Status</th>
                      <th scope="col">Details</th>
                      <th scope="col">By</th>
                      <th scope="col" className="is-nowrap crm-end">Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {statusHistory.data.data.map((e) => (
                      <tr key={e.id}>
                        <td className="crm-strong">
                          {e.fromStatus ? `${statusLabel(e.fromStatus)} → ${statusLabel(e.toStatus)}` : statusLabel(e.toStatus)}
                        </td>
                        <td>
                          {[EVENT_LABEL[e.kind], e.reason].filter(Boolean).join(' · ') || '—'}
                          {e.bookingCode ? (
                            <>
                              {' · '}
                              {canViewBookings ? (
                                <Link to={bookingDetailPath(e.bookingId)} className="crm-link">
                                  {e.bookingCode}
                                </Link>
                              ) : (
                                e.bookingCode
                              )}
                            </>
                          ) : null}
                        </td>
                        <td>{e.actorName ?? '—'}</td>
                        <td className="crm-end"><StackedWhen value={e.occurredAt} /></td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </div>
            )}
          </Card>
        </div>
      </div>

      {dialog === 'edit' ? (
        <PropertyFormModal
          mode="edit"
          property={p}
          projects={projects.data?.data ?? []}
          currency={currency}
          onClose={() => setDialog(null)}
          onSubmit={async (body) => {
            await update.mutateAsync({ id: p.id, body });
            setDialog(null);
            show('Property updated.');
          }}
        />
      ) : null}
      {dialog === 'price' ? (
        <ChangePriceModal
          property={p}
          currency={currency}
          onClose={() => setDialog(null)}
          onSubmit={async (body) => {
            await changePrice.mutateAsync({ id: p.id, body });
            setDialog(null);
            show('Price updated.');
          }}
        />
      ) : null}
      {dialog === 'status' ? (
        <Modal
          open
          title={`Mark ${p.title} ${nextManual}?`}
          description={nextManual === 'unavailable' ? 'It will not be offered for new bookings or visits until it is marked available again.' : 'It will be offered for bookings again.'}
          onClose={() => setDialog(null)}
          onSubmit={() => run(() => setStatus.mutateAsync({ id: p.id, body: { status: nextManual } }), `Marked ${nextManual}.`)}
          submitText={`Mark ${nextManual}`}
        />
      ) : null}
      {dialog === 'archive' ? (
        <Modal
          open
          title={p.archivedAt ? `Restore ${p.title}?` : `Archive ${p.title}?`}
          description={p.archivedAt ? 'It returns to the inventory.' : 'Archived properties are hidden from the inventory and cannot be booked. History is kept.'}
          onClose={() => setDialog(null)}
          onSubmit={() => run(() => (p.archivedAt ? restore.mutateAsync(p.id) : archive.mutateAsync(p.id)), p.archivedAt ? 'Property restored.' : 'Property archived.')}
          submitText={p.archivedAt ? 'Restore' : 'Archive'}
        />
      ) : null}
      {dialog === 'book' ? (
        <BookingFormModal
          property={p}
          currency={currency}
          onClose={() => setDialog(null)}
          onSubmit={async (body) => {
            await createBooking.mutateAsync(body);
            setDialog(null);
            show('Unit reserved. Find the booking under Bookings.');
          }}
        />
      ) : null}
    </div>
  );
}
