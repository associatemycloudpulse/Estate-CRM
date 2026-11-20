// Thin HTTP layer for properties: parse the request, call the service, return JSON. Rules live in properties.service.js.
import { asyncHandler } from '../../utils/asyncHandler.js';
import * as properties from './properties.service.js';
import * as history from './property-history.service.js';

export const list = asyncHandler(async (req, res) => {
  res.json(await properties.listProperties({ req, query: req.validated.query }));
});

export const summary = asyncHandler(async (req, res) => {
  res.json({ data: await properties.inventorySummary({ req, projectId: req.query.projectId }) });
});

export const available = asyncHandler(async (req, res) => {
  res.json({ data: await properties.availableOptions({ req, projectId: req.query.projectId, search: req.query.search }) });
});

export const get = asyncHandler(async (req, res) => {
  res.json({ data: await properties.getProperty({ req, id: req.params.id }) });
});

export const create = asyncHandler(async (req, res) => {
  res.status(201).json({ data: await properties.createProperty({ req, body: req.body }) });
});

export const update = asyncHandler(async (req, res) => {
  res.json({ data: await properties.updateProperty({ req, id: req.params.id, body: req.body }) });
});

export const changePrice = asyncHandler(async (req, res) => {
  res.json({ data: await properties.changePrice({ req, id: req.params.id, body: req.body }) });
});

export const setStatus = asyncHandler(async (req, res) => {
  res.json({ data: await properties.setManualStatus({ req, id: req.params.id, body: req.body }) });
});

export const archive = asyncHandler(async (req, res) => {
  res.json({ data: await properties.setArchived({ req, id: req.params.id, archived: true }) });
});

export const restore = asyncHandler(async (req, res) => {
  res.json({ data: await properties.setArchived({ req, id: req.params.id, archived: false }) });
});

export const priceHistory = asyncHandler(async (req, res) => {
  res.json({ data: await history.listPriceHistory({ req, id: req.params.id }) });
});

export const statusHistory = asyncHandler(async (req, res) => {
  res.json({ data: await history.listStatusHistory({ req, id: req.params.id }) });
});
