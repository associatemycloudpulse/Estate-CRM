// Thin HTTP layer for users: parse the request, call the service, return JSON. Rules live in users.service.js.
import * as users from './users.service.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

export const list = asyncHandler(async (req, res) => {
  res.json(await users.listUsers({ companyId: req.companyId, query: req.validated.query, viewerRoleKey: req.roleKey }));
});

export const get = asyncHandler(async (req, res) => {
  res.json({ data: await users.getUser({ companyId: req.companyId, id: req.params.id, viewerRoleKey: req.roleKey }) });
});

export const create = asyncHandler(async (req, res) => {
  res.status(201).json({ data: await users.createUser({ req, body: req.body }) });
});

export const update = asyncHandler(async (req, res) => {
  res.json({ data: await users.updateUser({ req, id: req.params.id, body: req.body }) });
});

export const setStatus = asyncHandler(async (req, res) => {
  res.json({ data: await users.setUserStatus({ req, id: req.params.id, ...req.body }) });
});

export const resetPassword = asyncHandler(async (req, res) => {
  res.json({ data: await users.resetUserPassword({ req, id: req.params.id, password: req.body.password }) });
});

export const options = asyncHandler(async (req, res) => {
  res.json({ data: await users.listUserOptions({ companyId: req.companyId }) });
});

export const listSessions = asyncHandler(async (req, res) => {
  res.json({ data: await users.listUserSessions({ req, id: req.params.id }) });
});

export const revokeSession = asyncHandler(async (req, res) => {
  res.json({ data: await users.revokeUserSession({ req, id: req.params.id, sessionId: req.params.sessionId }) });
});

export const revokeAllSessions = asyncHandler(async (req, res) => {
  res.json({ data: await users.revokeAllUserSessionsAdmin({ req, id: req.params.id }) });
});

export const loginHistory = asyncHandler(async (req, res) => {
  res.json({ data: await users.userLoginHistory({ req, id: req.params.id, limit: req.validated.query.limit }) });
});

export const sendVerification = asyncHandler(async (req, res) => {
  res.json({ data: await users.sendUserVerification({ req, id: req.params.id }) });
});
