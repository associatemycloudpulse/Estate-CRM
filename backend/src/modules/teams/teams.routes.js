import { Router } from 'express';
import * as controller from './teams.controller.js';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requireAnyPermission, requirePermission } from '../../middlewares/permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { idParams } from '../../helpers/common.validator.js';
import {
  createTeamBody,
  listTeamsQuery,
  memberParams,
  membersBody,
  updateTeamBody,
} from './teams.validator.js';

// Mounted at /api/v1/teams (see routes/index.js).
const router = Router();
router.use(requireAuth);

// Team picker is also needed by anyone who can create/edit users.
const canReadTeams = requireAnyPermission('team:view', 'team:manage', 'user:manage');

// GET /api/v1/teams: list teams
router.get('/', canReadTeams, validate({ query: listTeamsQuery }), controller.list);
// POST /api/v1/teams: create a team
router.post('/', requirePermission('team:manage'), validate({ body: createTeamBody }), controller.create);
// GET /api/v1/teams/:id: single team with members
router.get('/:id', canReadTeams, validate({ params: idParams }), controller.get);
// PATCH /api/v1/teams/:id: update team (name, manager, ...)
router.patch(
  '/:id',
  requirePermission('team:manage'),
  validate({ params: idParams, body: updateTeamBody }),
  controller.update,
);
// POST /api/v1/teams/:id/members: add members to a team
router.post(
  '/:id/members',
  requirePermission('team:manage'),
  validate({ params: idParams, body: membersBody }),
  controller.addMembers,
);
// DELETE /api/v1/teams/:id/members/:userId: remove one member from a team
router.delete(
  '/:id/members/:userId',
  requirePermission('team:manage'),
  validate({ params: memberParams }),
  controller.removeMember,
);
// DELETE /api/v1/teams/:id: delete a team
router.delete('/:id', requirePermission('team:manage'), validate({ params: idParams }), controller.remove);

export default router;
