import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'react-bootstrap-icons';
import { Link } from 'react-router-dom';
import { Button, ErrorState, IconButton, LoadingSkeleton, NoticeBanner, PageHeader } from '@/components/ui';
import { ROUTES } from '@/constants/routePaths';
import { FollowUpDayList } from '@/features/follow-ups/components/FollowUpTable';
import { useFollowUpDialogs } from '@/features/follow-ups/components/useFollowUpDialogs';
import { dayKeyOf, monthGrid } from '@/features/follow-ups/followUpFormat';
import { useFollowUpCalendar } from '@/features/follow-ups/hooks/useFollowUps';
import { VisitDayList } from '@/features/site-visits/components/VisitCalLine';
import { useVisitCalendar } from '@/features/site-visits/hooks/useSiteVisits';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { useAuthStore } from '@/store/auth.store';
import { FollowUpNav } from '@/features/follow-ups/components/FollowUpNav';
import './FollowUpPages.css';
import './FollowUpCalendarPage.css';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_MS = 86_400_000;
const longDay = (d) => d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

/** Month grid of follow-ups (and site visits when allowed). */
export function FollowUpCalendarPage() {
  const permissions = useAuthStore((s) => s.permissions);
  const canManage = can(permissions, 'followup:manage');
  const today = new Date();
  const [anchor, setAnchor] = useState(new Date(today.getFullYear(), today.getMonth(), today.getDate()));
  const [selected, setSelected] = useState(dayKeyOf(today));
  const { notice, show, clear } = useNotice();

  const grid = useMemo(() => monthGrid(anchor), [anchor]);
  const title = anchor.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const cal = useFollowUpCalendar({
    from: new Date(grid.start.getTime() - DAY_MS).toISOString(),
    to: new Date(grid.end.getTime() + DAY_MS).toISOString(),
  });
  const { open, dialogs } = useFollowUpDialogs({ onMessage: show });

  const canSeeVisits = can(permissions, 'sitevisit:view');
  const visitCal = useVisitCalendar(
    { from: new Date(grid.start.getTime() - DAY_MS).toISOString(), to: new Date(grid.end.getTime() + DAY_MS).toISOString() },
    { enabled: canSeeVisits },
  );

  const byDay = useMemo(() => {
    const map = new Map();
    for (const f of cal.data?.data ?? []) map.set(f.date, [...(map.get(f.date) ?? []), f]);
    return map;
  }, [cal.data]);
  const visitsByDay = useMemo(() => {
    const map = new Map();
    if (!canSeeVisits) return map;
    for (const v of visitCal.data?.data ?? []) map.set(v.date, [...(map.get(v.date) ?? []), v]);
    return map;
  }, [visitCal.data, canSeeVisits]);

  const shiftMonth = (delta) => {
    const next = new Date(anchor.getFullYear(), anchor.getMonth() + delta, 1);
    setAnchor(next);
    const now = new Date();
    const onCurrentMonth = now.getFullYear() === next.getFullYear() && now.getMonth() === next.getMonth();
    setSelected(dayKeyOf(onCurrentMonth ? new Date(now.getFullYear(), now.getMonth(), now.getDate()) : next));
  };

  const todayKey = dayKeyOf(today);
  const items = byDay.get(selected) ?? [];

  let content;
  if (cal.isError) content = <ErrorState onRetry={() => cal.refetch()} retrying={cal.isFetching} />;
  else if (cal.isLoading) content = <LoadingSkeleton count={6} label="Loading calendar" />;
  else {
    content = (
      <div className="crm-cal-body">
        <div className="crm-cal-main">
          <div className="crm-cluster crm-cal__nav">
            <IconButton label="Previous month" icon={<ChevronLeft />} onClick={() => shiftMonth(-1)} />
            <h2 className="crm-title-md crm-cal__title" aria-live="polite">
              {title}
            </h2>
            <IconButton label="Next month" icon={<ChevronRight />} onClick={() => shiftMonth(1)} />
          </div>
          <div role="grid" aria-label={title} className="crm-cal">
            <div role="row" className="crm-cal__head">
              {WEEKDAYS.map((d) => (
                <div key={d} role="columnheader" className="crm-cal__dow">
                  {d}
                </div>
              ))}
            </div>
            <div className="crm-cal__grid">
              {grid.days.map((day) => {
                const key = dayKeyOf(day);
                const summary = (cal.data?.days ?? []).find((d) => d.date === key);
                const isSelected = key === selected;
                return (
                  <button
                    key={key}
                    type="button"
                    role="gridcell"
                    aria-selected={isSelected}
                    aria-label={`${day.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}, ${summary?.total ?? 0} follow-ups`}
                    onClick={() => setSelected(key)}
                    className={`crm-cal__cell ${isSelected ? 'is-selected' : ''} ${day.getMonth() === anchor.getMonth() ? '' : 'is-outside'}`}
                  >
                    <div className={key === todayKey ? 'crm-cal__today' : undefined}>{day.getDate()}</div>
                    {summary ? (
                      <div className="crm-small">
                        <span className="badge crm-cal__count">{summary.total}</span>
                        {summary.overdue ? <span className="badge crm-cal__overdue">{summary.overdue} overdue</span> : null}
                      </div>
                    ) : null}
                    {visitsByDay.get(key)?.length ? (
                      <div className="crm-small">
                        <span className="badge crm-cal__visits" title="Site visits">
                          {visitsByDay.get(key).length} {visitsByDay.get(key).length === 1 ? 'visit' : 'visits'}
                        </span>
                      </div>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        <section aria-live="polite" className="crm-stack crm-stack--sm crm-cal-side">
          <h2 className="crm-card-title">{longDay(new Date(`${selected}T00:00:00`))}</h2>
          {items.length ? <FollowUpDayList items={items} canManage={canManage} onAction={open} /> : <p className="crm-muted crm-flush">No follow-ups on this day.</p>}
          <VisitDayList items={visitsByDay.get(selected)} />
        </section>
      </div>
    );
  }

  return (
    <div className="crm-stack crm-cal-page">
      <PageHeader title="Follow-up calendar" subtitle="Cancelled tasks are not shown." actions={<Button as={Link} to={ROUTES.followUps}>List view</Button>} />
      <FollowUpNav />
      <NoticeBanner notice={notice} onClose={clear} />
      {cal.data?.meta?.truncated ? (
        <div className="alert alert-warning crm-flush" role="status">
          This range has more than 1,000 follow-ups; only the first 1,000 are shown. Narrow the range or use a list page.
        </div>
      ) : null}
      {content}
      {dialogs}
    </div>
  );
}
