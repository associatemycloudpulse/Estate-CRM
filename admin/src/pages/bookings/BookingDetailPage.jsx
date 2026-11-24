import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { Link, useParams } from 'react-router-dom';
import { ReasonModal } from '@/components/forms/ReasonModal';
import { Button, ErrorState, LoadingSkeleton, Modal, NoticeBanner, PageHeader, StackedWhen, StatusBadge } from '@/components/ui';
import { ROUTES, leadDetailPath, propertyDetailPath } from '@/constants/routePaths';
import { DEAL_STAGES, VERIFICATION_STATUSES, dealStageLabel, holdRemaining, nextDealStage } from '@/features/bookings/bookingFormat';
import { ProjectDocuments } from '@/features/media/components/ProjectDocuments';
import { useUserOptions } from '@/features/leads/hooks/useLeads';
import { CancellationRequestModal } from '@/features/bookings/components/CancellationRequestModal';
import {
  useAdvanceDealStage,
  useApproveCancellation,
  useApproveDiscount,
  useBooking,
  useBookingHistory,
  useUpdateBooking,
  useCancelBooking,
  useConfirmBooking,
  useExtendBooking,
  useRejectCancellation,
  useRequestCancellation,
  useUpdateVerification,
} from '@/features/bookings/hooks/useBookings';
import { PaymentPlanPanel } from '@/features/payments/components/PaymentPlanPanel';
import { useLookups } from '@/features/settings/hooks/useSettings';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { formatDate } from '@/lib/utils/format';
import { formatMoney } from '@/lib/utils/money';
import { useAuthStore } from '@/store/auth.store';

function Field({ label, children }) {
  return (
    <div className="crm-col-sm-6 crm-col-lg-4">
      <dt className="crm-small crm-muted crm-normal">{label}</dt>
      <dd className="crm-flush">{children || '—'}</dd>
    </div>
  );
}

/** Agreement and document checks. The form remounts (via `key`) after a save so it always shows server values. */
function VerificationCard({ booking, canEdit, onSave }) {
  const [values, setValues] = useState({
    agreementStatus: booking.verification.agreementStatus,
    documentsStatus: booking.verification.documentsStatus,
    notes: booking.verification.notes ?? '',
  });
  const [saving, setSaving] = useState(false);
  const dirty =
    values.agreementStatus !== booking.verification.agreementStatus ||
    values.documentsStatus !== booking.verification.documentsStatus ||
    values.notes !== (booking.verification.notes ?? '');

  async function save() {
    setSaving(true);
    try {
      await onSave({ agreementStatus: values.agreementStatus, documentsStatus: values.documentsStatus, notes: values.notes.trim() || null });
    } finally {
      setSaving(false);
    }
  }

  const select = (key, label) => (
    <div className="crm-col-sm-6">
      <Form.Group controlId={`verify-${key}`}>
        <Form.Label className="crm-small">{label}</Form.Label>
        <Form.Select value={values[key]} disabled={!canEdit} onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}>
          {VERIFICATION_STATUSES.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Form.Select>
      </Form.Group>
    </div>
  );

  return (
    <Card body className="crm-stack">
      <div className="crm-cluster crm-cluster--between crm-cluster--nowrap">
        <h2 className="crm-card-title">Verification</h2>
        {booking.verification.verifiedAt ? (
          <StatusBadge tone="success" size="sm">
            Verified {formatDate(booking.verification.verifiedAt).split(',')[0]}
          </StatusBadge>
        ) : null}
      </div>
      <div className="crm-grid">
        {select('agreementStatus', 'Agreement')}
        {select('documentsStatus', 'Documents')}
        <div className="crm-col-12">
          <Form.Group controlId="verify-notes">
            <Form.Label className="crm-small">Notes</Form.Label>
            <Form.Control value={values.notes} disabled={!canEdit} maxLength={500} onChange={(e) => setValues((v) => ({ ...v, notes: e.target.value }))} />
          </Form.Group>
        </div>
      </div>
      {canEdit ? (
        <div>
          <Button variant="primary" size="sm" onClick={save} loading={saving} disabled={!dirty}>
            Save verification
          </Button>
        </div>
      ) : null}
    </Card>
  );
}

