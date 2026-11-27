import { useCallback, useMemo } from 'react';
import Card from 'react-bootstrap/Card';
import { Grid, PlusLg } from 'react-bootstrap-icons';
import { Link, useSearchParams } from 'react-router-dom';
import { Button, EmptyState, ErrorState, PageHeader, StatusBadge } from '@/components/ui';
import { BarList, DonutChart, FunnelChart } from '@/components/charts/Charts';
import { PRIORITY_COLORS, STAGE_COLORS } from '@/components/charts/chartColors';
import { ROUTES } from '@/constants/routePaths';
import { useInbox } from '@/features/communications/hooks/useCommunications';
import { ConversionTrend, CreationTrend } from '@/features/dashboard/components/DashboardCharts';
import { DashboardFilters } from '@/features/dashboard/components/DashboardFilters';
import {
  AgentPerformance,
  FollowUpList,
  InventorySummary,
  RecentActivity,
  RecentBookings,
  RecentLeads,
  UnassignedLeads,
} from '@/features/dashboard/components/DashboardSections';
import { MetricCards } from '@/features/dashboard/components/MetricCards';
import { apiParams, pipelineFunnel, readFilters } from '@/features/dashboard/dashboardFormat';
import { useDashboardOverview, useDashboardSections } from '@/features/dashboard/hooks/useDashboard';
import { useUserOptions } from '@/features/leads/hooks/useLeads';
import { useLookups } from '@/features/settings/hooks/useSettings';
import { can, canAny, leadEntryBlocked } from '@/lib/permissions/can';
import { useAuthStore } from '@/store/auth.store';
import { UserAvatar } from '@/features/auth/components/UserAvatar';
import { shortWhen } from '@/features/communications/shortWhen';
import './OverviewPage.css';

const firstName = (user) =>
  String(user?.name ?? '')
    .trim()
    .split(/\s+/)[0] || 'there';

const cap = (text) => text[0].toUpperCase() + text.slice(1);

/**
 * Executive dashboard. Every number and chart comes from MongoDB aggregations on the server for the chosen period and
 * filters, scoped to what the signed-in role may see. The period and filters live in the URL.
 */
