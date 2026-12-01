import { useMemo, useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { ChevronLeft, ChevronRight } from 'react-bootstrap-icons';
import { Link } from 'react-router-dom';
import { Button, EmptyState, ErrorState, IconButton, LoadingSkeleton, PageHeader, StatusBadge } from '@/components/ui';
import { leadDetailPath, siteVisitDetailPath } from '@/constants/routePaths';
import { formatTime, localDayKey, weekDays } from '@/features/follow-ups/followUpFormat';
import { useUserOptions } from '@/features/leads/hooks/useLeads';
import { useAgentSchedule } from '@/features/site-visits/hooks/useSiteVisits';
import { purposeLabel } from '@/features/site-visits/visitFormat';
import { can } from '@/lib/permissions/can';
import { useAuthStore } from '@/store/auth.store';
import { SiteVisitNav } from '@/features/site-visits/components/SiteVisitNav';
import './SiteVisitSchedulePage.css';

const DAY_MS = 86_400_000;
/**
 * The request reaches a day past each end of the week, so no time zone can cut a visit off. Only the days of the week
 * itself are shown and counted; an agent with nothing in them is left out.
 */
function withinWeek(groups, dayKeys) {
  return groups
    .map((g) => {
      const visits = g.visits.filter((v) => dayKeys.has(v.date));
      return {
        ...g,
        visits,
        total: visits.length,
        upcoming: visits.filter((v) => v.status === 'scheduled' || v.status === 'confirmed').length,
        completed: visits.filter((v) => v.status === 'completed').length,
      };
    })
    .filter((g) => g.visits.length);
}

const dayLabel = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });

/**
 * Who is visiting what this week. A manager sees every agent in their scope, each with their visits grouped by day;
 * an agent sees only their own diary (the server applies the data scope).
 */
export function SiteVisitSchedulePage() {
  const permissions = useAuthStore((s) => s.permissions);
  const canAssign = can(permissions, 'lead:assign');
  const today = new Date();
  const [anchor, setAnchor] = useState(new Date(today.getFullYear(), today.getMonth(), today.getDate()));
  const [agentId, setAgentId] = useState('');
  const owners = useUserOptions(canAssign);
  const week = useMemo(() => weekDays(anchor), [anchor]);
  const title = `${week.days[0].toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} – ${week.days[6].toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`;

  const schedule = useAgentSchedule({
    from: new Date(week.start.getTime() - DAY_MS).toISOString(),
    to: new Date(week.end.getTime() + DAY_MS).toISOString(),
    agentId: agentId || undefined,
  });
  const shift = (delta) => setAnchor(new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + 7 * delta));

  const groups = withinWeek(schedule.data?.data ?? [], new Set(week.days.map((d) => localDayKey(d))));

  let content;
  if (schedule.isError) content = <ErrorState kind={schedule.error?.status === 403 ? 'forbidden' : 'error'} onRetry={() => schedule.refetch()} retrying={schedule.isFetching} />;
  else if (schedule.isLoading) content = <LoadingSkeleton count={4} label="Loading schedule" />;
  else if (!groups.length) content = <EmptyState title="No visits this week" description="Visits scheduled for this week appear here, grouped by agent." />;
  else {
    content = (
      <div className="crm-stack crm-stack--lg">
        {groups.map((g) => {
          const days = [...new Set(g.visits.map((v) => v.date))].sort();
          return (
            <Card body key={g.agentId} className="crm-stack" aria-label={`Schedule of ${g.agentName}`}>
              <div className="crm-cluster crm-cluster--between">
                <h2 className="crm-card-title">{g.agentName}</h2>
                <span className="crm-small crm-muted">
                  {g.total} {g.total === 1 ? 'visit' : 'visits'} · {g.upcoming} open · {g.completed} completed
                </span>
              </div>
              {days.map((day) => (
                <section key={day} className="crm-sched-day">
                  <h3 className="crm-sched-day__title">{dayLabel(day)}</h3>
                  <ul className="crm-sched-day__list">
                    {g.visits
                      .filter((v) => v.date === day)
                      .map((v) => (
                        <li key={v.id} className="crm-sched-visit">
                          <span className="crm-sched-visit__time crm-strong">
                            {formatTime(v.scheduledAt)}–{formatTime(v.endsAt)}
                          </span>
                          <span className="crm-sched-visit__what">
                            <Link to={leadDetailPath(v.leadId)} className="crm-link">
                              {v.leadName}
                            </Link>
                            <span className="crm-small crm-muted">
                              {[v.projectName, v.unitNumber ? `Unit ${v.unitNumber}` : null, purposeLabel(v.purpose)].filter(Boolean).join(' · ')}
                            </span>
                          </span>
                          <span className="crm-sched-visit__meta">
                            <StatusBadge domain="siteVisit" value={v.status} size="sm" />
                            <Link to={siteVisitDetailPath(v.id)} className="crm-link crm-small">
                              {v.visitCode}
                            </Link>
                          </span>
                        </li>
                      ))}
                  </ul>
                </section>
              ))}
            </Card>
          );
        })}
      </div>
    );
  }

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader title="Agent-wise schedule" subtitle="Each agent's visits for the week. Cancelled visits are not shown." />
      <SiteVisitNav />
      <div className="crm-cluster crm-cal__toolbar">
        <IconButton label="Previous week" icon={<ChevronLeft />} onClick={() => shift(-1)} />
        <h2 className="crm-title-md crm-cal__title" aria-live="polite">
          {title}
        </h2>
        <IconButton label="Next week" icon={<ChevronRight />} onClick={() => shift(1)} />
        <Button size="sm" onClick={() => setAnchor(new Date(today.getFullYear(), today.getMonth(), today.getDate()))}>
          This week
        </Button>
        {canAssign ? (
          <Form.Select aria-label="Filter by agent" value={agentId} onChange={(e) => setAgentId(e.target.value)} className="crm-fit">
            <option value="">All agents</option>
            {(owners.data?.data ?? []).map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </Form.Select>
        ) : null}
      </div>
      {content}
    </div>
  );
}
