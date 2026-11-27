import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Pagination, StackedWhen } from '@/components/ui';
import { DonutChart, FunnelChart } from '@/components/charts/Charts';
import { leadDetailPath } from '@/constants/routePaths';
import { useReportHub, useReportLeadList } from '@/features/reports/hooks/useReports';
import { AdSpendPanel } from './AdSpendPanel';
import { PrioritySplit, ReasonRanking, SourceTable, StageColumns } from './LeadBreakdowns';
import { Kpi, KpiRow, ReportState, ReportTable, dash, minutesText, money, numText, pctText, periodLine } from './HubKit';

/** Current page of a table, reset to the first page whenever the period or filters change. */
function usePage(params) {
  const key = JSON.stringify(params);
  const [state, setState] = useState({ key, page: 1 });
  // Derived, not synced: a changed period or filter has a different key, so the stored page no longer applies.
  const page = state.key === key ? state.page : 1;
  return [page, (next) => setState({ key, page: next })];
}

const Period = ({ r }) => <p className="rh-period">{periodLine(r)}</p>;
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : dash);

/* ------------------------------------------------------------------ Leads */

function LeadRecords({ params }) {
  const [page, setPage] = usePage(params);
  const list = useReportLeadList({ ...params, page, limit: 10 });
  const rows = list.data?.data ?? [];
  return (
    <ReportTable
      title="Lead records behind these numbers"
      note="New leads in the period, newest first"
      columns={[
        { key: 'leadCode', label: 'Lead', render: (l) => <Link to={leadDetailPath(l.id)}>{l.leadCode}</Link> },
        { key: 'name', label: 'Name' },
        { key: 'stageKey', label: 'Stage', render: (l) => l.stageKey.replace(/_/g, ' ') },
        { key: 'priority', label: 'Priority', render: (l) => cap(l.priority) },
        { key: 'owner', label: 'Owner' },
        { key: 'source', label: 'Source' },
        { key: 'city', label: 'City' },
        { key: 'createdAt', label: 'Created', render: (l) => <StackedWhen value={l.createdAt} /> },
      ]}
      rows={rows}
      foot={list.data ? <Pagination meta={list.data.meta} onPageChange={setPage} /> : null}
    />
  );
}

export function LeadsPanel({ params }) {
  const query = useReportHub('leads', params);
  return (
    <ReportState query={query}>
      {(r) => {
        const t = r.totals;
        const names = (items) => items.map((i) => ({ key: i.key ?? i.name, name: i.name, count: i.count }));
        return (
          <>
            <Period r={r} />
            <KpiRow>
              <Kpi label="Total leads" measure={t.total} hint="All active leads you can see" />
              <Kpi label="New leads" measure={t.new} hint="Created in the period" />
              <Kpi label="Won" measure={t.won} />
              <Kpi label="Lost" measure={t.lost} goodWhen="down" />
              <Kpi label="Unassigned" measure={t.unassignedOpen} hint={`${numText(t.unassignedNew)} new in the period`} />
            </KpiRow>
            <div className="rh-breaks">
              <SourceTable title="Leads by source" items={names(r.bySource)} emptyText="No leads in this period." />
              <StageColumns title="Leads by stage" items={names(r.byStage)} emptyText="No leads in this period." />
              <PrioritySplit title="Leads by priority" items={names(r.byPriority)} emptyText="No leads in this period." />
              <ReasonRanking title="Why leads were lost" items={names(r.lost.reasons)} total={r.lost.total} emptyText="No lost leads in this period." />
            </div>
            <div className="rh-grid">
              <ReportTable
                title="Leads by city"
                note={r.byCity.distinct > r.byCity.items.length ? `Top ${r.byCity.items.length} of ${r.byCity.distinct}` : undefined}
                columns={[{ key: 'name', label: 'City' }, { key: 'count', label: 'Leads', align: 'end' }]}
                rows={[...r.byCity.items, ...(r.byCity.unspecified ? [{ name: 'Not specified', count: r.byCity.unspecified }] : [])]}
              />
              <ReportTable
                title="Leads by locality"
                note={r.byLocality.distinct > r.byLocality.items.length ? `Top ${r.byLocality.items.length} of ${r.byLocality.distinct}` : undefined}
                columns={[{ key: 'name', label: 'Locality' }, { key: 'count', label: 'Leads', align: 'end' }]}
                rows={[...r.byLocality.items, ...(r.byLocality.unspecified ? [{ name: 'Not specified', count: r.byLocality.unspecified }] : [])]}
              />
              <ReportTable
                title="Leads by project of interest"
                note={r.byProject.note}
                columns={[{ key: 'name', label: 'Project' }, { key: 'count', label: 'Leads', align: 'end' }]}
                rows={r.byProject.items}
              />
            </div>
            <LeadRecords params={params} />
          </>
        );
      }}
    </ReportState>
  );
}

