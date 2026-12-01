// Single list of URL paths. Always build links from these so a path changes in one place.
export const ROUTES = {
  login: '/login',
  forgotPassword: '/forgot-password',
  resetPassword: '/reset-password',
  verifyEmail: '/verify-email',
  sessionExpired: '/session-expired',
  dashboard: '/',
  leads: '/leads',
  leadCreate: '/leads/new',
  leadDetail: '/leads/:leadId',
  leadImport: '/leads/import',
  leadPipeline: '/leads/pipeline',
  leadAssignment: '/leads/assignment',
  leadCampaigns: '/leads/campaigns',
  followUps: '/follow-ups',
  followUpsMine: '/follow-ups/mine',
  followUpsToday: '/follow-ups/today',
  followUpsUpcoming: '/follow-ups/upcoming',
  followUpsOverdue: '/follow-ups/overdue',
  followUpsCompleted: '/follow-ups/completed',
  followUpsCancelled: '/follow-ups/cancelled',
  followUpCalendar: '/follow-ups/calendar',
  followUpBoard: '/follow-ups/board',
  followUpNew: '/follow-ups/new',
  followUpDetail: '/follow-ups/:followUpId',
  followUpEdit: '/follow-ups/:followUpId/edit',
  templates: '/communications/templates',
  inbox: '/communications/inbox',
  campaigns: '/communications/campaigns',
  campaignNew: '/communications/campaigns/new',
  campaignDetail: '/communications/campaigns/:campaignId',
  campaignEdit: '/communications/campaigns/:campaignId/edit',
  users: '/users',
  userDetail: '/users/:userId',
  teams: '/teams',
  teamDetail: '/teams/:teamId',
  myTeam: '/my-team',
  agents: '/agents',
  agentDetail: '/agents/:agentId',
  roles: '/roles',
  reports: '/reports',
  agentPerformance: '/reports/agents',
  reportCenter: '/reports/center',
  auditLogs: '/audit-logs',
  notifications: '/notifications',
  companySettings: '/settings/company',
  profileSettings: '/settings/profile',
  themeSettings: '/settings/theme',
  websiteSettings: '/settings/website',
  integrations: '/settings/integrations',
  automation: '/automation',
  automationNew: '/automation/new',
  automationEdit: '/automation/:ruleId/edit',
  automationHistory: '/automation/history',
  automationScoring: '/automation/scoring',
  projects: '/projects',
  projectDetail: '/projects/:projectId',
  properties: '/properties',
  propertyDetail: '/properties/:propertyId',
  siteVisits: '/site-visits',
  siteVisitCalendar: '/site-visits/calendar',
  siteVisitSchedule: '/site-visits/schedule',
  siteVisitDetail: '/site-visits/:visitId',
  bookings: '/bookings',
  bookingDetail: '/bookings/:bookingId',
  payments: '/payments',
  installments: '/payments/installments',
  companies: '/companies', // old address of the Super Admin console; redirects to superAdmin
  superAdmin: '/super-admin',
  forbidden: '/403',
  notFound: '*',
};

/** Company settings with an optional tab deep-link (`general`, `pipeline`, `reasons`, `sources`, `assignment`). */
export function companySettingsPath(tab) {
  if (!tab) return ROUTES.companySettings;
  return `${ROUTES.companySettings}?tab=${encodeURIComponent(tab)}`;
}

export function followUpDetailPath(followUpId) {
  return `/follow-ups/${followUpId}`;
}

export function followUpEditPath(followUpId) {
  return `/follow-ups/${followUpId}/edit`;
}

export const campaignDetailPath = (campaignId) => `/communications/campaigns/${campaignId}`;
export const campaignEditPath = (campaignId) => `/communications/campaigns/${campaignId}/edit`;

export const automationEditPath = (ruleId) => `/automation/${ruleId}/edit`;

export function leadDetailPath(leadId) {
  return `/leads/${leadId}`;
}

export function agentDetailPath(agentId) {
  return `/agents/${agentId}`;
}

export function teamDetailPath(teamId) {
  return `/teams/${teamId}`;
}

export function userDetailPath(userId) {
  return `/users/${userId}`;
}

export function projectDetailPath(projectId) {
  return `/projects/${projectId}`;
}

export function propertyDetailPath(propertyId) {
  return `/properties/${propertyId}`;
}

export function siteVisitDetailPath(visitId) {
  return `/site-visits/${visitId}`;
}

export function bookingDetailPath(bookingId) {
  return `/bookings/${bookingId}`;
}
