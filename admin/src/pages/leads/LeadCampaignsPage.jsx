import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { PlusLg } from 'react-bootstrap-icons';
import { Button, DataTable, NoticeBanner, PageHeader, StatusBadge } from '@/components/ui';
import { LeadCampaignModal } from '@/features/leads/components/LeadCampaignModal';
import { CAMPAIGN_STATUS } from '@/features/leads/leadCampaignStatus';
import { useLeadCampaignList } from '@/features/leads/hooks/useLeads';
import { useLookups } from '@/features/settings/hooks/useSettings';
import { useNotice } from '@/hooks/useNotice';
import { formatDisplayDate } from '@/lib/utils/format';

const period = (c) => {
  const start = formatDisplayDate(c.startDate?.slice(0, 10));
  const end = formatDisplayDate(c.endDate?.slice(0, 10));
  if (start && end) return `${start} – ${end}`;
  if (start) return `From ${start}`;
  return end ? `Until ${end}` : '—';
};

/**
 * Acquisition campaigns that leads are attributed to (the "Campaign" choice on a new lead). These are not the WhatsApp
 * and email broadcasts under Campaigns. A campaign is never deleted; set it to Ended to stop offering it.
 */
export function LeadCampaignsPage() {
  const [status, setStatus] = useState('');
  const [editing, setEditing] = useState(null); // null | 'new' | campaign
  const campaigns = useLeadCampaignList(status ? { status } : {});
  const lookups = useLookups();
  const { notice, show, clear } = useNotice();
  const sources = (lookups.data?.data?.sources ?? []).filter((s) => s.standard !== false);

  const columns = [
    { key: 'name', header: 'Campaign', render: (c) => <span className="crm-strong crm-cell-wrap">{c.name}</span> },
    { key: 'source', header: 'Lead source', render: (c) => c.sourceName ?? '—' },
    { key: 'period', header: 'Period', render: period },
    {
      key: 'status',
      header: 'Status',
      render: (c) => <StatusBadge tone={CAMPAIGN_STATUS[c.status]?.tone ?? 'neutral'}>{CAMPAIGN_STATUS[c.status]?.label ?? c.status}</StatusBadge>,
    },
    {
      key: 'ops',
      header: '',
      align: 'end',
      render: (c) => (
        <Button size="sm" onClick={() => setEditing(c)} aria-label={`Edit ${c.name}`}>
          Edit
        </Button>
      ),
    },
  ];

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title="Lead campaigns"
        actions={
          <Button variant="primary" icon={<PlusLg aria-hidden />} onClick={() => setEditing('new')} disabled={!sources.length}>
            Add campaign
          </Button>
        }
      />
      <NoticeBanner notice={notice} onClose={clear} />
      <Card body className="crm-stack">
        <div className="crm-cluster crm-cluster--between">
          <p className="crm-muted crm-flush">Marketing campaigns a new lead can be linked to. Set a campaign to Ended to stop offering it.</p>
          <Form.Select className="crm-fit" aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            {Object.entries(CAMPAIGN_STATUS).map(([value, s]) => (
              <option key={value} value={value}>
                {s.label}
              </option>
            ))}
          </Form.Select>
        </div>
        <DataTable
          caption="Lead campaigns"
          columns={columns}
          rows={campaigns.data?.data ?? []}
          loading={campaigns.isLoading}
          error={campaigns.isError ? campaigns.error : null}
          onRetry={() => campaigns.refetch()}
          emptyTitle={status ? 'No campaigns with this status' : 'No lead campaigns yet'}
          emptyDescription={status ? 'Choose another status to see more.' : 'Add a campaign to link new leads to it.'}
        />
      </Card>
      {editing ? (
        <LeadCampaignModal
          campaign={editing === 'new' ? null : editing}
          sources={sources}
          onClose={() => setEditing(null)}
          onSaved={(message) => {
            setEditing(null);
            show(message);
          }}
        />
      ) : null}
    </div>
  );
}
