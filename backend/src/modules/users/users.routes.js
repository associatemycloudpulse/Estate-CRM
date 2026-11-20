import { Router } from 'express';
import * as controller from './users.controller.js';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requireAnyPermission, requirePermission } from '../../middlewares/permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { idParams } from '../../helpers/common.validator.js';
import { loginHistoryQuery, sessionParams } from '../auth/auth.validator.js';
import {
  createUserBody,
  listUsersQuery,
  resetPasswordBody,
  setStatusBody,
  updateUserBody,
} from './users.validator.js';

// Mounted at /api/v1/users (see routes/index.js).
const router = Router();
router.use(requireAuth);

// GET /api/v1/users: list staff users (filters + pagination)
router.get('/', requirePermission('user:view'), validate({ query: listUsersQuery }), controller.list);
// POST /api/v1/users: create a staff user
router.post('/', requirePermission('user:manage'), validate({ body: createUserBody }), controller.create);
// GET /api/v1/users/options: lightweight user list for pickers (assignees, owners)
router.get('/options', requireAnyPermission('user:view', 'user:manage', 'lead:assign', 'project:manage'), controller.options);
// GET /api/v1/users/:id: single user detail
router.get('/:id', requirePermission('user:view'), validate({ params: idParams }), controller.get);
// PATCH /api/v1/users/:id: update user (name, role, team, ...)
router.patch(
  '/:id',
  requirePermission('user:manage'),
  validate({ params: idParams, body: updateUserBody }),
  controller.update,
);
// POST /api/v1/users/:id/status: activate / deactivate a user
router.post(
  '/:id/status',
  requirePermission('user:manage'),
  validate({ params: idParams, body: setStatusBody }),
  controller.setStatus,
);
// POST /api/v1/users/:id/reset-password: admin sets a new password for a user
router.post(
  '/:id/reset-password',
  requirePermission('user:manage'),
  validate({ params: idParams, body: resetPasswordBody }),
  controller.resetPassword,
);

// Sessions and sign-in history of any user in the company (needs user:manage: this is security data).
// GET /api/v1/users/:id/sessions: active sessions
router.get('/:id/sessions', requirePermission('user:manage'), validate({ params: idParams }), controller.listSessions);
// POST /api/v1/users/:id/sessions/revoke-all: sign the user out everywhere
router.post('/:id/sessions/revoke-all', requirePermission('user:manage'), validate({ params: idParams }), controller.revokeAllSessions);
// DELETE /api/v1/users/:id/sessions/:sessionId: sign out one device
router.delete(
  '/:id/sessions/:sessionId',
  requirePermission('user:manage'),
  validate({ params: idParams.extend(sessionParams.shape) }),
  controller.revokeSession,
);
// GET /api/v1/users/:id/login-history: sign-in attempts
router.get('/:id/login-history', requirePermission('user:manage'), validate({ params: idParams, query: loginHistoryQuery }), controller.loginHistory);

// POST /api/v1/users/:id/send-verification: email the user a new verification link
router.post('/:id/send-verification', requirePermission('user:manage'), validate({ params: idParams }), controller.sendVerification);

export default router;
