// Platform controls: limits the rest of the app must respect. Everyone signed in can read them (so screens can explain a
// refusal). The files and audit trail limits can be changed by the Super Admin and the Admin; every other company
// control belongs to the Super Admin alone (see the super-admin module).
import { AuditLog } from '../audit-logs/audit-log.model.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { Company } from '../companies/company.model.js';

export const MB = 1024 * 1024;
export const DEFAULT_DELETED_FILE_DAYS = 30;

/** The effective limits of a company (a null control falls back to the built-in default). */
export async function platformLimits(companyId) {
  const company = await Company.findById(companyId).select('controls').lean();
  const c = company?.controls ?? {};
  return {
    auditRetentionDays: c.auditRetentionDays ?? null,
    maxFileMb: c.maxFileMb ?? null,
    storageQuotaMb: c.storageQuotaMb ?? null,
    deletedFileRetentionDays: c.deletedFileRetentionDays ?? DEFAULT_DELETED_FILE_DAYS,
  };
}

/** Changes the files and audit trail limits that were sent; null clears one. */
export async function updateFileLimits({ req, body }) {
  const company = await Company.findById(req.companyId);
  const before = await platformLimits(req.companyId);
  for (const [key, value] of Object.entries(body)) company.set(`controls.${key}`, value ?? undefined);
  await company.save();
  const after = await platformLimits(req.companyId);
  await writeAudit({ req, action: 'settings.file_limits_update', entityType: 'Company', entityId: company._id, summary: 'Updated the files and audit trail limits', before, after });
  return after;
}

/** The largest upload allowed for a file kind: the kind's own limit, lowered further when a cap is set. */
export async function maxUploadBytes(companyId, builtInBytes) {
  const { maxFileMb } = await platformLimits(companyId);
  return maxFileMb ? Math.min(builtInBytes, maxFileMb * MB) : builtInBytes;
}

/** Bytes of every file the company holds (not deleted): photos, documents and lead attachments. */
export async function storageUsedBytes(companyId) {
  const { Media } = await import('../media/media.model.js');
  const { Attachment } = await import('../leads/attachment.model.js');
  const sum = async (Model) => (await Model.aggregate([{ $match: { companyId, deletedAt: null } }, { $group: { _id: null, bytes: { $sum: '$size' }, files: { $sum: 1 } } }]))[0] ?? { bytes: 0, files: 0 };
  const [media, attachments] = await Promise.all([sum(Media), sum(Attachment)]);
  return { bytes: media.bytes + attachments.bytes, files: media.files + attachments.files };
}

/** Refuses an upload that would pass the company's storage quota (when one is set). */
export async function assertWithinQuota(companyId, addingBytes) {
  const { storageQuotaMb } = await platformLimits(companyId);
  if (!storageQuotaMb) return;
  const { bytes } = await storageUsedBytes(companyId);
  if (bytes + addingBytes > storageQuotaMb * MB) {
    const { AppError } = await import('../../utils/AppError.js');
    throw new AppError(`The company's file storage is full (${storageQuotaMb} MB). Ask an administrator to raise the limit, or remove files you no longer need.`, { status: 413, code: 'STORAGE_QUOTA' });
  }
}

/**
 * Erases audit entries older than each company's retention period. This is the ONLY code path that removes audit
 * entries: it goes around the model's immutability hooks on purpose, runs only for companies that have a
 * period, and leaves its own audit entry behind saying how many were erased.
 */
export async function purgeExpiredAudit({ now = new Date() } = {}) {
  const companies = await Company.find({ 'controls.auditRetentionDays': { $ne: null } }).select('controls').lean();
  let purged = 0;
  for (const company of companies) {
    const cutoff = new Date(now.getTime() - company.controls.auditRetentionDays * 24 * 60 * 60 * 1000);
    const result = await AuditLog.collection.deleteMany({ companyId: company._id, createdAt: { $lt: cutoff } });
    if (result.deletedCount) {
      purged += result.deletedCount;
      await writeAudit({ companyId: company._id, actor: { name: 'System' }, action: 'audit.retention_purge', entityType: 'Company', entityId: company._id, summary: `Erased ${result.deletedCount} audit entries older than ${company.controls.auditRetentionDays} days`, meta: { count: result.deletedCount, cutoff } });
    }
  }
  return { purged };
}
