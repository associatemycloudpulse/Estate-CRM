import { Router } from 'express';
import * as controller from './leads.controller.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { consentHistory } from './consent.service.js';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requirePermission } from '../../middlewares/permission.middleware.js';
import { requireLeadEntry } from '../../middlewares/super-admin.middleware.js';
import { requireLeadAssigner } from '../../middlewares/team.middleware.js';
import { uploadCsv, uploadDocument } from '../../middlewares/upload.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { idParams } from '../../helpers/common.validator.js';
import {
  activitiesQuery,
  bulkBody,
  attachmentParams,
  importFieldsBody,
  assignBody,
  bulkAssignBody,
  changeStageBody,
  consentBody,
  createLeadBody,
  duplicateQuery,
  listLeadsQuery,
  mergeBody,
  noteBody,
  noteParams,
  updateNoteBody,
  pipelineQuery,
  updateLeadBody,
} from './leads.validator.js';

// Mounted at /api/v1/leads (see routes/index.js).
const router = Router();
router.use(requireAuth);

/* Collection routes (declared before `/:id` so they are not read as ids). */
// GET /api/v1/leads: list leads (filters, search, pagination)
router.get('/', requirePermission('lead:view'), validate({ query: listLeadsQuery }), controller.list);
// POST /api/v1/leads: create a lead
router.post('/', requirePermission('lead:create'), requireLeadEntry, validate({ body: createLeadBody }), controller.create);
// GET /api/v1/leads/assignment-options: active teams and the people who can be given a lead (for the new-lead form)
router.get('/assignment-options', requireLeadAssigner, controller.assignmentOptions);
// GET /api/v1/leads/pipeline: leads grouped by stage (kanban board)
router.get('/pipeline', requirePermission('lead:view'), validate({ query: pipelineQuery }), controller.pipeline);
// GET /api/v1/leads/tags: distinct tags in use
router.get('/tags', requirePermission('lead:view'), controller.tags);
// GET /api/v1/leads/check-duplicate: check a phone number for existing leads
router.get(
  '/check-duplicate',
  requirePermission('lead:create'),
  validate({ query: duplicateQuery }),
  controller.checkDuplicates,
);
// POST /api/v1/leads/assign: bulk-assign leads to a user
router.post('/assign', requireLeadAssigner, validate({ body: bulkAssignBody }), controller.bulkAssign);
// POST /api/v1/leads/bulk: archive, restore, change stage or priority for many leads (permission checked per action)
router.post('/bulk', requirePermission('lead:view'), validate({ body: bulkBody }), controller.bulkUpdate);
// GET /api/v1/leads/export: export filtered leads as CSV
router.get('/export', requirePermission('lead:export'), validate({ query: listLeadsQuery }), controller.exportLeads);
// GET /api/v1/leads/import/template: download the CSV import template
router.get('/import/template', requirePermission('lead:import'), controller.importTemplate);
// POST /api/v1/leads/import: import leads from an uploaded CSV
router.post(
  '/import',
  requirePermission('lead:import'),
  requireLeadEntry,
  uploadCsv,
  validate({ body: importFieldsBody }),
  controller.importLeads,
);

/* Single lead. */
// GET /api/v1/leads/:id: single lead detail
router.get('/:id', requirePermission('lead:view'), validate({ params: idParams }), controller.get);
// GET /api/v1/leads/:id/stage-history: every stage change of a lead (who, when, from, to, how long)
router.get('/:id/stage-history', requirePermission('lead:view'), validate({ params: idParams }), controller.stageHistoryOf);
// PATCH /api/v1/leads/:id: update lead fields
router.patch(
  '/:id',
  requirePermission('lead:update'),
  validate({ params: idParams, body: updateLeadBody }),
  controller.update,
);
// POST /api/v1/leads/:id/stage: move lead to another pipeline stage
router.post(
  '/:id/stage',
  requirePermission('lead:update'),
  validate({ params: idParams, body: changeStageBody }),
  controller.changeStage,
);
// PATCH /api/v1/leads/:id/archive: archive a lead (POST kept as an alias for older clients)
router.patch('/:id/archive', requirePermission('lead:archive'), validate({ params: idParams }), controller.archive);
router.post('/:id/archive', requirePermission('lead:archive'), validate({ params: idParams }), controller.archive);
// PATCH /api/v1/leads/:id/restore: restore an archived lead
router.patch('/:id/restore', requirePermission('lead:archive'), validate({ params: idParams }), controller.restore);
router.post('/:id/restore', requirePermission('lead:archive'), validate({ params: idParams }), controller.restore);
// DELETE /api/v1/leads/:id: permanent delete (archived + retention period + no bookings; lead:delete only)
router.delete('/:id', requirePermission('lead:delete'), validate({ params: idParams }), controller.remove);
// GET /api/v1/leads/:id/activities: activity timeline of a lead
router.get(
  '/:id/activities',
  requirePermission('lead:view'),
  validate({ params: idParams, query: activitiesQuery }),
  controller.activities,
);

