import { Calendar3 } from 'react-bootstrap-icons';
import { NavLink } from 'react-router-dom';
import { ROUTES } from '@/constants/routePaths';
import { useFollowUpCounts } from '@/features/follow-ups/hooks/useFollowUps';
import '@/pages/follow-ups/FollowUpPages.css';

const LINKS = [
  ['All', ROUTES.followUps, 'all'],
  ['My tasks', ROUTES.followUpsMine, 'mine'],
  ['Today', ROUTES.followUpsToday, 'today'],
  ['Upcoming', ROUTES.followUpsUpcoming, 'upcoming'],
  ['Overdue', ROUTES.followUpsOverdue, 'overdue'],
  ['Completed', ROUTES.followUpsCompleted, 'completed'],
  ['Cancelled', ROUTES.followUpsCancelled, 'cancelled'],
  ['Calendar', ROUTES.followUpCalendar, null],
];

/** Links between the follow-up pages, with live counts. Every page of the module shows it. */
export function FollowUpNav() {
  const counts = useFollowUpCounts();
  const c = counts.data?.data;
  return (
    <nav aria-label="Follow-up pages" className="crm-fu-nav">
      {LINKS.map(([label, to, key]) => (
        <NavLink key={to} to={to} end className="crm-fu-nav__link">
          {key ? null : <Calendar3 aria-hidden="true" />}
          {label}
          {key && c?.[key] != null ? <span className={`crm-fu-nav__count${key === 'overdue' && c[key] > 0 ? ' is-danger' : ''}`}>{c[key]}</span> : null}
        </NavLink>
      ))}
    </nav>
  );
}
