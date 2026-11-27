// Thin HTTP layer for follow-ups: parse the request, call the service, return JSON. Rules live in follow-ups.service.js.
import * as followUps from './follow-ups.service.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

export const list = asyncHandler(async (req, res) => {
  res.json(await followUps.listFollowUps({ req, query: req.validated.query }));
});

export const counts = asyncHandler(async (req, res) => {
  res.json({ data: await followUps.followUpCounts({ req }) });
});

export const calendar = asyncHandler(async (req, res) => {
  res.json(await followUps.followUpCalendar({ req, query: req.validated.query }));
});

export const assignees = asyncHandler(async (req, res) => {
  res.json(await followUps.followUpAssignees({ req, query: req.validated.query }));
});

export const get = asyncHandler(async (req, res) => {
  res.json({ data: await followUps.getFollowUp({ req, id: req.params.id }) });
});

export const history = asyncHandler(async (req, res) => {
  res.json({ data: await followUps.followUpHistory({ req, id: req.params.id }) });
});

export const reminders = asyncHandler(async (req, res) => {
  res.json({ data: await followUps.followUpReminders({ req, id: req.params.id }) });
});

export const create = asyncHandler(async (req, res) => {
  res.status(201).json({ data: await followUps.createFollowUp({ req, body: req.body }) });
});

export const update = asyncHandler(async (req, res) => {
  res.json({ data: await followUps.updateFollowUp({ req, id: req.params.id, body: req.body }) });
});

export const reschedule = asyncHandler(async (req, res) => {
  res.json({ data: await followUps.rescheduleFollowUp({ req, id: req.params.id, body: req.body }) });
});

export const start = asyncHandler(async (req, res) => {
  res.json({ data: await followUps.startFollowUp({ req, id: req.params.id }) });
});

export const complete = asyncHandler(async (req, res) => {
  res.json({ data: await followUps.completeFollowUp({ req, id: req.params.id, body: req.body }) });
});

export const updateOutcome = asyncHandler(async (req, res) => {
  res.json({ data: await followUps.updateFollowUpOutcome({ req, id: req.params.id, body: req.body }) });
});

export const cancel = asyncHandler(async (req, res) => {
  res.json({ data: await followUps.cancelFollowUp({ req, id: req.params.id, body: req.body }) });
});

export const addNote = asyncHandler(async (req, res) => {
  res.status(201).json({ data: await followUps.addFollowUpNote({ req, id: req.params.id, body: req.body }) });
});

export const updateNote = asyncHandler(async (req, res) => {
  res.json({ data: await followUps.updateFollowUpNote({ req, id: req.params.id, noteId: req.params.noteId, body: req.body }) });
});

export const deleteNote = asyncHandler(async (req, res) => {
  res.json({ data: await followUps.deleteFollowUpNote({ req, id: req.params.id, noteId: req.params.noteId }) });
});
