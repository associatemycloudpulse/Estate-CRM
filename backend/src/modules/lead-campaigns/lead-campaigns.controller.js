import { asyncHandler } from '../../utils/asyncHandler.js';
import * as service from './lead-campaigns.service.js';

export const list = asyncHandler(async (req, res) => {
  res.json({ data: await service.listLeadCampaigns({ req, query: req.validated.query }) });
});

export const create = asyncHandler(async (req, res) => {
  res.status(201).json({ data: await service.createLeadCampaign({ req, body: req.body }) });
});

export const update = asyncHandler(async (req, res) => {
  res.json({ data: await service.updateLeadCampaign({ req, id: req.params.id, body: req.body }) });
});
