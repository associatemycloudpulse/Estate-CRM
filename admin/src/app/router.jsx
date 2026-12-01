import { Navigate, createBrowserRouter } from 'react-router-dom';
import { GuestRoute, ProtectedRoute } from '@/lib/permissions/ProtectedRoute';
import { AuthLayout } from '@/layouts/AuthLayout';
import { DashboardLayout } from '@/layouts/DashboardLayout';
import { ROUTES } from '@/constants/routePaths';
import { lazyPage } from '@/app/lazyPage';
import { PageLoadError } from '@/app/PageLoadError';

import { LoginPage } from '@/pages/auth/LoginPage';

// The sign-in page is in the first download; every other screen arrives when it is first opened.
const ForgotPasswordPage = lazyPage(() => import('@/pages/auth/ForgotPasswordPage'), 'ForgotPasswordPage');
const ResetPasswordPage = lazyPage(() => import('@/pages/auth/ResetPasswordPage'), 'ResetPasswordPage');
const SessionExpiredPage = lazyPage(() => import('@/pages/auth/SessionExpiredPage'), 'SessionExpiredPage');
const VerifyEmailPage = lazyPage(() => import('@/pages/auth/VerifyEmailPage'), 'VerifyEmailPage');
const OverviewPage = lazyPage(() => import('@/pages/dashboard/OverviewPage'), 'OverviewPage');
const LeadListPage = lazyPage(() => import('@/pages/leads/LeadListPage'), 'LeadListPage');
const LeadCreatePage = lazyPage(() => import('@/pages/leads/LeadCreatePage'), 'LeadCreatePage');
const LeadDetailPage = lazyPage(() => import('@/pages/leads/LeadDetailPage'), 'LeadDetailPage');
const LeadImportPage = lazyPage(() => import('@/pages/leads/LeadImportPage'), 'LeadImportPage');
const LeadPipelinePage = lazyPage(() => import('@/pages/leads/LeadPipelinePage'), 'LeadPipelinePage');
const LeadAssignmentPage = lazyPage(() => import('@/pages/leads/LeadAssignmentPage'), 'LeadAssignmentPage');
const LeadCampaignsPage = lazyPage(() => import('@/pages/leads/LeadCampaignsPage'), 'LeadCampaignsPage');
const FollowUpDetailPage = lazyPage(() => import('@/pages/follow-ups/FollowUpDetailPage'), 'FollowUpDetailPage');
const FollowUpFormPage = lazyPage(() => import('@/pages/follow-ups/FollowUpFormPage'), 'FollowUpFormPage');
const FollowUpListPage = lazyPage(() => import('@/pages/follow-ups/FollowUpListPage'), 'FollowUpListPage');
const FollowUpCalendarPage = lazyPage(() => import('@/pages/follow-ups/FollowUpCalendarPage'), 'FollowUpCalendarPage');
const FollowUpBoardPage = lazyPage(() => import('@/pages/follow-ups/FollowUpBoardPage'), 'FollowUpBoardPage');
const TemplatesPage = lazyPage(() => import('@/pages/communications/TemplatesPage'), 'TemplatesPage');
const InboxPage = lazyPage(() => import('@/pages/communications/InboxPage'), 'InboxPage');
const AutomationHistoryPage = lazyPage(() => import('@/pages/automation/AutomationHistoryPage'), 'AutomationHistoryPage');
const AutomationRuleEditorPage = lazyPage(() => import('@/pages/automation/AutomationRuleEditorPage'), 'AutomationRuleEditorPage');
const AutomationRulesPage = lazyPage(() => import('@/pages/automation/AutomationRulesPage'), 'AutomationRulesPage');
const AutomationScoringPage = lazyPage(() => import('@/pages/automation/AutomationScoringPage'), 'AutomationScoringPage');
const CampaignDetailPage = lazyPage(() => import('@/pages/campaigns/CampaignDetailPage'), 'CampaignDetailPage');
const CampaignEditorPage = lazyPage(() => import('@/pages/campaigns/CampaignEditorPage'), 'CampaignEditorPage');
const CampaignsPage = lazyPage(() => import('@/pages/campaigns/CampaignsPage'), 'CampaignsPage');
const UsersPage = lazyPage(() => import('@/pages/users/UsersPage'), 'UsersPage');
const UserDetailPage = lazyPage(() => import('@/pages/users/UserDetailPage'), 'UserDetailPage');
const TeamsPage = lazyPage(() => import('@/pages/teams/TeamsPage'), 'TeamsPage');
const TeamDetailPage = lazyPage(() => import('@/pages/teams/TeamDetailPage'), 'TeamDetailPage');
const MyTeamPage = lazyPage(() => import('@/pages/my-team/MyTeamPage'), 'MyTeamPage');
const AgentsPage = lazyPage(() => import('@/pages/agents/AgentsPage'), 'AgentsPage');
const AgentProfilePage = lazyPage(() => import('@/pages/agents/AgentProfilePage'), 'AgentProfilePage');
const RolesAndPermissionsPage = lazyPage(() => import('@/pages/roles/RolesAndPermissionsPage'), 'RolesAndPermissionsPage');
const ReportCenterPage = lazyPage(() => import('@/pages/reports/ReportCenterPage'), 'ReportCenterPage');
const ReportsPage = lazyPage(() => import('@/pages/reports/ReportsPage'), 'ReportsPage');
const AgentPerformancePage = lazyPage(() => import('@/pages/reports/AgentPerformancePage'), 'AgentPerformancePage');
const AuditLogsPage = lazyPage(() => import('@/pages/audit-logs/AuditLogsPage'), 'AuditLogsPage');
const NotificationsPage = lazyPage(() => import('@/pages/notifications/NotificationsPage'), 'NotificationsPage');
const CompanySettingsPage = lazyPage(() => import('@/pages/settings/CompanySettingsPage'), 'CompanySettingsPage');
const ProfileSettingsPage = lazyPage(() => import('@/pages/settings/ProfileSettingsPage'), 'ProfileSettingsPage');
const WebsiteSettingsPage = lazyPage(() => import('@/pages/website/WebsiteSettingsPage'), 'WebsiteSettingsPage');
const ThemeSettingsPage = lazyPage(() => import('@/pages/settings/ThemeSettingsPage'), 'ThemeSettingsPage');
const IntegrationsPage = lazyPage(() => import('@/pages/settings/IntegrationsPage'), 'IntegrationsPage');
const ProjectsPage = lazyPage(() => import('@/pages/projects/ProjectsPage'), 'ProjectsPage');
const ProjectDetailPage = lazyPage(() => import('@/pages/projects/ProjectDetailPage'), 'ProjectDetailPage');
const PropertyInventoryPage = lazyPage(() => import('@/pages/properties/PropertyInventoryPage'), 'PropertyInventoryPage');
const PropertyDetailPage = lazyPage(() => import('@/pages/properties/PropertyDetailPage'), 'PropertyDetailPage');
const SiteVisitCalendarPage = lazyPage(() => import('@/pages/site-visits/SiteVisitCalendarPage'), 'SiteVisitCalendarPage');
const SiteVisitDetailPage = lazyPage(() => import('@/pages/site-visits/SiteVisitDetailPage'), 'SiteVisitDetailPage');
const SiteVisitSchedulePage = lazyPage(() => import('@/pages/site-visits/SiteVisitSchedulePage'), 'SiteVisitSchedulePage');
const SiteVisitsPage = lazyPage(() => import('@/pages/site-visits/SiteVisitsPage'), 'SiteVisitsPage');
const BookingsPage = lazyPage(() => import('@/pages/bookings/BookingsPage'), 'BookingsPage');
const BookingDetailPage = lazyPage(() => import('@/pages/bookings/BookingDetailPage'), 'BookingDetailPage');
const PaymentsPage = lazyPage(() => import('@/pages/payments/PaymentsPage'), 'PaymentsPage');
const InstallmentsPage = lazyPage(() => import('@/pages/payments/InstallmentsPage'), 'InstallmentsPage');
const SuperAdminPage = lazyPage(() => import('@/pages/super-admin/SuperAdminPage'), 'SuperAdminPage');
const ForbiddenPage = lazyPage(() => import('@/pages/errors/ForbiddenPage'), 'ForbiddenPage');
const NotFoundPage = lazyPage(() => import('@/pages/errors/NotFoundPage'), 'NotFoundPage');

