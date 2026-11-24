import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { PlusLg } from 'react-bootstrap-icons';
import { Link } from 'react-router-dom';
import { Button, DataTable, PageHeader, Pagination, StackedWhen, StatusBadge } from '@/components/ui';
import { CHANNEL_LABELS, progressOf } from '@/features/campaigns/campaignFormat';
import { useCampaigns } from '@/features/campaigns/hooks/useCampaigns';
import { ROUTES, campaignDetailPath } from '@/constants/routePaths';
import { can } from '@/lib/permissions/can';
import { useAuthStore } from '@/store/auth.store';
import './CampaignsPage.css';

const STATUSES = ['draft', 'scheduled', 'running', 'paused', 'completed', 'cancelled'];

/** Every bulk campaign with where it stands. The table scrolls inside its box when it grows. */
export function CampaignsPage() {
  const permissions = useAuthStore((s) => s.permissions);
  const [filters, setFilters] = useState({ status: '', channel: '', page: 1 });
  const campaigns = useCampaigns({ ...filters, limit: 20 });
  const set = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value, page: 1 }));

  const columns = [
    {
      key: 'name',
      header: 'Campaign',
      render: (c) => (
        <Link to={campaignDetailPath(c.id)} className="crm-link crm-strong">
          {c.name}
        </Link>
      ),
    },
    { key: 'channel', header: 'Channel', render: (c) => CHANNEL_LABELS[c.channel] },
    {
      key: 'status',
      header: 'Status',
      render: (c) => (
        <div className="crm-stack crm-stack--xs">
          <StatusBadge domain="campaign" value={c.status} />
          {c.status === 'paused' && c.pausedReason ? <span className="crm-small crm-muted crm-cell-wrap">{c.pausedReason}</span> : null}
          {c.status === 'running' && c.waitingReason ? <span className="crm-small crm-muted crm-cell-wrap">{c.waitingReason}</span> : null}
        </div>
      ),
    },
    {
      key: 'audience',
      header: 'Audience',
      render: (c) => (c.totals.matched ? `${c.totals.eligible} of ${c.totals.matched} will be messaged` : '—'),
    },
    {
      key: 'progress',
      header: 'Progress',
      render: (c) => {
        if (!c.totals.eligible) return '—';
        const p = progressOf(c);
        return (
          <div className="crm-campaign-progress" title={`${p.handled} of ${p.eligible} handled`}>
            <div className="crm-campaign-progress__bar" role="progressbar" aria-label={`${c.name} progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.percent}>
              <span style={{ width: `${p.percent}%` }} />
            </div>
            <span className="crm-small">{p.percent}%</span>
          </div>
        );
      },
    },
    {
      key: 'when',
      header: 'Schedule',
      render: (c) => {
        const label = c.status === 'scheduled' ? 'Starts' : c.finishedAt ? 'Finished' : c.startedAt ? 'Started' : 'Created';
        const at = c.status === 'scheduled' ? c.scheduledAt : c.finishedAt || c.startedAt || c.createdAt;
        return (
          <div className="crm-campaign-when">
            <span className="crm-small crm-muted">{label}</span>
            <StackedWhen value={at} />
          </div>
        );
      },
    },
    { key: 'by', header: 'Created by', render: (c) => c.createdByName ?? '—' },
  ];

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title="Campaigns"
        subtitle="Send a WhatsApp template or an email to a group of leads."
        actions={
          can(permissions, 'campaign:manage') ? (
            <Button as={Link} to={ROUTES.campaignNew} variant="primary" icon={<PlusLg aria-hidden />}>
              New campaign
            </Button>
          ) : null
        }
      />
      <Card body className="crm-stack">
        <div className="crm-cluster">
          <Form.Select aria-label="Filter by status" value={filters.status} onChange={set('status')} className="crm-fit">
            <option value="">All statuses</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s[0].toUpperCase() + s.slice(1)}
              </option>
            ))}
          </Form.Select>
          <Form.Select aria-label="Filter by channel" value={filters.channel} onChange={set('channel')} className="crm-fit">
            <option value="">All channels</option>
            <option value="whatsapp">WhatsApp</option>
            <option value="email">Email</option>
          </Form.Select>
        </div>
        <DataTable
          caption="Campaigns"
          columns={columns}
          rows={campaigns.data?.data}
          loading={campaigns.isLoading}
          error={campaigns.isError ? campaigns.error : null}
          onRetry={() => campaigns.refetch()}
          loadingLabel="Loading campaigns"
          emptyTitle="No campaigns yet"
          emptyDescription="Create a campaign to message a group of leads at once. Each one is sent in small batches and every result is reported."
          maxHeight="32rem"
        />
        {campaigns.data ? <Pagination meta={campaigns.data.meta} onPageChange={(page) => setFilters((f) => ({ ...f, page }))} /> : null}
      </Card>
    </div>
  );
}
