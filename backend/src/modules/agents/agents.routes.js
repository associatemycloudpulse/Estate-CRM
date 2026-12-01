import { Router } from 'express';
import * as controller from './agents.controller.js';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requireAnyPermission, requirePermission } from '../../middlewares/permission.middleware.js';
import { requireTeamReach } from '../../middlewares/team.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { idParams } from '../../helpers/common.validator.js';
import { availabilityBody, historyQuery, listAgentsQuery, rangeDaysQuery } from './agents.validator.js';

// Mounted at /api/v1/agents (see routes/index.js). Visibility follows the caller's data scope (own / team / company).
const router = Router();
router.use(requireAuth);

// GET /api/v1/agents: agents with team, availability and current workload
router.get('/', requirePermission('user:view'), validate({ query: listAgentsQuery }), controller.list);
// GET /api/v1/agents/workload: every active agent's open leads against capacity (assignment pickers, workload view)
router.get('/workload', requireAnyPermission('user:view', 'lead:assign'), controller.workload);
// GET /api/v1/agents/teams/:id: team workload and performance with member workload
router.get('/teams/:id', validate({ params: idParams, query: rangeDaysQuery }), requireTeamReach('team:view', 'team:manage'), controller.teamInsights);
// GET /api/v1/agents/:id: agent profile with workload and performance summary
router.get('/:id', requirePermission('user:view'), validate({ params: idParams, query: rangeDaysQuery }), controller.profile);
// GET /api/v1/agents/:id/assignments: leads given to or taken from this agent
router.get('/:id/assignments', requirePermission('user:view'), validate({ params: idParams, query: historyQuery }), controller.assignments);
// PATCH /api/v1/agents/:id/availability: mark an agent available / unavailable and set their open-lead capacity
router.patch(
  '/:id/availability',
  requireAnyPermission('user:manage', 'lead:assign'),
  validate({ params: idParams, body: availabilityBody }),
  controller.setAvailability,
);

export default router;
