import { Router } from 'express';
import { z } from 'zod';
import { idParams } from '../../helpers/common.validator.js';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requirePermission } from '../../middlewares/permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import * as scoring from './lead-score.service.js';
import { SCORE_FACTOR_KEYS } from './scoring.constants.js';

// Mounted at /api/v1/scoring (see routes/index.js).
const router = Router();
router.use(requireAuth);

const configBody = z
  .object({
    weights: z.object(Object.fromEntries(SCORE_FACTOR_KEYS.map((key) => [key, z.number().int().min(0).max(100).optional()]))).strict(),
    mediumMin: z.number().int().min(1).max(99),
    highMin: z.number().int().min(2).max(100),
  })
  .strict();

// GET /api/v1/scoring/config: factor weights and the High / Medium thresholds
router.get('/config', requirePermission('automation:view'), asyncHandler(async (req, res) => res.json({ data: await scoring.getScoringConfig({ req }) })));
// PUT /api/v1/scoring/config: change the factor weights and thresholds (advisory score only)
router.put('/config', requirePermission('automation:manage'), validate({ body: configBody }), asyncHandler(async (req, res) => res.json({ data: await scoring.updateScoringConfig({ req, body: req.body }) })));
// GET /api/v1/scoring/leads/:id: the lead's advisory score with its factors (recalculated when stale)
router.get('/leads/:id', requirePermission('lead:view'), validate({ params: idParams }), asyncHandler(async (req, res) => res.json({ data: await scoring.getLeadScore({ req, id: req.params.id }) })));
// POST /api/v1/scoring/leads/:id/refresh: recalculate the score now
router.post('/leads/:id/refresh', requirePermission('lead:view'), validate({ params: idParams }), asyncHandler(async (req, res) => res.json({ data: await scoring.getLeadScore({ req, id: req.params.id, refresh: true }) })));

export default router;
