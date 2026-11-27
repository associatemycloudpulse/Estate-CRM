import { Router } from 'express';
import automationRoutes from '../modules/automation/automation.routes.js';
import matchingRoutes from '../modules/matching/matching.routes.js';
import platformRoutes from '../modules/platform/platform.routes.js';
import scoringRoutes from '../modules/scoring/scoring.routes.js';
import adSpendRoutes from '../modules/ad-spend/ad-spend.routes.js';
import auditLogsRoutes from '../modules/audit-logs/audit-logs.routes.js';
import authRoutes from '../modules/auth/auth.routes.js';
import bookingsRoutes from '../modules/bookings/bookings.routes.js';
import dashboardRoutes from '../modules/dashboard/dashboard.routes.js';
import followUpsRoutes from '../modules/follow-ups/follow-ups.routes.js';
import campaignsRoutes from '../modules/campaigns/campaigns.routes.js';
import leadCampaignsRoutes from '../modules/lead-campaigns/lead-campaigns.routes.js';
import unsubscribeRoutes from '../modules/campaigns/unsubscribe.routes.js';
import communicationsRoutes from '../modules/communications/communications.routes.js';
import webhooksRoutes from '../modules/integrations/webhooks.routes.js';
import healthRoutes from '../modules/health/health.routes.js';
import integrationsRoutes from '../modules/integrations/integrations.routes.js';
import leadsRoutes from '../modules/leads/leads.routes.js';
import { bookingDocumentsRouter, customerDocumentsRouter, paymentDocumentsRouter, projectDocumentsRouter, projectPhotosRouter, propertyPhotosRouter, siteVisitDocumentsRouter } from '../modules/media/media.routes.js';
import filesRoutes from '../modules/media/files.routes.js';
import notificationsRoutes from '../modules/notifications/notifications.routes.js';
import paymentsRoutes from '../modules/payments/payments.routes.js';
import projectsRoutes from '../modules/projects/projects.routes.js';
import propertiesRoutes from '../modules/properties/properties.routes.js';
import reportsRoutes from '../modules/reports/reports.routes.js';
import rolesRoutes from '../modules/roles/roles.routes.js';
import settingsRoutes from '../modules/settings/settings.routes.js';
import siteVisitsRoutes from '../modules/site-visits/site-visits.routes.js';
import teamsRoutes from '../modules/teams/teams.routes.js';
import usersRoutes from '../modules/users/users.routes.js';
import superAdminRoutes from '../modules/super-admin/super-admin.routes.js';
import agentsRoutes from '../modules/agents/agents.routes.js';

/**
 * API root router (mounted at /api/v1 by app.js).
 * Only mounts module routers: all endpoint logic lives in `modules/<name>/`.
 * Phase 2/3 modules (projects, properties, site-visits, bookings, payments,
 * communications, integrations, public, website) are mounted here when built.
 */
const router = Router();

router.use('/health', healthRoutes); // liveness (/health) and database (/health/db) probes

router.use('/auth', authRoutes); // login, refresh, profile, password flows
router.use('/users', usersRoutes); // staff accounts
router.use('/super-admin', superAdminRoutes); // Super Admin controls: restrict Admin, module switches, user limit
router.use('/roles', rolesRoutes); // roles + permission catalogue
router.use('/teams', teamsRoutes); // teams and members
router.use('/agents', agentsRoutes); // agent workload, performance, availability and assignment history
router.use('/settings', settingsRoutes); // company settings, pipeline, lead sources
router.use('/leads', leadsRoutes); // leads, assignment, pipeline, import, files
router.use('/follow-ups', followUpsRoutes); // follow-up tasks and reminders
router.use('/dashboard', dashboardRoutes); // dashboard metrics
router.use('/ad-spend', adSpendRoutes); // advertising spend per source / campaign, for cost per lead
router.use('/reports', reportsRoutes); // reports and agent performance
router.use('/audit-logs', auditLogsRoutes); // audit trail
router.use('/notifications', notificationsRoutes); // in-app notifications
router.use('/projects/:id/photos', projectPhotosRouter); // project gallery
router.use('/projects/:id/documents', projectDocumentsRouter); // project brochure and floor plans
router.use('/bookings/:id/documents', bookingDocumentsRouter); // booking agreement and proofs
router.use('/properties/:id/photos', propertyPhotosRouter); // property gallery
router.use('/customers/:id/documents', customerDocumentsRouter); // customer files (ID proof, attachments)
router.use('/site-visits/:id/documents', siteVisitDocumentsRouter); // site visit files
router.use('/payments/:id/documents', paymentDocumentsRouter); // proof of payment
router.use('/files', filesRoutes); // company logo, file overview and storage usage
router.use('/projects', projectsRoutes); // projects and their unit stats
router.use('/properties', propertiesRoutes); // inventory, price history, availability
router.use('/site-visits', siteVisitsRoutes); // site visit scheduling and outcomes
router.use('/bookings', bookingsRoutes); // reservations, confirmation, cancellation, deal stages
router.use('/payments', paymentsRoutes); // instalments, receipts, refunds
router.use('/communications', communicationsRoutes); // WhatsApp/email messages, inbox, templates
router.use('/campaigns', campaignsRoutes); // bulk WhatsApp/email campaigns, reports
router.use('/lead-campaigns', leadCampaignsRoutes); // acquisition campaigns leads are attributed to (separate from /campaigns)
router.use('/public/unsubscribe', unsubscribeRoutes); // opt-out link in campaign emails (signed token, no login)
router.use('/webhooks', webhooksRoutes); // provider callbacks (signature / key verified, no login)
router.use('/integrations', integrationsRoutes); // provider settings, credentials, connection tests
router.use('/automation', automationRoutes); // workflow rules, preview / test mode, run history
router.use('/platform', platformRoutes); // file size, quota and retention limits: read by all, changed by Super Admin and Admin
router.use('/scoring', scoringRoutes); // advisory lead score and its settings
router.use('/matching', matchingRoutes); // property matches for a lead (read-only)

export default router;
