import { Router } from 'express';
import { idParams } from '../../helpers/common.validator.js';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requirePermission } from '../../middlewares/permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import * as automation from './automation.service.js';
import { listExecutionsQuery, listRulesQuery, ruleBody, testBody } from './automation.validator.js';

// Mounted at /api/v1/automation (see routes/index.js).
const router = Router();
router.use(requireAuth);

const view = requirePermission('automation:view');
const manage = requirePermission('automation:manage');
const send = (fn, status = 200) => asyncHandler(async (req, res) => res.status(status).json({ data: await fn(req) }));

// GET /api/v1/automation/catalog: the triggers, actions and condition fields a rule can be built from
router.get('/catalog', view, send(() => automation.automationCatalog()));
// GET /api/v1/automation/rules: all rules with their last-7-days run counts
router.get('/rules', view, validate({ query: listRulesQuery }), send((req) => automation.listRules({ req, query: req.validated.query })));
// POST /api/v1/automation/rules: create a rule (always starts switched off)
router.post('/rules', manage, validate({ body: ruleBody }), send((req) => automation.createRule({ req, body: req.body }), 201));
// POST /api/v1/automation/rules/preview: explain an unsaved rule and show which leads it would apply to (changes nothing)
router.post('/rules/preview', manage, validate({ body: ruleBody }), send((req) => automation.previewRule({ req, body: req.body })));
// GET /api/v1/automation/rules/:id: one rule
router.get('/rules/:id', view, validate({ params: idParams }), send((req) => automation.getRule({ req, id: req.params.id })));
// PUT /api/v1/automation/rules/:id: edit a rule (new version, switched off until tested again)
router.put('/rules/:id', manage, validate({ params: idParams, body: ruleBody }), send((req) => automation.updateRule({ req, id: req.params.id, body: req.body })));
// POST /api/v1/automation/rules/:id/enable: switch a tested rule on
router.post('/rules/:id/enable', manage, validate({ params: idParams }), send((req) => automation.setEnabled({ req, id: req.params.id, enabled: true })));
// POST /api/v1/automation/rules/:id/disable: switch a rule off
router.post('/rules/:id/disable', manage, validate({ params: idParams }), send((req) => automation.setEnabled({ req, id: req.params.id, enabled: false })));
// POST /api/v1/automation/rules/:id/test: test mode on one lead; records what would happen and changes nothing
router.post('/rules/:id/test', manage, validate({ params: idParams, body: testBody }), send((req) => automation.testRule({ req, id: req.params.id, body: req.body })));
// DELETE /api/v1/automation/rules/:id: delete a rule (its run history is kept)
router.delete('/rules/:id', manage, validate({ params: idParams }), send((req) => automation.archiveRule({ req, id: req.params.id })));
// GET /api/v1/automation/executions/counts: counts for the history tabs
router.get('/executions/counts', view, send((req) => automation.executionCounts({ req })));
// GET /api/v1/automation/executions: run history (filters: rule, lead, status, mode, failures)
router.get('/executions', view, validate({ query: listExecutionsQuery }), asyncHandler(async (req, res) => res.json(await automation.listExecutions({ req, query: req.validated.query }))));
// GET /api/v1/automation/executions/:id: one run with the result of every action
router.get('/executions/:id', view, validate({ params: idParams }), send((req) => automation.getExecution({ req, id: req.params.id })));
// POST /api/v1/automation/executions/:id/retry: queue a failed run again (finished actions are not repeated)
router.post('/executions/:id/retry', manage, validate({ params: idParams }), send((req) => automation.retryExecution({ req, id: req.params.id })));

export default router;
