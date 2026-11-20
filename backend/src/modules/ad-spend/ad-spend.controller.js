import { asyncHandler } from '../../utils/asyncHandler.js';
import * as spend from './ad-spend.service.js';

export const list = asyncHandler(async (req, res) => {
  res.json(await spend.listSpend({ req, query: req.validated.query }));
});

export const create = asyncHandler(async (req, res) => {
  res.status(201).json({ data: await spend.createSpend({ req, body: req.body }) });
});

export const update = asyncHandler(async (req, res) => {
  res.json({ data: await spend.updateSpend({ req, id: req.params.id, body: req.body }) });
});

export const remove = asyncHandler(async (req, res) => {
  await spend.deleteSpend({ req, id: req.params.id });
  res.status(204).end();
});

export const campaigns = asyncHandler(async (req, res) => {
  res.json({ data: await spend.campaignNames({ req, sourceId: req.validated.query.sourceId }) });
});
