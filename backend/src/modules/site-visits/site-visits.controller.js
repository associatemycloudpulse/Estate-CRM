// Thin HTTP layer for site-visits: parse the request, call the service, return JSON. Rules live in site-visits.service.js.
import { asyncHandler } from '../../utils/asyncHandler.js';
import * as visits from './site-visits.service.js';

export const list = asyncHandler(async (req, res) => {
  res.json(await visits.listVisits({ req, query: req.validated.query }));
});

export const get = asyncHandler(async (req, res) => {
  res.json({ data: await visits.getVisit({ req, id: req.params.id }) });
});

export const create = asyncHandler(async (req, res) => {
  res.status(201).json({ data: await visits.createVisit({ req, body: req.body }) });
});

export const calendar = asyncHandler(async (req, res) => {
  res.json(await visits.visitCalendar({ req, query: req.validated.query }));
});

export const schedule = asyncHandler(async (req, res) => {
  res.json(await visits.agentSchedule({ req, query: req.validated.query }));
});

export const history = asyncHandler(async (req, res) => {
  res.json({ data: await visits.visitHistory({ req, id: req.params.id }) });
});

export const update = asyncHandler(async (req, res) => {
  res.json({ data: await visits.updateVisit({ req, id: req.params.id, body: req.body }) });
});

export const feedback = asyncHandler(async (req, res) => {
  res.json({ data: await visits.saveFeedback({ req, id: req.params.id, body: req.body }) });
});

export const confirm =asyncHandler(async (req, res) => {
  res.json({ data: await visits.confirmVisit({ req, id: req.params.id }) });
});

export const reschedule = asyncHandler(async (req, res) => {
  res.json({ data: await visits.rescheduleVisit({ req, id: req.params.id, body: req.body }) });
});

export const cancel = asyncHandler(async (req, res) => {
  res.json({ data: await visits.cancelVisit({ req, id: req.params.id, body: req.body }) });
});

export const noShow = asyncHandler(async (req, res) => {
  res.json({ data: await visits.markNoShow({ req, id: req.params.id }) });
});

export const complete = asyncHandler(async (req, res) => {
  res.json({ data: await visits.completeVisit({ req, id: req.params.id, body: req.body }) });
});