/** Notes and selling agent of an open booking. The agent list is offered only to people who may reassign. */
function EditBookingModal({ booking, owners, onClose, onSubmit }) {
  const [notes, setNotes] = useState(booking.notes ?? '');
  const [agentId, setAgentId] = useState(booking.agentId);
  const [error, setError] = useState('');
  async function submit() {
    const body = {};
    if (notes.trim() !== (booking.notes ?? '')) body.notes = notes.trim();
    if (agentId !== booking.agentId) body.agentId = agentId;
    if (!Object.keys(body).length) return onClose();
    try {
      await onSubmit(body);
    } catch (e) {
      setError(e.message);
    }
    return undefined;
  }
  return (
    <Modal open title={`Edit ${booking.bookingCode}`} description="Price, unit and payments are changed from their own actions." onClose={onClose} onSubmit={submit} submitText="Save changes">
      {error ? <div className="alert alert-danger" role="alert">{error}</div> : null}
      <div className="crm-stack">
        {owners ? (
          <Form.Group controlId="edit-booking-agent">
            <Form.Label className="crm-small">Assigned agent</Form.Label>
            <Form.Select value={agentId} onChange={(e) => setAgentId(e.target.value)}>
              {!owners.some((o) => o.id === booking.agentId) ? <option value={booking.agentId}>{booking.agentName}</option> : null}
              {owners.map((o) => (<option key={o.id} value={o.id}>{o.name}</option>))}
            </Form.Select>
          </Form.Group>
        ) : null}
        <Form.Group controlId="edit-booking-notes">
          <Form.Label className="crm-small">Notes</Form.Label>
          <Form.Control as="textarea" rows={3} value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} />
        </Form.Group>
      </div>
    </Modal>
  );
}

