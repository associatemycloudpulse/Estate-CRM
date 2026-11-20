import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler.js';
import * as health from './health.service.js';
import { logger } from '../../config/logger.js';

// Mounted at /api/v1/health (see routes/index.js). Public: load balancers and the admin UI call these without a login.
const router = Router();

// GET /api/v1/health: liveness probe (process is up)
router.get('/', (req, res) => {
  res.json({ data: health.liveness() });
});

// GET /api/v1/health/db: database probe; 200 when Mongo answers a ping, 503 when it does not
router.get(
  '/db',
  asyncHandler(async (req, res) => {
    const { error, ...result } = await health.database();
    // The reason (driver text, host names) goes to the log; this route is public and answers only up or down.
    if (error) logger.warn({ err: error }, '[health] database probe failed');
    res.status(result.ok ? 200 : 503).json({ data: result });
  }),
);

export default router;
