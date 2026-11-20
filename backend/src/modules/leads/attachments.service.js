import { createHash } from 'node:crypto';
import { hasPermission } from '../../helpers/permissions.helper.js';
import { Attachment } from './attachment.model.js';
import { AppError } from '../../utils/AppError.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { loadLead, logActivity } from './lead.shared.js';
import { assertWithinQuota, maxUploadBytes } from '../platform/platform.service.js';
import { readStream, saveFile } from '../../helpers/storage.service.js';

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_PER_LEAD = 50;

/** Allowed types: extension -> { mime, signature check }. The content must match, not just the name. */
const startsWith = (...bytes) => (buf) => bytes.every((b, i) => buf[i] === b);
const TYPES = {
  pdf: { mime: 'application/pdf', check: startsWith(0x25, 0x50, 0x44, 0x46) },
  png: { mime: 'image/png', check: startsWith(0x89, 0x50, 0x4e, 0x47) },
  jpg: { mime: 'image/jpeg', check: startsWith(0xff, 0xd8, 0xff) },
  jpeg: { mime: 'image/jpeg', check: startsWith(0xff, 0xd8, 0xff) },
  webp: { mime: 'image/webp', check: (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', check: startsWith(0x50, 0x4b) },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', check: startsWith(0x50, 0x4b) },
  txt: { mime: 'text/plain', check: (b) => !b.includes(0) },
  csv: { mime: 'text/csv', check: (b) => !b.includes(0) },
};
export const ALLOWED_EXTENSIONS = Object.keys(TYPES);

const reject = (message, code = 'INVALID_FILE', status = 422) => new AppError(message, { status, code });

export function cleanFileName(name) {
  const base = String(name ?? 'file').split(/[\\/]/).pop();
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f"<>:*?|]/g, '').trim().slice(0, 120);
  return cleaned || 'file';
}

export function serializeAttachment(a, userId) {
  return {
    id: a._id.toString(),
    name: a.originalName,
    mimeType: a.mimeType,
    size: a.size,
    uploadedByName: a.uploadedBy?.name ?? null,
    uploadedById: (a.uploadedBy?._id ?? a.uploadedBy)?.toString(),
    isMine: (a.uploadedBy?._id ?? a.uploadedBy)?.toString() === userId?.toString(),
    createdAt: a.createdAt,
  };
}

export async function uploadAttachment({ req, id, file }) {
  if (!file) throw reject('Choose a file to upload', 'FILE_REQUIRED');
  const lead = await loadLead(req, id, { populate: false });
  if (lead.archivedAt) throw new AppError('Archived leads are read-only. Restore the lead first.', { status: 409, code: 'ARCHIVED' });

  const name = cleanFileName(file.originalname);
  const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
  const type = TYPES[ext];
  if (!type) throw reject(`.${ext || 'unknown'} files are not allowed. Allowed: ${ALLOWED_EXTENSIONS.join(', ')}`, 'FILE_TYPE_NOT_ALLOWED');
  if (!file.buffer?.length) throw reject('The file is empty', 'FILE_EMPTY');
  const cap = await maxUploadBytes(req.companyId, MAX_FILE_BYTES); // the Super Admin may set a lower limit for the company
  if (file.buffer.length > cap) throw reject(`The file is too large (max ${Math.round((cap / (1024 * 1024)) * 10) / 10} MB)`, 'FILE_TOO_LARGE', 413);
  await assertWithinQuota(req.companyId, file.buffer.length);
  if (!type.check(file.buffer)) throw reject('The file content does not match its extension', 'FILE_CONTENT_MISMATCH');

  const existing = await Attachment.countDocuments({ companyId: req.companyId, leadId: lead._id, deletedAt: null });
  if (existing >= MAX_PER_LEAD) throw reject(`A lead can have at most ${MAX_PER_LEAD} files`, 'TOO_MANY_FILES', 409);

  const storageKey = await saveFile(req.companyId.toString(), file.buffer);
  const attachment = await Attachment.create({
    companyId: req.companyId,
    leadId: lead._id,
    uploadedBy: req.user._id,
    originalName: name,
    mimeType: type.mime,
    size: file.buffer.length,
    storageKey,
    sha256: createHash('sha256').update(file.buffer).digest('hex'),
  });
  await logActivity(req, lead._id, 'attachment', `File added: ${name}`, { attachmentId: attachment._id.toString() });
  await writeAudit({
    req,
    action: 'lead.attachment_added',
    entityType: 'Lead',
    entityId: lead._id,
    summary: `Added a file to ${lead.leadCode}`,
    meta: { attachmentId: attachment._id.toString(), name, size: attachment.size },
  });
  return serializeAttachment(await attachment.populate('uploadedBy', 'name'), req.user._id);
}

export async function listAttachments({ req, id }) {
  await loadLead(req, id, { populate: false });
  const rows = await Attachment.find({ companyId: req.companyId, leadId: id, deletedAt: null })
    .sort({ createdAt: -1 })
    .populate('uploadedBy', 'name');
  return rows.map((a) => serializeAttachment(a, req.user._id));
}

async function loadAttachment(req, id, attachmentId) {
  await loadLead(req, id, { populate: false }); // the lead's visibility rules apply to its files
  const a = await Attachment.findOne({ _id: attachmentId, companyId: req.companyId, leadId: id, deletedAt: null });
  if (!a) throw new AppError('File not found', { status: 404, code: 'NOT_FOUND' });
  return a;
}

/** Returns what the controller needs to stream the file, and records the download. */
export async function openAttachment({ req, id, attachmentId }) {
  const a = await loadAttachment(req, id, attachmentId);
  await writeAudit({
    req,
    action: 'lead.attachment_download',
    entityType: 'Lead',
    entityId: id,
    summary: `Downloaded ${a.originalName}`,
    meta: { attachmentId: a._id.toString() },
  });
  return { stream: await readStream(a.storageKey), name: a.originalName, mimeType: a.mimeType, size: a.size };
}

/** Soft delete: the record and file are kept for history; only the uploader or a lead assigner may remove it. */
export async function deleteAttachment({ req, id, attachmentId }) {
  const a = await loadAttachment(req, id, attachmentId);
  const mine = a.uploadedBy.toString() === req.user._id.toString();
  if (!mine && !hasPermission(req.permissions, 'lead:assign')) {
    throw new AppError('You can only remove files you uploaded', { status: 403, code: 'FORBIDDEN' });
  }
  a.deletedAt = new Date();
  a.deletedBy = req.user._id;
  await a.save();
  await writeAudit({
    req,
    action: 'lead.attachment_removed',
    entityType: 'Lead',
    entityId: id,
    summary: `Removed ${a.originalName}`,
    meta: { attachmentId: a._id.toString() },
  });
  return { ok: true };
}
