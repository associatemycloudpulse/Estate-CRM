import { Router } from 'express';
import { idParams } from '../../helpers/common.validator.js';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requirePermission } from '../../middlewares/permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import * as controller from './campaigns.controller.js';
import { audiencePreviewBody, capacityQuery, createCampaignBody, listCampaignsQuery, outcomesQuery, scheduleBody, testSendBody, updateCampaignBody } from './campaigns.validator.js';

// Mounted at /api/v1/campaigns (see routes/index.js).
const router = Router();
router.use(requireAuth);
const view = requirePermission('campaign:view');
const manage = requirePermission('campaign:manage');
const params = validate({ params: idParams });

// GET /api/v1/campaigns: campaigns, newest first (filters: status, channel)
router.get('/', view, validate({ query: listCampaignsQuery }), controller.list);
// POST /api/v1/campaigns: create a draft
router.post('/', manage, validate({ body: createCampaignBody }), controller.create);
// POST /api/v1/campaigns/audience-preview: how many leads match the filters and how many would really be messaged
router.post('/audience-preview', manage, validate({ body: audiencePreviewBody }), controller.audiencePreview);
// GET /api/v1/campaigns/capacity?channel=: speed, daily room and (Resend) domain state of a channel
router.get('/capacity', manage, validate({ query: capacityQuery }), controller.capacity);
// GET /api/v1/campaigns/:id: one campaign with its progress
router.get('/:id', view, params, controller.get);
// PATCH /api/v1/campaigns/:id: edit a draft
router.patch('/:id', manage, validate({ params: idParams, body: updateCampaignBody }), controller.update);
// DELETE /api/v1/campaigns/:id: delete a draft or a cancelled campaign that sent nothing
router.delete('/:id', manage, params, controller.remove);
// POST /api/v1/campaigns/:id/test-send: one real copy to an address you type (example values; recorded against no lead)
router.post('/:id/test-send', manage, validate({ params: idParams, body: testSendBody }), controller.testSend);
// POST /api/v1/campaigns/:id/start | schedule | unschedule | pause | resume | cancel
router.post('/:id/start', manage, params, controller.start);
router.post('/:id/schedule', manage, validate({ params: idParams, body: scheduleBody }), controller.schedule);
router.post('/:id/unschedule', manage, params, controller.change('unschedule'));
router.post('/:id/pause', manage, params, controller.change('pause'));
router.post('/:id/resume', manage, params, controller.change('resume'));
router.post('/:id/cancel', manage, params, controller.change('cancel'));
// GET /api/v1/campaigns/:id/report: execution, delivery results from the provider, and what the messaged leads did next
router.get('/:id/report', view, params, controller.report);
// GET /api/v1/campaigns/:id/outcomes?kind=failed|skipped: the leads behind the failure and skipped counts
router.get('/:id/outcomes', view, validate({ params: idParams, query: outcomesQuery }), controller.outcomes);

export default router;
