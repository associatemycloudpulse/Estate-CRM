import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button, ConfirmDialog, DataTable, ErrorState, LoadingSkeleton, PageHeader, Pagination, StatTiles, StatusBadge, Tabs } from '@/components/ui';
import { ROUTES, campaignEditPath, leadDetailPath } from '@/constants/routePaths';
import { CampaignLoadError } from '@/features/campaigns/components/CampaignLoadError';
import { CHANNEL_LABELS, SKIP_LABELS, percent, progressOf } from '@/features/campaigns/campaignFormat';
import { useCampaign, useCampaignOutcomes, useCampaignReport, useChangeCampaign, useDeleteCampaign } from '@/features/campaigns/hooks/useCampaigns';
import { useLookups } from '@/features/settings/hooks/useSettings';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { formatDate } from '@/lib/utils/format';
import { formatMoney } from '@/lib/utils/money';
import { useAuthStore } from '@/store/auth.store';
import './CampaignsPage.css';

/** Delivery figures that mean good or bad news get a colour once they are above zero. */
const TILE_TONES = { Delivered: 'good', Read: 'good', 'Waiting / retrying': 'warn', Failed: 'bad', Bounced: 'bad' };

/** A card with its heading and, optionally, a short fact on the right: every section of this page. */
function Section({ title, aside, children }) {
  return (
    <Card body className="crm-stack crm-cd__section">
      <div className="crm-cd__head">
        <h2 className="crm-card-title crm-flush">{title}</h2>
        {aside ? <span className="crm-cd__aside">{aside}</span> : null}
      </div>
      {children}
    </Card>
  );
}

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
        <Link to={leadDetailPath(r.leadId)} className="crm-link crm-cd__lead">
          <span className="crm-strong">{r.leadName}</span>
          <span className="crm-small crm-muted">{r.leadCode}</span>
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
  if (campaign.isError) return <CampaignLoadError error={campaign.error} onRetry={() => campaign.refetch()} />;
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

      <Section title="Progress" aside={`${CHANNEL_LABELS[c.channel]} campaign`}>
        <StatTiles
          items={[
            { label: 'Will be messaged', value: c.totals.eligible, hint: `of ${c.totals.matched} matching leads` },
            { label: 'Left out', value: c.totals.skipped, hint: 'no address or opted out', tone: c.totals.skipped ? 'warn' : 'accent' },
            { label: 'Handled so far', value: p.handled, hint: `${p.percent}%`, tone: 'good' },
            { label: 'Still to send', value: p.pending },
          ]}
        />
        {c.totals.eligible ? (
          <div className="crm-campaign-progress">
            <div className="crm-campaign-progress__bar" role="progressbar" aria-label="Campaign progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.percent}>
              <span style={{ width: `${p.percent}%` }} />
            </div>
            <span className="crm-small crm-strong">{p.percent}%</span>
          </div>
        ) : null}
        <ul className="crm-cd__facts">
          {c.startedAt ? <li>Started {formatDate(c.startedAt)}</li> : null}
          {c.finishedAt ? <li>Finished {formatDate(c.finishedAt)}</li> : null}
          <li className="crm-by">
            <span className="crm-by__label">Created by</span>
            <span className="crm-by__name">{c.createdByName ?? 'unknown'}</span>
          </li>
        </ul>
      </Section>

      <Section title="Delivery report">
        {report.isLoading ? <LoadingSkeleton count={2} label="Loading report" /> : null}
        {report.isError ? <ErrorState compact onRetry={() => report.refetch()} /> : null}
        {r ? (
          <>
            <StatTiles
              items={[
                { label: 'Messages created', value: messaged },
                ...tiles.map(([label, value, note]) => ({
                  label,
                  value,
                  hint: `${percent(value, messaged)}%${note ? ` · ${note}` : ''}`,
                  tone: TILE_TONES[label] && value ? TILE_TONES[label] : 'accent',
                })),
              ]}
            />
            <p className="crm-cd__note">
              “Delivered” and “Read” appear only when the provider reports them. Email sent through SMTP, and WhatsApp messages the customer has not opened, stay at “Accepted”.
            </p>
            {r.failures.length ? (
              <div>
                <h3 className="crm-cd__subhead">Most common failure reasons</h3>
                <ul className="crm-cd__list">
                  {r.failures.map((f) => (
                    <li key={`${f.code}-${f.message}`} className="crm-cd__row crm-cd__row--bad">
                      <span className="crm-cell-wrap">{f.message ?? f.code}</span>
                      <span className="crm-cd__count">{f.count} message(s)</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        ) : null}
      </Section>

      {c.totals.matched ? (
        <Section title="Failure report">
          <Outcomes id={c.id} />
        </Section>
      ) : null}

      {r && r.outcome.messaged > 0 ? (
        <Section title="What the messaged leads did next" aside={`${r.outcome.messaged} lead(s) messaged`}>
          <p className="crm-cd__note">Counted from the moment the campaign started, for the {r.outcome.messaged} lead(s) it messaged.</p>
          <StatTiles
            items={[
              { label: 'Replied', value: r.outcome.replied, hint: `${percent(r.outcome.replied, r.outcome.messaged)}% of messaged` },
              { label: 'Won', value: r.outcome.won, tone: 'good' },
              ...(r.outcome.siteVisits ? [{ label: 'Site visits', value: r.outcome.siteVisits.leads, hint: `${r.outcome.siteVisits.completed} completed` }] : []),
              ...(r.outcome.bookings ? [{ label: 'Bookings', value: r.outcome.bookings.leads, hint: `worth ${formatMoney(r.outcome.bookings.valueMinor, currency)}`, tone: 'good' }] : []),
              ...(r.outcome.bookings?.revenueMinor != null
                ? [{ label: 'Revenue received', value: formatMoney(r.outcome.bookings.revenueMinor, currency), hint: 'payments minus refunds on those bookings', tone: 'good' }]
                : []),
            ]}
          />
          {r.outcome.stages.length ? (
            <div>
              <h3 className="crm-cd__subhead">Where they are in the pipeline now</h3>
              <ul className="crm-cd__list">
                {r.outcome.stages.map((stage) => (
                  <li key={stage.stageKey} className="crm-cd__row">
                    <span>{stageName(stage.stageKey)}</span>
                    <span className="crm-cd__count">{stage.count} lead(s)</span>
                    <span className="crm-cd__bar" aria-hidden="true">
                      <span style={{ width: `${percent(stage.count, r.outcome.messaged)}%` }} />
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </Section>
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
          description={`"${c.name}" and the message written in it will be removed permanently. This cannot be undone.`}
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
