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
import { ROUTES } from '@/constants/routePaths';
import { changeText, compactMoney } from '@/features/dashboard/dashboardFormat';

const num = (n) => (n ?? 0).toLocaleString('en-IN');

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
export function MetricCards({ metrics, currency, loading }) {
  const navigate = useNavigate();
  const m = metrics ?? {};
  const bookings = m.bookings?.value ?? 0;
  const withBudget = m.pipelineLeadsWithBudget ?? 0;
  const cards = [
    {
      key: 'total',
      label: 'Total leads',
      value: num(m.totalLeads?.value),
      icon: <People />,
      delta: deltaFor(m.totalLeads),
      onClick: () => navigate(ROUTES.leads),
    },
    {
      key: 'new',
      label: 'New leads',
      value: num(m.newLeads?.value),
      icon: <PersonPlus />,
      tone: 'info',
      delta: deltaFor(m.newLeads),
      onClick: () => navigate(ROUTES.leads),
    },
    {
      key: 'pipeline',
      label: 'Active pipeline leads',
      value: num(m.activePipeline?.value),
      icon: <Funnel />,
      onClick: () => navigate(`${ROUTES.leads}?stageCategory=open`),
    },
    {
      key: 'converted',
      label: 'Converted customers',
      value: num(m.converted?.value),
      icon: <PersonCheck />,
      tone: 'success',
      delta: deltaFor(m.converted),
      hint: `${m.conversionRate?.value ?? 0}% conversion`,
      onClick: () => navigate(`${ROUTES.leads}?stageCategory=won`),
    },
    {
      key: 'today',
      label: 'Today’s leads',
      value: num(m.todaysLeads?.value),
      icon: <Sunrise />,
      delta: deltaFor(m.todaysLeads, { label: 'vs yesterday' }),
    },
    {
      key: 'pending',
      label: 'Pending follow-ups',
      value: num(m.pendingFollowUps?.value),
      icon: <Telephone />,
      tone: 'warning',
      onClick: () => navigate(ROUTES.followUps),
    },
    {
      key: 'overdue',
      label: 'Overdue follow-ups',
      value: num(m.overdueFollowUps?.value),
      icon: <ExclamationTriangle />,
      tone: 'danger',
      onClick: () => navigate(ROUTES.followUpsOverdue),
    },
  ];

  if (m.upcomingSiteVisits) {
    cards.push({
      key: 'visits',
      label: 'Upcoming site visits',
      value: num(m.upcomingSiteVisits.value),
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
      value: compactMoney(m.bookedValueMinor.value, currency),
      icon: <House />,
      tone: 'success',
      delta: deltaFor(m.bookedValueMinor),
      hint: `${num(bookings)} booking${bookings === 1 ? '' : 's'}`,
    });
  }
  cards.push({
    key: 'value',
    label: 'Pipeline value',
    value: compactMoney(m.pipelineValueMinor?.value, currency),
    icon: <CashStack />,
    tone: 'accent',
    hint: `${num(withBudget)} with budget`,
  });

  // When a card has both a comparison and a short extra fact, show them on one meta line.
  for (const card of cards) {
    if (card.delta && card.hint) card.delta = { ...card.delta, label: `${card.delta.label} · ${card.hint}` };
  }

  return (
    <div className="crm-kpi-grid crm-kpi-grid--metrics" aria-label="Key figures">
      {cards.map(({ key, ...card }) => (
        <StatCard key={key} loading={loading} {...card} />
      ))}
    </div>
  );
}
