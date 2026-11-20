import { NavLink } from 'react-router-dom';
import { ROUTES } from '@/constants/routePaths';
import '@/pages/follow-ups/FollowUpPages.css';

const LINKS = [
  ['List', ROUTES.siteVisits],
  ['Calendar', ROUTES.siteVisitCalendar],
  ['Agent schedule', ROUTES.siteVisitSchedule],
];

/** Links between the site-visit pages. Every list-style page of the module shows it. */
export function SiteVisitNav() {
  return (
    <nav aria-label="Site visit pages" className="crm-fu-nav">
      {LINKS.map(([label, to]) => (
        <NavLink key={to} to={to} end className="crm-fu-nav__link">
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
