import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { DataTable, Pagination, StatCard, StatusBadge } from '@/components/ui';
import { useDeliveryLogs, useIntegrationUsage, useWebhookEvents } from '@/features/integrations/hooks/useIntegrations';
import { formatDate } from '@/lib/utils/format';

const CHANNEL = { whatsapp: 'WhatsApp', email: 'Email' };
const PROVIDER = { whatsapp: 'WhatsApp', email: 'Email', meta_leads: 'Meta Lead Ads', google_leads: 'Google Ads' };
const SOURCE = { send: 'Send', retry: 'Retry', webhook: 'Provider report', test: 'Test message' };
const PROVIDER_NAME = { whatsapp: 'WhatsApp', resend: 'Resend', smtp: 'SMTP', simulated: 'Simulated' };

/** Tables on these tabs scroll inside this height, with the header row staying in view, however long the log grows. */
const TABLE_HEIGHT = '32rem';

const DELIVERY_COLUMNS = [
  { key: 'at', header: 'When', render: (r) => formatDate(r.at), className: 'crm-nowrap' },
  { key: 'channel', header: 'Channel', render: (r) => `${CHANNEL[r.channel] ?? r.channel} · ${PROVIDER_NAME[r.provider] ?? r.provider}` },
  { key: 'event', header: 'Event', render: (r) => <StatusBadge domain="deliveryEvent" value={r.event} size="sm" /> },
  { key: 'lead', header: 'Lead', render: (r) => (r.lead ? `${r.lead.name} (${r.lead.code})` : '—') },
  { key: 'attempt', header: 'Try', align: 'end', render: (r) => r.attempt ?? '—' },
  {
    key: 'error',
    header: 'Reason',
    className: 'crm-cell-wrap',
    render: (r) => (r.error ? <span className="crm-danger">{r.errorCode ? `${r.error} (${r.errorCode})` : r.error}</span> : '—'),
  },
  { key: 'source', header: 'Source', render: (r) => SOURCE[r.source] ?? r.source },
  { key: 'providerMessageId', header: 'Provider message ID', className: 'crm-cell-id', render: (r) => r.providerMessageId ?? '—' },
];

/** What happened to messages at the provider. Starts on failures, because that is what needs attention. */
export function DeliveryLogsPanel() {
  const [channel, setChannel] = useState('');
  const [failuresOnly, setFailuresOnly] = useState(true);
  const [page, setPage] = useState(1);
  const logs = useDeliveryLogs({ page, limit: 20, channel, failuresOnly: failuresOnly ? 'true' : '' });

  return (
    <Card body className="crm-stack">
      <div className="crm-cluster crm-cluster--bottom">
        <Form.Select aria-label="Filter by channel" value={channel} onChange={(e) => { setChannel(e.target.value); setPage(1); }} className="crm-fit">
          <option value="">All channels</option>
          <option value="whatsapp">WhatsApp</option>
          <option value="email">Email</option>
        </Form.Select>
        <Form.Check type="switch" className="crm-filter-switch" id="log-failures-only" label="Failures and retries only" checked={failuresOnly} onChange={(e) => { setFailuresOnly(e.target.checked); setPage(1); }} />
      </div>
      <DataTable
        caption="Delivery log"
        columns={DELIVERY_COLUMNS}
        rows={logs.data?.data}
        loading={logs.isLoading}
        error={logs.isError ? logs.error : null}
        onRetry={() => logs.refetch()}
        emptyTitle={failuresOnly ? 'No failures' : 'Nothing logged yet'}
        emptyDescription={failuresOnly ? 'Messages that fail or are waiting to be retried appear here, with the reason the provider gave.' : 'Every send attempt and provider report appears here.'}
        maxHeight={TABLE_HEIGHT}
      />
      <Pagination meta={logs.data?.meta} onPageChange={setPage} />
    </Card>
  );
}

const WEBHOOK_COLUMNS = [
  { key: 'at', header: 'Received', render: (r) => formatDate(r.at), className: 'crm-nowrap' },
  { key: 'provider', header: 'Provider', render: (r) => PROVIDER[r.provider] ?? r.provider },
  { key: 'kind', header: 'Kind', render: (r) => ({ request: 'Whole call', message: 'Message', status: 'Delivery report', lead: 'Lead' })[r.kind] ?? r.kind },
  { key: 'result', header: 'Result', render: (r) => <StatusBadge domain="webhookEvent" value={r.result} size="sm" /> },
  { key: 'attempts', header: 'Tries', align: 'end', render: (r) => r.attempts },
  { key: 'duplicates', header: 'Repeats ignored', align: 'end', render: (r) => r.duplicates },
  { key: 'error', header: 'Detail', className: 'crm-cell-wrap', render: (r) => (r.error ? <span className="crm-danger">{r.error}</span> : '—') },
];

