import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { useSearchParams } from 'react-router-dom';
import { DatePicker } from '@/components/forms/DatePicker';
import { Button, PageHeader } from '@/components/ui';
import { InstalmentList } from '@/features/payments/components/InstalmentList';
import { usePaymentSummary } from '@/features/payments/hooks/usePayments';
import { useLookups } from '@/features/settings/hooks/useSettings';
import { compactMoney } from '@/lib/utils/money';
import './InstallmentsPage.css';

const STATUSES = [
  ['', 'All instalments'],
  ['overdue', 'Overdue'],
  ['pending', 'Pending'],
  ['partial', 'Partially paid'],
  ['paid', 'Paid'],
  ['refunded', 'Refunded'],
];

/** The full instalment schedule across bookings. Recording payments happens on each booking. */
export function InstallmentsPage() {
  const [search] = useSearchParams(); // the Payments cards link here already filtered
  const asDate = (key) => (/^\d{4}-\d{2}-\d{2}$/.test(search.get(key) ?? '') ? search.get(key) : '');
  const [status, setStatus] = useState(() => (STATUSES.some(([v]) => v === search.get('status')) ? search.get('status') : ''));
  const [from, setFrom] = useState(() => asDate('from'));
  const [to, setTo] = useState(() => asDate('to'));
  const currency = useLookups().data?.data.currency ?? 'INR';
  const invalid = from && to && from > to;
  const totals = usePaymentSummary({ retry: false }).data?.data;

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader title="Instalments" subtitle="Every payment due, across all bookings you can see." />
      {totals ? (
        <dl className="crm-due-totals">
          <div data-tone="danger">
            <dt>Overdue</dt>
            <dd>{compactMoney(totals.overdue.amountMinor, currency)}</dd>
            <span>
              {totals.overdue.count} past due
            </span>
          </div>
          <div data-tone="warning">
            <dt>Due in the next 30 days</dt>
            <dd>{compactMoney(totals.dueNext30Days.amountMinor, currency)}</dd>
            <span>
              {totals.dueNext30Days.count} coming up
            </span>
          </div>
          <div data-tone="success">
            <dt>Collected in the last 30 days</dt>
            <dd>{compactMoney(totals.collectedLast30DaysMinor, currency)}</dd>
            <span>After refunds</span>
          </div>
        </dl>
      ) : null}
      <Card body>
        <div className="crm-due-filters">
          <Form.Group controlId="due-status">
            <Form.Label className="crm-small crm-mb-1">Status</Form.Label>
            <Form.Select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)}>
              {STATUSES.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Form.Select>
          </Form.Group>
        <Form.Group controlId="due-from">
          <Form.Label className="crm-small crm-mb-1">Due from</Form.Label>
          <DatePicker id="due-from" wrapperClassName="crm-datepicker--fixed" value={from} max={to || undefined} onChange={setFrom} />
        </Form.Group>
        <Form.Group controlId="due-to">
          <Form.Label className="crm-small crm-mb-1">Due until</Form.Label>
          <DatePicker id="due-to" wrapperClassName="crm-datepicker--fixed" value={to} min={from || undefined} onChange={setTo} />
        </Form.Group>
          {status || from || to ? (
            <Button
              variant="link"
              onClick={() => {
                setStatus('');
                setFrom('');
                setTo('');
              }}
            >
              Clear filters
            </Button>
          ) : null}
        </div>
      </Card>
      {invalid ? (
        <div className="crm-small crm-danger" role="alert">
          The start date must be before the end date.
        </div>
      ) : (
        // `key` resets the list's page number whenever a filter changes.
        <Card body>
          <InstalmentList key={`${status}|${from}|${to}`} status={status || undefined} from={from || undefined} to={to || undefined} currency={currency} emptyTitle="No instalments match" emptyText="Try another status or date range." />
        </Card>
      )}
    </div>
  );
}
