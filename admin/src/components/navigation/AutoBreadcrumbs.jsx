import { useLocation } from 'react-router-dom';
import { Breadcrumbs } from '@/components/ui/Breadcrumbs';
import { ROUTES } from '@/constants/routePaths';
import { STATIC_PAGES as PAGES } from '@/lib/navigation/backTarget';

/** Readable names for URL segments. Anything not listed (such as a record id) becomes "Details". */
const LABELS = {
  leads: 'Leads',
  new: 'New',
  import: 'Import',
  pipeline: 'Pipeline',
  assignment: 'Lead Distribution',
  campaigns: 'Campaigns',
  'follow-ups': 'Follow-ups',
  calendar: 'Calendar',
  board: 'Board',
  communications: 'Communications',
  inbox: 'Inbox',
  templates: 'Templates',
  users: 'Users',
  teams: 'Teams',
  'my-team': 'My Team',
  roles: 'Roles & Permissions',
  reports: 'Reports',
  agents: 'Agents',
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
    // Paths whose segment name belongs to another screen.
    const named = { [ROUTES.leadCampaigns]: 'Ad Sources', [ROUTES.agentPerformance]: 'Agent performance' }[path];
    const label = named ?? labelFor(segment);
    items.push(last || !PAGES.has(path) ? { label } : { label, to: path });
  });
  return <Breadcrumbs items={items} className="crm-shell__crumbs" />;
}
