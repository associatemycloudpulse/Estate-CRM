import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { PlusLg } from 'react-bootstrap-icons';
import { Link } from 'react-router-dom';
import { Button, ErrorState, LoadingSkeleton, NoticeBanner, PageHeader, TypeTile } from '@/components/ui';
import { ROUTES, followUpDetailPath, leadDetailPath } from '@/constants/routePaths';
import { UserAvatar } from '@/features/auth/components/UserAvatar';
import { PriorityBadge } from '@/features/follow-ups/components/FollowUpBadges';
import { FollowUpNav } from '@/features/follow-ups/components/FollowUpNav';
import { useFollowUpDialogs } from '@/features/follow-ups/components/useFollowUpDialogs';
import { FOLLOW_UP_PRIORITIES, FOLLOW_UP_TYPES, boardPreset, titleWithoutType, typeLabel } from '@/features/follow-ups/followUpFormat';
import { useFollowUps } from '@/features/follow-ups/hooks/useFollowUps';
import { useUserOptions } from '@/features/leads/hooks/useLeads';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { formatDate } from '@/lib/utils/format';
import { useAuthStore } from '@/store/auth.store';
import '@/components/ui/Board.css';

const PER_COLUMN = 20;

/** The columns, which are the same groups the list tabs show. Overdue cannot receive a card: only time makes a task late. */
const COLUMNS = [
  { key: 'overdue', title: 'Overdue', color: 'var(--crm-danger-solid)', empty: 'Nothing is overdue.', more: ROUTES.followUpsOverdue },
  { key: 'today', title: 'Today', color: 'var(--crm-warning-solid)', empty: 'Nothing else due today.', more: ROUTES.followUpsToday },
  { key: 'upcoming', title: 'Upcoming', color: 'var(--crm-info-solid)', empty: 'No upcoming tasks.', more: ROUTES.followUpsUpcoming },
  { key: 'completed', title: 'Completed', color: 'var(--crm-success-solid)', empty: 'No completed tasks yet.', more: ROUTES.followUpsCompleted },
];

function BoardCard({ task: f, column, movable, onDragStart, onDragEnd, onAction }) {
  return (
    <li className={`crm-board-card${movable ? ' is-movable' : ''}`} draggable={movable} onDragStart={movable ? () => onDragStart({ task: f, from: column }) : undefined} onDragEnd={onDragEnd}>
      <div className="crm-board-card__top">
        <TypeTile type={f.type} size="sm" title={typeLabel(f.type)} />
        <Link to={followUpDetailPath(f.id)} className="crm-board-card__name crm-grow">
          {titleWithoutType(f.title, f.type)}
        </Link>
        {f.priority && f.priority !== 'normal' ? <PriorityBadge priority={f.priority} /> : null}
      </div>
      <dl className="crm-board-card__facts">
        <div>
          <dt>{f.leadId ? 'Lead' : 'Customer'}</dt>
          <dd>{f.leadId ? <Link to={leadDetailPath(f.leadId)}>{f.leadName}</Link> : (f.customerName ?? '—')}</dd>
        </div>
        <div>
          <dt>{f.status === 'completed' ? 'Completed' : 'Due'}</dt>
          <dd className={column === 'overdue' ? 'crm-danger' : undefined}>{formatDate(f.status === 'completed' ? f.completedAt : f.dueAt) || '—'}</dd>
        </div>
      </dl>
      <div className="crm-board-card__foot">
        <span className="crm-board-card__owner">
          <span aria-hidden="true">
            <UserAvatar user={{ name: f.ownerName ?? 'Unassigned' }} size="1.875rem" />
          </span>
          <span>{f.ownerName ?? 'Unassigned'}</span>
        </span>
        {movable ? (
          <Form.Select
            size="sm"
            className="crm-board-card__move"
            aria-label={`Actions for ${f.title}`}
            value=""
            onChange={(e) => e.target.value && onAction(e.target.value, f)}
          >
            <option value="">Action…</option>
            <option value="complete">Complete</option>
            <option value="reschedule">Reschedule</option>
          </Form.Select>
        ) : null}
      </div>
    </li>
  );
}

