import { useState } from 'react';
import ListGroup from 'react-bootstrap/ListGroup';
import { useNavigate } from 'react-router-dom';
import { Button, EmptyState, ErrorState, LoadingSkeleton, PageHeader, Pagination, Tabs } from '@/components/ui';
import { notificationTarget } from '@/features/notifications/notificationLink';
import { useMarkAllRead, useMarkRead, useNotifications, useUnreadCount } from '@/features/notifications/hooks/useNotifications';
import { formatDate } from '@/lib/utils/format';

const EMPTY = {
  unread: { title: 'You are all caught up', description: 'New reminders, overdue follow-ups and lead assignments will appear here.' },
  read: { title: 'No read notifications yet', description: 'Messages you have opened are kept here.' },
};

/**
 * Notifications in two lists: Unread, and Read. Opening a message marks it read: it leaves the Unread list at once
 * (and the bell) and shows up under Read.
 */
export function NotificationsPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState('unread');
  const [page, setPage] = useState({ unread: 1, read: 1 });
  const notifications = useNotifications({ page: page[tab], limit: 20, [tab]: true });
  const unreadCount = useUnreadCount(true);
  const markRead = useMarkRead();
  const markAll = useMarkAllRead();

  function open(n) {
    if (!n.read) markRead.mutate(n.id);
    const target = notificationTarget(n);
    if (target) navigate(target);
  }

  let body;
  if (notifications.isLoading) {
    body = <LoadingSkeleton count={5} label="Loading notifications" />;
  } else if (notifications.isError) {
    body = (
      <ErrorState
        kind={notifications.error?.status === 403 ? 'forbidden' : 'error'}
        onRetry={() => notifications.refetch()}
        retrying={notifications.isFetching}
      />
    );
  } else if (!notifications.data.data.length) {
    body = <EmptyState title={EMPTY[tab].title} description={EMPTY[tab].description} />;
  } else {
    body = (
      <>
        <ListGroup aria-label={tab === 'unread' ? 'Unread notifications' : 'Read notifications'}>
          {notifications.data.data.map((n) => (
            <ListGroup.Item key={n.id} action onClick={() => open(n)} className="crm-stack crm-stack--tight" variant={n.read ? undefined : 'light'}>
              <span className={n.read ? '' : 'crm-strong'}>
                {!n.read ? <span className="visually-hidden">Unread: </span> : null}
                {n.title}
              </span>
              {n.body ? <span className="crm-small crm-muted">{n.body}</span> : null}
              <span className="crm-small crm-muted">{formatDate(n.createdAt)}</span>
            </ListGroup.Item>
          ))}
        </ListGroup>
        <Pagination meta={notifications.data.meta} onPageChange={(p) => setPage((current) => ({ ...current, [tab]: p }))} className="crm-mt-3" />
      </>
    );
  }

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title="Notifications"
        subtitle="Reminders, overdue follow-ups and assignments."
        actions={
          <Button onClick={() => markAll.mutate()} loading={markAll.isPending} disabled={!unreadCount.data}>
            Mark all as read
          </Button>
        }
      />
      <Tabs
        ariaLabel="Notifications"
        items={[
          { key: 'unread', label: 'Unread', count: unreadCount.data || undefined, content: tab === 'unread' ? body : null },
          { key: 'read', label: 'Read', content: tab === 'read' ? body : null },
        ]}
        activeKey={tab}
        onChange={setTab}
      />
    </div>
  );
}
