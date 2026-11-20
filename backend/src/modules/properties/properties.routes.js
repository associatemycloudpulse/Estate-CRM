import { Router } from 'express';
import { idParams } from '../../helpers/common.validator.js';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requireAnyPermission, requirePermission } from '../../middlewares/permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import * as controller from './properties.controller.js';
import {
  changePriceBody,
  createPropertyBody,
  listPropertiesQuery,
  manualStatusBody,
  updatePropertyBody,
} from './properties.validator.js';

// Mounted at /api/v1/properties (see routes/index.js).
const router = Router();
router.use(requireAuth);

// GET /api/v1/properties: inventory list (filters: project, status, type, price, bedrooms, search)
router.get('/', requirePermission('property:view'), validate({ query: listPropertiesQuery }), controller.list);
// POST /api/v1/properties: add a unit or standalone listing
router.post('/', requirePermission('property:manage'), validate({ body: createPropertyBody }), controller.create);
// GET /api/v1/properties/summary: counts and value per status
router.get('/summary', requirePermission('property:view'), controller.summary);
// GET /api/v1/properties/available: bookable units for pickers (also for people who can create bookings)
router.get('/available', requireAnyPermission('property:view', 'booking:create', 'sitevisit:manage'), controller.available);
// GET /api/v1/properties/:id: one property with price history
router.get('/:id', requirePermission('property:view'), validate({ params: idParams }), controller.get);
// PATCH /api/v1/properties/:id: edit details (price and status have their own endpoints)
router.patch('/:id', requirePermission('property:manage'), validate({ params: idParams, body: updatePropertyBody }), controller.update);
// POST /api/v1/properties/:id/price: change list price (appends to price history)
// GET /api/v1/properties/:id/price-history: every price the unit has had, newest first
router.get('/:id/price-history', requirePermission('property:view'), validate({ params: idParams }), controller.priceHistory);
// GET /api/v1/properties/:id/status-history: every availability change, linked to the booking behind it
router.get('/:id/status-history', requirePermission('property:view'), validate({ params: idParams }), controller.statusHistory);
router.post('/:id/price', requirePermission('property:price'), validate({ params: idParams, body: changePriceBody }), controller.changePrice);
// POST /api/v1/properties/:id/status: manual available <-> unavailable only
router.post('/:id/status', requirePermission('property:manage'), validate({ params: idParams, body: manualStatusBody }), controller.setStatus);
// POST /api/v1/properties/:id/archive | /restore
router.post('/:id/archive', requirePermission('property:archive'), validate({ params: idParams }), controller.archive);
router.post('/:id/restore', requirePermission('property:archive'), validate({ params: idParams }), controller.restore);

export default router;
