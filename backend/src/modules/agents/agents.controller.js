import { asyncHandler } from '../../utils/asyncHandler.js';
import * as agents from './agents.service.js';

export const list = asyncHandler(async (req, res) => {
  res.json(await agents.listAgents({ req, query: req.validated.query }));
});

export const workload = asyncHandler(async (req, res) => {
  res.json({ data: await agents.workloadOverview({ req }) });
});

export const profile = asyncHandler(async (req, res) => {
  res.json({ data: await agents.getAgentProfile({ req, id: req.params.id, days: req.validated.query.days }) });
});

export const assignments = asyncHandler(async (req, res) => {
  res.json(await agents.agentAssignments({ req, id: req.params.id, query: req.validated.query }));
});

export const setAvailability = asyncHandler(async (req, res) => {
  res.json({ data: await agents.setAvailability({ req, id: req.params.id, body: req.body }) });
});

export const teamInsights = asyncHandler(async (req, res) => {
  res.json({ data: await agents.teamInsights({ req, id: req.params.id, days: req.validated.query.days }) });
});
