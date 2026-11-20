import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { PageHeader } from '@/components/ui';
import { InstalmentList } from '@/features/payments/components/InstalmentList';
import { useLookups } from '@/features/settings/hooks/useSettings';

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
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const currency = useLookups().data?.data.currency ?? 'INR';
  const invalid = from && to && from > to;

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader title="Instalments" subtitle="Every payment due, across all bookings you can see." />
      <div className="crm-cluster crm-cluster--bottom">
        <Form.Select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)} className="crm-fit">
          {STATUSES.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Form.Select>
        <Form.Group controlId="due-from">
          <Form.Label className="crm-small crm-mb-1">Due from</Form.Label>
          <Form.Control type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
        </Form.Group>
        <Form.Group controlId="due-to">
          <Form.Label className="crm-small crm-mb-1">Due until</Form.Label>
          <Form.Control type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
        </Form.Group>
      </div>
      {invalid ? (
        <div className="crm-small crm-danger" role="alert">
          The start date must be before the end date.
        </div>
      ) : (
        // `key` resets the list's page number whenever a filter changes.
        <InstalmentList key={`${status}|${from}|${to}`} status={status || undefined} from={from || undefined} to={to || undefined} currency={currency} emptyTitle="No instalments match" emptyText="Try another status or date range." />
      )}
    </div>
  );
}
