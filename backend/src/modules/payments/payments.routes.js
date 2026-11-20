import { Router } from 'express';
import { idParams } from '../../helpers/common.validator.js';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { AppError } from '../../utils/AppError.js';
import { requirePermission } from '../../middlewares/permission.middleware.js';
import { hasPermission } from '../../helpers/permissions.helper.js';
import { validate } from '../../middlewares/validate.middleware.js';
import * as controller from './payments.controller.js';
import {
  listInstalmentsQuery,
  listTransactionsQuery,
  reasonBody,
  transactionBody,
  transactionParams,
  updateInstalmentBody,
} from './payments.validator.js';

// Mounted at /api/v1/payments (see routes/index.js). Instalments of one booking live under /bookings/:id/payments.
const router = Router();
router.use(requireAuth);

/** Receiving money needs `payment:record`; refunds are approval-level and need `payment:approve`. */
function requireTransactionPermission(req, res, next) {
  const needed = req.body?.kind === 'refund' ? 'payment:approve' : 'payment:record';
  if (!hasPermission(req.permissions, needed)) {
    return next(new AppError('You do not have permission to perform this action', { status: 403, code: 'FORBIDDEN', details: { required: [needed] } }));
  }
  return next();
}

// GET /api/v1/payments/transactions: payment and refund history (kind, booking, date range), newest first
router.get('/transactions', requirePermission('payment:view'), validate({ query: listTransactionsQuery }), controller.transactions);
// GET /api/v1/payments: all instalments in scope (status incl. overdue, booking, agent, due-date range)
router.get('/', requirePermission('payment:view'), validate({ query: listInstalmentsQuery }), controller.list);
// GET /api/v1/payments/summary: overdue, due in 30 days, collected in 30 days
router.get('/summary', requirePermission('payment:view'), controller.summary);
// PATCH /api/v1/payments/:id: edit an instalment that has no money against it
router.patch('/:id', requirePermission('payment:record'), validate({ params: idParams, body: updateInstalmentBody }), controller.update);
// POST /api/v1/payments/:id/transactions: record a payment (payment:record) or refund (payment:approve)
router.post('/:id/transactions', validate({ params: idParams, body: transactionBody }), requireTransactionPermission, controller.addTransaction);
// POST /api/v1/payments/:id/transactions/:transactionId/void: correct a mistake (never deleted)
router.post('/:id/transactions/:transactionId/void', requirePermission('payment:approve'), validate({ params: transactionParams, body: reasonBody }), controller.voidTransaction);
// GET /api/v1/payments/:id/transactions/:transactionId/receipt: receipt PDF (also for voided ones, marked VOID)
router.get('/:id/transactions/:transactionId/receipt', requirePermission('payment:view'), validate({ params: transactionParams }), controller.receipt);
// POST /api/v1/payments/:id/waive: write off the unpaid balance
router.post('/:id/waive', requirePermission('payment:approve'), validate({ params: idParams, body: reasonBody }), controller.waive);

export default router;
