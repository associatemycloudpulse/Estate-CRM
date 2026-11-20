import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button, ConfirmDialog, DataTable, ErrorState, LoadingSkeleton, PageHeader, Pagination, StatusBadge, Tabs } from '@/components/ui';
import { ROUTES, campaignEditPath, leadDetailPath } from '@/constants/routePaths';
import { CHANNEL_LABELS, SKIP_LABELS, percent, progressOf } from '@/features/campaigns/campaignFormat';
import { useCampaign, useCampaignOutcomes, useCampaignReport, useChangeCampaign, useDeleteCampaign } from '@/features/campaigns/hooks/useCampaigns';
import { useLookups } from '@/features/settings/hooks/useSettings';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { formatDate } from '@/lib/utils/format';
import { formatMoney } from '@/lib/utils/money';
import { useAuthStore } from '@/store/auth.store';
import './CampaignsPage.css';

const Stat = ({ label, value, note }) => (
  <div className="crm-campaign-stat">
    <span className="crm-small crm-muted">{label}</span>
    <strong>{value}</strong>
    {note ? <span className="crm-small crm-muted">{note}</span> : null}
  </div>
);

/** Failed, bounced and skipped leads, with the reason for each. */
function Outcomes({ id }) {
  const [kind, setKind] = useState('failed');
  const [page, setPage] = useState(1);
  const outcomes = useCampaignOutcomes(id, { kind, page, limit: 10 });
  const columns = [
    {
      key: 'lead',
      header: 'Lead',
      render: (r) => (
        <Link to={leadDetailPath(r.leadId)} className="crm-link">
          {r.leadName} <span className="crm-muted">{r.leadCode}</span>
        </Link>
      ),
    },
    { key: 'reason', header: kind === 'skipped' ? 'Why it was skipped' : 'Result', render: (r) => (kind === 'skipped' ? (SKIP_LABELS[r.reason] ?? r.reason) : r.reason === 'bounced' ? 'Bounced' : 'Failed') },
    { key: 'detail', header: 'Details', className: 'crm-cell-wrap', render: (r) => r.detail ?? '—' },
  ];
  return (
    <div className="crm-stack">
      <Tabs
        ariaLabel="Failures and skipped leads"
        activeKey={kind}
        onChange={(k) => {
          setKind(k);
          setPage(1);
        }}
        items={[
          { key: 'failed', label: 'Failed and bounced' },
          { key: 'skipped', label: 'Skipped' },
        ]}
      />
      <DataTable
        caption="Leads that were not delivered to"
        columns={columns}
        rows={outcomes.data?.data}
        rowKey={(r) => `${r.leadId}-${r.communicationId ?? 'x'}`}
        loading={outcomes.isLoading}
        error={outcomes.isError ? outcomes.error : null}
        onRetry={() => outcomes.refetch()}
        emptyTitle={kind === 'skipped' ? 'No lead was skipped' : 'Nothing failed'}
        emptyDescription={kind === 'skipped' ? 'Everyone in the audience was messaged.' : 'No message has failed or bounced so far.'}
        maxHeight="22rem"
      />
      {outcomes.data ? <Pagination meta={outcomes.data.meta} onPageChange={setPage} /> : null}
    </div>
  );
}

