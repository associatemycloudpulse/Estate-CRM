import { Fragment, useState } from 'react';

/** One random key per payment dialog; the server records a given key at most once. */
const newKey = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(36).slice(2)}`);
import { ProjectDocuments } from '@/features/media/components/ProjectDocuments';
import Table from 'react-bootstrap/Table';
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

/**
 * The instalment plan of one booking: add lines, record payments and refunds, void mistakes, waive balances.
 * `active` is false for cancelled / expired bookings (no new plan lines or payments, refunds still allowed).
 */
export function PaymentPlanPanel({ booking, currency = 'INR', canRecord, canApprove, canDownload = false, onMessage }) {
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
    body = (
      <div className="table-responsive">
        <Table className="crm-table">
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Instalment</th>
              <th scope="col">Due</th>
              <th scope="col" className="crm-end">Amount</th>
              <th scope="col" className="crm-end">Paid</th>
              <th scope="col">Status</th>
              <th scope="col" className="crm-end">Actions</th>
            </tr>
          </thead>
          <tbody>
            {items.map((i) => {
              const live = i.transactions.filter((t) => !t.voided);
              const net = i.paidMinor - i.refundedMinor;
              return (
                <Fragment key={i.id}>
                  <tr>
                    <td>{i.sequence}</td>
                    <td>
                      <div className="crm-strong">{i.title}</div>
                      {i.waived ? <div className="crm-small crm-muted">Waived: {i.waived.reason}</div> : null}
                    </td>
                    <td>{formatDate(i.dueDate).split(',')[0]}</td>
                    <td className="crm-end">{formatMoney(i.amountMinor, currency)}</td>
                    <td className="crm-end">{formatMoney(net, currency)}</td>
                    <td>
                      <StatusBadge domain="payment" value={i.status} size="sm" />
                    </td>
                    <td className="crm-end">
                      <div className="crm-cluster crm-cluster--inline crm-cluster--end crm-cluster--tight">
                        {i.transactions.length ? (
                          <Button size="sm" variant="link" aria-expanded={open.has(i.id)} onClick={() => toggle(i.id)}>
                            {open.has(i.id) ? 'Hide' : `Receipts (${live.length})`}
                          </Button>
                        ) : null}
                        {canRecord && active && !i.waived && i.balanceMinor > 0 ? (
                          <Button size="sm" variant="primary" onClick={() => setDialog({ kind: 'pay', instalment: i, key: newKey() })}>
                            Record payment
                          </Button>
                        ) : null}
                        {canApprove && net > 0 ? (
                          <Button size="sm" onClick={() => setDialog({ kind: 'refund', instalment: i, key: newKey() })}>
                            Refund
                          </Button>
                        ) : null}
                        {canRecord && active && !i.transactions.length ? (
                          <Button size="sm" onClick={() => setDialog({ kind: 'edit', instalment: i })}>
                            Edit
                          </Button>
                        ) : null}
                        {canApprove && active && !i.waived && i.balanceMinor > 0 ? (
                          <Button size="sm" variant="danger-outline" onClick={() => setDialog({ kind: 'waive', instalment: i })}>
                            Waive
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                  {open.has(i.id) ? (
                    <tr>
                      <td colSpan={7} className="crm-surface-muted">
                        <ul className="crm-list crm-stack crm-stack--tight crm-small">
                          {i.transactions.map((t) => (
                            <li key={t.id} className={`crm-cluster crm-cluster--between ${t.voided ? 'crm-strike crm-muted' : ''}`}>
                              <span>
                                <strong>{t.receiptNo}</strong> · {t.kind === 'refund' ? 'Refund' : 'Payment'} {formatMoney(t.amountMinor, currency)} · {modeLabel(t.mode)}
                                {t.referenceNo ? ` (${t.referenceNo})` : ''} · {formatDate(t.paidAt).split(',')[0]}
                                {t.voided ? ` · Voided: ${t.voidReason}` : ''}
                              </span>
                              <span className="crm-cluster crm-cluster--nowrap crm-cluster--wide">
                                {canDownload ? (
                                  <Button size="sm" variant="link" className="crm-btn-bare" onClick={() => downloadReceipt(i, t)} aria-label={`Download receipt ${t.receiptNo}`}>
                                    Receipt
                                  </Button>
                                ) : null}
                                {canApprove && !t.voided ? (
                                  <Button size="sm" variant="link" className="crm-btn-bare" onClick={() => setDialog({ kind: 'void', instalment: i, transaction: t })}>
                                    Void
                                  </Button>
                                ) : null}
                              </span>
                            </li>
                          ))}
                        </ul>
                        <ProjectDocuments projectId={i.id} kind="receipt_proof" owner="payments" canManage={canRecord && active} readOnly={!active} />
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </Table>
      </div>
    );
  }

  return (
    <div className="crm-stack">
      {canRecord && active ? (
        <div>
          <Button size="sm" icon={<PlusLg />} onClick={() => setDialog({ kind: 'add' })} disabled={remaining <= 0}>
            Add instalment
          </Button>
          {remaining <= 0 && items.length ? <span className="crm-ms-2 crm-small crm-muted">The plan already covers the agreed price.</span> : null}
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