function BoardColumn({ column, filters, canManage, dragging, onDragStart, onDragEnd, onDrop, onAction }) {
  const [over, setOver] = useState(false);
  const list = useFollowUps({ bucket: column.key, ...filters, page: 1, limit: PER_COLUMN });
  const items = list.data?.data ?? [];
  const total = list.data?.meta.total ?? 0;
  const from = dragging?.from;
  const accepts = Boolean(dragging) && column.key !== from && column.key !== 'overdue';

  let body;
  if (list.isLoading) body = <LoadingSkeleton count={2} label={`Loading ${column.title.toLowerCase()} tasks`} />;
  else if (list.isError) body = <ErrorState compact onRetry={() => list.refetch()} retrying={list.isFetching} />;
  else if (!items.length) body = <p className="crm-board__empty">{accepts ? 'Drop here.' : column.empty}</p>;
  else {
    body = (
      <ul className="crm-board__cards">
        {items.map((f) => (
          <BoardCard key={f.id} task={f} column={column.key} movable={canManage && f.status === 'pending'} onDragStart={onDragStart} onDragEnd={onDragEnd} onAction={onAction} />
        ))}
      </ul>
    );
  }

  return (
    <section
      role="listitem"
      aria-label={`${column.title}, ${total} tasks`}
      className={`crm-board__col${over && accepts ? ' is-drop-target' : ''}${dragging && !accepts && column.key !== from ? ' is-blocked' : ''}`}
      style={{ '--crm-stage-color': column.color }}
      onDragOver={(e) => {
        if (!dragging || column.key === from) return;
        e.preventDefault(); // Overdue also takes the drop, only to say why it cannot
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onDrop(column.key);
      }}
    >
      <header className="crm-board__head">
        <h2>{column.title}</h2>
        <span className="crm-board__count">{total}</span>
      </header>
      {body}
      {total > items.length ? (
        <Link to={column.more} className="crm-board__more">
          View all {total} in list
        </Link>
      ) : null}
    </section>
  );
}

/**
 * Follow-ups as a board. Dragging a task onto Today or Upcoming opens Reschedule with that day filled in; onto Completed
 * it opens Complete, so an outcome is always recorded. Nothing changes until that dialog is saved.
 */
export function FollowUpBoardPage() {
  const permissions = useAuthStore((s) => s.permissions);
  const canManage = can(permissions, 'followup:manage');
  const canAssign = can(permissions, 'lead:assign');
  const [filters, setFilters] = useState({ search: '', type: '', priority: '', ownerId: '' });
  const [dragging, setDragging] = useState(null); // { task, from }
  const { notice, show, clear } = useNotice();
  const owners = useUserOptions(canAssign);
  const { open, dialogs } = useFollowUpDialogs({ onMessage: show });
  const set = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value }));
  const query = {
    search: filters.search.trim() || undefined,
    type: filters.type || undefined,
    priority: filters.priority || undefined,
    ownerId: filters.ownerId || undefined,
  };

  function drop(target) {
    const moving = dragging;
    setDragging(null);
    if (!moving || target === moving.from) return;
    if (target === 'overdue') show('You cannot move a task to Overdue. It moves there on its own once its due time passes.', 'info');
    else if (target === 'completed') open('complete', moving.task);
    else open('reschedule', { ...moving.task, preset: boardPreset(target, moving.task.dueAt) });
  }

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title="Follow-up board"
        subtitle="Drag a task to reschedule or complete it."
        actions={
          canManage ? (
            <Button as={Link} to={ROUTES.followUpNew} variant="primary" icon={<PlusLg />}>
              New task
            </Button>
          ) : null
        }
      />
      <FollowUpNav />
      <NoticeBanner notice={notice} onClose={clear} />
      <div className="crm-cluster">
        <Form.Control type="search" aria-label="Search follow-ups" placeholder="Search tasks..." value={filters.search} onChange={set('search')} className="crm-fit" />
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
        {canAssign ? (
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
      <div className="crm-board crm-board--fill" role="list" aria-label="Follow-up board">
        {COLUMNS.map((column) => (
          <BoardColumn
            key={column.key}
            column={column}
            filters={query}
            canManage={canManage}
            dragging={dragging}
            onDragStart={setDragging}
            onDragEnd={() => setDragging(null)}
            onDrop={drop}
            onAction={open}
          />
        ))}
      </div>
      {dialogs}
    </div>
  );
}
