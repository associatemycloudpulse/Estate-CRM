// Thin HTTP layer for projects: parse the request, call the service, return JSON. Rules live in projects.service.js.
import { asyncHandler } from '../../utils/asyncHandler.js';
import * as projects from './projects.service.js';

export const list = asyncHandler(async (req, res) => {
  res.json(await projects.listProjects({ req, query: req.validated.query }));
});

export const options = asyncHandler(async (req, res) => {
  res.json({ data: await projects.projectOptions({ req }) });
});

export const get = asyncHandler(async (req, res) => {
  res.json({ data: await projects.getProject({ req, id: req.params.id }) });
});

export const create = asyncHandler(async (req, res) => {
  res.status(201).json({ data: await projects.createProject({ req, body: req.body }) });
});

export const update = asyncHandler(async (req, res) => {
  res.json({ data: await projects.updateProject({ req, id: req.params.id, body: req.body }) });
});

export const archive = asyncHandler(async (req, res) => {
  res.json({ data: await projects.setArchived({ req, id: req.params.id, archived: true }) });
});

export const restore = asyncHandler(async (req, res) => {
  res.json({ data: await projects.setArchived({ req, id: req.params.id, archived: false }) });
});
