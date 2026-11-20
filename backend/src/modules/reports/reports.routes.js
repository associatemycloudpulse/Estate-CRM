import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requirePermission } from '../../middlewares/permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import * as controller from './reports.controller.js';
import { exportQuery, reportQuery } from './report-base.js';
import { rangeQuery } from './reports.validator.js';

// Mounted at /api/v1/reports (see routes/index.js). Everything needs `report:view`.
const router = Router();
router.use(requireAuth, requirePermission('report:view'));

router.get('/summary', validate({ query: rangeQuery }), controller.summary); // GET /api/v1/reports/summary
router.get('/campaigns', requirePermission('campaign:view'), validate({ query: rangeQuery }), controller.campaigns); // GET /api/v1/reports/campaigns: campaign results and revenue
router.get('/insights', validate({ query: rangeQuery }), controller.insights); // GET /api/v1/reports/insights: revenue, follow-up activity, targets, locations
router.get('/agents', validate({ query: rangeQuery }), controller.agents); // GET /api/v1/reports/agents[?format=csv]

// Reports hub: every endpoint takes a period (today / week / month / year / custom) and agent, team, project, source and
// campaign filters, and compares with the previous equivalent period. Sections of a report that need another module's
// permission (payments, bookings, site visits, inventory) come back null for roles without it.
router.get('/leads', validate({ query: reportQuery }), controller.leadsReport); // GET /api/v1/reports/leads
router.get('/leads/list', validate({ query: reportQuery }), controller.leadsReportList); // GET /api/v1/reports/leads/list: the records behind the numbers
router.get('/team', validate({ query: reportQuery }), controller.teamReport); // GET /api/v1/reports/team
router.get('/estate', validate({ query: reportQuery }), controller.estateReport); // GET /api/v1/reports/estate
router.get('/marketing', validate({ query: reportQuery }), controller.marketingReport); // GET /api/v1/reports/marketing
router.get('/conversion', validate({ query: reportQuery }), controller.conversionReport); // GET /api/v1/reports/conversion
// Exports need the export permission as well as report access, and are written to the audit log.
router.get('/export', requirePermission('lead:export'), validate({ query: exportQuery }), controller.exportReport); // GET /api/v1/reports/export?report=&format=

export default router;
