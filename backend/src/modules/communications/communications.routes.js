import { Router } from 'express';
import { idParams } from '../../helpers/common.validator.js';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requirePermission } from '../../middlewares/permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import * as controller from './communications.controller.js';
import { attachmentParams, conversationStatusBody, linkUnmatchedBody, inboxQuery, leadParams, relinkBody, listMessagesQuery, listTemplatesQuery, sendMessageBody, templateBody, updateTemplateBody } from './communications.validator.js';

// Mounted at /api/v1/communications (see routes/index.js).
const router = Router();
router.use(requireAuth);

// GET /api/v1/communications/inbox: conversations (latest message, unread, owner, status), newest first. Filters: q, channel, unread, assignee, status
router.get('/inbox', requirePermission('communication:view'), validate({ query: inboxQuery }), controller.inbox);
// PATCH /api/v1/communications/leads/:leadId/status: mark the conversation open, pending or resolved
router.patch('/leads/:leadId/status', requirePermission('communication:send'), validate({ params: leadParams, body: conversationStatusBody }), controller.setStatus);
// GET /api/v1/communications?leadId=: message history of one lead (paginated, newest first)
router.get('/', requirePermission('communication:view'), validate({ query: listMessagesQuery }), controller.list);
// POST /api/v1/communications/leads/:leadId/send: send WhatsApp or email (template or own text)
router.post('/leads/:leadId/send', requirePermission('communication:send'), validate({ params: leadParams, body: sendMessageBody }), controller.send);
// GET /api/v1/communications/unmatched: emails from people who are not leads yet (people who can assign leads)
router.get('/unmatched', requirePermission('communication:view'), requirePermission('lead:assign'), controller.listUnmatched);
// POST /api/v1/communications/unmatched/:id/link: record that email on a lead; POST .../dismiss: not a customer
router.post('/unmatched/:id/link', requirePermission('communication:send'), requirePermission('lead:assign'), validate({ params: idParams, body: linkUnmatchedBody }), controller.linkUnmatched);
router.post('/unmatched/:id/dismiss', requirePermission('communication:send'), requirePermission('lead:assign'), validate({ params: idParams }), controller.dismissUnmatched);
// GET /api/v1/communications/:id/attachments/:index: download a file that went with a message
router.get('/:id/attachments/:index', requirePermission('communication:view'), validate({ params: attachmentParams }), controller.downloadMessageFile);
// POST /api/v1/communications/leads/:leadId/relink: move this conversation onto another lead (needs lead:update too)
router.post('/leads/:leadId/relink', requirePermission('communication:send'), requirePermission('lead:update'), validate({ params: leadParams, body: relinkBody }), controller.relink);
// POST /api/v1/communications/:id/resend: send a failed message again (checks consent, connection, limits as a new send)
router.post('/:id/resend', requirePermission('communication:send'), validate({ params: idParams }), controller.resend);
// POST /api/v1/communications/leads/:leadId/read: mark the lead's inbound messages as read
router.post('/leads/:leadId/read', requirePermission('communication:view'), validate({ params: leadParams }), controller.markRead);

// GET /api/v1/communications/templates: message templates (filters: channel, active)
router.get('/templates', requirePermission('communication:view'), validate({ query: listTemplatesQuery }), controller.listTemplates);
// POST /api/v1/communications/templates: create a template
router.post('/templates', requirePermission('template:manage'), validate({ body: templateBody }), controller.createTemplate);
// PATCH /api/v1/communications/templates/:id: edit (the channel cannot change)
router.patch('/templates/:id', requirePermission('template:manage'), validate({ params: idParams, body: updateTemplateBody }), controller.updateTemplate);
// POST /api/v1/communications/templates/:id/check-status: ask WhatsApp whether it approved the template
router.post('/templates/:id/check-status', requirePermission('template:manage'), validate({ params: idParams }), controller.checkTemplateStatus);
// DELETE /api/v1/communications/templates/:id: delete (sent messages keep their text)
router.delete('/templates/:id', requirePermission('template:manage'), validate({ params: idParams }), controller.deleteTemplate);

export default router;
