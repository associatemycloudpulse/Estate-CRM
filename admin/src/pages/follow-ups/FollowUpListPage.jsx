import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { Link } from 'react-router-dom';
import { PlusLg } from 'react-bootstrap-icons';
import { Button, EmptyState, ErrorState, LoadingSkeleton, NoticeBanner, PageHeader, Pagination } from '@/components/ui';
import { ROUTES } from '@/constants/routePaths';
import { FollowUpTable } from '@/features/follow-ups/components/FollowUpTable';
import { useFollowUpDialogs } from '@/features/follow-ups/components/useFollowUpDialogs';
import { FOLLOW_UP_PRIORITIES, FOLLOW_UP_TYPES } from '@/features/follow-ups/followUpFormat';
import { useFollowUps } from '@/features/follow-ups/hooks/useFollowUps';
import { useUserOptions } from '@/features/leads/hooks/useLeads';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { useAuthStore } from '@/store/auth.store';
import { FollowUpNav } from '@/features/follow-ups/components/FollowUpNav';

/** What each list page is called and says when it is empty. `today` means due later today: what is already late is under Overdue. */
const PAGES = {
  all: ['All follow-ups', 'Every call, message, meeting and task you are allowed to see.', 'No follow-ups yet', 'Schedule one from a lead or with the button above.'],
  mine: ['My tasks', 'Open follow-ups assigned to you.', 'Nothing assigned to you', 'Open tasks assigned to you appear here.'],
  today: ['Today’s tasks', 'Due later today. Anything already past its time is under Overdue.', 'Nothing else due today', 'Follow-ups due later today appear here.'],
  upcoming: ['Upcoming tasks', 'Due after today.', 'No upcoming follow-ups', 'Schedule a follow-up from a lead or with the button above.'],
  overdue: ['Overdue tasks', 'Open follow-ups that are past their due time.', 'Nothing overdue', 'Every open follow-up is on schedule.'],
  completed: ['Completed tasks', 'Finished follow-ups and their outcomes.', 'No completed follow-ups yet', 'Completed follow-ups and their outcomes are listed here.'],
  cancelled: ['Cancelled tasks', 'Cancelled follow-ups are never pending and never remind anyone.', 'No cancelled follow-ups', 'Cancelled follow-ups are listed here.'],
};

/** One list page of the follow-up module; `bucket` picks which (all, mine, today, upcoming, overdue, completed, cancelled). */
export function FollowUpListPage({ bucket = 'all' }) {
  const permissions = useAuthStore((s) => s.permissions);
  const canManage = can(permissions, 'followup:manage');
  const canAssign = can(permissions, 'lead:assign');
  const [filters, setFilters] = useState({ search: '', type: '', priority: '', ownerId: '' });
  const [page, setPage] = useState(1);
  const { notice, show, clear } = useNotice();
  const [title, subtitle, emptyTitle, emptyText] = PAGES[bucket] ?? PAGES.all;

  const owners = useUserOptions(canAssign);
  const { open, dialogs } = useFollowUpDialogs({ owners: canAssign ? (owners.data?.data ?? []) : undefined, onMessage: show });
  const list = useFollowUps({
    bucket,
    search: filters.search.trim() || undefined,
    type: filters.type || undefined,
    priority: filters.priority || undefined,
    ownerId: filters.ownerId || undefined,
    page,
    limit: 10,
  });
  const set = (key) => (e) => {
    setFilters((f) => ({ ...f, [key]: e.target.value }));
    setPage(1);
  };

  let body;
  if (list.isLoading) body = <LoadingSkeleton variant="table" count={4} columns={5} label="Loading follow-ups" />;
  else if (list.isError) {
    body = <ErrorState kind={list.error?.status === 403 ? 'forbidden' : 'error'} onRetry={() => list.refetch()} retrying={list.isFetching} />;
  } else if (!list.data.data.length) {
    const filtered = Object.values(filters).some(Boolean);
    body = <EmptyState title={filtered ? 'No follow-ups match these filters' : emptyTitle} description={filtered ? 'Clear a filter to see more.' : emptyText} />;
  } else {
    body = (
      <>
        <FollowUpTable items={list.data.data} canManage={canManage} onAction={open} />
        <Pagination meta={list.data.meta} onPageChange={setPage} className="crm-mt-3" />
      </>
    );
  }

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title={title}
        subtitle={subtitle}
        actions={
          <>
            <Button as={Link} to={ROUTES.followUpCalendar}>
              Calendar
            </Button>
            {canManage ? (
              <Button as={Link} to={ROUTES.followUpNew} variant="primary" icon={<PlusLg />}>
                New task
              </Button>
            ) : null}
          </>
        }
      />
      <FollowUpNav />
      <NoticeBanner notice={notice} onClose={clear} />

      <div className="crm-cluster">
        <Form.Control type="search" aria-label="Search follow-ups" placeholder="Search by title or description" value={filters.search} onChange={set('search')} className="crm-fit" />
        <Form.Select aria-label="Filter by type" value={filters.type} onChange={set('type')} className="crm-fit">
          <option value="">All types</option>
          {FOLLOW_UP_TYPES.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Form.Select>
        <Form.Select aria-label="Filter by priority" value={filters.priority} onChange={set('priority')} className="crm-fit">
          <option value="">All priorities</option>
          {FOLLOW_UP_PRIORITIES.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Form.Select>
        {canAssign && bucket !== 'mine' ? (
          <Form.Select aria-label="Filter by assignee" value={filters.ownerId} onChange={set('ownerId')} className="crm-fit">
            <option value="">Everyone</option>
            {(owners.data?.data ?? []).map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </Form.Select>
        ) : null}
      </div>

      {body}
      {dialogs}
    </div>
  );
}
