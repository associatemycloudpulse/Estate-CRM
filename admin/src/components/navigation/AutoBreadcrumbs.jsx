import { useLocation } from 'react-router-dom';
import { Breadcrumbs } from '@/components/ui/Breadcrumbs';
import { ROUTES } from '@/constants/routePaths';

/** Readable names for URL segments. Anything not listed (such as a record id) becomes "Details". */
const LABELS = {
  leads: 'Leads',
  new: 'New',
  import: 'Import',
  pipeline: 'Pipeline',
  assignment: 'Lead Distribution',
  'follow-ups': 'Follow-ups',
  calendar: 'Calendar',
  communications: 'Communications',
  inbox: 'Inbox',
  templates: 'Templates',
  users: 'Users',
  teams: 'Teams',
  roles: 'Roles',
  reports: 'Reports',
  agents: 'Agent performance',
  center: 'Report center',
  'audit-logs': 'Audit logs',
  notifications: 'Notifications',
  settings: 'Settings',
  company: 'Company',
  profile: 'Profile',
  website: 'Website',
  integrations: 'Integrations',
  projects: 'Projects',
  properties: 'Properties',
  'site-visits': 'Site visits',
  schedule: 'Agent schedule',
  bookings: 'Bookings',
  payments: 'Payments',
  installments: 'Instalments',
  companies: 'Companies',
};

/** Paths that have a page of their own, so a crumb for them can be a link (e.g. /settings has none, so it is plain text). */
const PAGES = new Set(Object.values(ROUTES).filter((path) => !path.includes(':') && path !== '*'));

const labelFor = (segment) => LABELS[segment] ?? 'Details';

/** Builds the trail from the current URL: Home › Leads › Details. Hidden on the dashboard itself. */
export function AutoBreadcrumbs() {
  const { pathname } = useLocation();
  const segments = pathname.split('/').filter(Boolean);
  if (!segments.length) return null;

  const items = [{ label: 'Home', to: ROUTES.dashboard }];
  segments.forEach((segment, index) => {
    const path = `/${segments.slice(0, index + 1).join('/')}`;
    const last = index === segments.length - 1;
    items.push(last || !PAGES.has(path) ? { label: labelFor(segment) } : { label: labelFor(segment), to: path });
  });
  return <Breadcrumbs items={items} className="crm-shell__crumbs" />;
}
