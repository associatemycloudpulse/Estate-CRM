import { Router } from 'express';
import { idParams } from '../../helpers/common.validator.js';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requireAnyPermission, requirePermission } from '../../middlewares/permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { instalmentBody } from '../payments/payments.validator.js';
import * as controller from './bookings.controller.js';
import {
  cancelBody,
  cancelRequestBody,
  createBookingBody,
  dealStageBody,
  extendBody,
  listBookingsQuery,
  rejectBody,
  updateBookingBody,
  verificationBody,
} from './bookings.validator.js';

// Mounted at /api/v1/bookings (see routes/index.js).
const router = Router();
router.use(requireAuth);
const params = validate({ params: idParams });

// GET /api/v1/bookings: list (status, payment status, deal stage, lead, property, agent, date range, search)
router.get('/', requirePermission('booking:view'), validate({ query: listBookingsQuery }), controller.list);
// POST /api/v1/bookings: reserve a unit for a lead
router.post('/', requirePermission('booking:create'), validate({ body: createBookingBody }), controller.create);
// GET /api/v1/bookings/summary: counts, expiring holds and pending approvals
router.get('/summary', requirePermission('booking:view'), controller.summary);
// GET /api/v1/bookings/:id
router.get('/:id', requirePermission('booking:view'), params, controller.get);
// PATCH /api/v1/bookings/:id: edit notes or the selling agent of an open booking
router.patch('/:id', requirePermission('booking:create'), validate({ params: idParams, body: updateBookingBody }), controller.update);
// GET /api/v1/bookings/:id/history: deal history (booking events and payments, newest first)
router.get('/:id/history', requirePermission('booking:view'), params, controller.history);

// POST /api/v1/bookings/:id/approve-discount: a different person approves a discount above the threshold
router.post('/:id/approve-discount', requirePermission('booking:approve'), params, controller.approveDiscount);
// POST /api/v1/bookings/:id/extend: lengthen the reservation hold
router.post('/:id/extend', requirePermission('booking:confirm'), validate({ params: idParams, body: extendBody }), controller.extend);
// POST /api/v1/bookings/:id/confirm: confirm the booking (unit becomes Booked, lead becomes Won)
router.post('/:id/confirm', requirePermission('booking:confirm'), params, controller.confirm);
// POST /api/v1/bookings/:id/cancel: withdraw a reserved (unconfirmed) booking
router.post('/:id/cancel', requirePermission('booking:cancel'), validate({ params: idParams, body: cancelBody }), controller.cancel);
// POST /api/v1/bookings/:id/cancel-request | /cancel-approve | /cancel-reject: two-person cancellation of a confirmed booking
router.post('/:id/cancel-request', requirePermission('booking:cancel'), validate({ params: idParams, body: cancelRequestBody }), controller.requestCancellation);
router.post('/:id/cancel-approve', requirePermission('booking:approve'), params, controller.approveCancellation);
router.post('/:id/cancel-reject', requirePermission('booking:approve'), validate({ params: idParams, body: rejectBody }), controller.rejectCancellation);
// PATCH /api/v1/bookings/:id/verification: agreement and document verification
router.patch('/:id/verification', requirePermission('booking:approve'), validate({ params: idParams, body: verificationBody }), controller.verification);
// POST /api/v1/bookings/:id/deal-stage: move the deal one step forward (closing has guards)
router.post('/:id/deal-stage', requirePermission('booking:confirm'), validate({ params: idParams, body: dealStageBody }), controller.dealStage);

// GET|POST /api/v1/bookings/:id/payments: the instalment plan of this booking
router.get('/:id/payments', requireAnyPermission('payment:view', 'booking:view'), params, controller.listPayments);
router.post('/:id/payments', requirePermission('payment:record'), validate({ params: idParams, body: instalmentBody }), controller.addPayment);

export default router;