/** Deal history, newest first: booking events and every payment, refund, void and waiver. Read from the audit trail, so it never loses anything. */
function DealHistory({ id }) {
  const history = useBookingHistory(id);
  if (history.isLoading) return <LoadingSkeleton count={3} label="Loading history" />;
  if (history.isError) return <ErrorState compact onRetry={() => history.refetch()} />;
  if (!history.data.data.length) return <p className="crm-muted crm-flush">No history yet.</p>;
  return (
    <div className="crm-hist-wrap">
      <table className="table crm-hist-table" aria-label="Deal history">
        <thead>
          <tr>
            <th scope="col">What happened</th>
            <th scope="col">By</th>
            <th scope="col" className="is-nowrap">Date</th>
          </tr>
        </thead>
        <tbody>
          {history.data.data.map((e) => (
            <tr key={e.id}>
              <td>{e.summary}</td>
              <td>{e.actorName ?? '—'}</td>
              <td><StackedWhen value={e.at} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * One booking: deal summary, hold warning, deal-stage steps, verification, money totals and the payment plan.
 * Which buttons appear depends on both the booking status and the user's permissions; the API enforces the same
 * rules (including "a different person must approve"), so a hidden button is a convenience, not the security.
 */
export function BookingDetailPage() {
  const { bookingId } = useParams();
  const permissions = useAuthStore((s) => s.permissions);
  const canConfirm = can(permissions, 'booking:confirm');
  const canCancel = can(permissions, 'booking:cancel');
  const canApprove = can(permissions, 'booking:approve');
  const booking = useBooking(bookingId);
  const lookups = useLookups();
  const confirm = useConfirmBooking();
  const approveDiscount = useApproveDiscount();
  const extend = useExtendBooking();
  const cancel = useCancelBooking();
  const requestCancel = useRequestCancellation();
  const approveCancel = useApproveCancellation();
  const rejectCancel = useRejectCancellation();
  const verification = useUpdateVerification();
  const dealStage = useAdvanceDealStage();
  const update = useUpdateBooking();
  const canEdit = can(permissions, 'booking:create');
  const canAssign = can(permissions, 'lead:assign');
  const owners = useUserOptions(canAssign);
  const [dialog, setDialog] = useState(null); // 'confirm' | 'cancel' | 'request' | 'reject' | 'extend' | 'edit'
  const { notice, show, clear } = useNotice();
  const currency = lookups.data?.data.currency ?? 'INR';

  if (booking.isLoading) return <LoadingSkeleton count={6} label="Loading booking" />;
  if (booking.isError) {
    const notFound = booking.error?.status === 404;
    return (
      <ErrorState
        kind={booking.error?.status === 403 ? 'forbidden' : 'error'}
        title={notFound ? 'Booking not found' : undefined}
        description={notFound ? 'This booking does not exist or you do not have access to it.' : undefined}
        onRetry={notFound ? undefined : () => booking.refetch()}
        action={
          <Button as={Link} to={ROUTES.bookings}>
            Back to bookings
          </Button>
        }
      />
    );
  }

  const b = booking.data.data;
  const reserved = b.status === 'reserved';
  const confirmed = b.status === 'confirmed';
  const active = reserved || confirmed;
  const discountPending = b.discount?.requiresApproval && !b.discount.approved;
  const pendingCancel = b.cancellation?.pending;
  const next = confirmed ? nextDealStage(b.dealStage) : null;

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
        title={b.bookingCode}
        subtitle={`${b.property.title}${b.property.projectName ? ` · ${b.property.projectName}` : ''}`}
        titleExtra={
          <>
            <StatusBadge domain="booking" value={b.status} />
            <StatusBadge domain="payment" value={b.paymentStatus} />
          </>
        }
        actions={
          <>
            <Button as={Link} to={ROUTES.bookings}>
              Back
            </Button>
            {active && canEdit ? <Button onClick={() => setDialog('edit')}>Edit</Button> : null}
            {reserved && canConfirm ? (
              <Button variant="primary" onClick={() => setDialog('confirm')} disabled={discountPending}>
                Confirm booking
              </Button>
            ) : null}
            {reserved && canApprove && discountPending ? (
              <Button onClick={() => run(() => approveDiscount.mutateAsync(b.id), 'Discount approved.')}>Approve discount</Button>
            ) : null}
            {reserved && canConfirm ? <Button onClick={() => setDialog('extend')}>Extend hold</Button> : null}
            {reserved && canCancel ? (
              <Button variant="danger-outline" onClick={() => setDialog('cancel')}>
                Cancel booking
              </Button>
            ) : null}
            {confirmed && canCancel && !pendingCancel ? (
              <Button variant="danger-outline" onClick={() => setDialog('request')}>
                Request cancellation
              </Button>
            ) : null}
          </>
        }
      />
      <NoticeBanner notice={notice} onClose={clear} />

      {reserved ? (
        <div className={`alert ${holdRemaining(b.reservedUntil) === 'expired' ? 'alert-danger' : 'alert-warning'} mb-0`} role="status">
          This unit is on hold for the buyer. The hold ends {holdRemaining(b.reservedUntil)} ({formatDate(b.reservedUntil)}); after that the unit goes back on the market.
          {discountPending ? ' The discount must be approved by another person before this booking can be confirmed.' : ''}
        </div>
      ) : null}
      {pendingCancel ? (
        <div className="alert alert-danger crm-cluster crm-cluster--between crm-flush" role="alert">
          <span>
            Cancellation requested: {b.cancellation.reason}. Refund due {formatMoney(b.cancellation.refundDueMinor, currency)}.
          </span>
          {canApprove ? (
            <span className="crm-cluster crm-cluster--nowrap">
              <Button size="sm" variant="danger" onClick={() => run(() => approveCancel.mutateAsync(b.id), 'Cancellation approved. The unit is available again.')}>
                Approve cancellation
              </Button>
              <Button size="sm" onClick={() => setDialog('reject')}>
                Reject
              </Button>
            </span>
          ) : null}
        </div>
      ) : null}
      {b.status === 'cancelled' || b.status === 'expired' ? (
        <div className="alert alert-secondary crm-flush" role="status">
          This booking is {b.status}.{b.cancellation?.reason ? ` Reason: ${b.cancellation.reason}.` : ''}
          {b.cancellation?.refundDueMinor ? ` Refund ${b.cancellation.refundStatus === 'processed' ? 'paid' : 'due'}: ${formatMoney(b.cancellation.refundDueMinor, currency)}.` : ''}
        </div>
      ) : null}

      <div className="crm-grid crm-grid--lg">
        <div className="crm-col-lg-8 crm-stack crm-stack--lg">
          <Card body>
            <h2 className="crm-card-title crm-card-title--spaced">Deal</h2>
            <dl className="crm-grid crm-flush">
              <Field label="Buyer">
                {b.customer?.name}
                {b.customer?.phone ? <div className="crm-small crm-muted">{b.customer.phone}</div> : null}
              </Field>
              <Field label="Lead">
                <Link to={leadDetailPath(b.leadId)}>{b.leadName} ({b.leadCode})</Link>
              </Field>
              <Field label="Agent">{b.agentName}</Field>
              <Field label="Unit">
                {can(permissions, 'property:view') ? <Link to={propertyDetailPath(b.propertyId)}>{b.property.title}</Link> : b.property.title}
              </Field>
              <Field label="List price">{formatMoney(b.property.listPriceMinor, currency)}</Field>
              <Field label="Agreed price">
                <span className="crm-strong">{formatMoney(b.agreedPriceMinor, currency)}</span>
              </Field>
              <Field label="Booking amount">{formatMoney(b.bookingAmountMinor, currency)}</Field>
              <Field label="Booked on"><StackedWhen value={b.bookingDate} /></Field>
              <Field label="Confirmed on">{b.confirmedAt ? <StackedWhen value={b.confirmedAt} /> : null}</Field>
              <Field label="Agreement">{VERIFICATION_STATUSES.find(([k]) => k === b.verification.agreementStatus)?.[1] ?? b.verification.agreementStatus}</Field>
              <Field label="Closure date">{b.dealClosedAt ? <StackedWhen value={b.dealClosedAt} /> : null}</Field>
              {b.discount ? (
                <div className="crm-col-12">
                  <dt className="crm-small crm-muted crm-normal">Discount</dt>
                  <dd className="crm-flush">
                    {formatMoney(b.discount.amountMinor, currency)} ({b.discount.percent}%){b.discount.reason ? ` — ${b.discount.reason}` : ''}{' '}
                    {b.discount.requiresApproval ? (
                      <StatusBadge tone={b.discount.approved ? 'success' : 'warning'} size="sm" dot={false}>
                        {b.discount.approved ? 'Approved' : 'Needs approval'}
                      </StatusBadge>
                    ) : null}
                  </dd>
                </div>
              ) : null}
              {b.notes ? (
                <div className="crm-col-12">
                  <dt className="crm-small crm-muted crm-normal">Notes</dt>
                  <dd className="crm-flush">{b.notes}</dd>
                </div>
              ) : null}
            </dl>
          </Card>

          {confirmed || b.dealStage ? (
            <Card body className="crm-stack">
              <h2 className="crm-card-title">Deal stage</h2>
              <ol className="crm-list crm-cluster" aria-label="Deal stages">
                {DEAL_STAGES.map(([key, label]) => {
                  const idx = DEAL_STAGES.findIndex(([k]) => k === b.dealStage);
                  const here = DEAL_STAGES.findIndex(([k]) => k === key);
                  return (
                    <li key={key} aria-current={key === b.dealStage ? 'step' : undefined}>
                      <StatusBadge tone={key === b.dealStage ? 'accent' : here < idx ? 'success' : 'neutral'} size="sm" dot={here <= idx}>
                        {label}
                      </StatusBadge>
                    </li>
                  );
                })}
              </ol>
              {confirmed && canConfirm && next ? (
                <div>
                  <Button variant="primary" size="sm" onClick={() => run(() => dealStage.mutateAsync({ id: b.id, dealStage: next }), `Moved to ${dealStageLabel(next)}.`)}>
                    Move to “{dealStageLabel(next)}”
                  </Button>
                  {next === 'closed' ? <span className="crm-ms-2 crm-small crm-muted">Needs verified documents and every instalment paid or waived.</span> : null}
                </div>
              ) : null}
            </Card>
          ) : null}

          <Card body>
            <h2 className="crm-card-title crm-card-title--spaced">Payment plan</h2>
            <PaymentPlanPanel booking={b} currency={currency} canRecord={can(permissions, 'payment:record')} canApprove={can(permissions, 'payment:approve')} canDownload={can(permissions, 'payment:view')} onMessage={show} />
          </Card>
        </div>

        <div className="crm-col-lg-4 crm-stack crm-stack--lg">
          <Card body className="crm-stack">
            <h2 className="crm-card-title">Documents</h2>
            <ProjectDocuments projectId={b.id} kind="booking_document" owner="bookings" canManage={canEdit} readOnly={!active} />
            {can(permissions, 'file:view_sensitive') ? (
              <>
                <ProjectDocuments projectId={b.id} kind="id_proof" owner="bookings" canManage={canEdit} readOnly={!active} />
                <ProjectDocuments projectId={b.id} kind="agreement" owner="bookings" canManage={canEdit} readOnly={!active} />
              </>
            ) : null}
          </Card>
          {b.customer?.id ? (
            <Card body className="crm-stack">
              <h2 className="crm-card-title">Customer files</h2>
              <ProjectDocuments projectId={b.customer.id} kind="attachment" owner="customers" canManage={canEdit} />
              {can(permissions, 'file:view_sensitive') ? <ProjectDocuments projectId={b.customer.id} kind="id_proof" owner="customers" canManage={canEdit} /> : null}
            </Card>
          ) : null}
          <Card body>
            <h2 className="crm-card-title crm-card-title--spaced">Money</h2>
            <dl className="crm-grid crm-grid--sm crm-flush">
              {[
                ['Planned', b.totals.scheduledMinor],
                ['Received', b.totals.paidMinor],
                ['Refunded', b.totals.refundedMinor],
                ['Outstanding', b.totals.outstandingMinor],
              ].map(([label, value]) => (
                <div key={label} className="crm-col-12 crm-cluster crm-cluster--between crm-cluster--nowrap">
                  <dt className="crm-normal crm-muted">{label}</dt>
                  <dd className={`crm-flush ${label === 'Outstanding' ? 'crm-bold' : ''}`}>{formatMoney(value, currency)}</dd>
                </div>
              ))}
            </dl>
          </Card>
          {active ? <VerificationCard key={`${b.verification.agreementStatus}-${b.verification.documentsStatus}-${b.verification.notes}`} booking={b} canEdit={canApprove} onSave={(body) => run(() => verification.mutateAsync({ id: b.id, body }), 'Verification saved.')} /> : null}
        </div>
      </div>

      <Card body className="crm-stack">
        <h2 className="crm-card-title">Deal history</h2>
        <DealHistory id={b.id} />
      </Card>

      {dialog === 'edit' ? (
        <EditBookingModal
          booking={b}
          owners={canAssign ? (owners.data?.data ?? []) : undefined}
          onClose={() => setDialog(null)}
          onSubmit={async (body) => {
            await update.mutateAsync({ id: b.id, body });
            setDialog(null);
            show('Booking updated.');
          }}
        />
      ) : null}
      {dialog === 'confirm' ? (
        <Modal
          open
          title={`Confirm ${b.bookingCode}?`}
          description="The unit becomes Booked and the lead is marked Won. This is the booking confirmation milestone."
          onClose={() => setDialog(null)}
          onSubmit={() => run(() => confirm.mutateAsync(b.id), 'Booking confirmed. The lead is now Won.')}
          submitText="Confirm booking"
        />
      ) : null}
      {dialog === 'extend' ? (
        <Modal
          open
          title="Extend the hold?"
          description="Adds 24 hours to the reservation."
          onClose={() => setDialog(null)}
          onSubmit={() => run(() => extend.mutateAsync({ id: b.id, hours: 24 }), 'Hold extended by 24 hours.')}
          submitText="Extend by 24 h"
        />
      ) : null}
      {dialog === 'cancel' ? (
        <ReasonModal
          title={`Cancel ${b.bookingCode}?`}
          description="The unit goes back on the market straight away."
          submitText="Cancel booking"
          onClose={() => setDialog(null)}
          onSubmit={async (reason) => {
            await cancel.mutateAsync({ id: b.id, reason });
            setDialog(null);
            show('Booking cancelled. The unit is available again.');
          }}
        />
      ) : null}
      {dialog === 'request' ? (
        <CancellationRequestModal
          booking={b}
          currency={currency}
          onClose={() => setDialog(null)}
          onSubmit={async (body) => {
            await requestCancel.mutateAsync({ id: b.id, body });
            setDialog(null);
            show('Cancellation requested. Someone else must approve it.');
          }}
        />
      ) : null}
      {dialog === 'reject' ? (
        <ReasonModal
          title="Reject the cancellation?"
          description="The booking stays confirmed."
          submitText="Reject request"
          onClose={() => setDialog(null)}
          onSubmit={async (reason) => {
            await rejectCancel.mutateAsync({ id: b.id, reason });
            setDialog(null);
            show('Cancellation rejected.');
          }}
        />
      ) : null}
    </div>
  );
}
