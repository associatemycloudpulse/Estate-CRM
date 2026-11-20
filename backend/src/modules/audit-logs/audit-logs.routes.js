import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requirePermission } from '../../middlewares/permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import * as controller from './audit-logs.controller.js';
import { auditQuery } from './audit-logs.validator.js';

// Mounted at /api/v1/audit-logs (see routes/index.js). Everything needs `audit:view`.
const router = Router();
router.use(requireAuth, requirePermission('audit:view'));

router.get('/', validate({ query: auditQuery }), controller.listAudit); // GET /api/v1/audit-logs
router.get('/actions', controller.auditActions);
// GET /api/v1/audit-logs/export: CSV of the filtered trail (audit:export; the export is recorded in the trail)
router.get('/export', requirePermission('audit:export'), validate({ query: auditQuery }), controller.exportAudit); // GET /api/v1/audit-logs/actions

export default router;
