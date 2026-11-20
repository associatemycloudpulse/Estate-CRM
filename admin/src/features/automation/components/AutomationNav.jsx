import { NavLink } from 'react-router-dom';
import { ROUTES } from '@/constants/routePaths';
import { can } from '@/lib/permissions/can';
import { useAuthStore } from '@/store/auth.store';
import './AutomationNav.css';

/** The three screens of the module: rules, run history and lead scoring settings. */
export function AutomationNav() {
  const permissions = useAuthStore((s) => s.permissions);
  const items = [
    { to: ROUTES.automation, label: 'Rules', end: true },
    { to: ROUTES.automationHistory, label: 'Run history' },
    { to: ROUTES.automationScoring, label: 'Lead scoring' },
  ];
  if (!can(permissions, 'automation:view')) return null;
  return (
    <nav aria-label="Automation sections" className="crm-automation-nav">
      {items.map((item) => (
        <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `crm-automation-nav__link ${isActive ? 'is-active' : ''}`}>
          {item.label}
        </NavLink>
      ))}
    </nav>
  );
}