/**
 * Admin route map. Paths live in constants/routePaths.js; screens live in pages/<name>/;
 * logic lives in the matching features/<name>/.
 * <ProtectedRoute permission="x:y"> hides a screen unless the user has that permission.
 */
export const router = createBrowserRouter([
  // Public screens: only for logged-out users (logged-in users are redirected to the dashboard).
  {
    element: <GuestRoute />,
    children: [
      {
        element: <AuthLayout />,
        errorElement: <PageLoadError />,
        children: [
          { path: ROUTES.login, element: <LoginPage /> },
          { path: ROUTES.forgotPassword, element: <ForgotPasswordPage /> },
          { path: ROUTES.resetPassword, element: <ResetPasswordPage /> },
          { path: ROUTES.verifyEmail, element: <VerifyEmailPage /> },
          { path: ROUTES.sessionExpired, element: <SessionExpiredPage /> },
        ],
      },
    ],
  },
  // Staff screens: need login; each screen adds its own permission check.
  {
    element: <ProtectedRoute />,
    children: [
      {
        element: <DashboardLayout />,
        children: [
          // A screen that fails shows its message here, with the sidebar and header still usable.
          { errorElement: <PageLoadError />, children: [
          // Dashboard
          { path: ROUTES.dashboard, element: <ProtectedRoute permission="dashboard:view"><OverviewPage /></ProtectedRoute> },
          // Leads: list, create, import, pipeline board, assignment, detail
          { path: ROUTES.leads, element: <ProtectedRoute permission="lead:view"><LeadListPage /></ProtectedRoute> },
          { path: ROUTES.leadCreate, element: <ProtectedRoute permission="lead:create" leadEntry><LeadCreatePage /></ProtectedRoute> },
          { path: ROUTES.leadImport, element: <ProtectedRoute permission="lead:import" leadEntry><LeadImportPage /></ProtectedRoute> },
          { path: ROUTES.leadPipeline, element: <ProtectedRoute permission="lead:view"><LeadPipelinePage /></ProtectedRoute> },
          { path: ROUTES.leadAssignment, element: <ProtectedRoute permission="lead:assign"><LeadAssignmentPage /></ProtectedRoute> },
          { path: ROUTES.leadCampaigns, element: <ProtectedRoute permission="campaign:manage"><LeadCampaignsPage /></ProtectedRoute> },
          { path: ROUTES.leadDetail, element: <ProtectedRoute permission="lead:view"><LeadDetailPage /></ProtectedRoute> },
          // Follow-ups
          { path: ROUTES.followUps, element: <ProtectedRoute permission="followup:view"><FollowUpListPage bucket="all" /></ProtectedRoute> },
          { path: ROUTES.followUpsMine, element: <ProtectedRoute permission="followup:view"><FollowUpListPage bucket="mine" /></ProtectedRoute> },
          { path: ROUTES.followUpsToday, element: <ProtectedRoute permission="followup:view"><FollowUpListPage bucket="today" /></ProtectedRoute> },
          { path: ROUTES.followUpsUpcoming, element: <ProtectedRoute permission="followup:view"><FollowUpListPage bucket="upcoming" /></ProtectedRoute> },
          { path: ROUTES.followUpsOverdue, element: <ProtectedRoute permission="followup:view"><FollowUpListPage bucket="overdue" /></ProtectedRoute> },
          { path: ROUTES.followUpsCompleted, element: <ProtectedRoute permission="followup:view"><FollowUpListPage bucket="completed" /></ProtectedRoute> },
          { path: ROUTES.followUpsCancelled, element: <ProtectedRoute permission="followup:view"><FollowUpListPage bucket="cancelled" /></ProtectedRoute> },
          { path: ROUTES.followUpNew, element: <ProtectedRoute permission="followup:manage"><FollowUpFormPage mode="create" /></ProtectedRoute> },
          { path: ROUTES.followUpCalendar, element: <ProtectedRoute permission="followup:view"><FollowUpCalendarPage /></ProtectedRoute> },
          { path: ROUTES.followUpBoard, element: <ProtectedRoute permission="followup:view"><FollowUpBoardPage /></ProtectedRoute> },
          { path: ROUTES.followUpEdit, element: <ProtectedRoute permission="followup:manage"><FollowUpFormPage mode="edit" /></ProtectedRoute> },
          { path: ROUTES.followUpDetail, element: <ProtectedRoute permission="followup:view"><FollowUpDetailPage /></ProtectedRoute> },
          // Communications: templates and the inbox
          { path: ROUTES.templates, element: <ProtectedRoute permission="communication:view"><TemplatesPage /></ProtectedRoute> },
          { path: ROUTES.inbox, element: <ProtectedRoute permission="communication:view"><InboxPage /></ProtectedRoute> },
          { path: ROUTES.campaigns, element: <ProtectedRoute permission="campaign:view"><CampaignsPage /></ProtectedRoute> },
          { path: ROUTES.campaignNew, element: <ProtectedRoute permission="campaign:manage"><CampaignEditorPage /></ProtectedRoute> },
          { path: ROUTES.campaignEdit, element: <ProtectedRoute permission="campaign:manage"><CampaignEditorPage /></ProtectedRoute> },
          { path: ROUTES.automation, element: <ProtectedRoute permission="automation:view"><AutomationRulesPage /></ProtectedRoute> },
          { path: ROUTES.automationNew, element: <ProtectedRoute permission="automation:manage"><AutomationRuleEditorPage /></ProtectedRoute> },
          { path: ROUTES.automationEdit, element: <ProtectedRoute permission="automation:manage"><AutomationRuleEditorPage /></ProtectedRoute> },
          { path: ROUTES.automationHistory, element: <ProtectedRoute permission="automation:view"><AutomationHistoryPage /></ProtectedRoute> },
          { path: ROUTES.automationScoring, element: <ProtectedRoute permission="automation:view"><AutomationScoringPage /></ProtectedRoute> },
          { path: ROUTES.campaignDetail, element: <ProtectedRoute permission="campaign:view"><CampaignDetailPage /></ProtectedRoute> },
          // Users, teams, roles
          { path: ROUTES.users, element: <ProtectedRoute permission="user:view"><UsersPage /></ProtectedRoute> },
          { path: ROUTES.userDetail, element: <ProtectedRoute permission="user:view"><UserDetailPage /></ProtectedRoute> },
          { path: ROUTES.teams, element: <ProtectedRoute anyPermission={['team:view', 'team:manage']}><TeamsPage /></ProtectedRoute> },
          { path: ROUTES.teamDetail, element: <ProtectedRoute anyPermission={['team:view', 'team:manage']}><TeamDetailPage /></ProtectedRoute> },
          { path: ROUTES.myTeam, element: <ProtectedRoute teamLeader><MyTeamPage /></ProtectedRoute> },
          { path: ROUTES.agents, element: <ProtectedRoute permission="user:view"><AgentsPage /></ProtectedRoute> },
          { path: ROUTES.agentDetail, element: <ProtectedRoute permission="user:view"><AgentProfilePage /></ProtectedRoute> },
          { path: ROUTES.roles, element: <ProtectedRoute anyPermission={['role:view', 'role:manage']}><RolesAndPermissionsPage /></ProtectedRoute> },
          // Reports, agent performance, audit trail
          { path: ROUTES.reports, element: <ProtectedRoute permission="report:view"><ReportsPage /></ProtectedRoute> },
          { path: ROUTES.reportCenter, element: <ProtectedRoute permission="report:view"><ReportCenterPage /></ProtectedRoute> },
          { path: ROUTES.agentPerformance, element: <ProtectedRoute permission="report:view"><AgentPerformancePage /></ProtectedRoute> },
          { path: ROUTES.auditLogs, element: <ProtectedRoute permission="audit:view"><AuditLogsPage /></ProtectedRoute> },
          // Notifications and settings
          { path: ROUTES.notifications, element: <ProtectedRoute permission="notification:view"><NotificationsPage /></ProtectedRoute> },
          { path: ROUTES.companySettings, element: <ProtectedRoute permission="settings:view"><CompanySettingsPage /></ProtectedRoute> },
          { path: ROUTES.profileSettings, element: <ProfileSettingsPage /> },
          { path: ROUTES.themeSettings, element: <ThemeSettingsPage /> },
          { path: ROUTES.websiteSettings, element: <WebsiteSettingsPage /> },
          { path: ROUTES.integrations, element: <ProtectedRoute permission="integration:manage"><IntegrationsPage /></ProtectedRoute> },
          // Phase 2 placeholders: projects, properties, site visits, bookings, payments, companies
          { path: ROUTES.projects, element: <ProtectedRoute permission="project:view"><ProjectsPage /></ProtectedRoute> },
          { path: ROUTES.projectDetail, element: <ProtectedRoute permission="project:view"><ProjectDetailPage /></ProtectedRoute> },
          { path: ROUTES.properties, element: <ProtectedRoute permission="property:view"><PropertyInventoryPage /></ProtectedRoute> },
          { path: ROUTES.propertyDetail, element: <ProtectedRoute permission="property:view"><PropertyDetailPage /></ProtectedRoute> },
          { path: ROUTES.siteVisits, element: <ProtectedRoute permission="sitevisit:view"><SiteVisitsPage /></ProtectedRoute> },
          { path: ROUTES.siteVisitCalendar, element: <ProtectedRoute permission="sitevisit:view"><SiteVisitCalendarPage /></ProtectedRoute> },
          { path: ROUTES.siteVisitSchedule, element: <ProtectedRoute permission="sitevisit:view"><SiteVisitSchedulePage /></ProtectedRoute> },
          { path: ROUTES.siteVisitDetail, element: <ProtectedRoute permission="sitevisit:view"><SiteVisitDetailPage /></ProtectedRoute> },
          { path: ROUTES.bookings, element: <ProtectedRoute permission="booking:view"><BookingsPage /></ProtectedRoute> },
          { path: ROUTES.bookingDetail, element: <ProtectedRoute permission="booking:view"><BookingDetailPage /></ProtectedRoute> },
          { path: ROUTES.payments, element: <ProtectedRoute permission="payment:view"><PaymentsPage /></ProtectedRoute> },
          { path: ROUTES.installments, element: <ProtectedRoute permission="payment:view"><InstallmentsPage /></ProtectedRoute> },
          { path: ROUTES.superAdmin, element: <ProtectedRoute superAdminOnly><SuperAdminPage /></ProtectedRoute> },
          { path: ROUTES.companies, element: <Navigate to={ROUTES.superAdmin} replace /> },
          // Error screens
          { path: ROUTES.forbidden, element: <ForbiddenPage /> },
          { path: ROUTES.notFound, element: <NotFoundPage /> },
          ] },
        ],
      },
    ],
  },
  // Unknown URL -> dashboard
  { path: '*', element: <Navigate to="/" replace /> },
]);
