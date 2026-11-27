import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bullseye, GraphDownArrow, Lightning, PersonPlus, TelephoneOutbound, Trophy } from 'react-bootstrap-icons';
import { ErrorState, LoadingSkeleton } from '@/components/ui';
import { ROUTES } from '@/constants/routePaths';
import { lastDays, rangeIsValid } from '@/features/reports/components/RangeFilter';
import { useAgentPerformance, useReportCampaigns, useReportInsights, useReportSummary } from '@/features/reports/hooks/useReports';
import { CampaignResults } from '@/features/reports/insights/CampaignResults';
import { KpiCard } from '@/features/reports/insights/KpiCard';
import { kpiDelta, previousRange } from '@/features/reports/insights/kpiDelta';
import { can } from '@/lib/permissions/can';
import { useAuthStore } from '@/store/auth.store';
import { useLookups } from '@/features/settings/hooks/useSettings';
import { ActivityHeatmap, LocationTiles, RevenueArea, TargetGauges } from '@/features/reports/insights/InsightsCharts';
import { AgentTable, DailyBars, InsightsShell, InsightsToolbar, LossReasons, PipelineCard, SourceDonut } from '@/features/reports/insights/InsightsKit';

const minutes = (m) => {
  if (m == null) return '—';
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h} h ${m % 60} min` : `${Math.round(h / 24)} days`;
};

const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : null);

/** The figures refresh by themselves this often while the page is open. */
const REFRESH_MS = 60_000;

/** Assigned leads and how many of them were reached, over all agents. */
const contactTotals = (list) => list.reduce((sum, a) => ({ leads: sum.leads + a.leads, contacted: sum.contacted + a.contacted }), { leads: 0, contacted: 0 });

/** A plain-language line built only from the numbers on this page. */
function insightNote(r) {
  const top = r.bySource[0];
  const sourceTotal = r.bySource.reduce((s, i) => s + i.count, 0);
  if (!top || !sourceTotal) return null;
  const share = pct(top.count, sourceTotal);
  const reason = r.lostReasons[0];
  return `${top.name} brought ${share}% of the leads in this period.${reason && r.totals.lost ? ` The most common reason for losing a lead was "${reason.name}".` : ''}`;
}

/**
 * Revenue, follow-up activity, target achievement and leads by location. Revenue (and its gauge) appear only for people who
 * may view payments, and the site-visit gauge only for people who may view visits: the server sends null for the rest.
 */
function InsightsExtras({ data, currency }) {
  return (
    <>
      {data.revenue ? <RevenueArea title="Revenue trend" revenue={data.revenue} currency={currency} /> : null}
      <div className="ins-grid ins-grid--split">
        <TargetGauges title="Target achievement" targets={data.targets} currency={currency} />
        <ActivityHeatmap title="Follow-up activity" activity={data.followUpActivity} />
      </div>
      <LocationTiles title="Leads by location" locations={data.locations} />
    </>
  );
}

export function ReportsPage() {
  const [range, setRange] = useState(() => lastDays(30));
  const valid = rangeIsValid(range);
  const params = { from: range.from, to: range.to };
  const report = useReportSummary(params, { enabled: valid, refetchInterval: REFRESH_MS });
  const agents = useAgentPerformance(params, { enabled: valid, refetchInterval: REFRESH_MS });
  // The same figures for the period just before, so each card can say whether things got better.
  const earlier = previousRange(range);
  const previous = useReportSummary(earlier ?? params, { enabled: Boolean(earlier) && report.isSuccess });
  const previousAgents = useAgentPerformance(earlier ?? params, { enabled: Boolean(earlier) && agents.isSuccess });
  const insights = useReportInsights(params, { enabled: valid });
  const permissions = useAuthStore((s) => s.permissions);
  const campaigns = useReportCampaigns(params, { enabled: valid && can(permissions, 'campaign:view') });
  const currency = useLookups().data?.data.currency ?? 'INR';

  let body;
  if (!valid) {
    body = null;
  } else if (report.isLoading) {
    body = <LoadingSkeleton count={6} label="Loading report" />;
  } else if (report.isError) {
    body = (
      <ErrorState
        kind={report.error?.status === 403 ? 'forbidden' : 'error'}
        description={report.error?.status === 422 ? report.error.message : undefined}
        onRetry={() => report.refetch()}
        retrying={report.isFetching}
      />
    );
  } else {
    const r = report.data.data;
    const t = r.totals;
    const agentList = agents.data?.data.agents ?? [];
    const { leads: agentLeads, contacted: agentContacted } = contactTotals(agentList);
    const contactRate = pct(agentContacted, agentLeads);
    // Only figures that really belong to the earlier period are compared (not ones left over from the last range).
    const before = earlier && previous.data && !previous.isPlaceholderData && !report.isPlaceholderData ? previous.data.data.totals : null;
    const agentsBefore = earlier && previousAgents.data && !previousAgents.isPlaceholderData && !agents.isPlaceholderData ? contactTotals(previousAgents.data.data.agents) : null;
    const contactBefore = agentsBefore ? pct(agentsBefore.contacted, agentsBefore.leads) : null;
    const stageTotal = r.byStage.reduce((s, i) => s + i.count, 0);
    const dropOff = pct(t.lost, t.created);

    body = (
      <>
        <div className={`kpi-grid${report.isPlaceholderData ? ' is-refreshing' : ''}`}>
          <KpiCard label="Leads created" value={t.created} hint="In the selected period" icon={<PersonPlus />} spark={r.daily.map((d) => d.count)} delta={before ? kpiDelta(t.created, before.created) : null} delay={0.04} />
          <KpiCard label="Won" value={t.won} hint={`${t.conversionRate}% of leads created`} icon={<Trophy />} tone="won" meter={pct(t.won, t.created) ?? 0} delta={before ? kpiDelta(t.won, before.won) : null} delay={0.08} />
          <KpiCard label="Lost" value={t.lost} hint="Marked lost in the period" icon={<GraphDownArrow />} tone="lost" meter={dropOff ?? 0} delta={before ? kpiDelta(t.lost, before.lost, { goodWhen: 'down' }) : null} delay={0.12} />
          <KpiCard label="Conversion rate" value={t.conversionRate} suffix="%" hint={`${t.won} of ${t.created} leads won`} icon={<Bullseye />} tone="won" meter={t.conversionRate} delta={before ? kpiDelta(t.conversionRate, before.conversionRate, { kind: 'points' }) : null} delay={0.16} />
          <KpiCard label="Contact rate" value={contactRate ?? '—'} suffix={contactRate == null ? '' : '%'} hint={agentLeads ? `${agentContacted} of ${agentLeads} assigned leads reached` : 'Assigned leads only'} icon={<TelephoneOutbound />} tone="info" meter={contactRate ?? 0} delta={kpiDelta(contactRate, contactBefore, { kind: 'points' })} delay={0.2} />
          <KpiCard label="Avg first response" value={minutes(t.avgFirstResponseMinutes)} hint="Created to first contact" icon={<Lightning />} tone="info" delta={before ? kpiDelta(t.avgFirstResponseMinutes, before.avgFirstResponseMinutes, { kind: 'time', goodWhen: 'down' }) : null} delay={0.24} />
        </div>

        <DailyBars title="Leads created per day" days={r.daily} />

        <div className="ins-grid ins-grid--split">
          <SourceDonut title="Leads by source" items={r.bySource} />
          <PipelineCard
            title="Where those leads are now"
            total={stageTotal}
            items={r.byStage}
          />
        </div>

        {insights.isError ? (
          <section className="ins-card">
            <h2 className="ins-title">Revenue, activity and locations</h2>
            <p className="ins-empty">These figures could not be loaded.</p>
          </section>
        ) : insights.data ? (
          <InsightsExtras data={insights.data.data} currency={currency} />
        ) : null}

        {can(permissions, 'campaign:view') ? (
          campaigns.isError ? (
            <section className="ins-card">
              <h2 className="ins-title">Campaign results</h2>
              <p className="ins-empty">These figures could not be loaded.</p>
            </section>
          ) : campaigns.data ? (
            <CampaignResults title="Campaign results" data={campaigns.data.data} currency={currency} />
          ) : null
        ) : null}

        <div className="ins-grid ins-grid--agents">
          {agents.isError ? (
            <section className="ins-card">
              <h2 className="ins-title">Agent performance &amp; response</h2>
              <p className="ins-empty">Agent results could not be loaded.</p>
            </section>
          ) : (
            <AgentTable title="Agent performance & response" agents={agentList} />
          )}
          <LossReasons title="Why leads were lost" items={r.lostReasons} totalLost={t.lost} note={insightNote(r)} />
        </div>
      </>
    );
  }

  return (
    <InsightsShell>
      <InsightsToolbar
        title="Reports"
        subtitle="How leads are coming in and where they end up."
        range={range}
        onRange={setRange}
        invalid={!valid}
        actions={
          <>
            <Link to={ROUTES.reportCenter} className="ins-btn">
              Report center
            </Link>
            <Link to={ROUTES.agentPerformance} className="ins-btn">
              Agent performance
            </Link>
          </>
        }
      />
      {body}
    </InsightsShell>
  );
}
