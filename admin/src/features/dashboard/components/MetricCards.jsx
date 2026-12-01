import {
  CalendarCheck,
  CashStack,
  ExclamationTriangle,
  Funnel,
  House,
  PersonCheck,
  PersonPlus,
  People,
  Sunrise,
  Telephone,
} from 'react-bootstrap-icons';
import { useNavigate } from 'react-router-dom';
import { StatCard } from '@/components/ui';
import { CountUp } from '@/components/ui/CountUp';
import { ROUTES } from '@/constants/routePaths';
import { changeText, compactMoney } from '@/features/dashboard/dashboardFormat';
import { can } from '@/lib/permissions/can';

const num = (n) => (n ?? 0).toLocaleString('en-IN');
const count = (n) => <CountUp to={n ?? 0} format={num} />;

/** Builds the comparison line for a card. No previous value (a snapshot such as the open pipeline) means no delta. */
function deltaFor(metric, { label = 'vs previous period', goodWhen = 'up' } = {}) {
  const text = changeText(metric);
  if (!text) return undefined;
  return { value: text, direction: metric.direction ?? 'flat', label, goodWhen };
}

/**
 * The headline cards. Every number comes from the dashboard API (MongoDB aggregations); a card whose module the role
 * cannot see (site visits, bookings) is simply not shown, and nothing is filled in with made-up values.
 * Meta text stays short: comparison label and only hints that add a fact the title does not already say.
 */
export function MetricCards({ metrics, currency, loading, permissions }) {
  const navigate = useNavigate();
  const m = metrics ?? {};
  const bookings = m.bookings?.value ?? 0;
  const withBudget = m.pipelineLeadsWithBudget ?? 0;
  const cards = [
    {
      key: 'total',
      needs: 'lead:view',
      label: 'Total leads',
      value: count(m.totalLeads?.value),
      icon: <People />,
      delta: deltaFor(m.totalLeads),
      onClick: () => navigate(ROUTES.leads),
    },
    {
      key: 'new',
      needs: 'lead:view',
      label: 'New leads',
      value: count(m.newLeads?.value),
      icon: <PersonPlus />,
      tone: 'info',
      delta: deltaFor(m.newLeads),
      onClick: () => navigate(ROUTES.leads),
    },
    {
      key: 'pipeline',
      needs: 'lead:view',
      label: 'Active pipeline leads',
      value: count(m.activePipeline?.value),
      icon: <Funnel />,
      onClick: () => navigate(`${ROUTES.leads}?stageCategory=open`),
    },
    {
      key: 'converted',
      needs: 'lead:view',
      label: 'Converted customers',
      value: count(m.converted?.value),
      icon: <PersonCheck />,
      tone: 'success',
      delta: deltaFor(m.converted),
      hint: `${m.conversionRate?.value ?? 0}% conversion`,
      onClick: () => navigate(`${ROUTES.leads}?stageCategory=won`),
    },
    {
      key: 'today',
      needs: 'lead:view',
      label: 'Today’s leads',
      value: count(m.todaysLeads?.value),
      icon: <Sunrise />,
      delta: deltaFor(m.todaysLeads, { label: 'vs yesterday' }),
    },
    {
      key: 'pending',
      needs: 'followup:view',
      label: 'Pending follow-ups',
      value: count(m.pendingFollowUps?.value),
      icon: <Telephone />,
      tone: 'warning',
      onClick: () => navigate(ROUTES.followUps),
    },
    {
      key: 'overdue',
      needs: 'followup:view',
      label: 'Overdue follow-ups',
      value: count(m.overdueFollowUps?.value),
      icon: <ExclamationTriangle />,
      tone: 'danger',
      onClick: () => navigate(ROUTES.followUpsOverdue),
    },
  ];

  if (m.upcomingSiteVisits) {
    cards.push({
      key: 'visits',
      label: 'Upcoming site visits',
      value: count(m.upcomingSiteVisits.value),
      icon: <CalendarCheck />,
      tone: 'info',
      hint: 'Next 7 days',
      onClick: () => navigate(ROUTES.siteVisits),
    });
  }
  if (m.bookedValueMinor) {
    cards.push({
      key: 'booked',
      label: 'Booked property value',
      value: <CountUp to={m.bookedValueMinor.value ?? 0} format={(v) => compactMoney(v, currency)} />,
      icon: <House />,
      tone: 'success',
      delta: deltaFor(m.bookedValueMinor),
      hint: `${num(bookings)} booking${bookings === 1 ? '' : 's'}`,
      onClick: () => navigate(ROUTES.bookings),
    });
  }
  cards.push({
    key: 'value',
    needs: 'lead:view',
    label: 'Pipeline value',
    value: <CountUp to={m.pipelineValueMinor?.value ?? 0} format={(v) => compactMoney(v, currency)} />,
    icon: <CashStack />,
    tone: 'accent',
    hint: `${num(withBudget)} with budget`,
    onClick: () => navigate(`${ROUTES.leads}?stageCategory=open`),
  });

  // Only the cards this role may see. Site-visit and booking cards were already left out by the API.
  const shown = permissions ? cards.filter((c) => !c.needs || can(permissions, c.needs)) : cards;

  // When a card has both a comparison and a short extra fact, show them on one meta line.
  for (const card of shown) {
    if (card.delta && card.hint) card.delta = { ...card.delta, label: `${card.delta.label} · ${card.hint}` };
  }

  return (
    <div className="crm-kpi-grid crm-kpi-grid--metrics" aria-label="Key figures">
      {/* `needs` only decides visibility above; it is not a StatCard prop. */}
      {/* eslint-disable-next-line no-unused-vars */}
      {shown.map(({ key, needs, ...card }, order) => (
        <StatCard key={key} loading={loading} live order={order} {...card} />
      ))}
    </div>
  );
}
