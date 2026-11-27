import { useState } from 'react';
import Dropdown from 'react-bootstrap/Dropdown';
import { BoxArrowUpRight, Check2, ThreeDotsVertical, Trash3 } from 'react-bootstrap-icons';
import { useNavigate } from 'react-router-dom';
import { Button, ConfirmDialog, EmptyState, ErrorState, LoadingSkeleton, PageHeader, Pagination, Tabs, FloatingMenu } from '@/components/ui';
import { NotificationIcon } from '@/features/notifications/NotificationIcon';
import { secondaryText } from '@/features/notifications/notificationDisplay';
import { notificationTarget } from '@/features/notifications/notificationLink';
import { useDeleteNotification, useMarkAllRead, useMarkRead, useNotifications, useUnreadCount } from '@/features/notifications/hooks/useNotifications';
import { formatDate } from '@/lib/utils/format';
import './NotificationsPage.css';

const EMPTY = {
  unread: { title: 'You are all caught up', description: 'New reminders, overdue follow-ups and lead assignments will appear here.' },
  read: { title: 'No read notifications yet', description: 'Messages you have opened are kept here.' },
};

function NotificationCard({ n, onOpen, onMarkRead, onDelete }) {
  const detail = secondaryText(n.body);
  const when = formatDate(n.createdAt);
  const target = notificationTarget(n);

  return (
    <li className={`crm-notif ${n.read ? 'is-read' : 'is-unread'}`}>
      <button type="button" className="crm-notif__main" onClick={() => onOpen(n)}>
        <span className="crm-notif__icon" aria-hidden>
          <NotificationIcon type={n.type} />
        </span>
        <span className="crm-notif__text">
          <span className="crm-notif__title">
            {!n.read ? <span className="visually-hidden">Unread: </span> : null}
            {n.title}
          </span>
          <span className="crm-notif__meta">
            {detail}
            {detail && when ? ' · ' : ''}
            {when}
          </span>
        </span>
      </button>
      <div className="crm-notif__side">
        <span className="crm-notif__status">
          <span className="crm-notif__dot" aria-hidden />
          {n.read ? 'Read' : 'Unread'}
        </span>
        <Dropdown align="end" drop="up">
          <Dropdown.Toggle variant="link" className="crm-notif__menu-btn" aria-label={`Actions for ${n.title}`} bsPrefix="btn">
            <ThreeDotsVertical aria-hidden />
          </Dropdown.Toggle>
          <FloatingMenu>
            {target ? (
              <Dropdown.Item onClick={() => onOpen(n)}>
                <BoxArrowUpRight aria-hidden className="crm-notif__item-icon" /> Open
              </Dropdown.Item>
            ) : null}
            {!n.read ? (
              <Dropdown.Item onClick={() => onMarkRead(n.id)}>
                <Check2 aria-hidden className="crm-notif__item-icon" /> Mark as read
              </Dropdown.Item>
            ) : null}
            <Dropdown.Item className="text-danger" onClick={() => onDelete(n)}>
              <Trash3 aria-hidden className="crm-notif__item-icon" /> Delete
            </Dropdown.Item>
          </FloatingMenu>
        </Dropdown>
      </div>
    </li>
  );
}

/**
 * Notifications in two lists: Unread, and Read. Opening a message marks it read: it leaves the Unread list at once
 * (and the bell) and shows up under Read.
 */
export function NotificationsPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState('unread');
  const [page, setPage] = useState({ unread: 1, read: 1 });
  const notifications = useNotifications({ page: page[tab], limit: 20, [tab]: true });
  // The Read tab's count comes from the same list request (first page of Read), so no new endpoint is involved.
  const readList = useNotifications({ page: 1, limit: 20, read: true });
  const unreadCount = useUnreadCount(true);
  const markRead = useMarkRead();
  const markAll = useMarkAllRead();
  const remove = useDeleteNotification();
  const [removing, setRemoving] = useState(null);
  const unread = unreadCount.data ?? 0;
  const readTotal = readList.data?.meta?.total;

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
        <ul className="crm-notif-list" aria-label={tab === 'unread' ? 'Unread notifications' : 'Read notifications'}>
          {notifications.data.data.map((n) => (
            <NotificationCard key={n.id} n={n} onOpen={open} onMarkRead={(id) => markRead.mutate(id)} onDelete={setRemoving} />
          ))}
        </ul>
        <Pagination meta={notifications.data.meta} noun="notifications" onPageChange={(p) => setPage((current) => ({ ...current, [tab]: p }))} className="crm-notif-pagination" />
      </>
    );
  }

  return (
    <div className="crm-stack crm-stack--lg crm-notif-page">
      <div className="crm-stack crm-stack--tight">
        <PageHeader
          title="Notifications"
          titleExtra={
            <span className={`crm-notif-pill${unread ? ' has-unread' : ''}`} aria-live="polite">
              {unread} unread
            </span>
          }
          actions={
            <Button onClick={() => markAll.mutate()} loading={markAll.isPending} disabled={!unread}>
              Mark all as read
            </Button>
          }
        />
        <p className="crm-notif-subtitle">Stay updated with the latest activities and important alerts.</p>
      </div>
      <Tabs
        ariaLabel="Notifications"
        items={[
          { key: 'unread', label: 'Unread', count: unreadCount.data ?? undefined, content: tab === 'unread' ? body : null },
          { key: 'read', label: 'Read', count: readTotal, content: tab === 'read' ? body : null },
        ]}
        activeKey={tab}
        onChange={setTab}
      />
      {removing ? (
        <ConfirmDialog
          title="Delete this notification?"
          description={removing.title}
          confirmText="Delete"
          danger
          onClose={() => setRemoving(null)}
          onConfirm={() => remove.mutateAsync(removing)}
        />
      ) : null}
    </div>
  );
}
