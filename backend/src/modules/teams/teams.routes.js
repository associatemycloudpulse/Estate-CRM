import { Router } from 'express';
import * as controller from './teams.controller.js';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requireTeamOperation, requireTeamReach, requireTeamRequester } from '../../middlewares/team.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { idParams } from '../../helpers/common.validator.js';
import { paginationQuerySchema } from '../../utils/pagination.js';
import {
  createTeamBody,
  listTeamRequestsQuery,
  listTeamsQuery,
  memberParams,
  membersBody,
  teamDecisionBody,
  teamRequestBody,
  updateTeamBody,
} from './teams.validator.js';

// Mounted at /api/v1/teams (see routes/index.js).
// Access follows team-access.js: Admin / Super Admin reach every team, a team's `managerId` reaches that team only.
const router = Router();
router.use(requireAuth);

/* New-team requests (declared before `/:id`). */
// GET /api/v1/teams/requests: Admins see all, a leader their own
router.get('/requests', requireTeamReach(), validate({ query: listTeamRequestsQuery }), controller.listRequests);
// POST /api/v1/teams/requests: a team leader asks for a new team
router.post('/requests', requireTeamRequester, validate({ body: teamRequestBody }), controller.createRequest);
// POST /api/v1/teams/requests/:id/approve and /reject: Admin and Super Admin only, never the requester
router.post(
  '/requests/:id/approve',
  validate({ params: idParams, body: teamDecisionBody }),
  requireTeamOperation('approveRequest'),
  controller.approveRequest,
);
router.post(
  '/requests/:id/reject',
  validate({ params: idParams, body: teamDecisionBody }),
  requireTeamOperation('approveRequest'),
  controller.rejectRequest,
);

// GET /api/v1/teams: the teams the caller may see (narrowed in the database query)
router.get('/', requireTeamReach('team:view', 'team:manage', 'user:manage'), validate({ query: listTeamsQuery }), controller.list);
// POST /api/v1/teams: create a team (team admins)
router.post('/', requireTeamOperation('create'), validate({ body: createTeamBody }), controller.create);
// GET /api/v1/teams/:id: single team with members
router.get('/:id', validate({ params: idParams }), requireTeamOperation('view'), controller.get);
// PATCH /api/v1/teams/:id: update team, including its leader (team admins)
router.patch('/:id', validate({ params: idParams, body: updateTeamBody }), requireTeamOperation('update'), controller.update);
// GET /api/v1/teams/:id/candidates: agents who can be added (active, work on leads, in no team)
router.get(
  '/:id/candidates',
  validate({ params: idParams, query: paginationQuerySchema }),
  requireTeamOperation('addMember'),
  controller.candidates,
);
// POST /api/v1/teams/:id/members: add members (a leader: free agents only; moving someone is for admins)
router.post(
  '/:id/members',
  validate({ params: idParams, body: membersBody }),
  requireTeamOperation('addMember'),
  controller.addMembers,
);
// DELETE /api/v1/teams/:id/members/:userId: remove one member from a team
router.delete('/:id/members/:userId', validate({ params: memberParams }), requireTeamOperation('removeMember'), controller.removeMember);
// DELETE /api/v1/teams/:id: delete a team (team admins)
router.delete('/:id', validate({ params: idParams }), requireTeamOperation('delete'), controller.remove);

export default router;
