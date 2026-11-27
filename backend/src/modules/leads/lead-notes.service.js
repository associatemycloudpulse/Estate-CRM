import { Lead } from './lead.model.js';
import { LeadActivity } from './lead-activity.model.js';
import { AppError } from '../../utils/AppError.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { leadScopeFilter, loadLead } from './lead.shared.js';

function serializeNote(activity, userId) {
  return {
    id: activity._id.toString(),
    type: activity.type,
    summary: activity.summary,
    visibility: activity.visibility,
    actorName: activity.actorName ?? null,
    isMine: activity.actorId?.toString() === userId.toString(),
    occurredAt: activity.occurredAt,
  };
}

/**
 * Adds a note to the lead timeline. `private` notes are visible only to their author
 * (even admins cannot read them); `team` notes follow the lead's visibility.
 */
export async function addNote({ req, id, body }) {
  const lead = await loadLead(req, id, { populate: false });
  if (lead.archivedAt) throw new AppError('Archived leads are read-only. Restore the lead first.', { status: 409, code: 'ARCHIVED' });

  const note = await LeadActivity.create({
    companyId: req.companyId,
    leadId: lead._id,
    type: 'note',
    summary: body.text,
    visibility: body.visibility,
    actorId: req.user._id,
    actorName: req.user.name,
  });
  // The audit trail records that a note exists, never its text (private notes stay private).
  await writeAudit({
    req,
    action: 'lead.note_added',
    entityType: 'Lead',
    entityId: lead._id,
    summary: `Added a ${body.visibility} note to ${lead.leadCode}`,
    meta: { noteId: note._id.toString(), visibility: body.visibility },
  });
  return serializeNote(note, req.user._id);
}

/** A live note of this lead that the caller wrote. `verb` words the refusal for someone else's note. */
async function loadOwnNote(req, leadId, noteId, verb) {
  const note = await LeadActivity.findOne({
    _id: noteId,
    companyId: req.companyId,
    leadId,
    type: 'note',
    deletedAt: null,
  });
  if (!note) throw new AppError('Note not found', { status: 404, code: 'NOT_FOUND' });
  if (note.actorId?.toString() !== req.user._id.toString()) {
    throw new AppError(`You can only ${verb} your own notes`, { status: 403, code: 'FORBIDDEN' });
  }
  return note;
}

/** Changes the text of a note. Only its author may edit it; who can see it does not change. */
export async function updateNote({ req, id, noteId, body }) {
  const lead = await loadLead(req, id, { populate: false });
  if (lead.archivedAt) throw new AppError('Archived leads are read-only. Restore the lead first.', { status: 409, code: 'ARCHIVED' });
  const note = await loadOwnNote(req, id, noteId, 'edit');
  note.summary = body.text;
  await note.save();
  await writeAudit({
    req,
    action: 'lead.note_updated',
    entityType: 'Lead',
    entityId: id,
    summary: 'Edited a note',
    meta: { noteId, visibility: note.visibility },
  });
  return serializeNote(note, req.user._id);
}

/** Soft-deletes a note. Only its author may delete it. */
export async function deleteNote({ req, id, noteId }) {
  await loadLead(req, id, { populate: false });
  const note = await loadOwnNote(req, id, noteId, 'delete');
  note.deletedAt = new Date();
  await note.save();
  await writeAudit({
    req,
    action: 'lead.note_deleted',
    entityType: 'Lead',
    entityId: id,
    summary: 'Deleted a note',
    meta: { noteId, visibility: note.visibility },
  });
  return { ok: true };
}

/** Distinct tags already used on leads the caller can see (for the tag picker). */
export async function listTags({ req }) {
  const tags = await Lead.distinct('tags', { $and: [leadScopeFilter(req), { archivedAt: null }] });
  return tags.filter(Boolean).sort((a, b) => a.localeCompare(b)).slice(0, 200);
}
