import { useState } from 'react';

/** One random key per payment dialog; the server records a given key at most once. */
const newKey = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(36).slice(2)}`);
import { ProjectDocuments } from '@/features/media/components/ProjectDocuments';
import { PlusLg } from 'react-bootstrap-icons';
import { ReasonModal } from '@/components/forms/ReasonModal';
import { Button, EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '@/components/ui';
import { useAddInstalment, useBookingPayments } from '@/features/bookings/hooks/useBookings';
import { InstalmentModal } from '@/features/payments/components/InstalmentModal';
import { TransactionModal, modeLabel } from '@/features/payments/components/TransactionModal';
import { useAddTransaction, useUpdateInstalment, useVoidTransaction, useWaiveInstalment } from '@/features/payments/hooks/usePayments';
import { downloadFile } from '@/lib/api/download';
import { formatDate } from '@/lib/utils/format';
import { formatMoney } from '@/lib/utils/money';
import './PaymentPlanPanel.css';

/**
 * The instalment plan of one booking: add lines, record payments and refunds, void mistakes, waive balances.
 * `active` is false for cancelled / expired bookings (no new plan lines or payments, refunds still allowed).
 */
export function PaymentPlanPanel({ title, booking, currency = 'INR', canRecord, canApprove, canDownload = false, onMessage }) {
  const plan = useBookingPayments(booking.id);
  const addInstalment = useAddInstalment();
  const update = useUpdateInstalment();
  const addTransaction = useAddTransaction();
  const voidTransaction = useVoidTransaction();
  const waive = useWaiveInstalment();
  const [dialog, setDialog] = useState(null); // { kind, instalment, transaction }
  const [open, setOpen] = useState(() => new Set());
  const active = booking.status === 'reserved' || booking.status === 'confirmed';
  const close = () => setDialog(null);

  /** The PDF route needs the access token, so it is fetched with it and saved through a temporary link. */
  async function downloadReceipt(instalment, transaction) {
    try {
      await downloadFile(`/payments/${instalment.id}/transactions/${transaction.id}/receipt`, `${transaction.receiptNo}.pdf`);
    } catch (error) {
      onMessage?.(error.message, 'danger');
    }
  }

  const items = plan.data?.data ?? [];
  const planned = items.reduce((s, i) => s + i.amountMinor, 0);
  const remaining = Math.max(booking.agreedPriceMinor - planned, 0);
  const toggle = (id) => setOpen((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  let body;
  if (plan.isLoading) body = <LoadingSkeleton variant="table" count={2} columns={5} label="Loading payment plan" />;
  else if (plan.isError) body = <ErrorState compact onRetry={() => plan.refetch()} />;
  else if (!items.length) body = <EmptyState compact title="No payment plan yet" description="Add the instalments the buyer will pay." />;
  else {
    const paidTotal = items.reduce((s, i) => s + i.paidMinor - i.refundedMinor, 0);
    const paidPercent = planned > 0 ? Math.min(Math.round((Math.max(paidTotal, 0) / planned) * 100), 100) : 0;
    body = (
      <>
        <div className="crm-plan-summary">
          <span>
            <strong>{formatMoney(paidTotal, currency)}</strong> paid of {formatMoney(planned, currency)} planned
          </span>
          <span>{paidPercent}%</span>
          <div className="crm-plan-summary__bar" aria-hidden="true">
            <span style={{ width: `${paidPercent}%` }} />
          </div>
        </div>
        <ol className="crm-plan-list" aria-label="Instalments">
          {items.map((i) => {
            const live = i.transactions.filter((t) => !t.voided);
            const net = i.paidMinor - i.refundedMinor;
            return (
              <li key={i.id} className="crm-plan-item">
                <div className="crm-plan-item__top">
                  <span className="crm-plan-item__no" aria-hidden="true">{i.sequence}</span>
                  <div className="crm-plan-item__what">
                    <span className="crm-strong">{i.title}</span>
                    <span className="crm-small crm-muted">Due {formatDate(i.dueDate).split(',')[0]}</span>
                    {i.waived ? <span className="crm-small crm-muted">Waived: {i.waived.reason}</span> : null}
                  </div>
                  <StatusBadge domain="payment" value={i.status} size="sm" />
                  <dl className="crm-plan-item__money">
                    <div>
                      <dt>Amount</dt>
                      <dd>{formatMoney(i.amountMinor, currency)}</dd>
                    </div>
                    <div>
                      <dt>Paid</dt>
                      <dd>{formatMoney(net, currency)}</dd>
                    </div>
                  </dl>
                </div>
                <div className="crm-plan-actions">
                  {i.transactions.length ? (
                    <Button size="sm" variant="link" aria-expanded={open.has(i.id)} onClick={() => toggle(i.id)}>
                      {open.has(i.id) ? 'Hide' : `Receipts (${live.length})`}
                    </Button>
                  ) : null}
                  {canRecord && active && !i.waived && i.balanceMinor > 0 ? (
                    <Button variant="primary" onClick={() => setDialog({ kind: 'pay', instalment: i, key: newKey() })}>
                      Record payment
                    </Button>
                  ) : null}
                  {canApprove && net > 0 ? (
                    <Button onClick={() => setDialog({ kind: 'refund', instalment: i, key: newKey() })}>
                      Refund
                    </Button>
                  ) : null}
                  {canRecord && active && !i.transactions.length ? (
                    <Button onClick={() => setDialog({ kind: 'edit', instalment: i })}>
                      Edit
                    </Button>
                  ) : null}
                  {canApprove && active && !i.waived && i.balanceMinor > 0 ? (
                    <Button variant="danger-outline" onClick={() => setDialog({ kind: 'waive', instalment: i })}>
                      Waive
                    </Button>
                  ) : null}
                </div>
                {open.has(i.id) ? (
                  <div className="crm-plan-item__receipts">
                    <ul className="crm-plan-receipts crm-small">
                      {i.transactions.map((t) => (
                        <li key={t.id} className="crm-plan-receipt">
                          <strong>{t.receiptNo}</strong>
                          {/* One fact per line, name on the left and value on the right. */}
                          <dl className={t.voided ? 'crm-strike crm-muted' : undefined}>
                            {[
                              [t.kind === 'refund' ? 'Refund' : 'Payment', formatMoney(t.amountMinor, currency)],
                              ['Method', modeLabel(t.mode)],
                              ['Reference', t.referenceNo],
                              ['Date', formatDate(t.paidAt).split(',')[0]],
                              ['Voided', t.voided ? t.voidReason : null],
                            ]
                              .filter(([, value]) => value)
                              .map(([name, value]) => (
                                <div key={name}>
                                  <dt>{name}</dt>
                                  <dd>{value}</dd>
                                </div>
                              ))}
                          </dl>
                          <div className="crm-plan-receipt__actions">
                            {canDownload ? (
                              <Button size="sm" onClick={() => downloadReceipt(i, t)} aria-label={`Download receipt ${t.receiptNo}`}>
                                Receipt
                              </Button>
                            ) : null}
                            {canApprove && !t.voided ? (
                              <Button size="sm" variant="danger-outline" onClick={() => setDialog({ kind: 'void', instalment: i, transaction: t })}>
                                Void
                              </Button>
                            ) : null}
                          </div>
                        </li>
                      ))}
                    </ul>
                    <ProjectDocuments projectId={i.id} kind="receipt_proof" owner="payments" canManage={canRecord && active} readOnly={!active} />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
      </>
    );
  }

  return (
    <div className="crm-stack">
      {title || (canRecord && active) ? (
        <div className="crm-plan-head">
          {title ? <h2 className="crm-card-title">{title}</h2> : null}
          {canRecord && active ? (
            <div className="crm-plan-head__add">
              {remaining <= 0 && items.length ? <span className="crm-small crm-muted">The plan already covers the agreed price.</span> : null}
              <Button variant="primary" icon={<PlusLg />} onClick={() => setDialog({ kind: 'add' })} disabled={remaining <= 0}>
                Add instalment
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
      {body}

      {dialog?.kind === 'add' ? (
        <InstalmentModal
          remainingMinor={remaining}
          currency={currency}
          onClose={close}
          onSubmit={async (b) => {
            await addInstalment.mutateAsync({ id: booking.id, body: b });
            close();
            onMessage?.('Instalment added.');
          }}
        />
      ) : null}
      {dialog?.kind === 'edit' ? (
        <InstalmentModal
          instalment={dialog.instalment}
          remainingMinor={remaining + dialog.instalment.amountMinor}
          currency={currency}
          onClose={close}
          onSubmit={async (b) => {
            await update.mutateAsync({ id: dialog.instalment.id, body: b });
            close();
            onMessage?.('Instalment updated.');
          }}
        />
      ) : null}
      {dialog?.kind === 'pay' || dialog?.kind === 'refund' ? (
        <TransactionModal
          instalment={dialog.instalment}
          bookingDate={booking.bookingDate}
          kind={dialog.kind === 'refund' ? 'refund' : 'payment'}
          currency={currency}
          onClose={close}
          onSubmit={async (b) => {
            // The same key goes with every attempt from this dialog, so a double-click or a retry after a timeout records once.
            await addTransaction.mutateAsync({ id: dialog.instalment.id, body: { ...b, idempotencyKey: dialog.key } });
            close();
            onMessage?.(dialog.kind === 'refund' ? 'Refund recorded.' : 'Payment recorded.');
          }}
        />
      ) : null}
      {dialog?.kind === 'void' ? (
        <ReasonModal
          title={`Void ${dialog.transaction.receiptNo}?`}
          description="The entry stays in the history, marked as voided, and the totals are recalculated."
          submitText="Void entry"
          onClose={close}
          onSubmit={async (reason) => {
            await voidTransaction.mutateAsync({ id: dialog.instalment.id, transactionId: dialog.transaction.id, reason });
            close();
            onMessage?.('Entry voided.');
          }}
        />
      ) : null}
      {dialog?.kind === 'waive' ? (
        <ReasonModal
          title={`Waive “${dialog.instalment.title}”?`}
          description="The unpaid balance is written off and the instalment counts as settled."
          submitText="Waive balance"
          onClose={close}
          onSubmit={async (reason) => {
            await waive.mutateAsync({ id: dialog.instalment.id, reason });
            close();
            onMessage?.('Balance waived.');
          }}
        />
      ) : null}
    </div>
  );
}
