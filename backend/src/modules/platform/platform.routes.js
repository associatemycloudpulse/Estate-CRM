import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { platformLimits } from './platform.service.js';

// Mounted at /api/v1/platform (see routes/index.js).
const router = Router();
router.use(requireAuth);

// GET /api/v1/platform/limits: the limits the Super Admin set for this company (read-only for everyone else)
router.get('/limits', asyncHandler(async (req, res) => res.json({ data: await platformLimits(req.companyId) })));

export default router;
