import { Router } from 'express';
import { idParams } from '../../helpers/common.validator.js';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requirePermission } from '../../middlewares/permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import * as controller from './notifications.controller.js';
import { listNotificationsQuery, updatePreferencesBody } from './notifications.validator.js';

// Mounted at /api/v1/notifications (see routes/index.js). Everything needs `notification:view`.
const router = Router();
router.use(requireAuth, requirePermission('notification:view'));

router.get('/', validate({ query: listNotificationsQuery }), controller.listNotifications); // GET /api/v1/notifications
router.get('/unread-count', controller.unreadCount); // GET /api/v1/notifications/unread-count
router.get('/preferences', controller.getPreferences); // GET /api/v1/notifications/preferences: which kinds you receive
router.put('/preferences', validate({ body: updatePreferencesBody }), controller.updatePreferences); // PUT /api/v1/notifications/preferences: { groups: { key: bool } }
router.post('/read-all', controller.markAllRead); // POST /api/v1/notifications/read-all
router.post('/:id/read', validate({ params: idParams }), controller.markRead); // POST /api/v1/notifications/:id/read
router.delete('/:id', validate({ params: idParams }), controller.deleteNotification); // DELETE /api/v1/notifications/:id

export default router;
