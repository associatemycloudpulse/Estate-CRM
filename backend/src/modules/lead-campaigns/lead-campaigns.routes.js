import { Router } from 'express';
import * as controller from './lead-campaigns.controller.js';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requireAnyPermission, requirePermission } from '../../middlewares/permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { idParams } from '../../helpers/common.validator.js';
import { createLeadCampaignBody, listLeadCampaignsQuery, updateLeadCampaignBody } from './lead-campaigns.validator.js';

// Mounted at /api/v1/lead-campaigns. Acquisition campaigns that leads are attributed to; not the WhatsApp / email
// broadcast campaigns (/campaigns).
const router = Router();
router.use(requireAuth);

// GET /api/v1/lead-campaigns: campaigns for pickers (filter by source and status)
router.get('/', requireAnyPermission('lead:create', 'lead:update', 'lead:view'), validate({ query: listLeadCampaignsQuery }), controller.list);
// POST /api/v1/lead-campaigns: add an acquisition campaign
router.post('/', requirePermission('campaign:manage'), validate({ body: createLeadCampaignBody }), controller.create);
// PATCH /api/v1/lead-campaigns/:id: rename, change status or dates
router.patch('/:id', requirePermission('campaign:manage'), validate({ params: idParams, body: updateLeadCampaignBody }), controller.update);

export default router;
