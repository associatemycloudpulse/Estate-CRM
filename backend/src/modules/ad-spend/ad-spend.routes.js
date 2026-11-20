import { Router } from 'express';
import { idParams } from '../../helpers/common.validator.js';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requirePermission } from '../../middlewares/permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import * as controller from './ad-spend.controller.js';
import { campaignsQuery, createSpendBody, listSpendQuery, updateSpendBody } from './ad-spend.validator.js';

// Mounted at /api/v1/ad-spend (see routes/index.js). Anyone who can view reports can read spend; changing it needs adspend:manage.
const router = Router();
router.use(requireAuth);

router.get('/', requirePermission('report:view'), validate({ query: listSpendQuery }), controller.list); // GET /api/v1/ad-spend
router.get('/campaigns', requirePermission('adspend:manage'), validate({ query: campaignsQuery }), controller.campaigns); // GET /api/v1/ad-spend/campaigns: names leads are tagged with
router.post('/', requirePermission('adspend:manage'), validate({ body: createSpendBody }), controller.create); // POST /api/v1/ad-spend
router.patch('/:id', requirePermission('adspend:manage'), validate({ params: idParams, body: updateSpendBody }), controller.update); // PATCH /api/v1/ad-spend/:id
router.delete('/:id', requirePermission('adspend:manage'), validate({ params: idParams }), controller.remove); // DELETE /api/v1/ad-spend/:id

export default router;
