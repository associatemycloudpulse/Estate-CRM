import { Router } from 'express';
import * as controller from './follow-ups.controller.js';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requirePermission } from '../../middlewares/permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { idParams } from '../../helpers/common.validator.js';
import {
  assigneesQuery,
  calendarQuery,
  cancelBody,
  completeFollowUpBody,
  createFollowUpBody,
  listFollowUpsQuery,
  noteBody,
  noteParams,
  outcomeBody,
  rescheduleBody,
  updateFollowUpBody,
} from './follow-ups.validator.js';

// Mounted at /api/v1/follow-ups (see routes/index.js).
const router = Router();
router.use(requireAuth);

const view = requirePermission('followup:view');
const manage = requirePermission('followup:manage');

// GET /api/v1/follow-ups: list follow-ups (bucket: all / mine / today / upcoming / overdue / completed / cancelled)
router.get('/', view, validate({ query: listFollowUpsQuery }), controller.list);
// GET /api/v1/follow-ups/counts: counts per bucket for the tabs and navigation
router.get('/counts', view, controller.counts);
// GET /api/v1/follow-ups/calendar: tasks in a date range (max 62 days) with a per-day summary
router.get('/calendar', view, validate({ query: calendarQuery }), controller.calendar);
// GET /api/v1/follow-ups/assignees: the people the caller can give a task to, and who gets it by default
router.get('/assignees', manage, validate({ query: assigneesQuery }), controller.assignees);
// POST /api/v1/follow-ups: create a task (linked to a lead, a customer, both, or neither)
router.post('/', manage, validate({ body: createFollowUpBody }), controller.create);
// GET /api/v1/follow-ups/:id: single follow-up (task details)
router.get('/:id', view, validate({ params: idParams }), controller.get);
// GET /api/v1/follow-ups/:id/history: the task's own history (changes, reschedules, outcomes, notes)
router.get('/:id/history', view, validate({ params: idParams }), controller.history);
// GET /api/v1/follow-ups/:id/reminders: reminder executions of the task (sent, skipped, failed)
router.get('/:id/reminders', view, validate({ params: idParams }), controller.reminders);
// PATCH /api/v1/follow-ups/:id: edit a pending follow-up
router.patch('/:id', manage, validate({ params: idParams, body: updateFollowUpBody }), controller.update);
// POST /api/v1/follow-ups/:id/reschedule: move a pending follow-up to a new time, with an optional reason
router.post('/:id/reschedule', manage, validate({ params: idParams, body: rescheduleBody }), controller.reschedule);
// POST /api/v1/follow-ups/:id/start: mark a pending follow-up as in progress
router.post('/:id/start', manage, validate({ params: idParams }), controller.start);
// POST /api/v1/follow-ups/:id/complete: mark done with an outcome (optionally schedule the next one)
router.post('/:id/complete', manage, validate({ params: idParams, body: completeFollowUpBody }), controller.complete);
// PATCH /api/v1/follow-ups/:id/outcome: add or correct the outcome of a completed follow-up
router.patch('/:id/outcome', manage, validate({ params: idParams, body: outcomeBody }), controller.updateOutcome);
// POST /api/v1/follow-ups/:id/cancel: cancel a pending follow-up, with an optional reason
router.post('/:id/cancel', manage, validate({ params: idParams, body: cancelBody }), controller.cancel);
// POST /api/v1/follow-ups/:id/notes: add a note to the task
router.post('/:id/notes', manage, validate({ params: idParams, body: noteBody }), controller.addNote);
// PATCH /api/v1/follow-ups/:id/notes/:noteId: edit your own note
router.patch('/:id/notes/:noteId', manage, validate({ params: noteParams, body: noteBody }), controller.updateNote);
// DELETE /api/v1/follow-ups/:id/notes/:noteId: delete your own note
router.delete('/:id/notes/:noteId', manage, validate({ params: noteParams }), controller.deleteNote);

export default router;
