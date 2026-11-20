import { Router } from 'express';
import { z } from 'zod';
import { objectId } from '../../helpers/common.validator.js';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requirePermission } from '../../middlewares/permission.middleware.js';
import { uploadDocument, uploadImage } from '../../middlewares/upload.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import * as controller from './media.controller.js';

const params = z.object({ id: objectId });
const mediaParams = z.object({ id: objectId, mediaId: objectId });

/** One gallery router per owner type, so the permission keys stay explicit (project:* or property:*). */
function galleryRouter(ownerType, viewKey, manageKey) {
  const router = Router({ mergeParams: true });
  router.use(requireAuth);
  router.use((req, res, next) => {
    req.mediaOwner = ownerType;
    next();
  });
  // GET    /:id/photos                   list photos (cover first)
  router.get('/', requirePermission(viewKey), validate({ params }), controller.list);
  // POST   /:id/photos                   upload one photo (multipart field "file", optional "caption")
  router.post('/', requirePermission(manageKey), uploadImage, validate({ params }), controller.upload);
  // GET    /:id/photos/:mediaId/file     the image itself
  router.get('/:mediaId/file', requirePermission(viewKey), validate({ params: mediaParams }), controller.file);
  // POST   /:id/photos/:mediaId/cover    make this the cover photo
  router.post('/:mediaId/cover', requirePermission(manageKey), validate({ params: mediaParams }), controller.cover);
  // DELETE /:id/photos/:mediaId          remove a photo
  router.delete('/:mediaId', requirePermission(manageKey), validate({ params: mediaParams }), controller.remove);
  return router;
}

const documentQuery = z.object({ kind: z.enum(['brochure', 'floor_plan']) });
// Other owners accept any of their kinds (or none = every kind the caller may see). The service rejects a kind the owner cannot hold.
const anyDocumentQuery = z.object({ kind: z.enum(['booking_document', 'attachment', 'id_proof', 'agreement', 'receipt_proof']).optional() });

/** Project brochure and floor plans (PDF, plus images for floor plans). Same permissions as the gallery. */
function documentsRouter(ownerType = 'project', viewKey = 'project:view', manageKey = 'project:manage', query = documentQuery) {
  const router = Router({ mergeParams: true });
  router.use(requireAuth);
  router.use((req, res, next) => {
    req.mediaOwner = ownerType;
    next();
  });
  // GET    /:id/documents?kind=brochure|floor_plan   list
  router.get('/', requirePermission(viewKey), validate({ params, query }), controller.listDocuments);
  // POST   /:id/documents                              upload (multipart: file, kind, optional caption)
  router.post('/', requirePermission(manageKey), uploadDocument, validate({ params }), controller.uploadDocument);
  // GET    /:id/documents/:mediaId/file                the file itself
  router.get('/:mediaId/file', requirePermission(viewKey), validate({ params: mediaParams }), controller.file);
  // DELETE /:id/documents/:mediaId                     remove
  router.delete('/:mediaId', requirePermission(manageKey), validate({ params: mediaParams }), controller.remove);
  return router;
}

export const projectDocumentsRouter = documentsRouter();
/** Booking documents (agreement, ID and payment proof; PDF or image): view with booking:view, change with booking:create. */
export const bookingDocumentsRouter = documentsRouter('booking', 'booking:view', 'booking:create', anyDocumentQuery);
/** Customer files (reached through a booking): view with booking:view, change with booking:create. */
export const customerDocumentsRouter = documentsRouter('customer', 'booking:view', 'booking:create', anyDocumentQuery);
/** Site visit files: view with sitevisit:view, change with sitevisit:manage. */
export const siteVisitDocumentsRouter = documentsRouter('site_visit', 'sitevisit:view', 'sitevisit:manage', anyDocumentQuery);
/** Proof of a payment received: view with payment:view, add with payment:record. */
export const paymentDocumentsRouter = documentsRouter('payment', 'payment:view', 'payment:record', anyDocumentQuery);
export const projectPhotosRouter = galleryRouter('project', 'project:view', 'project:manage');
export const propertyPhotosRouter = galleryRouter('property', 'property:view', 'property:manage');
