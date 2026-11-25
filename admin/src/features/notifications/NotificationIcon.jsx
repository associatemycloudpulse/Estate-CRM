import { Bell } from 'react-bootstrap-icons';
import { ICONS } from './notificationDisplay';

/** The icon for a kind of notification (the bell for anything unknown). */
export function NotificationIcon({ type }) {
  const Icon = ICONS[type] ?? Bell;
  return <Icon aria-hidden />;
}
