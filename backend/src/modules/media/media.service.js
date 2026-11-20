// Photos for projects and properties. Same safety rules as lead documents: the file content must match its
// extension, names are cleaned, the storage key is generated server-side and downloads need the owner's view permission.
import { createHash } from 'node:crypto';
import { hasPermission } from '../../helpers/permissions.helper.js';
import { readStream, saveFile } from '../../helpers/storage.service.js';
import { AppError } from '../../utils/AppError.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { Booking } from '../bookings/booking.model.js';
import { bookingScopeFilter } from '../bookings/booking.shared.js';
import { Company } from '../companies/company.model.js';
import { assertWithinQuota, maxUploadBytes } from '../platform/platform.service.js';
import { CustomerProfile } from '../bookings/customer-profile.model.js';
import { Payment } from '../payments/payment.model.js';
import { Project } from '../projects/project.model.js';
import { SiteVisit } from '../site-visits/site-visit.model.js';
import { visitScopeFilter } from '../site-visits/site-visits.service.js';
import { Property } from '../properties/property.model.js';
import { Media, SENSITIVE_KINDS } from './media.model.js';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
const MAX_PER_OWNER = 20;

/** Photos are every file that is not a project document (older records have no `kind` at all). */
const NOT_PHOTO = ['brochure', 'floor_plan', 'booking_document', 'attachment', 'id_proof', 'agreement', 'receipt_proof', 'logo'];
const PHOTO = { kind: { $nin: NOT_PHOTO } };
const kindFilter = (kind) => (kind === 'photo' ? PHOTO : { kind });

