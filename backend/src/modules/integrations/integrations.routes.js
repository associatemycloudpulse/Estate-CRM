import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requirePermission } from '../../middlewares/permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import * as controller from './integrations.controller.js';
import { deliveryLogsQuery, providerParams, sendTestBody, updateIntegrationBody, webhookEventsQuery } from './integrations.validator.js';

// Mounted at /api/v1/integrations (see routes/index.js). Everything here needs `integration:manage`.
const router = Router();
router.use(requireAuth, requirePermission('integration:manage'));

// GET /api/v1/integrations: all providers with status, settings, sender, webhook health and which credentials are set
router.get('/', controller.list);
// GET /api/v1/integrations/usage: today's usage against the daily limit, retries waiting, last 7 days
router.get('/usage', controller.usage);
// GET /api/v1/integrations/logs/delivery: what happened to messages at the provider (filters: channel, event, failuresOnly)
router.get('/logs/delivery', validate({ query: deliveryLogsQuery }), controller.deliveryLogs);
// GET /api/v1/integrations/logs/webhooks: calls the providers made to us and what became of them (filters: provider, result)
router.get('/logs/webhooks', validate({ query: webhookEventsQuery }), controller.webhookEvents);
// PUT /api/v1/integrations/:provider: save mode, settings and credentials (blank credential = keep, null = clear)
router.put('/:provider', validate({ params: providerParams, body: updateIntegrationBody }), controller.update);
// POST /api/v1/integrations/:provider/test: check the connection and update the status
router.post('/:provider/test', validate({ params: providerParams }), controller.test);
// POST /api/v1/integrations/:provider/send-test: send one real test message (WhatsApp or email) to an address
router.post('/:provider/send-test', validate({ params: providerParams, body: sendTestBody }), controller.sendTest);
// POST /api/v1/integrations/:provider/disconnect: forget credentials and stop
router.post('/:provider/disconnect', validate({ params: providerParams }), controller.disconnect);

export default router;
