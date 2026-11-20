// Thin HTTP layer for settings: parse the request, call the service, return JSON. Rules live in settings.service.js.
import * as settings from './company-settings.service.js';
import * as sources from './lead-sources.service.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

export const get = asyncHandler(async (req, res) => {
  res.json({ data: await settings.getSettings(req.companyId) });
});

export const lookups = asyncHandler(async (req, res) => {
  res.json({ data: await settings.getLookups(req.companyId) });
});

export const update = asyncHandler(async (req, res) => {
  res.json({ data: await settings.updateSettings({ req, body: req.body }) });
});

export const updateStages = asyncHandler(async (req, res) => {
  res.json({ data: await settings.updatePipelineStages({ req, stages: req.body.stages }) });
});

export const deleteStage = asyncHandler(async (req, res) => {
  res.json({ data: await settings.deletePipelineStage({ req, key: req.params.key, migrateToKey: req.body?.migrateToKey }) });
});

export const updateLostReasons = asyncHandler(async (req, res) => {
  res.json({ data: await settings.updateLostReasons({ req, reasons: req.body.reasons }) });
});

export const listSources = asyncHandler(async (req, res) => {
  res.json({ data: await sources.listSources(req.companyId) });
});

export const createSource = asyncHandler(async (req, res) => {
  res.status(201).json({ data: await sources.createSource({ req, body: req.body }) });
});

export const updateSource = asyncHandler(async (req, res) => {
  res.json({ data: await sources.updateSource({ req, id: req.params.id, body: req.body }) });
});

export const deleteSource = asyncHandler(async (req, res) => {
  res.json({ data: await sources.deleteSource({ req, id: req.params.id }) });
});