const startsWith = (...bytes) => (buf) => bytes.every((b, i) => buf[i] === b);
const IMAGE_TYPES = {
  png: { mime: 'image/png', check: startsWith(0x89, 0x50, 0x4e, 0x47) },
  jpg: { mime: 'image/jpeg', check: startsWith(0xff, 0xd8, 0xff) },
  jpeg: { mime: 'image/jpeg', check: startsWith(0xff, 0xd8, 0xff) },
  webp: { mime: 'image/webp', check: (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' },
};

const PDF_TYPE = { mime: 'application/pdf', check: (b) => b.subarray(0, 5).toString() === '%PDF-' };
/** Which files each kind accepts. Documents also take a PDF, checked by its first bytes like the images. */
const KIND_TYPES = {
  photo: IMAGE_TYPES,
  brochure: { pdf: PDF_TYPE },
  floor_plan: { ...IMAGE_TYPES, pdf: PDF_TYPE },
  booking_document: { ...IMAGE_TYPES, pdf: PDF_TYPE },
  attachment: { ...IMAGE_TYPES, pdf: PDF_TYPE },
  id_proof: { ...IMAGE_TYPES, pdf: PDF_TYPE },
  agreement: { pdf: PDF_TYPE },
  receipt_proof: { ...IMAGE_TYPES, pdf: PDF_TYPE },
  logo: IMAGE_TYPES,
};
const KIND_LABEL = { photo: 'photo', brochure: 'brochure', floor_plan: 'floor plan', booking_document: 'document', attachment: 'file', id_proof: 'ID proof', agreement: 'agreement', receipt_proof: 'payment proof', logo: 'logo' };
const KIND_MAX = { photo: 20, brochure: 5, floor_plan: 20, booking_document: 30, attachment: 30, id_proof: 10, agreement: 10, receipt_proof: 10, logo: 1 };
/** Which kinds each owner can hold. */
const OWNER_KINDS = {
  project: ['photo', 'brochure', 'floor_plan'],
  property: ['photo'],
  booking: ['booking_document', 'id_proof', 'agreement'],
  customer: ['attachment', 'id_proof'],
  site_visit: ['attachment'],
  payment: ['receipt_proof'],
  company: ['logo'],
};
const canSeeSensitive = (req) => hasPermission(req.permissions, 'file:view_sensitive');
/** The kinds of an owner this person may see: sensitive ones only with file:view_sensitive. */
const visibleKinds = (req, ownerType) => OWNER_KINDS[ownerType].filter((k) => !SENSITIVE_KINDS.includes(k) || canSeeSensitive(req));

/** What differs between owners: how to find one (with the caller's data scope) and the words for messages. */
const OWNERS = {
  project: { label: 'Project', find: (req, id) => Project.findOne({ _id: id, companyId: req.companyId }) },
  property: { label: 'Property', find: (req, id) => Property.findOne({ _id: id, companyId: req.companyId }) },
  // Bookings follow the caller's data scope (an agent sees only their own); projects and properties are company-wide.
  booking: { label: 'Booking', find: (req, id) => Booking.findOne({ _id: id, ...bookingScopeFilter(req) }) },
  // A customer is reachable only through a booking the caller may see.
  customer: {
    label: 'Customer',
    find: async (req, id) => ((await Booking.exists({ ...bookingScopeFilter(req), customerProfileId: id })) ? CustomerProfile.findOne({ _id: id, companyId: req.companyId }) : null),
  },
  site_visit: { label: 'Site visit', find: (req, id) => SiteVisit.findOne({ _id: id, ...visitScopeFilter(req) }) },
  // A payment is reachable through its booking.
  payment: {
    label: 'Payment',
    find: async (req, id) => {
      const payment = await Payment.findOne({ _id: id, companyId: req.companyId });
      return payment && (await Booking.exists({ ...bookingScopeFilter(req), _id: payment.bookingId })) ? payment : null;
    },
  },
  company: { label: 'Company', find: (req, id) => (String(id) === String(req.companyId) ? Company.findById(req.companyId) : null) },
};
const ownerName = (o) => o.name ?? o.title ?? o.bookingCode ?? o.visitCode ?? o.receiptNo ?? 'record';

const reject = (message, code = 'INVALID_FILE', status = 422) => new AppError(message, { status, code });

function cleanName(name) {
  const base = String(name ?? 'photo').split(/[\\/]/).pop();
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f"<>:*?|]/g, '').trim().slice(0, 120);
  return cleaned || 'photo';
}

export function serializeMedia(m) {
  return {
    id: m._id.toString(),
    name: m.originalName,
    caption: m.caption ?? null,
    kind: m.kind ?? 'photo',
    sensitive: SENSITIVE_KINDS.includes(m.kind),
    mimeType: m.mimeType,
    size: m.size,
    isCover: m.isCover,
    createdAt: m.createdAt,
  };
}

/** The owner must exist in this company (and inside the caller's scope). Archived owners are read-only, like archived leads. */
async function loadOwner(req, ownerType, ownerId, { write = false } = {}) {
  const { find, label } = OWNERS[ownerType];
  const owner = await find(req, ownerId);
  if (!owner) throw new AppError(`${label} not found`, { status: 404, code: 'NOT_FOUND' });
  if (write && owner.archivedAt) {
    throw new AppError(`Archived ${label.toLowerCase()}s are read-only. Restore it first.`, { status: 409, code: 'ARCHIVED' });
  }
  return owner;
}

async function loadMedia(req, ownerType, ownerId, mediaId) {
  const m = await Media.findOne({ _id: mediaId, companyId: req.companyId, ownerType, ownerId, deletedAt: null });
  // A sensitive file is not even acknowledged to someone without the permission.
  if (!m || (SENSITIVE_KINDS.includes(m.kind) && !canSeeSensitive(req))) throw new AppError('File not found', { status: 404, code: 'NOT_FOUND' });
  return m;
}

/** Lists one kind, or (kind omitted) every document kind the caller may see on this owner. */
export async function listMedia({ req, ownerType, ownerId, kind = 'photo' }) {
  await loadOwner(req, ownerType, ownerId);
  const filter = { companyId: req.companyId, ownerType, ownerId, deletedAt: null };
  if (kind === undefined || kind === 'documents') Object.assign(filter, { kind: { $in: visibleKinds(req, ownerType).filter((k) => k !== 'photo') } });
  else if (SENSITIVE_KINDS.includes(kind) && !canSeeSensitive(req)) return [];
  else Object.assign(filter, kindFilter(kind));
  const rows = await Media.find(filter).sort({ isCover: -1, createdAt: 1 });
  return rows.map(serializeMedia);
}

export async function uploadMedia({ req, ownerType, ownerId, file, caption, kind = 'photo' }) {
  if (!file) throw reject(`Choose a ${KIND_LABEL[kind]} to upload`, 'FILE_REQUIRED');
  if (!OWNER_KINDS[ownerType].includes(kind)) throw reject(`A ${OWNERS[ownerType].label.toLowerCase()} cannot hold a ${KIND_LABEL[kind]}`, 'KIND_NOT_ALLOWED');
  if (SENSITIVE_KINDS.includes(kind) && !canSeeSensitive(req)) {
    throw new AppError('You do not have permission to add sensitive documents', { status: 403, code: 'FORBIDDEN', details: { required: ['file:view_sensitive'] } });
  }
  const owner = await loadOwner(req, ownerType, ownerId, { write: true });

  const name = cleanName(file.originalname);
  const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
  const allowed = KIND_TYPES[kind];
  const type = allowed[ext];
  if (!type) throw reject(`.${ext || 'unknown'} files are not allowed. Allowed: ${Object.keys(allowed).join(', ')}`, 'FILE_TYPE_NOT_ALLOWED');
  // The kind's own limit, lowered further when the Super Admin capped uploads for this company.
  const limit = await maxUploadBytes(req.companyId, kind === 'photo' || kind === 'logo' ? MAX_IMAGE_BYTES : MAX_DOCUMENT_BYTES);
  if (file.buffer?.length > limit) throw reject(`The file is too large (max ${Math.round((limit / (1024 * 1024)) * 10) / 10} MB)`, 'FILE_TOO_LARGE', 413);
  if (!file.buffer?.length) throw reject('The file is empty', 'FILE_EMPTY');
  if (!type.check(file.buffer)) throw reject('The file content does not match its extension', 'FILE_CONTENT_MISMATCH');
  await assertWithinQuota(req.companyId, file.buffer.length);

  const count = await Media.countDocuments({ companyId: req.companyId, ownerType, ownerId, deletedAt: null, ...kindFilter(kind) });
  // A company has ONE logo: a new one replaces the old one instead of being refused.
  if (kind !== 'logo' && count >= KIND_MAX[kind]) throw reject(`At most ${KIND_MAX[kind]} ${KIND_LABEL[kind]}s can be added`, 'TOO_MANY_FILES', 409);

  const storageKey = await saveFile(req.companyId.toString(), file.buffer);
  const data = {
    companyId: req.companyId,
    ownerType,
    ownerId: owner._id,
    kind,
    uploadedBy: req.user._id,
    originalName: name,
    caption: caption ? String(caption).slice(0, 160) : undefined,
    mimeType: type.mime,
    size: file.buffer.length,
    storageKey,
    sha256: createHash('sha256').update(file.buffer).digest('hex'),
  };
  // The first photo becomes the cover. If two first uploads race, the unique cover index rejects one,
  // so that one is saved as an ordinary photo instead of failing the upload.
  let media;
  try {
    media = await Media.create({ ...data, isCover: kind === 'photo' && count === 0 });
  } catch (error) {
    if (error.code !== 11000 || count !== 0) throw error;
    media = await Media.create({ ...data, isCover: false });
  }
  if (kind === 'logo') {
    await Media.updateMany({ companyId: req.companyId, ownerType: 'company', kind: 'logo', _id: { $ne: media._id }, deletedAt: null }, { $set: { deletedAt: new Date(), deletedBy: req.user._id } });
    await Company.updateOne({ _id: req.companyId }, { $set: { logoMediaId: media._id } });
  }
  await writeAudit({
    req,
    action: kind === 'photo' ? `${ownerType}.photo_added` : `${ownerType}.${kind}_added`,
    entityType: OWNERS[ownerType].label,
    entityId: owner._id,
    summary: `Added a ${KIND_LABEL[kind]} to ${ownerName(owner)}`,
    meta: { mediaId: media._id.toString(), name, size: media.size, sensitive: SENSITIVE_KINDS.includes(kind) },
  });
  return serializeMedia(media);
}

/** The document kinds an owner can hold (photos excluded): what the upload form offers. */
export const documentKindsOf = (ownerType) => OWNER_KINDS[ownerType].filter((k) => k !== 'photo');

export async function openMedia({ req, ownerType, ownerId, mediaId }) {
  await loadOwner(req, ownerType, ownerId);
  const m = await loadMedia(req, ownerType, ownerId, mediaId);
  // Reading a sensitive document (ID proof, agreement) is itself recorded.
  if (SENSITIVE_KINDS.includes(m.kind)) {
    await writeAudit({ req, action: 'file.view_sensitive', entityType: OWNERS[ownerType].label, entityId: ownerId, summary: `Opened ${KIND_LABEL[m.kind]} ${m.originalName}`, meta: { mediaId: m._id.toString(), kind: m.kind } });
  }
  return { stream: await readStream(m.storageKey), mimeType: m.mimeType, size: m.size, name: m.originalName };
}

/** Making a photo the cover: clear the old cover first, then set the new one (the unique index guards a race). */
export async function setCover({ req, ownerType, ownerId, mediaId }) {
  await loadOwner(req, ownerType, ownerId, { write: true });
  const m = await loadMedia(req, ownerType, ownerId, mediaId);
  if (m.kind && m.kind !== 'photo') throw reject('Only a photo can be the cover', 'KIND_NOT_ALLOWED');
  if (!m.isCover) {
    await Media.updateMany({ companyId: req.companyId, ownerType, ownerId, isCover: true }, { $set: { isCover: false } });
    try {
      m.isCover = true;
      await m.save();
    } catch (error) {
      if (error.code === 11000) {
        throw new AppError('The cover was changed by someone else. Reload and try again.', { status: 409, code: 'CONCURRENT_UPDATE' });
      }
      throw error;
    }
  }
  return serializeMedia(m);
}

/** Soft delete; if the cover is removed, the oldest remaining photo takes over so a gallery always has a cover. */
export async function removeMedia({ req, ownerType, ownerId, mediaId }) {
  const owner = await loadOwner(req, ownerType, ownerId, { write: true });
  const m = await loadMedia(req, ownerType, ownerId, mediaId);
  const wasCover = m.isCover;
  m.deletedAt = new Date();
  m.deletedBy = req.user._id;
  m.isCover = false;
  await m.save();
  if (wasCover) {
    const next = await Media.findOne({ companyId: req.companyId, ownerType, ownerId, deletedAt: null, ...PHOTO }).sort({ createdAt: 1 });
    if (next) await Media.updateOne({ _id: next._id }, { $set: { isCover: true } });
  }
  if (m.kind === 'logo') await Company.updateOne({ _id: req.companyId, logoMediaId: m._id }, { $unset: { logoMediaId: 1 } });
  await writeAudit({
    req,
    action: m.kind && m.kind !== 'photo' ? `${ownerType}.${m.kind}_removed` : `${ownerType}.photo_removed`,
    entityType: OWNERS[ownerType].label,
    entityId: owner._id,
    summary: `Removed a ${KIND_LABEL[m.kind ?? 'photo']} from ${ownerName(owner)}`,
    meta: { mediaId: m._id.toString() },
  });
  return { ok: true };
}
