// HTTP layer for leads: parse the request, call the service, shape the JSON response.
// Business rules (scope, stage rules, duplicates, assignment) live in the services, never here.
import * as files from './attachments.service.js';
import { getSettingsDocument } from '../settings/company-settings.service.js';
import * as assignment from './lead-assignment.service.js';
import * as assignees from './lead-assignees.service.js';
import * as imports from './lead-import.service.js';
import { AppError } from '../../utils/AppError.js';
import * as dupes from './lead-duplicates.service.js';
import * as notes from './lead-notes.service.js';
import * as board from './lead-pipeline.service.js';
import * as stageHistory from './lead-stage-history.service.js';
import * as leads from './leads.service.js';
import * as bulk from './lead-bulk.service.js';
import * as purge from './lead-purge.service.js';
import { assignmentLimit } from '../teams/team-access.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

export const list = asyncHandler(async (req, res) => {
  res.json(await leads.listLeads({ req, query: req.validated.query }));
});

export const get = asyncHandler(async (req, res) => {
  res.json({ data: await leads.getLead({ req, id: req.params.id }) });
});

export const checkDuplicates = asyncHandler(async (req, res) => {
  const { phone, excludeId } = req.validated.query;
  res.json({ data: await leads.checkDuplicates({ req, phone, excludeId }) });
});

export const activities = asyncHandler(async (req, res) => {
  res.json(await leads.listActivities({ req, id: req.params.id, query: req.validated.query }));
});

export const assignmentOptions = asyncHandler(async (req, res) => {
  const scope = { companyId: req.companyId, limit: assignmentLimit(req), selfId: req.user._id };
  res.json({ data: await assignees.assignmentOptions(scope) });
});

export const create = asyncHandler(async (req, res) => {
  const { lead, warnings } = await leads.createLead({ req, body: req.body });
  res.status(201).json({ data: lead, warnings });
});

export const update = asyncHandler(async (req, res) => {
  const { lead, warnings } = await leads.updateLead({ req, id: req.params.id, body: req.body });
  res.json({ data: lead, warnings });
});

export const updateConsent = asyncHandler(async (req, res) => {
  res.json({ data: await leads.updateConsent({ req, id: req.params.id, body: req.body }) });
});

export const changeStage = asyncHandler(async (req, res) => {
  res.json({ data: await leads.changeStage({ req, id: req.params.id, body: req.body }) });
});

export const archive = asyncHandler(async (req, res) => {
  res.json({ data: await leads.archiveLead({ req, id: req.params.id }) });
});

export const restore = asyncHandler(async (req, res) => {
  res.json({ data: await leads.restoreLead({ req, id: req.params.id }) });
});

export const bulkUpdate = asyncHandler(async (req, res) => {
  res.json({ data: await bulk.bulkUpdate({ req, body: req.body }) });
});

export const remove = asyncHandler(async (req, res) => {
  res.json({ data: await purge.purgeLead({ req, id: req.params.id }) });
});

export const addNote = asyncHandler(async (req, res) => {
  res.status(201).json({ data: await notes.addNote({ req, id: req.params.id, body: req.body }) });
});

export const updateNote = asyncHandler(async (req, res) => {
  res.json({ data: await notes.updateNote({ req, id: req.params.id, noteId: req.params.noteId, body: req.body }) });
});

export const deleteNote = asyncHandler(async (req, res) => {
  res.json({ data: await notes.deleteNote({ req, id: req.params.id, noteId: req.params.noteId }) });
});

export const tags = asyncHandler(async (req, res) => {
  res.json({ data: await notes.listTags({ req }) });
});

export const duplicates = asyncHandler(async (req, res) => {
  res.json({ data: await dupes.getDuplicates({ req, id: req.params.id }) });
});

export const dismissDuplicate = asyncHandler(async (req, res) => {
  res.json({ data: await dupes.dismissDuplicate({ req, id: req.params.id }) });
});

export const merge = asyncHandler(async (req, res) => {
  res.json({ data: await dupes.mergeLeads({ req, targetId: req.params.id, sourceId: req.body.sourceId, reason: req.body.reason }) });
});

export const merges = asyncHandler(async (req, res) => {
  res.json({ data: await dupes.listMerges({ req, id: req.params.id }) });
});

export const assign = asyncHandler(async (req, res) => {
  res.json({ data: await assignment.assignLead({ req, id: req.params.id, body: req.body }) });
});

export const bulkAssign = asyncHandler(async (req, res) => {
  res.json({ data: await assignment.bulkAssign({ req, body: req.body }) });
});

export const assignments = asyncHandler(async (req, res) => {
  res.json({ data: await assignment.listAssignments({ req, id: req.params.id }) });
});

export const stageHistoryOf = asyncHandler(async (req, res) => {
  res.json({ data: await stageHistory.stageHistoryOf({ req, id: req.params.id }) });
});

export const pipeline = asyncHandler(async (req, res) => {
  res.json({ data: await board.pipelineBoard({ req, query: req.validated.query }) });
});

export const listAttachments = asyncHandler(async (req, res) => {
  res.json({ data: await files.listAttachments({ req, id: req.params.id }) });
});

export const uploadAttachment = asyncHandler(async (req, res) => {
  res.status(201).json({ data: await files.uploadAttachment({ req, id: req.params.id, file: req.file }) });
});

export const downloadAttachment = asyncHandler(async (req, res) => {
  const { stream, name, mimeType, size } = await files.openAttachment({
    req,
    id: req.params.id,
    attachmentId: req.params.attachmentId,
  });
  res.setHeader('Content-Type', mimeType);
  res.setHeader('Content-Length', size);
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  stream.on('error', () => res.destroy());
  stream.pipe(res);
});

export const deleteAttachment = asyncHandler(async (req, res) => {
  res.json({ data: await files.deleteAttachment({ req, id: req.params.id, attachmentId: req.params.attachmentId }) });
});

export const importTemplate = asyncHandler(async (req, res) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="lead-import-template.csv"');
  res.send(imports.importTemplate());
});

export const importLeads = asyncHandler(async (req, res) => {
  if (!req.file) throw new AppError('Choose a CSV file to import', { status: 422, code: 'FILE_REQUIRED' });
  const report = await imports.importLeads({
    req,
    csv: req.file.buffer.toString('utf8'),
    fileName: req.file.originalname,
    dryRun: req.body.dryRun,
    duplicates: req.body.duplicates,
  });
  res.json({ data: report });
});

export const exportLeads = asyncHandler(async (req, res) => {
  const settings = await getSettingsDocument(req.companyId);
  const stageNames = new Map(settings.pipelineStages.map((s) => [s.key, s.name]));
  const { csv } = await imports.exportLeads({ req, query: req.validated.query, stageNames });
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="leads-${stamp}.csv"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(`\uFEFF${csv}`);
});