/* ----------------------------------------------------------- Agents & teams */

export function TeamPanel({ params, currency }) {
  const [page, setPage] = usePage(params);
  const query = useReportHub('team', { ...params, page, limit: 10 });
  return (
    <ReportState query={query}>
      {(r) => {
        const t = r.totals;
        const canBook = t.bookings != null;
        const common = [
          { key: 'leads', label: 'Leads', align: 'end' },
          { key: 'won', label: 'Won', align: 'end' },
          { key: 'conversionRate', label: 'Conversion', align: 'end', render: (x) => pctText(x.conversionRate) },
          { key: 'fu', label: 'Follow-ups done', align: 'end', render: (x) => `${numText(x.followUpsDone)} / ${numText(x.followUpsDue)}` },
          { key: 'fr', label: 'Completion', align: 'end', render: (x) => pctText(x.followUpCompletionRate) },
          { key: 'od', label: 'Overdue now', align: 'end', render: (x) => numText(x.followUpsOverdue) },
        ];
        const tail = [
          ...(t.visitsCompleted != null ? [{ key: 'visits', label: 'Visits done', align: 'end', render: (x) => numText(x.visitsCompleted) }] : []),
          ...(canBook ? [{ key: 'bookings', label: 'Bookings', align: 'end', render: (x) => numText(x.bookings) }, { key: 'val', label: 'Booking value', align: 'end', render: (x) => money(x.bookingValueMinor, currency) }] : []),
        ];
        return (
          <>
            <Period r={r} />
            <KpiRow>
              <Kpi label="Leads handled" measure={t.leads} hint="Created in the period, with an owner" />
              <Kpi label="Conversion" measure={t.conversionRate} format={pctText} hint="Won / leads created" />
              <Kpi label="Follow-up completion" measure={t.followUpCompletionRate} format={pctText} hint={`${numText(t.followUpsDone?.value)} of ${numText(t.followUpsDue?.value)} due`} />
              <Kpi label="Overdue follow-ups" measure={t.followUpsOverdue} goodWhen="down" hint="Pending and past due now" />
              <Kpi label="Avg first response" measure={t.avgResponseMinutes} format={minutesText} hint="Created to first contact" />
              {t.visitsCompleted != null ? <Kpi label="Site visits completed" measure={t.visitsCompleted} /> : null}
              {canBook ? <Kpi label="Bookings" measure={t.bookings} hint={money(t.bookingValueMinor.value, currency)} /> : null}
            </KpiRow>
            <ReportTable
              title="Agents"
              columns={[
                { key: 'name', label: 'Agent' },
                { key: 'teamName', label: 'Team' },
                ...common,
                { key: 'resp', label: 'Avg response', align: 'end', render: (x) => minutesText(x.avgResponseMinutes) },
                {
                  key: 'load',
                  label: 'Workload',
                  align: 'end',
                  render: (x) => (
                    <span title={x.capacity ? `${x.openLeads} open of ${x.capacity} allowed` : `${x.openLeads} open leads, no limit set`}>
                      {numText(x.openLeads)}
                      {x.capacity ? ` / ${x.capacity}` : ''}
                      {x.hotLeads ? ` · ${x.hotLeads} hot` : ''}
                    </span>
                  ),
                },
                ...tail,
              ]}
              rows={r.agents}
              empty="No agent activity in this period."
              foot={<Pagination meta={r.agentsMeta} onPageChange={setPage} />}
            />
            <ReportTable
              title="Teams"
              note="An agent's numbers roll up into their team"
              columns={[{ key: 'name', label: 'Team' }, { key: 'agents', label: 'Agents', align: 'end' }, ...common, { key: 'open', label: 'Open leads', align: 'end', render: (x) => numText(x.openLeads) }, ...tail]}
              rows={r.teams}
              empty="No team activity in this period."
            />
          </>
        );
      }}
    </ReportState>
  );
}

/* -------------------------------------------------------------- Real estate */

