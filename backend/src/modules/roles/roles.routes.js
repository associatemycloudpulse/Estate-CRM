import { Router } from 'express';
import * as controller from './roles.controller.js';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requireAnyPermission, requirePermission } from '../../middlewares/permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { idParams } from '../../helpers/common.validator.js';
import { createRoleBody, updateRoleBody } from './roles.validator.js';

// Mounted at /api/v1/roles (see routes/index.js).
const router = Router();
router.use(requireAuth);

// Listing roles is also needed by anyone who can create/edit users (role picker).
const canReadRoles = requireAnyPermission('role:view', 'role:manage', 'user:manage');

// GET /api/v1/roles/permissions: permission catalogue for the role editor
router.get('/permissions', canReadRoles, controller.catalogue);
// GET /api/v1/roles: list roles
router.get('/', canReadRoles, controller.list);
// POST /api/v1/roles: create a role
router.post('/', requirePermission('role:manage'), validate({ body: createRoleBody }), controller.create);
// GET /api/v1/roles/:id: single role with its permissions
router.get('/:id', canReadRoles, validate({ params: idParams }), controller.get);
// PATCH /api/v1/roles/:id: update role name / permissions
router.patch(
  '/:id',
  requirePermission('role:manage'),
  validate({ params: idParams, body: updateRoleBody }),
  controller.update,
);
// DELETE /api/v1/roles/:id: delete a role (blocked while in use)
router.delete('/:id', requirePermission('role:manage'), validate({ params: idParams }), controller.remove);

export default router;