/** Calls the providers made to us: what arrived, what was refused (bad signature, too old) and what failed. */
export function WebhookEventsPanel() {
  const [provider, setProvider] = useState('');
  const [result, setResult] = useState('');
  const [page, setPage] = useState(1);
  const events = useWebhookEvents({ page, limit: 20, provider, result });

  return (
    <Card body className="crm-stack">
      <div className="crm-cluster">
        <Form.Select aria-label="Filter by provider" value={provider} onChange={(e) => { setProvider(e.target.value); setPage(1); }} className="crm-fit">
          <option value="">All providers</option>
          {Object.entries(PROVIDER).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Form.Select>
        <Form.Select aria-label="Filter by result" value={result} onChange={(e) => { setResult(e.target.value); setPage(1); }} className="crm-fit">
          <option value="">Any result</option>
          <option value="processed">Processed</option>
          <option value="failed">Failed</option>
          <option value="rejected">Rejected</option>
          <option value="received">Processing</option>
        </Form.Select>
      </div>
      <DataTable
        caption="Webhook events"
        columns={WEBHOOK_COLUMNS}
        rows={events.data?.data}
        loading={events.isLoading}
        error={events.isError ? events.error : null}
        onRetry={() => events.refetch()}
        emptyTitle="No webhook calls yet"
        emptyDescription="When a provider calls the webhook address shown on its card, the call appears here."
        maxHeight={TABLE_HEIGHT}
      />
      <Pagination meta={events.data?.meta} onPageChange={setPage} />
    </Card>
  );
}

const OUTCOMES = ['sent', 'delivered', 'read', 'failed', 'queued', 'simulated'];
const WEEK_COLUMNS = [
  { key: 'channel', header: 'Channel (last 7 days)', render: (r) => CHANNEL[r.channel] ?? r.channel },
  ...OUTCOMES.map((status) => ({ key: status, header: { sent: 'Accepted', delivered: 'Delivered', read: 'Read', failed: 'Failed', queued: 'Waiting', simulated: 'Simulated' }[status], align: 'end', render: (r) => r.last7Days[status] ?? 0 })),
];

/** Today's usage against each channel's daily limit, and the last 7 days by outcome. */
export function UsagePanel() {
  const usage = useIntegrationUsage();
  const rows = usage.data?.data ?? [];

  return (
    <div className="crm-stack crm-stack--lg">
      <div className="crm-kpi-grid">
        {rows.map((u) => (
          <StatCard
            key={u.channel}
            label={`${CHANNEL[u.channel]} today`}
            value={`${u.usedToday} / ${u.limit}`}
            tone={u.remainingToday === 0 ? 'danger' : 'accent'}
            hint={u.mode === 'simulated' ? 'Simulated mode: not counted' : `${u.remainingToday} left today`}
            loading={usage.isLoading}
          />
        ))}
        {rows.map((u) => (
          <StatCard key={`${u.channel}-fail`} label={`${CHANNEL[u.channel]} failed today`} value={u.failedToday} tone={u.failedToday ? 'danger' : 'accent'} hint={u.waitingForRetry ? `${u.waitingForRetry} waiting for a retry` : 'Nothing waiting for a retry'} loading={usage.isLoading} />
        ))}
      </div>
      <Card body className="crm-stack">
        <DataTable
          caption="Messages in the last 7 days"
          columns={WEEK_COLUMNS}
          rows={usage.data ? rows.map((r) => ({ ...r, id: r.channel })) : undefined}
          loading={usage.isLoading}
          error={usage.isError ? usage.error : null}
          onRetry={() => usage.refetch()}
          emptyTitle="No usage yet"
        />
        <p className="crm-small crm-muted crm-flush">“Accepted” means the provider took the message. It counts as delivered only when the provider says so. Failed and simulated messages do not use up the daily limit.</p>
      </Card>
    </div>
  );
}
