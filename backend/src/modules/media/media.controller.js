// Thin HTTP layer for project/property photos. The owner type comes from the router that mounts these handlers.
import { AppError } from '../../utils/AppError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import * as media from './media.service.js';

const owner = (req) => ({ ownerType: req.mediaOwner, ownerId: req.params.id });

export const list = asyncHandler(async (req, res) => {
  res.json({ data: await media.listMedia({ req, ...owner(req) }) });
});

export const upload = asyncHandler(async (req, res) => {
  res.status(201).json({ data: await media.uploadMedia({ req, ...owner(req), file: req.file, caption: req.body?.caption }) });
});

/** Project documents (brochure, floor plans). The kind comes from the query string (list) or the form field (upload). */
export const listDocuments = asyncHandler(async (req, res) => {
  res.json({ data: await media.listMedia({ req, ...owner(req), kind: req.validated.query.kind ?? 'documents' }) });
});

export const uploadDocument = asyncHandler(async (req, res) => {
  const kinds = media.documentKindsOf(req.mediaOwner);
  // A booking has always taken plain documents without naming a kind, so that stays the default there.
  const kind = req.body?.kind ?? (kinds.length === 1 ? kinds[0] : kinds.includes('booking_document') ? 'booking_document' : undefined);
  if (!kinds.includes(kind)) {
    throw new AppError(`Choose what you are uploading: ${kinds.join(' or ')}`, { status: 422, code: 'VALIDATION_ERROR' });
  }
  res.status(201).json({ data: await media.uploadMedia({ req, ...owner(req), file: req.file, caption: req.body?.caption, kind }) });
});

export const file = asyncHandler(async (req, res) => {
  const { stream, mimeType, size, name } = await media.openMedia({ req, ...owner(req), mediaId: req.params.mediaId });
  res.setHeader('Content-Type', mimeType);
  // Uploaded files are shown, never run: no sniffing, and a sandboxed policy so a crafted PDF or image cannot script the page.
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  if (mimeType === 'application/pdf') res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.setHeader('Content-Length', size);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=300');
  stream.on('error', () => res.destroy());
  stream.pipe(res);
});

export const cover = asyncHandler(async (req, res) => {
  res.json({ data: await media.setCover({ req, ...owner(req), mediaId: req.params.mediaId }) });
});

export const remove = asyncHandler(async (req, res) => {
  res.json({ data: await media.removeMedia({ req, ...owner(req), mediaId: req.params.mediaId }) });
});
