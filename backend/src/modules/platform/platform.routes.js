import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requireFileLimitsAccess } from '../../middlewares/super-admin.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { platformLimits, updateFileLimits } from './platform.service.js';
import { updateLimitsBody } from './platform.validator.js';

// Mounted at /api/v1/platform (see routes/index.js).
const router = Router();
router.use(requireAuth);

// GET /api/v1/platform/limits: this company's files and audit trail limits (readable by everyone signed in)
router.get('/limits', asyncHandler(async (req, res) => res.json({ data: await platformLimits(req.companyId) })));
// PATCH /api/v1/platform/limits: Super Admin and Admin only
router.patch(
  '/limits',
  requireFileLimitsAccess,
  validate({ body: updateLimitsBody }),
  asyncHandler(async (req, res) => res.json({ data: await updateFileLimits({ req, body: req.body }) })),
);

export default router;
