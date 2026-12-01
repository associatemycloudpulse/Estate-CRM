import { useRef, useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import Table from 'react-bootstrap/Table';
import { Link, useNavigate } from 'react-router-dom';
import { Button, EmptyState, ErrorState, LoadingSkeleton, PageHeader, Pagination, StatCard, StatusBadge } from '@/components/ui';
import { ROUTES, bookingDetailPath } from '@/constants/routePaths';
import { InstalmentList } from '@/features/payments/components/InstalmentList';
import { modeLabel } from '@/features/payments/components/TransactionModal';
import { usePaymentSummary, useTransactions } from '@/features/payments/hooks/usePayments';
import { useLookups } from '@/features/settings/hooks/useSettings';
import { downloadFile } from '@/lib/api/download';
import { scrollToSection } from '@/lib/ui/scrollToSection';
import { formatDate, toIsoDate } from '@/lib/utils/format';
import { formatMoney } from '@/lib/utils/money';

const KINDS = [
  ['', 'All payments'],
  ['refund', 'Refunds'],
  ['payment', 'Payments'],
];

/** Every money movement, newest first, with its receipt. Voided entries stay listed and are marked. */
function PaymentHistory({ currency }) {
  const [kind, setKind] = useState('');
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  const list = useTransactions({ kind: kind || undefined, page, limit: 10 });

  async function receipt(t) {
    setError('');
    try {
      await downloadFile(`/payments/${t.instalmentId}/transactions/${t.id}/receipt`, `${t.receiptNo}.pdf`);
    } catch (e) {
      setError(e.message);
    }
  }

  let body;
  if (list.isLoading) body = <LoadingSkeleton variant="table" count={4} columns={6} label="Loading payment history" />;
  else if (list.isError) body = <ErrorState kind={list.error?.status === 403 ? 'forbidden' : 'error'} onRetry={() => list.refetch()} retrying={list.isFetching} />;
  else if (!list.data.data.length) body = <EmptyState title={kind === 'refund' ? 'No refunds yet' : 'No payments yet'} description="Money recorded against a booking appears here." />;
  else {
    body = (
      <>
        <div className="table-responsive">
          <Table hover className="crm-table crm-table--roomy">
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Booking</th>
                <th scope="col">Customer</th>
                <th scope="col">Method</th>
                <th scope="col" className="crm-end">Amount</th>
                <th scope="col">Receipt</th>
              </tr>
            </thead>
            <tbody>
              {list.data.data.map((t) => (
                <tr key={t.id}>
                  <td>{formatDate(t.paidAt).split(',')[0]}</td>
                  <td>
                    <Link to={bookingDetailPath(t.bookingId)} className="crm-strong crm-link">
                      {t.bookingCode}
                    </Link>
                  </td>
                  <td>{t.customerName ?? '—'}</td>
                  <td>
                    {modeLabel(t.mode)}
                    {t.referenceNo ? <div className="crm-small crm-muted">{t.referenceNo}</div> : null}
                  </td>
                  <td className="crm-end crm-card-stack">
                    {t.kind === 'refund' ? '−' : ''}
                    {formatMoney(t.amountMinor, currency)}
                    {/* An ordinary payment needs no badge in a payment history; only the exceptions are marked. */}
                    {t.voided || t.kind === 'refund' ? (
                      <div>
                        <StatusBadge tone={t.voided ? 'neutral' : 'warning'} size="sm" dot={false}>
                          {t.voided ? 'Voided' : 'Refund'}
                        </StatusBadge>
                      </div>
                    ) : null}
                  </td>
                  <td>
                    {t.receiptNo ? (
                      // Wrapped, so a card keeps the "Receipt" name beside the number (a lone button counts as an action).
                      <span>
                        <Button size="sm" variant="link" className="crm-btn-bare" aria-label={`Download receipt ${t.receiptNo}`} onClick={() => receipt(t)}>
                          {t.receiptNo}
                        </Button>
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
        <Pagination meta={list.data.meta} onPageChange={setPage} className="crm-mt-3" />
      </>
    );
  }

  return (
    <Card body className="crm-stack">
      <div className="crm-cluster crm-cluster--between">
        <h2 className="crm-card-title crm-flush">Payment history</h2>
        <Form.Select
          aria-label="Show payments or refunds"
          value={kind}
          onChange={(e) => {
            setKind(e.target.value);
            setPage(1);
          }}
          className="crm-fit"
        >
          {KINDS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Form.Select>
      </div>
      {error ? (
        <div className="alert alert-danger crm-flush" role="alert">
          {error}
        </div>
      ) : null}
      {body}
    </Card>
  );
}

/** Collections overview: what is late, what is waiting, what came in. Details live on the Instalments page. */
export function PaymentsPage() {
  const summary = usePaymentSummary();
  const lookups = useLookups();
  const currency = lookups.data?.data.currency ?? 'INR';
  const s = summary.data?.data;
  const navigate = useNavigate();
  const historyRef = useRef(null);

  function showDueSoon() {
    const today = new Date();
    const until = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 30);
    navigate(`${ROUTES.installments}?from=${toIsoDate(today)}&to=${toIsoDate(until)}`);
  }

  if (summary.isError) {
    return (
      <div className="crm-stack crm-stack--lg">
        <PageHeader title="Payments" subtitle="Money due and money received." />
        <ErrorState kind={summary.error?.status === 403 ? 'forbidden' : 'error'} onRetry={() => summary.refetch()} retrying={summary.isFetching} />
      </div>
    );
  }

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title="Payments"
        subtitle="Money due and money received."
        actions={
          <Button as={Link} to={ROUTES.installments} variant="primary" size="lg">
            All instalments
          </Button>
        }
      />
      <div className="crm-kpi-grid">
        <StatCard
          label="Overdue"
          value={s ? formatMoney(s.overdue.amountMinor, currency) : '—'}
          tone="danger"
          loading={summary.isLoading}
          onClick={() => navigate(`${ROUTES.installments}?status=overdue`)}
          hint={s ? `${s.overdue.count} instalment(s) past due` : 'Past due instalments'}
        />
        <StatCard
          label="Due in 30 days"
          value={s ? formatMoney(s.dueNext30Days.amountMinor, currency) : '—'}
          tone="warning"
          loading={summary.isLoading}
          onClick={showDueSoon}
          hint={s ? `${s.dueNext30Days.count} instalment(s)` : 'Coming due soon'}
        />
        <StatCard
          label="Collected, last 30 days"
          value={s ? formatMoney(s.collectedLast30DaysMinor, currency) : '—'}
          tone="success"
          loading={summary.isLoading}
          hint="After refunds"
          onClick={() => scrollToSection(historyRef)}
        />
      </div>
      <Card body className="crm-stack">
        <h2 className="crm-card-title">Overdue instalments</h2>
        <InstalmentList status="overdue" limit={8} paginated={false} currency={currency} emptyTitle="Nothing overdue" emptyText="Every instalment is on schedule." />
      </Card>
      <Card body className="crm-stack">
        <h2 className="crm-card-title">Pending instalments</h2>
        <InstalmentList status="pending" limit={8} paginated={false} currency={currency} emptyTitle="Nothing pending" emptyText="No instalment is waiting for its first payment." />
      </Card>
      <div ref={historyRef}>
        <PaymentHistory currency={currency} />
      </div>
    </div>
  );
}
