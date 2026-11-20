import { Router } from 'express';
import { idParams } from '../../helpers/common.validator.js';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requirePermission } from '../../middlewares/permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import * as controller from './projects.controller.js';
import { createProjectBody, listProjectsQuery, updateProjectBody } from './projects.validator.js';

// Mounted at /api/v1/projects (see routes/index.js).
const router = Router();
router.use(requireAuth);

// GET /api/v1/projects: list with unit stats (search, status, city, published, archived)
router.get('/', requirePermission('project:view'), validate({ query: listProjectsQuery }), controller.list);
// POST /api/v1/projects: create a project
router.post('/', requirePermission('project:manage'), validate({ body: createProjectBody }), controller.create);
// GET /api/v1/projects/options: id + name list for pickers
router.get('/options', requirePermission('project:view'), controller.options);
// GET /api/v1/projects/:id: one project with unit stats
router.get('/:id', requirePermission('project:view'), validate({ params: idParams }), controller.get);
// PATCH /api/v1/projects/:id: edit details
router.patch('/:id', requirePermission('project:manage'), validate({ params: idParams, body: updateProjectBody }), controller.update);
// POST /api/v1/projects/:id/archive | /restore: soft archive (refused while units are booked)
router.post('/:id/archive', requirePermission('project:archive'), validate({ params: idParams }), controller.archive);
router.post('/:id/restore', requirePermission('project:archive'), validate({ params: idParams }), controller.restore);

export default router;
