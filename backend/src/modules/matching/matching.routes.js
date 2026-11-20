import { Router } from 'express';
import { idParams } from '../../helpers/common.validator.js';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requirePermission } from '../../middlewares/permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { loadLead } from '../leads/lead.shared.js';
import { matchPropertiesForLead } from './property-match.service.js';

// Mounted at /api/v1/matching (see routes/index.js).
const router = Router();
router.use(requireAuth);

// GET /api/v1/matching/leads/:id: available properties that fit the lead, with match percentage, reasons and live price.
// Read-only: it never reserves or changes a unit.
router.get(
  '/leads/:id',
  requirePermission('lead:view', 'property:view'),
  validate({ params: idParams }),
  asyncHandler(async (req, res) => {
    const lead = await loadLead(req, req.params.id, { populate: false });
    res.json({ data: await matchPropertiesForLead({ companyId: req.companyId, lead: lead.toObject() }) });
  }),
);

export default router;
