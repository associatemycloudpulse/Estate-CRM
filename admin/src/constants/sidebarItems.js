import { BarChart, Lightning, Bell, Bullseye, Buildings, Calendar3, CashStack, ClipboardData, CreditCard, FileEarmarkText, Gear, GeoAlt, Globe, GraphUp, House, Inbox, JournalCheck, Kanban, Megaphone, Palette, People, Person, PersonCheck, PersonCircle, PersonLinesFill, ShieldCheck, ShieldLock, Speedometer2, TelephoneForward } from 'react-bootstrap-icons';
import { ROUTES } from './routePaths';

/** Sidebar groups for the staff dashboard. */
export const SIDEBAR_GROUPS = [
  {
    id: 'main',
    label: 'Workspace',
    items: [
      { label: 'Dashboard', icon: Speedometer2, to: ROUTES.dashboard, end: true, permission: 'dashboard:view' },
      { label: 'My Team', icon: PersonLinesFill, to: ROUTES.myTeam, leaderOnly: true },
      { label: 'Inbox', icon: Inbox, to: ROUTES.inbox, permission: 'communication:view' },
      // Leads stays active on detail/import/new, but not on Pipeline, Assignment or Ad Sources (own nav items).
      {
        label: 'Leads',
        icon: People,
        to: ROUTES.leads,
        permission: 'lead:view',
        inactiveWhen: [ROUTES.leadPipeline, ROUTES.leadAssignment, ROUTES.leadCampaigns],
      },
      { label: 'Follow-ups', icon: TelephoneForward, to: ROUTES.followUps, end: true, permission: 'followup:view' },
      { label: 'Pipeline', icon: Kanban, to: ROUTES.leadPipeline, permission: 'lead:view' },
      { label: 'Calendar', icon: Calendar3, to: ROUTES.followUpCalendar, permission: 'followup:view' },
      { label: 'Notifications', icon: Bell, to: ROUTES.notifications, permission: 'notification:view' },
      { label: 'Lead Distribution', icon: PersonCheck, to: ROUTES.leadAssignment, permission: 'lead:assign' },
      { label: 'Ad Sources', icon: Bullseye, to: ROUTES.leadCampaigns, permission: 'campaign:manage' },
      { label: 'Campaigns', icon: Megaphone, to: ROUTES.campaigns, permission: 'campaign:view' },
      { label: 'Automation', icon: Lightning, to: ROUTES.automation, permission: 'automation:view' },
    ],
  },
  {
    id: 'inventory',
    label: 'Inventory',
    items: [
      { label: 'Projects', icon: Buildings, to: ROUTES.projects, permission: 'project:view' },
      { label: 'Properties', icon: House, to: ROUTES.properties, permission: 'property:view' },
      { label: 'Site visits', icon: GeoAlt, to: ROUTES.siteVisits, permission: 'sitevisit:view' },
    ],
  },
  {
    id: 'sales',
    label: 'Sales',
    items: [
      { label: 'Bookings', icon: JournalCheck, to: ROUTES.bookings, permission: 'booking:view' },
      { label: 'Payments', icon: CreditCard, to: ROUTES.payments, permission: 'payment:view', end: true },
      { label: 'Instalments', icon: CashStack, to: ROUTES.installments, permission: 'payment:view' },
    ],
  },
  {
    id: 'config',
    label: 'Settings',
    items: [
      { label: 'Templates', icon: FileEarmarkText, to: ROUTES.templates, permission: 'communication:view' },
      { label: 'Website', icon: Globe, to: ROUTES.websiteSettings },
      { label: 'Profile', icon: PersonCircle, to: ROUTES.profileSettings },
      { label: 'Theme', icon: Palette, to: ROUTES.themeSettings },
      { label: 'Company', icon: Gear, to: ROUTES.companySettings, permission: 'settings:view' },
    ],
  },
  {
    id: 'people',
    label: 'People',
    items: [
      { label: 'Users', icon: Person, to: ROUTES.users, permission: 'user:view' },
      { label: 'Agents', icon: PersonCheck, to: ROUTES.agents, permission: 'user:view' },
      { label: 'Teams', icon: People, to: ROUTES.teams, permission: ['team:view', 'team:manage'], any: true },
      { label: 'Roles & Permissions', icon: ShieldLock, to: ROUTES.roles, permission: ['role:view', 'role:manage'], any: true },
      { label: 'Super admin', icon: ShieldCheck, to: ROUTES.superAdmin, superAdminOnly: true },
    ],
  },
  {
    id: 'insights',
    label: 'Insights',
    items: [
      { label: 'Reports', icon: BarChart, to: ROUTES.reports, end: true, permission: 'report:view' },
      { label: 'Report center', icon: ClipboardData, to: ROUTES.reportCenter, permission: 'report:view' },
      { label: 'Agent performance', icon: GraphUp, to: ROUTES.agentPerformance, permission: 'report:view' },
      { label: 'Audit logs', icon: ClipboardData, to: ROUTES.auditLogs, permission: 'audit:view' },
    ],
  },
];
