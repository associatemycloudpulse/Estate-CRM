import { Router } from 'express';
import { idParams } from '../../helpers/common.validator.js';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requirePermission } from '../../middlewares/permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import * as controller from './site-visits.controller.js';
import { cancelBody, completeBody, createVisitBody, feedbackBody, listVisitsQuery, rangeQuery, rescheduleBody, updateVisitBody } from './site-visits.validator.js';

// Mounted at /api/v1/site-visits (see routes/index.js).
const router = Router();
router.use(requireAuth);

// GET /api/v1/site-visits: list (bucket: today / upcoming / past; filters: status, lead, project, agent, date range)
router.get('/', requirePermission('sitevisit:view'), validate({ query: listVisitsQuery }), controller.list);
// POST /api/v1/site-visits: schedule a visit
router.post('/', requirePermission('sitevisit:manage'), validate({ body: createVisitBody }), controller.create);
// GET /api/v1/site-visits/calendar: visits in a date range (max 62 days) with a per-day summary
router.get('/calendar', requirePermission('sitevisit:view'), validate({ query: rangeQuery }), controller.calendar);
// GET /api/v1/site-visits/schedule: the same range grouped by agent (agent-wise schedule)
router.get('/schedule', requirePermission('sitevisit:view'), validate({ query: rangeQuery }), controller.schedule);
// GET /api/v1/site-visits/:id
router.get('/:id', requirePermission('sitevisit:view'), validate({ params: idParams }), controller.get);
// GET /api/v1/site-visits/:id/history: everything that happened to the visit, newest first
router.get('/:id/history', requirePermission('sitevisit:view'), validate({ params: idParams }), controller.history);
// PATCH /api/v1/site-visits/:id: edit place, purpose, notes, contact or agent
router.patch('/:id', requirePermission('sitevisit:manage'), validate({ params: idParams, body: updateVisitBody }), controller.update);
// PUT /api/v1/site-visits/:id/feedback: save or correct the feedback of a completed visit
router.put('/:id/feedback', requirePermission('sitevisit:manage'), validate({ params: idParams, body: feedbackBody }), controller.feedback);
// POST /api/v1/site-visits/:id/confirm | /reschedule | /cancel | /no-show | /complete: status changes
const manage = requirePermission('sitevisit:manage');
router.post('/:id/confirm', manage, validate({ params: idParams }), controller.confirm);
router.post('/:id/reschedule', manage, validate({ params: idParams, body: rescheduleBody }), controller.reschedule);
router.post('/:id/cancel', manage, validate({ params: idParams, body: cancelBody }), controller.cancel);
router.post('/:id/no-show', manage, validate({ params: idParams }), controller.noShow);
router.post('/:id/complete', manage, validate({ params: idParams, body: completeBody }), controller.complete);

export default router;