export function OverviewPage() {
  const user = useAuthStore((s) => s.user);
  const permissions = useAuthStore((s) => s.permissions);
  const access = useAuthStore((s) => s.access);
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = useMemo(() => readFilters(searchParams), [searchParams]);
  const params = useMemo(() => apiParams(filters), [filters]);
  const customProblem =
    filters.period === 'custom' && !params
      ? filters.from && filters.to
        ? 'The start date must not be after the end date.'
        : 'Choose a start and an end date.'
      : '';

  const overview = useDashboardOverview(params, { enabled: Boolean(params) });
  const sections = useDashboardSections(params, { enabled: Boolean(params) });
  const lookups = useLookups();
  const agents = useUserOptions(canAny(permissions, ['user:view', 'user:manage', 'lead:assign']));
  const canSeeConversations = can(permissions, 'communication:view');
  // Each part of the dashboard is shown only to roles that may open the pages behind it.
  const canLeads = can(permissions, 'lead:view');
  const canFollowUps = can(permissions, 'followup:view');
  const inbox = useInbox({}, { enabled: canSeeConversations });

  const setFilters = useCallback(
    (change) => {
      const next = { ...filters, ...change };
      if (change.period && change.period !== 'custom') {
        next.from = '';
        next.to = '';
      }
      const query = new URLSearchParams();
      for (const [key, value] of Object.entries(next)) {
        if (value && !(key === 'period' && value === 'month')) query.set(key, value);
      }
      setSearchParams(query, { replace: true });
    },
    [filters, setSearchParams],
  );

  const o = overview.data?.data;
  const s = sections.data?.data;
  const currency = lookups.data?.data.currency ?? 'INR';
  const refreshing = overview.isFetching || sections.isFetching;
  const title = `Welcome back, ${firstName(user)}`;
  const subtitle = 'Live numbers from your CRM, for the period and filters you choose.';
  const conversations = (inbox.data?.data ?? []).slice(0, 4);

  const header = (
    <PageHeader
      icon={<Grid />}
      eyebrow="Overview"
      title={title}
      subtitle={subtitle}
      actions={
        <>
          {can(permissions, 'lead:create') && !leadEntryBlocked(user?.roleKey, access) ? (
            <Button as={Link} to={ROUTES.leadCreate} variant="primary" icon={<PlusLg aria-hidden />}>
              Add lead
            </Button>
          ) : null}
          {can(permissions, 'lead:view') ? (
            <Button as={Link} to={ROUTES.leadPipeline}>
              Pipeline
            </Button>
          ) : null}
          {can(permissions, 'report:view') ? (
            <Button as={Link} to={ROUTES.reports}>
              Insights
            </Button>
          ) : null}
        </>
      }
    />
  );

  if (overview.isError && !o) {
    return (
      <div className="crm-dash">
        {header}
        <ErrorState
          kind={overview.error?.status === 403 ? 'forbidden' : 'error'}
          onRetry={() => overview.refetch()}
          retrying={overview.isFetching}
        />
      </div>
    );
  }

  return (
    <div className={`crm-dash ${overview.isPlaceholderData ? 'is-refreshing' : ''}`} aria-busy={refreshing || undefined}>
      {header}
      <DashboardFilters
        filters={filters}
        agents={agents.data?.data}
        teams={lookups.data?.data.teams ?? []}
        sources={lookups.data?.data.sources ?? []}
        updatedAt={o?.generatedAt}
        customProblem={customProblem}
        refreshing={refreshing && Boolean(o)}
        onChange={setFilters}
        onReset={() => setSearchParams(new URLSearchParams(), { replace: true })}
      />

      <MetricCards metrics={o?.metrics} currency={currency} loading={overview.isLoading && Boolean(params)} permissions={permissions} />

      {o && canLeads ? (
        <>
          <div className="crm-dash__row crm-dash__row--halves">
            <DonutChart title="Leads by stage" items={o.charts.stage.map((x) => ({ key: x.key, name: x.name, count: x.count }))} colors={STAGE_COLORS} totalLabel="Leads" emptyText="No leads in this period." />
            <DonutChart
              title="Leads by priority"
              items={o.charts.priority.map((p) => ({ key: p.key, name: cap(p.key), count: p.count, color: PRIORITY_COLORS[p.key] }))}
              totalLabel="Leads"
              emptyText="No leads in this period."
            />
          </div>
          <div className="crm-dash__row crm-dash__row--halves">
            <CreationTrend title="Lead creation trend" points={o.charts.creationTrend} />
            <ConversionTrend title="Conversion trend" points={o.charts.conversionTrend} />
          </div>
          <div className="crm-dash__row crm-dash__row--halves">
            <FunnelChart
              title="Sales pipeline"
              subtitle="Leads that reached each stage or went further. Lost and cancelled leads are left out."
              items={pipelineFunnel(o.charts.stage)}
              showSteps
              emptyText="No leads in this period."
            />
            <div className="crm-dash__stack">
              <DonutChart title="Leads by source" items={o.charts.source.map((x) => ({ key: x.id ?? 'none', name: x.name, count: x.count }))} totalLabel="Leads" emptyText="No leads in this period." />
              <BarList title="Leads by agent" items={o.charts.agent.map((x) => ({ key: x.id ?? 'unassigned', name: x.name, count: x.count }))} emptyText="No leads in this period." />
              <BarList title="Leads by team" items={o.charts.team.map((x) => ({ key: x.id ?? 'none', name: x.name, count: x.count }))} emptyText="No leads in this period." />
            </div>
          </div>
        </>
      ) : null}

      {s ? (
        <>
          <div className="crm-dash__row crm-dash__row--thirds">
            {canLeads ? <RecentActivity items={s.recentActivity} /> : null}
            {canFollowUps ? <FollowUpList title="Upcoming follow-ups" data={s.upcomingFollowUps} emptyTitle="No pending follow-ups" /> : null}
            {canFollowUps ? <FollowUpList title="Overdue follow-ups" data={s.overdueFollowUps} overdue emptyTitle="Nothing is overdue" /> : null}
          </div>
          <div className="crm-dash__row crm-dash__row--thirds">
            {canLeads ? <RecentLeads items={s.recentLeads} /> : null}
            {s.unassignedLeads ? <UnassignedLeads data={s.unassignedLeads} /> : null}
            {s.recentBookings ? <RecentBookings items={s.recentBookings} currency={currency} /> : null}
            {canSeeConversations ? (
              <Card body className="crm-panel crm-panel--convos">
                <div className="crm-panel__head">
                  <h2 className="crm-panel__title">Recent conversations</h2>
                  <Link to={ROUTES.inbox} className="crm-link crm-panel__link">
                    View all
                  </Link>
                </div>
                {conversations.length === 0 ? (
                  <EmptyState compact title="No conversations yet" />
                ) : (
                  <ul className="crm-feed">
                    {conversations.map((c) => (
                      <li key={c.leadId}>
                        <Link to={`${ROUTES.inbox}?lead=${c.leadId}`} className="crm-feed__row crm-feed__row--link crm-convo" aria-label={`Open conversation with ${c.leadName}`}>
                          <UserAvatar user={{ name: c.leadName }} size="2.25rem" />
                          <div className="crm-feed__main">
                            <div className="crm-convo__line">
                              <span className="crm-feed__title">{c.leadName}</span>
                              <span className="crm-convo__time">{shortWhen(c.last.at ?? c.last.createdAt)}</span>
                            </div>
                            <div className="crm-convo__line">
                              <span className="crm-feed__sub">
                                {c.last.direction === 'out' ? 'You: ' : ''}
                                {c.last.body}
                              </span>
                              {c.unread ? (
                                <StatusBadge tone="accent" size="sm" dot={false}>
                                  {c.unread} new
                                </StatusBadge>
                              ) : c.channels?.length ? (
                                <span className="crm-convo__channel">{c.channels.map((ch) => (ch === 'email' ? 'Email' : 'WhatsApp')).join(' · ')}</span>
                              ) : null}
                            </div>
                          </div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            ) : null}
          </div>
          {s.agentPerformance ? <AgentPerformance rows={s.agentPerformance} /> : null}
          {s.inventory ? <InventorySummary data={s.inventory} currency={currency} /> : null}
        </>
      ) : null}
    </div>
  );
}
