import { Router } from 'express';
import * as controller from './super-admin.controller.js';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requireSuperAdmin } from '../../middlewares/super-admin.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { idParams } from '../../helpers/common.validator.js';
import { restrictionsBody, updateCompanyBody } from './super-admin.validator.js';

// Mounted at /api/v1/super-admin (see routes/index.js). Every route is for the Super Admin only (a role check, because
// Admin also holds `*` by default and these controls exist to limit Admin).
const router = Router();
router.use(requireAuth, requireSuperAdmin);

// GET /api/v1/super-admin/overview: account counts, seat usage, restricted people, recent Super Admin actions
router.get('/overview', controller.overview);
// GET /api/v1/super-admin/modules: the modules (permission groups) that can be switched off
router.get('/modules', controller.modules);
// GET /api/v1/super-admin/admins: Admin accounts and anyone carrying a restriction
router.get('/admins', controller.admins);
// PUT /api/v1/super-admin/users/:id/restrictions: deny permissions and / or make a person read-only
router.put('/users/:id/restrictions', validate({ params: idParams, body: restrictionsBody }), controller.restrict);
// DELETE /api/v1/super-admin/users/:id/restrictions: lift every restriction on a person
router.delete('/users/:id/restrictions', validate({ params: idParams }), controller.lift);
// GET /api/v1/super-admin/company: company profile and controls
router.get('/company', controller.company);
// PATCH /api/v1/super-admin/company: profile, switched-off modules, staff account limit
router.patch('/company', validate({ body: updateCompanyBody }), controller.updateCompany);

export default router;
