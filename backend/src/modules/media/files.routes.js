import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requirePermission } from '../../middlewares/permission.middleware.js';
import { uploadImage } from '../../middlewares/upload.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import * as files from './files.service.js';

// Mounted at /api/v1/files (see routes/index.js).
const router = Router();
router.use(requireAuth);

const listQuery = paginationQuerySchema.extend({
  ownerType: z.enum(['project', 'property', 'booking', 'customer', 'site_visit', 'payment', 'company', 'lead']).optional(),
  deleted: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
});

// GET /api/v1/files/logo: the company logo (any signed-in person; never a public URL)
router.get(
  '/logo',
  asyncHandler(async (req, res) => {
    let logo;
    try {
      logo = await files.openLogo({ req });
    } catch (error) {
      // No logo yet is a normal state, not an error: answer 204 so the browser does not log a red 404 on every page load.
      if (error?.status === 404) return res.status(204).end();
      throw error;
    }
    const { stream, mimeType, size } = logo;
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Length', size);
    res.setHeader('Cache-Control', 'private, max-age=300');
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  }),
);
// PUT /api/v1/files/logo: upload the company logo (multipart field "file"); it replaces the previous one
router.put('/logo', requirePermission('settings:manage'), uploadImage, asyncHandler(async (req, res) => res.json({ data: await files.uploadLogo({ req, file: req.file }) })));
// DELETE /api/v1/files/logo: remove the company logo
router.delete('/logo', requirePermission('settings:manage'), asyncHandler(async (req, res) => res.json({ data: await files.removeLogo({ req }) })));
// GET /api/v1/files/summary: storage used, the Super Admin's limits and where files are kept
router.get('/summary', requirePermission('settings:view'), asyncHandler(async (req, res) => res.json({ data: await files.storageSummary({ req }) })));
// GET /api/v1/files: metadata of every file (what it is attached to, who added it, size); no download here
router.get('/', requirePermission('settings:view'), validate({ query: listQuery }), asyncHandler(async (req, res) => res.json(await files.listFiles({ req, query: req.validated.query }))));

export default router;
