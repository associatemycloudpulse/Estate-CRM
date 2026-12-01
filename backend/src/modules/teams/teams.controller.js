// Thin HTTP layer for teams: parse the request, call the service, return JSON. Rules live in teams.service.js.
import * as teams from './teams.service.js';
import * as requests from './team-requests.service.js';
import { visibleTeamIds } from './team-access.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

export const list = asyncHandler(async (req, res) => {
  const onlyIds = await visibleTeamIds(req);
  res.json(await teams.listTeams({ companyId: req.companyId, query: req.validated.query, viewerRoleKey: req.roleKey, onlyIds }));
});

export const candidates = asyncHandler(async (req, res) => {
  res.json(await teams.listCandidates({ req, id: req.params.id, query: req.validated.query }));
});

export const get = asyncHandler(async (req, res) => {
  res.json({ data: await teams.getTeam({ companyId: req.companyId, id: req.params.id, viewerRoleKey: req.roleKey }) });
});

export const create = asyncHandler(async (req, res) => {
  res.status(201).json({ data: await teams.createTeam({ req, body: req.body }) });
});

export const update = asyncHandler(async (req, res) => {
  res.json({ data: await teams.updateTeam({ req, id: req.params.id, body: req.body }) });
});

export const addMembers = asyncHandler(async (req, res) => {
  res.json({ data: await teams.addMembers({ req, id: req.params.id, userIds: req.body.userIds }) });
});

export const removeMember = asyncHandler(async (req, res) => {
  res.json({ data: await teams.removeMember({ req, id: req.params.id, userId: req.params.userId }) });
});

export const remove = asyncHandler(async (req, res) => {
  res.json({ data: await teams.deleteTeam({ req, id: req.params.id }) });
});

export const listRequests = asyncHandler(async (req, res) => {
  res.json(await requests.listTeamRequests({ req, query: req.validated.query }));
});

export const createRequest = asyncHandler(async (req, res) => {
  res.status(201).json({ data: await requests.createTeamRequest({ req, body: req.body }) });
});

export const approveRequest = asyncHandler(async (req, res) => {
  res.json({ data: await requests.approveTeamRequest({ req, id: req.params.id, note: req.body.note }) });
});

export const rejectRequest = asyncHandler(async (req, res) => {
  res.json({ data: await requests.rejectTeamRequest({ req, id: req.params.id, note: req.body.note }) });
});
