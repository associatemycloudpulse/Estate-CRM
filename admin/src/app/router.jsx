import { Navigate, createBrowserRouter } from 'react-router-dom';
import { GuestRoute, ProtectedRoute } from '@/lib/permissions/ProtectedRoute';
import { AuthLayout } from '@/layouts/AuthLayout';
import { DashboardLayout } from '@/layouts/DashboardLayout';
import { ROUTES } from '@/constants/routePaths';

import { LoginPage } from '@/pages/auth/LoginPage';
import { ForgotPasswordPage } from '@/pages/auth/ForgotPasswordPage';
import { ResetPasswordPage } from '@/pages/auth/ResetPasswordPage';
import { SessionExpiredPage } from '@/pages/auth/SessionExpiredPage';
import { VerifyEmailPage } from '@/pages/auth/VerifyEmailPage';
import { OverviewPage } from '@/pages/dashboard/OverviewPage';
import { LeadListPage } from '@/pages/leads/LeadListPage';
import { LeadCreatePage } from '@/pages/leads/LeadCreatePage';
import { LeadDetailPage } from '@/pages/leads/LeadDetailPage';
import { LeadImportPage } from '@/pages/leads/LeadImportPage';
import { LeadPipelinePage } from '@/pages/leads/LeadPipelinePage';
import { LeadAssignmentPage } from '@/pages/leads/LeadAssignmentPage';
import { FollowUpDetailPage } from '@/pages/follow-ups/FollowUpDetailPage';
import { FollowUpFormPage } from '@/pages/follow-ups/FollowUpFormPage';
import { FollowUpListPage } from '@/pages/follow-ups/FollowUpListPage';
import { FollowUpCalendarPage } from '@/pages/follow-ups/FollowUpCalendarPage';
import { TemplatesPage } from '@/pages/communications/TemplatesPage';
import { InboxPage } from '@/pages/communications/InboxPage';
import { AutomationHistoryPage } from '@/pages/automation/AutomationHistoryPage';
import { AutomationRuleEditorPage } from '@/pages/automation/AutomationRuleEditorPage';
import { AutomationRulesPage } from '@/pages/automation/AutomationRulesPage';
import { AutomationScoringPage } from '@/pages/automation/AutomationScoringPage';
import { CampaignDetailPage } from '@/pages/campaigns/CampaignDetailPage';
import { CampaignEditorPage } from '@/pages/campaigns/CampaignEditorPage';
import { CampaignsPage } from '@/pages/campaigns/CampaignsPage';
import { UsersPage } from '@/pages/users/UsersPage';
import { UserDetailPage } from '@/pages/users/UserDetailPage';
import { TeamsPage } from '@/pages/teams/TeamsPage';
import { TeamDetailPage } from '@/pages/teams/TeamDetailPage';
import { AgentsPage } from '@/pages/agents/AgentsPage';
import { AgentProfilePage } from '@/pages/agents/AgentProfilePage';
import { RolesAndPermissionsPage } from '@/pages/roles/RolesAndPermissionsPage';
import { ReportCenterPage } from '@/pages/reports/ReportCenterPage';
import { ReportsPage } from '@/pages/reports/ReportsPage';
import { AgentPerformancePage } from '@/pages/reports/AgentPerformancePage';
import { AuditLogsPage } from '@/pages/audit-logs/AuditLogsPage';
import { NotificationsPage } from '@/pages/notifications/NotificationsPage';
import { CompanySettingsPage } from '@/pages/settings/CompanySettingsPage';
import { ProfileSettingsPage } from '@/pages/settings/ProfileSettingsPage';
import { WebsiteSettingsPage } from '@/pages/website/WebsiteSettingsPage';
import { ThemeSettingsPage } from '@/pages/settings/ThemeSettingsPage';
import { IntegrationsPage } from '@/pages/settings/IntegrationsPage';
import { ProjectsPage } from '@/pages/projects/ProjectsPage';
import { ProjectDetailPage } from '@/pages/projects/ProjectDetailPage';
import { PropertyInventoryPage } from '@/pages/properties/PropertyInventoryPage';
import { PropertyDetailPage } from '@/pages/properties/PropertyDetailPage';
import { SiteVisitCalendarPage } from '@/pages/site-visits/SiteVisitCalendarPage';
import { SiteVisitDetailPage } from '@/pages/site-visits/SiteVisitDetailPage';
import { SiteVisitSchedulePage } from '@/pages/site-visits/SiteVisitSchedulePage';
import { SiteVisitsPage } from '@/pages/site-visits/SiteVisitsPage';
import { BookingsPage } from '@/pages/bookings/BookingsPage';
import { BookingDetailPage } from '@/pages/bookings/BookingDetailPage';
import { PaymentsPage } from '@/pages/payments/PaymentsPage';
import { InstallmentsPage } from '@/pages/payments/InstallmentsPage';
import { SuperAdminPage } from '@/pages/super-admin/SuperAdminPage';
import { ForbiddenPage } from '@/pages/errors/ForbiddenPage';
import { NotFoundPage } from '@/pages/errors/NotFoundPage';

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
          // Dashboard
          { path: ROUTES.dashboard, element: <ProtectedRoute permission="dashboard:view"><OverviewPage /></ProtectedRoute> },
          // Leads: list, create, import, pipeline board, assignment, detail
          { path: ROUTES.leads, element: <ProtectedRoute permission="lead:view"><LeadListPage /></ProtectedRoute> },
          { path: ROUTES.leadCreate, element: <ProtectedRoute permission="lead:create" leadEntry><LeadCreatePage /></ProtectedRoute> },
          { path: ROUTES.leadImport, element: <ProtectedRoute permission="lead:import" leadEntry><LeadImportPage /></ProtectedRoute> },
          { path: ROUTES.leadPipeline, element: <ProtectedRoute permission="lead:view"><LeadPipelinePage /></ProtectedRoute> },
          { path: ROUTES.leadAssignment, element: <ProtectedRoute permission="lead:assign"><LeadAssignmentPage /></ProtectedRoute> },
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
        ],
      },
    ],
  },
  // Unknown URL -> dashboard
  { path: '*', element: <Navigate to="/" replace /> },
]);