// PATCH /api/v1/leads/:id/consent: record WhatsApp / email consent or opt-out
router.patch(
  '/:id/consent',
  requirePermission('lead:update'),
  validate({ params: idParams, body: consentBody }),
  controller.updateConsent,
);

/* Notes. */
// POST /api/v1/leads/:id/notes: add a note
router.post(
  '/:id/notes',
  requirePermission('lead:update'),
  validate({ params: idParams, body: noteBody }),
  controller.addNote,
);
// PATCH /api/v1/leads/:id/notes/:noteId: edit your own note
router.patch('/:id/notes/:noteId', requirePermission('lead:update'), validate({ params: noteParams, body: updateNoteBody }), controller.updateNote);
// DELETE /api/v1/leads/:id/notes/:noteId: delete a note
router.delete('/:id/notes/:noteId', requirePermission('lead:delete'), validate({ params: noteParams }), controller.deleteNote);

/* Attachments (documents are private: every route checks the lead's scope). */
// GET /api/v1/leads/:id/attachments: list attached documents
router.get('/:id/attachments', requirePermission('lead:view'), validate({ params: idParams }), controller.listAttachments);
// POST /api/v1/leads/:id/attachments: upload a document
router.post(
  '/:id/attachments',
  requirePermission('lead:update'),
  validate({ params: idParams }),
  uploadDocument,
  controller.uploadAttachment,
);
// GET /api/v1/leads/:id/attachments/:attachmentId/download: download a document
router.get(
  '/:id/attachments/:attachmentId/download',
  requirePermission('lead:view'),
  validate({ params: attachmentParams }),
  controller.downloadAttachment,
);
// DELETE /api/v1/leads/:id/attachments/:attachmentId: delete a document
router.delete(
  '/:id/attachments/:attachmentId',
  requirePermission('lead:delete'),
  validate({ params: attachmentParams }),
  controller.deleteAttachment,
);

/* Duplicates. Merging is a manager action with its own permission (lead:merge). */
// GET /api/v1/leads/:id/duplicates: possible duplicates of this lead
router.get('/:id/duplicates', requirePermission('lead:view'), validate({ params: idParams }), controller.duplicates);
// POST /api/v1/leads/:id/duplicates/dismiss: mark duplicates as not duplicates
router.post(
  '/:id/duplicates/dismiss',
  requirePermission('lead:update'),
  validate({ params: idParams }),
  controller.dismissDuplicate,
);
// POST /api/v1/leads/:id/merge: merge duplicates into this lead
router.post(
  '/:id/merge',
  requirePermission('lead:merge'),
  validate({ params: idParams, body: mergeBody }),
  controller.merge,
);

// GET /api/v1/leads/:id/merges: merge history (which leads were merged into this one, by whom, what moved)
router.get('/:id/merges', requirePermission('lead:view'), validate({ params: idParams }), controller.merges);

/* Assignment. */
// GET /api/v1/leads/:id/consent-history: the trail of consent and opt-out decisions (append-only)
router.get('/:id/consent-history', requirePermission('lead:view'), validate({ params: idParams }), asyncHandler(async (req, res) => res.json({ data: await consentHistory({ req, id: req.params.id }) })));
// POST /api/v1/leads/:id/assign: assign this lead to a user
router.post(
  '/:id/assign',
  requireLeadAssigner,
  validate({ params: idParams, body: assignBody }),
  controller.assign,
);
// GET /api/v1/leads/:id/assignments: assignment history
router.get('/:id/assignments', requirePermission('lead:view'), validate({ params: idParams }), controller.assignments);

export default router;
