// Thin HTTP layer for communications and templates. Rules live in the two service files.
import { asyncHandler } from '../../utils/asyncHandler.js';
import * as communications from './communications.service.js';
import * as unmatched from './unmatched.service.js';
import { setConversationStatus } from './conversations.service.js';
import * as templates from './templates.service.js';

export const send = asyncHandler(async (req, res) => {
  res.status(201).json({ data: await communications.sendMessage({ req, leadId: req.params.leadId, body: req.body }) });
});

export const list = asyncHandler(async (req, res) => {
  res.json(await communications.listMessages({ req, query: req.validated.query }));
});

export const setStatus = asyncHandler(async (req, res) => {
  res.json({ data: await setConversationStatus({ req, leadId: req.params.leadId, status: req.body.status }) });
});

export const relink = asyncHandler(async (req, res) => {
  res.json({ data: await communications.relinkConversation({ req, leadId: req.params.leadId, targetLeadId: req.body.targetLeadId }) });
});

export const downloadMessageFile = asyncHandler(async (req, res) => {
  const { stream, name, mimeType, size } = await communications.openMessageAttachment({ req, id: req.params.id, index: req.params.index });
  res.setHeader('Content-Type', mimeType);
  if (size) res.setHeader('Content-Length', size);
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  stream.on('error', () => res.destroy());
  stream.pipe(res);
});

export const listUnmatched = asyncHandler(async (req, res) => res.json({ data: await unmatched.listUnmatched({ req }) }));
export const linkUnmatched = asyncHandler(async (req, res) => res.json({ data: await unmatched.linkUnmatched({ req, id: req.params.id, leadId: req.body.leadId }) }));
export const dismissUnmatched = asyncHandler(async (req, res) => res.json({ data: await unmatched.dismissUnmatched({ req, id: req.params.id }) }));

export const inbox = asyncHandler(async (req, res) => {
  res.json({ data: await communications.inbox({ req, query: req.validated.query }) });
});

export const markRead = asyncHandler(async (req, res) => {
  res.json({ data: await communications.markRead({ req, leadId: req.params.leadId }) });
});

export const listTemplates = asyncHandler(async (req, res) => {
  res.json({ data: await templates.listTemplates({ req, query: req.validated.query }) });
});

export const createTemplate = asyncHandler(async (req, res) => {
  res.status(201).json({ data: await templates.createTemplate({ req, body: req.body }) });
});

export const updateTemplate = asyncHandler(async (req, res) => {
  res.json({ data: await templates.updateTemplate({ req, id: req.params.id, body: req.body }) });
});

export const deleteTemplate = asyncHandler(async (req, res) => {
  res.json({ data: await templates.deleteTemplate({ req, id: req.params.id }) });
});

export const checkTemplateStatus = asyncHandler(async (req, res) => {
  res.json({ data: await templates.checkTemplateStatus({ req, id: req.params.id }) });
});

export const resend = asyncHandler(async (req, res) => {
  res.json({ data: await communications.resendMessage({ req, id: req.params.id }) });
});
