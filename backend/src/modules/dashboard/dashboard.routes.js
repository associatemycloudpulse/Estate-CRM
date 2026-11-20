import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requirePermission } from '../../middlewares/permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import * as controller from './dashboard.controller.js';
import { overviewQuery } from './dashboard.validator.js';

// Mounted at /api/v1/dashboard (see routes/index.js).
const router = Router();
router.use(requireAuth);

router.get('/', requirePermission('dashboard:view'), controller.getDashboard); // GET /api/v1/dashboard

// GET /api/v1/dashboard/overview: period, filters (agent / team / source) and comparison with the previous period
router.get('/overview', requirePermission('dashboard:view'), validate({ query: overviewQuery }), controller.getOverview);

// GET /api/v1/dashboard/sections: the lists under the charts, with the same period and filters
router.get('/sections', requirePermission('dashboard:view'), validate({ query: overviewQuery }), controller.getSections);

export default router;
