import { Router } from 'express';
import * as controller from './settings.controller.js';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requireAnyPermission, requirePermission } from '../../middlewares/permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { idParams } from '../../helpers/common.validator.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import * as branches from './branches.service.js';
import * as crmOptions from './crm-options.service.js';
import {
  createBranchBody,
  crmOptionsBody,
  customFieldsBody,
  optionKindParams,
  updateBranchBody,
  createSourceBody,
  lostReasonsBody,
  deleteStageBody,
  pipelineStagesBody,
  updateSettingsBody,
  updateSourceBody,
} from './settings.validator.js';

// Mounted at /api/v1/settings (see routes/index.js).
const router = Router();
router.use(requireAuth);

// Lookups are non-sensitive and needed by every lead screen.
// GET /api/v1/settings/lookups: stages, sources, lost reasons for lead screens
router.get(
  '/lookups',
  requireAnyPermission('lead:view', 'lead:create', 'lead:update', 'lead:assign', 'settings:view'),
  controller.lookups,
);

// GET /api/v1/settings: company settings
router.get('/', requirePermission('settings:view'), controller.get);
// PATCH /api/v1/settings: update company settings
router.patch('/', requirePermission('settings:manage'), validate({ body: updateSettingsBody }), controller.update);
// PUT /api/v1/settings/pipeline-stages: replace pipeline stages
router.put(
  '/pipeline-stages',
  requirePermission('settings:manage'),
  validate({ body: pipelineStagesBody }),
  controller.updateStages,
);
// DELETE /api/v1/settings/pipeline-stages/:key: delete a custom stage (leads in it move to `migrateToKey`)
router.delete(
  '/pipeline-stages/:key',
  requirePermission('settings:manage'),
  validate({ body: deleteStageBody }),
  controller.deleteStage,
);
// PUT /api/v1/settings/lost-reasons: replace lost reasons
router.put(
  '/lost-reasons',
  requirePermission('settings:manage'),
  validate({ body: lostReasonsBody }),
  controller.updateLostReasons,
);

// GET /api/v1/settings/crm-options: labels of lead priorities, property types and follow-up task types
router.get('/crm-options', requirePermission('settings:view'), asyncHandler(async (req, res) => res.json({ data: await crmOptions.getCrmOptions({ req }) })));
// PUT /api/v1/settings/crm-options/:kind: change the labels (and colour / on-off) of one kind; the keys stay fixed
router.put('/crm-options/:kind', requirePermission('settings:manage'), validate({ params: optionKindParams, body: crmOptionsBody }), asyncHandler(async (req, res) => res.json({ data: await crmOptions.saveCrmOptions({ req, kind: req.params.kind, items: req.body.items }) })));
// GET /api/v1/settings/custom-fields: lead custom field definitions
router.get('/custom-fields', requirePermission('settings:view'), asyncHandler(async (req, res) => res.json({ data: await crmOptions.listCustomFields({ req }) })));
// PUT /api/v1/settings/custom-fields: replace the lead custom field definitions (a field is switched off, never removed)
router.put('/custom-fields', requirePermission('settings:manage'), validate({ body: customFieldsBody }), asyncHandler(async (req, res) => res.json({ data: await crmOptions.saveCustomFields({ req, fields: req.body.fields }) })));
// GET /api/v1/settings/branches: the company's branches with their team counts
router.get('/branches', requirePermission('settings:view'), asyncHandler(async (req, res) => res.json({ data: await branches.listBranches({ req }) })));
// POST /api/v1/settings/branches: add a branch
router.post('/branches', requirePermission('settings:manage'), validate({ body: createBranchBody }), asyncHandler(async (req, res) => res.status(201).json({ data: await branches.createBranch({ req, body: req.body }) })));
// PATCH /api/v1/settings/branches/:id: change a branch (or deactivate it)
router.patch('/branches/:id', requirePermission('settings:manage'), validate({ params: idParams, body: updateBranchBody }), asyncHandler(async (req, res) => res.json({ data: await branches.updateBranch({ req, id: req.params.id, body: req.body }) })));
// DELETE /api/v1/settings/branches/:id: delete a branch that has no teams
router.delete('/branches/:id', requirePermission('settings:manage'), validate({ params: idParams }), asyncHandler(async (req, res) => res.json({ data: await branches.deleteBranch({ req, id: req.params.id }) })));

// GET /api/v1/settings/lead-sources: list lead sources
router.get('/lead-sources', requirePermission('settings:view'), controller.listSources);
// POST /api/v1/settings/lead-sources: create a lead source
router.post('/lead-sources', requirePermission('settings:manage'), validate({ body: createSourceBody }), controller.createSource);
// PATCH /api/v1/settings/lead-sources/:id: update a lead source
router.patch(
  '/lead-sources/:id',
  requirePermission('settings:manage'),
  validate({ params: idParams, body: updateSourceBody }),
  controller.updateSource,
);
// DELETE /api/v1/settings/lead-sources/:id: delete a lead source
router.delete(
  '/lead-sources/:id',
  requirePermission('settings:manage'),
  validate({ params: idParams }),
  controller.deleteSource,
);

export default router;