export function EstatePanel({ params, currency }) {
  const [page, setPage] = usePage(params);
  const query = useReportHub('estate', { ...params, page, limit: 10 });
  return (
    <ReportState query={query}>
      {(r) => {
        const t = r.totals;
        const p = r.payments;
        const inv = r.inventory;
        return (
          <>
            <Period r={r} />
            <KpiRow>
              <Kpi label="Enquiries" measure={t.enquiries} hint="Leads interested in a project" />
              {t.visitsCompleted != null ? <Kpi label="Site visits completed" measure={t.visitsCompleted} /> : null}
              {t.bookings ? <Kpi label="Bookings confirmed" measure={t.bookings} /> : null}
              {t.bookingValueMinor ? <Kpi label="Booking value" measure={t.bookingValueMinor} format={(v) => money(v, currency)} /> : null}
              {t.collectedMinor ? <Kpi label="Collected" measure={t.collectedMinor} format={(v) => money(v, currency)} hint="Payments minus refunds" /> : null}
              {p ? <Kpi label="Pending instalments" measure={p.pending.count} hint={`${money(p.pending.outstandingMinor, currency)} to collect`} /> : null}
              {p ? <Kpi label="Overdue payments" measure={p.overdue.count} goodWhen="down" hint={`${money(p.overdue.outstandingMinor, currency)} overdue`} /> : null}
            </KpiRow>
            {inv ? (
              <DonutChart
                title="Inventory status"
                totalLabel="Units"
                items={[
                  { key: 'available', name: 'Available', count: inv.available },
                  { key: 'reserved', name: 'Reserved', count: inv.reserved },
                  { key: 'booked', name: 'Booked', count: inv.booked },
                  { key: 'sold', name: 'Sold', count: inv.sold },
                  { key: 'unavailable', name: 'Unavailable', count: inv.unavailable },
                ]}
                emptyText="No units in the inventory."
              />
            ) : null}
            <ReportTable
              title="Projects"
              note="Visits are scheduled in the period; bookings are confirmed in it"
              columns={[
                { key: 'name', label: 'Project' },
                { key: 'enquiries', label: 'Enquiries', align: 'end' },
                ...(t.visitsCompleted != null ? [{ key: 'vs', label: 'Visits (done / scheduled)', align: 'end', render: (x) => `${numText(x.visitsCompleted)} / ${numText(x.visitsScheduled)}` }] : []),
                ...(t.bookings ? [{ key: 'b', label: 'Bookings', align: 'end', render: (x) => numText(x.bookings) }, { key: 'v', label: 'Booking value', align: 'end', render: (x) => money(x.bookingValueMinor, currency) }] : []),
                ...(inv
                  ? [
                      { key: 'a', label: 'Available', align: 'end', render: (x) => numText(x.inventory.available) },
                      { key: 'r', label: 'Reserved', align: 'end', render: (x) => numText(x.inventory.reserved) },
                      { key: 'bk', label: 'Booked', align: 'end', render: (x) => numText(x.inventory.booked) },
                      { key: 's', label: 'Sold', align: 'end', render: (x) => numText(x.inventory.sold) },
                    ]
                  : []),
              ]}
              rows={r.projects}
              empty="No projects match."
              foot={<Pagination meta={r.projectsMeta} onPageChange={setPage} />}
            />
            {p ? (
              <ReportTable
                title="Payments"
                note="Outstanding = instalment amount minus paid (net of refunds); waived instalments are left out"
                columns={[{ key: 'what', label: 'Measure' }, { key: 'count', label: 'Count', align: 'end' }, { key: 'amount', label: 'Amount', align: 'end' }]}
                rows={[
                  { what: 'Collected in the period (net)', count: numText(p.collected.transactions), amount: money(p.collected.netMinor, currency) },
                  { what: 'Pending instalments (not yet due)', count: numText(p.pending.count), amount: money(p.pending.outstandingMinor, currency) },
                  { what: 'Overdue instalments', count: numText(p.overdue.count), amount: money(p.overdue.outstandingMinor, currency) },
                ]}
              />
            ) : null}
          </>
        );
      }}
    </ReportState>
  );
}

/* ---------------------------------------------------------------- Marketing */

