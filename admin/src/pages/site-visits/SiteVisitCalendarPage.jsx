import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, PlusLg } from 'react-bootstrap-icons';
import { Button, ErrorState, IconButton, LoadingSkeleton, NoticeBanner, PageHeader } from '@/components/ui';
import { dayKeyOf, monthGrid } from '@/features/follow-ups/followUpFormat';
import { useUserOptions } from '@/features/leads/hooks/useLeads';
import { VisitTable } from '@/features/site-visits/components/VisitTable';
import { useVisitDialogs } from '@/features/site-visits/components/useVisitDialogs';
import { useVisitCalendar } from '@/features/site-visits/hooks/useSiteVisits';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { useAuthStore } from '@/store/auth.store';
import { SiteVisitNav } from '@/features/site-visits/components/SiteVisitNav';
import '@/pages/follow-ups/FollowUpPages.css';
import '@/pages/follow-ups/FollowUpCalendarPage.css';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_MS = 86_400_000;
const longDay = (d) => d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

/** Month grid of site visits. */
export function SiteVisitCalendarPage() {
  const permissions = useAuthStore((s) => s.permissions);
  const canManage = can(permissions, 'sitevisit:manage');
  const canAssign = can(permissions, 'lead:assign');
  const today = new Date();
  const [anchor, setAnchor] = useState(new Date(today.getFullYear(), today.getMonth(), today.getDate()));
  const [selected, setSelected] = useState(dayKeyOf(today));
  const { notice, show, clear } = useNotice();
  const owners = useUserOptions(canAssign);
  const { open, dialogs } = useVisitDialogs({ owners: canAssign ? (owners.data?.data ?? []) : undefined, onMessage: show });

  const grid = useMemo(() => monthGrid(anchor), [anchor]);
  const title = anchor.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const cal = useVisitCalendar({
    from: new Date(grid.start.getTime() - DAY_MS).toISOString(),
    to: new Date(grid.end.getTime() + DAY_MS).toISOString(),
  });

  const byDay = useMemo(() => {
    const map = new Map();
    for (const v of cal.data?.data ?? []) map.set(v.date, [...(map.get(v.date) ?? []), v]);
    return map;
  }, [cal.data]);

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
  if (cal.isError) content = <ErrorState kind={cal.error?.status === 403 ? 'forbidden' : 'error'} onRetry={() => cal.refetch()} retrying={cal.isFetching} />;
  else if (cal.isLoading) content = <LoadingSkeleton count={6} label="Loading calendar" />;
  else {
    content = (
      <>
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
                  aria-label={`${day.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}, ${summary?.total ?? 0} visits`}
                  onClick={() => setSelected(key)}
                  className={`crm-cal__cell ${isSelected ? 'is-selected' : ''} ${day.getMonth() === anchor.getMonth() ? '' : 'is-outside'}`}
                >
                  <div className={key === todayKey ? 'crm-cal__today' : undefined}>{day.getDate()}</div>
                  {summary ? (
                    <div className="crm-small">
                      <span className="badge crm-cal__count">{summary.total}</span>
                    </div>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
        <section aria-live="polite" className="crm-stack crm-stack--sm">
          <h2 className="crm-card-title">{longDay(new Date(`${selected}T00:00:00`))}</h2>
          {items.length ? <VisitTable items={items} canManage={canManage} onAction={open} /> : <p className="crm-muted crm-flush">No visits on this day.</p>}
        </section>
      </>
    );
  }

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title="Site visit calendar"
        subtitle="Cancelled visits are not shown."
        actions={
          canManage ? (
            <Button variant="primary" icon={<PlusLg />} onClick={() => open('create')}>
              Schedule visit
            </Button>
          ) : null
        }
      />
      <SiteVisitNav />
      <NoticeBanner notice={notice} onClose={clear} />
      {cal.data?.meta?.truncated ? (
        <div className="alert alert-warning crm-flush" role="status">
          This range has more than 1,000 visits; only the first 1,000 are shown.
        </div>
      ) : null}
      {content}
      {dialogs}
    </div>
  );
}
