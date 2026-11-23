import { useState } from 'react';
import Dropdown from 'react-bootstrap/Dropdown';
import { Bell, Clock } from 'react-bootstrap-icons';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui';
import './NotificationBell.css';
import { ROUTES } from '@/constants/routePaths';
import { notificationTarget } from '@/features/notifications/notificationLink';
import {
  useMarkAllRead,
  useMarkRead,
  useNotifications,
  useUnreadCount,
} from '@/features/notifications/hooks/useNotifications';
import { can } from '@/lib/permissions/can';
import { formatDate } from '@/lib/utils/format';
import { useAuthStore } from '@/store/auth.store';

/**
 * Header bell: unread badge and the latest UNREAD notifications. A message leaves the list the moment it is opened (it
 * is then under "Read" on the Notifications page). Updated live through Socket.IO.
 */
export function NotificationBell() {
  const navigate = useNavigate();
  const [show, setShow] = useState(false);
  const permissions = useAuthStore((s) => s.permissions);
  const allowed = can(permissions, 'notification:view');
  const unread = useUnreadCount(allowed);
  const latest = useNotifications({ page: 1, limit: 6, unread: true }, { enabled: allowed });
  const markRead = useMarkRead();
  const markAll = useMarkAllRead();

  if (!allowed) return null;
  const count = unread.data ?? 0;
  const items = latest.data?.data ?? [];

  function open(notification) {
    if (!notification.read) markRead.mutate(notification.id);
    const target = notificationTarget(notification);
    setShow(false); // close the popup as soon as a message is opened
    if (target) navigate(target);
  }

  return (
    <Dropdown align="end" show={show} onToggle={(next) => setShow(next)}>
      <Dropdown.Toggle
        variant="ghost"
        className="crm-icon-button crm-relative"
        aria-label={count ? `Notifications, ${count} unread` : 'Notifications'}
      >
        <Bell aria-hidden="true" />
        {count ? (
          <span
            className="badge crm-bell__badge"
            aria-hidden="true"
          >
            {count > 99 ? '99+' : count}
          </span>
        ) : null}
      </Dropdown.Toggle>
      <Dropdown.Menu className="crm-bell__menu">
        <div className="crm-bell__head">
          <strong>Notifications</strong>
          <Button size="sm" variant="link" className="crm-btn-bare" disabled={!count} onClick={() => markAll.mutate()}>
            Mark all read
          </Button>
        </div>
        {latest.isLoading ? (
          <p className="crm-pad crm-muted crm-flush">Loading…</p>
        ) : latest.isError ? (
          <p className="crm-bell__error">Could not load notifications.</p>
        ) : items.length === 0 ? (
          <p className="crm-pad crm-muted crm-flush">You are all caught up.</p>
        ) : (
          <ul className="crm-list crm-bell__list">
            {items.map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  className={`dropdown-item crm-bell__item${n.read ? '' : ' is-unread'}`}
                  onClick={() => open(n)}
                >
                  <span className="crm-bell__top">
                    <span className="crm-bell__title">{n.title}</span>
                    <span className={`crm-bell__state${n.read ? '' : ' is-new'}`}>{n.read ? 'Read' : 'New'}</span>
                  </span>
                  {n.body ? <span className="crm-bell__body">{n.body}</span> : null}
                  <span className="crm-bell__time">
                    <Clock aria-hidden="true" />
                    {formatDate(n.createdAt)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="crm-bell__foot">
          <Button
            size="sm"
            variant="link"
            onClick={() => {
              setShow(false);
              navigate(ROUTES.notifications);
            }}
          >
            View all notifications
          </Button>
        </div>
      </Dropdown.Menu>
    </Dropdown>
  );
}