export function MarketingPanel({ params, currency, sources = [], canManageSpend = false }) {
  const [page, setPage] = usePage(params);
  const query = useReportHub('marketing', { ...params, page, limit: 10 });
  return (
    <ReportState query={query}>
      {(r) => {
        const canBook = r.totals.leadsBooked != null;
        const cols = [
          { key: 'leads', label: 'Leads', align: 'end' },
          { key: 'won', label: 'Won', align: 'end' },
          ...(canBook
            ? [
                { key: 'booked', label: 'Booked', align: 'end' },
                { key: 'bc', label: 'Lead to booking', align: 'end', render: (x) => pctText(x.bookingConversion) },
                { key: 'bv', label: 'Booked value', align: 'end', render: (x) => money(x.bookedValueMinor, currency) },
              ]
            : []),
          { key: 'spend', label: 'Ad spend', align: 'end', render: (x) => (x.spendMinor == null ? <span className="rh-na" title="No spend recorded for this row in the period">Not recorded</span> : money(x.spendMinor, currency)) },
          { key: 'cpl', label: 'Cost per lead', align: 'end', render: (x) => (x.costPerLeadMinor == null ? dash : money(x.costPerLeadMinor, currency)) },
          ...(canBook ? [{ key: 'cpb', label: 'Cost per booking', align: 'end', render: (x) => (x.costPerBookingMinor == null ? dash : money(x.costPerBookingMinor, currency)) }] : []),
        ];
        return (
          <>
            <Period r={r} />
            <KpiRow>
              <Kpi label="Leads" measure={r.totals.leads} hint="Created in the period" />
              {canBook ? <Kpi label="Leads booked" measure={r.totals.leadsBooked} /> : null}
              {canBook ? <Kpi label="Lead to booking" measure={r.totals.bookingConversion} format={pctText} /> : null}
              {canBook ? <Kpi label="Booked value" measure={r.totals.bookedValueMinor} format={(v) => money(v, currency)} hint="Confirmed bookings of these leads" /> : null}
              {r.spend.totalMinor ? <Kpi label="Ad spend" measure={r.spend.totalMinor} format={(v) => money(v, currency)} goodWhen="down" hint={`${numText(r.spend.entries)} ${r.spend.entries === 1 ? 'entry' : 'entries'} in the period`} /> : null}
              {r.spend.costPerLeadMinor != null ? <Kpi label="Cost per lead" measure={r.spend.costPerLeadMinor} format={(v) => money(v, currency)} hint="Funded sources only" /> : null}
            </KpiRow>
            <p className="rh-note">{r.spend.note} {r.attribution.note}</p>
            <ReportTable title="Source-wise leads" note={`${numText(r.attribution.leadsWithoutSource)} leads have no source`} columns={[{ key: 'name', label: 'Source' }, ...cols]} rows={r.bySource} />
            <ReportTable
              title="Campaign-wise leads"
              note={`${numText(r.attribution.leadsWithCampaign)} leads carry a campaign tag; ${numText(r.attribution.leadsWithoutCampaign)} do not`}
              columns={[{ key: 'name', label: 'Campaign' }, ...cols]}
              rows={r.campaigns.data}
              empty="No campaign-tagged leads in this period."
              foot={<Pagination meta={r.campaigns.meta} onPageChange={setPage} />}
            />
            <AdSpendPanel params={params} sources={sources} currency={currency} canManage={canManageSpend} />
          </>
        );
      }}
    </ReportState>
  );
}

/* --------------------------------------------------------------- Conversion */

export function ConversionPanel({ params }) {
  const query = useReportHub('conversion', params);
  return (
    <ReportState query={query}>
      {(r) => {
        const o = r.overall;
        return (
          <>
            <Period r={r} />
            <KpiRow>
              <Kpi label="Leads created" measure={r.cohort} />
              <Kpi label="Reached Won" measure={o.reachedWon} hint={`${pctText(o.leadToWonRate)} of leads`} />
              {o.leadsBooked != null ? <Kpi label="Lead to booking" measure={o.leadToBookingRate} format={pctText} hint={`${numText(o.leadsBooked)} leads with a confirmed booking`} /> : null}
              {r.biggestDropOff ? <Kpi label="Biggest drop-off" measure={r.biggestDropOff.from} format={(v) => v} hint={`to ${r.biggestDropOff.to}: ${pctText(r.biggestDropOff.dropOffRate)} lost (${numText(r.biggestDropOff.lost)} leads)`} /> : null}
            </KpiRow>
            <FunnelChart
              title="Where leads got to"
              subtitle="Leads created in the period, by the furthest stage they reached. A lead that jumped ahead counts for the stages it passed."
              items={r.funnel.map((f) => ({ key: f.key, name: f.name, count: f.reached }))}
              showSteps
              emptyText="No leads in this period."
            />
            <ReportTable
              title="Stage-to-stage conversion"
              note="Drop-off = leads that reached the first stage but not the next"
              columns={[
                { key: 'from', label: 'From' },
                { key: 'to', label: 'To' },
                { key: 'reachedFrom', label: 'Reached from', align: 'end' },
                { key: 'reachedTo', label: 'Reached to', align: 'end' },
                {
                  key: 'conversionRate',
                  label: 'Conversion',
                  align: 'end',
                  render: (s) => (
                    <span>
                      {pctText(s.conversionRate)}
                      {s.previousRate != null ? <span className="rh-delta__vs"> (was {pctText(s.previousRate)})</span> : null}
                    </span>
                  ),
                },
                { key: 'dropOff', label: 'Drop-off', align: 'end', render: (s) => `${numText(s.dropOff)} (${pctText(s.dropOffRate)})` },
              ]}
              rows={r.steps}
              empty="No pipeline stages are set up."
            />
          </>
        );
      }}
    </ReportState>
  );
}
