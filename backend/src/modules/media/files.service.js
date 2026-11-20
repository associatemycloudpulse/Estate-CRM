// File management across the whole company: the company logo, how much storage is used, and a read-only overview of every
// file's metadata (Media for projects, properties, bookings, customers, visits, payments; Attachment for leads).
// Nothing is copied: the overview reads both collections as they are, and downloads still go through the owner's own
// endpoint, so a file is only ever reachable by someone who may see the record it belongs to.
import { AppError } from '../../utils/AppError.js';
import { readStream, removeFile, storageProvider } from '../../helpers/storage.service.js';
import { hasPermission } from '../../helpers/permissions.helper.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { Company } from '../companies/company.model.js';
import { Attachment } from '../leads/attachment.model.js';
import { platformLimits, storageUsedBytes } from '../platform/platform.service.js';
import { User } from '../users/user.model.js';
import { Media, SENSITIVE_KINDS } from './media.model.js';
import { removeMedia, uploadMedia } from './media.service.js';

const OWNER_LABEL = { project: 'Project', property: 'Property', booking: 'Booking', customer: 'Customer', site_visit: 'Site visit', payment: 'Payment', company: 'Company', lead: 'Lead' };

/* -------------------------------------------------------------------- logo */

export const uploadLogo = ({ req, file }) => uploadMedia({ req, ownerType: 'company', ownerId: req.companyId, file, kind: 'logo' });

export async function removeLogo({ req }) {
  const company = await Company.findById(req.companyId).select('logoMediaId');
  if (!company?.logoMediaId) throw new AppError('There is no logo to remove', { status: 404, code: 'NOT_FOUND' });
  return removeMedia({ req, ownerType: 'company', ownerId: req.companyId, mediaId: company.logoMediaId });
}

/** The logo is not secret (every signed-in person sees it in the header) but it is still only served to signed-in people. */
export async function openLogo({ req }) {
  const company = await Company.findById(req.companyId).select('logoMediaId');
  const m = company?.logoMediaId ? await Media.findOne({ _id: company.logoMediaId, companyId: req.companyId, deletedAt: null }) : null;
  if (!m) throw new AppError('There is no logo', { status: 404, code: 'NOT_FOUND' });
  return { stream: await readStream(m.storageKey), mimeType: m.mimeType, size: m.size, name: m.originalName };
}

/* ---------------------------------------------------------------- overview */

export async function storageSummary({ req }) {
  const [used, limits] = await Promise.all([storageUsedBytes(req.companyId), platformLimits(req.companyId)]);
  return { provider: storageProvider(), usedBytes: used.bytes, files: used.files, quotaMb: limits.storageQuotaMb, maxFileMb: limits.maxFileMb, deletedFileRetentionDays: limits.deletedFileRetentionDays };
}

const projection = (source, kindExpr, ownerTypeExpr, ownerIdExpr) => ({
  $project: { name: '$originalName', kind: kindExpr, ownerType: ownerTypeExpr, ownerId: ownerIdExpr, size: 1, mimeType: 1, uploadedBy: 1, createdAt: 1, deletedAt: 1, source: { $literal: source } },
});

/** Every file's metadata, newest first. `deleted: true` lists the removed files still waiting for their retention period to pass. */
export async function listFiles({ req, query }) {
  const sensitive = hasPermission(req.permissions, 'file:view_sensitive');
  const state = query.deleted ? { deletedAt: { $ne: null } } : { deletedAt: null };
  const base = { companyId: req.companyId, ...state };
  const mediaMatch = { ...base, ...(sensitive ? {} : { kind: { $nin: SENSITIVE_KINDS } }), ...(query.ownerType && query.ownerType !== 'lead' ? { ownerType: query.ownerType } : {}) };
  const pipeline = [{ $match: mediaMatch }, projection('media', { $ifNull: ['$kind', 'photo'] }, '$ownerType', '$ownerId')];
  const includeLeads = !query.ownerType || query.ownerType === 'lead';
  if (query.ownerType === 'lead') pipeline[0] = { $match: { _id: null } }; // nothing from media
  if (includeLeads) pipeline.push({ $unionWith: { coll: Attachment.collection.name, pipeline: [{ $match: base }, projection('attachment', { $literal: 'attachment' }, { $literal: 'lead' }, '$leadId')] } });
  pipeline.push({ $sort: { createdAt: -1 } });
  const limit = query.limit;
  const skip = (query.page - 1) * limit;
  const [rows, mediaTotal, leadTotal] = await Promise.all([
    Media.aggregate([...pipeline, { $skip: skip }, { $limit: limit }]),
    query.ownerType === 'lead' ? 0 : Media.countDocuments(mediaMatch),
    includeLeads ? Attachment.countDocuments(base) : 0,
  ]);
  const people = new Map((await User.find({ _id: { $in: rows.map((r) => r.uploadedBy).filter(Boolean) } }).select('name')).map((u) => [String(u._id), u.name]));
  const total = mediaTotal + leadTotal;
  return {
    data: rows.map((r) => ({
      id: String(r._id),
      name: r.name,
      kind: r.kind,
      sensitive: SENSITIVE_KINDS.includes(r.kind),
      ownerType: r.ownerType,
      ownerLabel: OWNER_LABEL[r.ownerType] ?? r.ownerType,
      ownerId: String(r.ownerId),
      size: r.size,
      mimeType: r.mimeType,
      uploadedByName: people.get(String(r.uploadedBy)) ?? null,
      createdAt: r.createdAt,
      deletedAt: r.deletedAt ?? null,
    })),
    meta: { page: query.page, limit, total, totalPages: Math.ceil(total / limit), hasNext: skip + rows.length < total, hasPrev: query.page > 1 },
  };
}

/* --------------------------------------------------------------- retention */

/**
 * Erases the files of records removed longer ago than each company's retention period (default 30 days; the Super Admin
 * can change it). The file is erased from storage first and the record afterwards, so a failure never leaves a record
 * that points at nothing without a retry. The audit trail of the upload and the removal is kept.
 */
export async function purgeDeletedFiles({ now = new Date() } = {}) {
  const companies = await Company.find({}).select('_id controls.deletedFileRetentionDays').lean();
  let purged = 0;
  for (const company of companies) {
    const days = company.controls?.deletedFileRetentionDays ?? 30;
    const cutoff = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
    let count = 0;
    for (const Model of [Media, Attachment]) {
      const rows = await Model.find({ companyId: company._id, deletedAt: { $lt: cutoff } }).limit(500).select('storageKey');
      for (const row of rows) {
        try {
          await removeFile(row.storageKey);
          await Model.collection.deleteOne({ _id: row._id });
          count += 1;
        } catch (error) {
          console.error('[jobs] could not erase a deleted file', row._id.toString(), error.message);
        }
      }
    }
    if (count) {
      purged += count;
      await writeAudit({ companyId: company._id, actor: { name: 'System' }, action: 'file.retention_purge', entityType: 'Company', entityId: company._id, summary: `Erased ${count} deleted files older than ${days} days`, meta: { count, days } });
    }
  }
  return { purged };
}
