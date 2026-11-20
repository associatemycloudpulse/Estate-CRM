// Thin HTTP layer for roles: parse the request, call the service, return JSON. Rules live in roles.service.js.
import * as roles from './roles.service.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

export const catalogue = asyncHandler(async (req, res) => {
  res.json({ data: roles.getPermissionCatalogue() });
});

export const list = asyncHandler(async (req, res) => {
  res.json({ data: await roles.listRoles(req.companyId, req.roleKey) });
});

export const get = asyncHandler(async (req, res) => {
  res.json({ data: await roles.getRole(req.companyId, req.params.id, req.roleKey) });
});

export const create = asyncHandler(async (req, res) => {
  res.status(201).json({ data: await roles.createRole({ req, body: req.body }) });
});

export const update = asyncHandler(async (req, res) => {
  res.json({ data: await roles.updateRole({ req, id: req.params.id, body: req.body }) });
});

export const remove = asyncHandler(async (req, res) => {
  res.json({ data: await roles.deleteRole({ req, id: req.params.id }) });
});
