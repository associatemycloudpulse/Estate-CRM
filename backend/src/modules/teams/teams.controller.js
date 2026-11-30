// Thin HTTP layer for teams: parse the request, call the service, return JSON. Rules live in teams.service.js.
import * as teams from './teams.service.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

export const list = asyncHandler(async (req, res) => {
  res.json(await teams.listTeams({ companyId: req.companyId, query: req.validated.query, viewerRoleKey: req.roleKey }));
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
