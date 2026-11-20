import { asyncHandler } from '../../utils/asyncHandler.js';
import * as superAdmin from './super-admin.service.js';

export const overview = asyncHandler(async (req, res) => {
  res.json({ data: await superAdmin.getOverview({ req }) });
});

export const modules = asyncHandler(async (req, res) => {
  res.json({ data: superAdmin.modulesCatalogue() });
});

export const admins = asyncHandler(async (req, res) => {
  res.json({ data: await superAdmin.listAdmins({ req }) });
});

export const restrict = asyncHandler(async (req, res) => {
  res.json({ data: await superAdmin.setRestrictions({ req, id: req.params.id, body: req.body }) });
});

export const lift = asyncHandler(async (req, res) => {
  res.json({ data: await superAdmin.liftRestrictions({ req, id: req.params.id }) });
});

export const company = asyncHandler(async (req, res) => {
  res.json({ data: await superAdmin.getCompany({ req }) });
});

export const updateCompany = asyncHandler(async (req, res) => {
  res.json({ data: await superAdmin.updateCompany({ req, body: req.body }) });
});
