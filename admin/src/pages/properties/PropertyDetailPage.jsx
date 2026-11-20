import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Table from 'react-bootstrap/Table';
import { Link, useParams } from 'react-router-dom';
import { Button, ErrorState, LoadingSkeleton, Modal, NoticeBanner, PageHeader, StatusBadge } from '@/components/ui';
import { ROUTES, bookingDetailPath, projectDetailPath } from '@/constants/routePaths';
import { BookingFormModal } from '@/features/bookings/components/BookingFormModal';
import { useCreateBooking } from '@/features/bookings/hooks/useBookings';
import { useProjectOptions } from '@/features/projects/hooks/useProjects';
import { PhotoGallery } from '@/features/media/components/PhotoGallery';
import { ChangePriceModal } from '@/features/properties/components/ChangePriceModal';
import { PropertyFormModal, typeLabel } from '@/features/properties/components/PropertyFormModal';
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
import { formatDate } from '@/lib/utils/format';
import { formatMoney } from '@/lib/utils/money';
import { useAuthStore } from '@/store/auth.store';
import './PropertyDetailPage.css';

function Field({ label, children }) {
  return (
    <div className="crm-col-sm-6 crm-col-lg-4">
      <dt className="crm-small crm-muted crm-normal">{label}</dt>
      <dd className="crm-flush">{children || '—'}</dd>
    </div>
  );
}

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
        action={
          <Button as={Link} to={ROUTES.properties}>
            Back to inventory
          </Button>
        }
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
            <Button as={Link} to={ROUTES.properties}>
              Back
            </Button>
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

      <div className="crm-grid crm-grid--lg">
        <div className="crm-col-lg-8 crm-stack crm-stack--lg">
          <Card body>
            <h2 className="crm-card-title crm-card-title--spaced">Details</h2>
            <dl className="crm-grid crm-flush">
              <Field label="Price">
                <span className="crm-strong">{formatMoney(p.priceMinor, currency)}</span>
              </Field>
              <Field label="Type">{typeLabel(p.type)}</Field>
              <Field label="For">{p.listingPurpose === 'rent' ? 'Rent' : 'Sale'}</Field>
              <Field label="Configuration">{p.configuration}</Field>
              <Field label="Bedrooms / bathrooms">{p.bedrooms != null || p.bathrooms != null ? `${p.bedrooms ?? '—'} / ${p.bathrooms ?? '—'}` : null}</Field>
              <Field label="Floor">{p.floor != null ? `${p.floor}${p.totalFloors != null ? ` of ${p.totalFloors}` : ''}` : null}</Field>
              <Field label="Carpet area">{p.area.carpetSqFt ? `${p.area.carpetSqFt} sq ft` : null}</Field>
              <Field label="Facing">{p.facing ? p.facing.replace('_', '-') : null}</Field>
              <Field label="City">{p.address.city}</Field>
              <div className="crm-col-12">
                <dt className="crm-small crm-muted crm-normal">Amenities</dt>
                <dd className="crm-flush">{p.amenities.length ? p.amenities.join(', ') : '—'}</dd>
              </div>
              {p.projectId ? (
                <div className="crm-col-12">
                  <Link to={projectDetailPath(p.projectId)}>View project {p.projectName}</Link>
                </div>
              ) : null}
            </dl>
          </Card>

          <Card body>
            <h2 className="crm-card-title crm-card-title--spaced">Photos</h2>
            <PhotoGallery kind="properties" ownerId={p.id} canManage={canManage} readOnly={Boolean(p.archivedAt)} />
          </Card>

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
                        <td className="text-nowrap">{formatDate(h.changedAt)}</td>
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
        <div className="crm-col-lg-4 crm-stack crm-stack--lg">
          <Card body>
            <h2 className="crm-card-title crm-card-title--spaced">Availability</h2>
            <dl className="crm-grid crm-flush">
              <div className="crm-col-12">
                <dt className="crm-small crm-muted crm-normal">Status since</dt>
                <dd className="crm-flush">{formatDate(p.statusChangedAt)}</dd>
              </div>
              <div className="crm-col-12">
                <dt className="crm-small crm-muted crm-normal">Website</dt>
                <dd className="crm-flush">{p.isPublished ? 'Published' : 'Not published'}</dd>
              </div>
            </dl>
          </Card>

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
                      <th scope="col" className="is-nowrap">Date</th>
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
                        <td className="is-nowrap">{formatDate(e.occurredAt)}</td>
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
          property={{ id: p.id, title: p.title, unitNumber: p.unitNumber, priceMinor: p.priceMinor }}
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