/** One campaign: where it stands, what the provider reported, what went wrong, and what the messaged leads did next. */
export function CampaignDetailPage() {
  const { campaignId } = useParams();
  const navigate = useNavigate();
  const permissions = useAuthStore((s) => s.permissions);
  const { show } = useNotice();
  const campaign = useCampaign(campaignId);
  const status = campaign.data?.data.status;
  const report = useCampaignReport(campaignId, status);
  const lookups = useLookups();
  const change = useChangeCampaign();
  const remove = useDeleteCampaign();
  const [dialog, setDialog] = useState(null); // 'cancel' | 'delete'
  const canManage = can(permissions, 'campaign:manage');

  if (campaign.isLoading) return <LoadingSkeleton count={4} label="Loading campaign" />;
  if (campaign.isError) return <ErrorState title={campaign.error?.status === 404 ? 'Campaign not found' : undefined} onRetry={() => campaign.refetch()} />;
  const c = campaign.data.data;
  const r = report.data?.data;
  const p = progressOf(c);
  const currency = lookups.data?.data?.currency ?? 'INR';
  const stageName = (key) => lookups.data?.data?.stages?.find((s) => s.key === key)?.name ?? key;

  async function run(action, message) {
    try {
      await change.mutateAsync({ id: c.id, action });
      show(message);
    } catch (error) {
      show(error.message, 'danger');
    }
  }

  const delivery = r?.delivery;
  const messaged = r?.execution.messages ?? 0;
  const tiles = delivery
    ? [
        ['Accepted by provider', delivery.sent, 'Handed over; not yet confirmed delivered'],
        ['Delivered', delivery.delivered, 'Confirmed by the provider'],
        ['Read', delivery.read, 'Confirmed by the provider'],
        ['Waiting / retrying', delivery.queued, 'Will be retried automatically'],
        ['Failed', delivery.failed, null],
        ['Bounced', delivery.bounced, null],
        ...(delivery.simulated ? [['Simulated', delivery.simulated, 'Nothing was sent']] : []),
      ]
    : [];

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title={c.name}
        titleExtra={<StatusBadge domain="campaign" value={c.status} />}
        subtitle={`${CHANNEL_LABELS[c.channel]} campaign`}
        actions={
          canManage ? (
            <div className="crm-cluster">
              {c.status === 'draft' ? (
                <>
                  <Button as={Link} to={campaignEditPath(c.id)} variant="primary">
                    Edit and send
                  </Button>
                  <Button variant="danger-outline" onClick={() => setDialog('delete')}>
                    Delete
                  </Button>
                </>
              ) : null}
              {c.status === 'running' ? <Button onClick={() => run('pause', 'Campaign paused.')}>Pause</Button> : null}
              {c.status === 'paused' ? (
                <Button variant="primary" onClick={() => run('resume', 'Campaign resumed.')}>
                  Resume
                </Button>
              ) : null}
              {c.status === 'scheduled' ? <Button onClick={() => run('unschedule', 'Moved back to a draft.')}>Unschedule</Button> : null}
              {['scheduled', 'running', 'paused'].includes(c.status) ? (
                <Button variant="danger-outline" onClick={() => setDialog('cancel')}>
                  Cancel campaign
                </Button>
              ) : null}
            </div>
          ) : null
        }
      />

      {c.status === 'paused' && c.pausedReason ? (
        <div className="alert alert-warning crm-flush" role="alert">
          <strong>Paused.</strong> {c.pausedReason}
        </div>
      ) : null}
      {c.status === 'running' && c.waitingReason ? (
        <div className="alert alert-info crm-flush" role="status">
          {c.waitingReason}
        </div>
      ) : null}
      {c.status === 'scheduled' ? (
        <div className="alert alert-info crm-flush" role="status">
          Scheduled to start {formatDate(c.scheduledAt)}.
        </div>
      ) : null}

      <Card body className="crm-stack">
        <h2 className="crm-card-title crm-flush">Progress</h2>
        <div className="crm-campaign-stats">
          <Stat label="Will be messaged" value={c.totals.eligible} note={`of ${c.totals.matched} matching leads`} />
          <Stat label="Left out" value={c.totals.skipped} note="no address or opted out" />
          <Stat label="Handled so far" value={p.handled} note={`${p.percent}%`} />
          <Stat label="Still to send" value={p.pending} />
        </div>
        {c.totals.eligible ? (
          <div className="crm-campaign-progress">
            <div className="crm-campaign-progress__bar" role="progressbar" aria-label="Campaign progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.percent}>
              <span style={{ width: `${p.percent}%` }} />
            </div>
            <span className="crm-small">{p.percent}%</span>
          </div>
        ) : null}
        <p className="crm-small crm-muted crm-flush">
          {c.startedAt ? `Started ${formatDate(c.startedAt)}. ` : ''}
          {c.finishedAt ? `Finished ${formatDate(c.finishedAt)}. ` : ''}
          Created by {c.createdByName ?? 'unknown'}.
        </p>
      </Card>

      <Card body className="crm-stack">
        <h2 className="crm-card-title crm-flush">Delivery report</h2>
        {report.isLoading ? <LoadingSkeleton count={2} label="Loading report" /> : null}
        {report.isError ? <ErrorState compact onRetry={() => report.refetch()} /> : null}
        {r ? (
          <>
            <div className="crm-campaign-stats">
              <Stat label="Messages created" value={messaged} />
              {tiles.map(([label, value, note]) => (
                <Stat key={label} label={label} value={value} note={`${percent(value, messaged)}%${note ? ` · ${note}` : ''}`} />
              ))}
            </div>
            <p className="crm-small crm-muted crm-flush">
              “Delivered” and “Read” appear only when the provider reports them. Email sent through SMTP, and WhatsApp messages the customer has not opened, stay at “Accepted”.
            </p>
            {r.failures.length ? (
              <div>
                <h3 className="crm-inbox__subhead">Most common failure reasons</h3>
                <ul className="crm-inbox__activity">
                  {r.failures.map((f) => (
                    <li key={`${f.code}-${f.message}`}>
                      <span className="crm-cell-wrap">{f.message ?? f.code}</span>
                      <span className="crm-small crm-muted">{f.count} message(s)</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        ) : null}
      </Card>

      {c.totals.matched ? (
        <Card body className="crm-stack">
          <h2 className="crm-card-title crm-flush">Failure report</h2>
          <Outcomes id={c.id} />
        </Card>
      ) : null}

      {r && r.outcome.messaged > 0 ? (
        <Card body className="crm-stack">
          <h2 className="crm-card-title crm-flush">What the messaged leads did next</h2>
          <p className="crm-small crm-muted crm-flush">Counted from the moment the campaign started, for the {r.outcome.messaged} lead(s) it messaged.</p>
          <div className="crm-campaign-stats">
            <Stat label="Replied" value={r.outcome.replied} note={`${percent(r.outcome.replied, r.outcome.messaged)}% of messaged`} />
            <Stat label="Won" value={r.outcome.won} />
            {r.outcome.siteVisits ? <Stat label="Site visits" value={r.outcome.siteVisits.leads} note={`${r.outcome.siteVisits.completed} completed`} /> : null}
            {r.outcome.bookings ? <Stat label="Bookings" value={r.outcome.bookings.leads} note={`worth ${formatMoney(r.outcome.bookings.valueMinor, currency)}`} /> : null}
            {r.outcome.bookings?.revenueMinor != null ? <Stat label="Revenue received" value={formatMoney(r.outcome.bookings.revenueMinor, currency)} note="payments minus refunds on those bookings" /> : null}
          </div>
          {r.outcome.stages.length ? (
            <div>
              <h3 className="crm-inbox__subhead">Where they are in the pipeline now</h3>
              <ul className="crm-inbox__activity">
                {r.outcome.stages.map((s) => (
                  <li key={s.stageKey}>
                    <span>{stageName(s.stageKey)}</span>
                    <span className="crm-small crm-muted">{s.count} lead(s)</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </Card>
      ) : null}

      {dialog === 'cancel' ? (
        <ConfirmDialog
          title="Cancel this campaign?"
          description="Messages that have not been sent yet will not be sent. Messages already handed to the provider cannot be recalled. This cannot be undone."
          confirmText="Cancel campaign"
          cancelText="Keep it"
          danger
          onConfirm={() => run('cancel', 'Campaign cancelled.')}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog === 'delete' ? (
        <ConfirmDialog
          title="Delete this draft?"
          confirmText="Delete"
          danger
          onConfirm={async () => {
            await remove.mutateAsync(c.id);
            show('Draft deleted.');
            navigate(ROUTES.campaigns);
          }}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </div>
  );
}
