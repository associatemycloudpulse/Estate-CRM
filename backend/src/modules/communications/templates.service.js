// Message templates and the placeholder filling used when a template is sent.
import { AppError } from '../../utils/AppError.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { getConnected } from '../integrations/integrations.service.js';
import { MessageTemplate } from './message-template.model.js';
import { sanitizeEmailHtml } from '../campaigns/email-html.js';
import { fetchTemplateStatus, mapMetaStatus } from './providers/template-status.js';

/** Only these may appear as {{placeholders}}: a typo such as {{nmae}} is rejected when saving, not sent to a customer. */
export const PLACEHOLDERS = ['name', 'firstName', 'leadCode', 'agent', 'company', 'project', 'property', 'siteVisitDate', 'bookingId', 'paymentDueDate'];

const invalid = (path, message) =>
  new AppError('Validation failed', { status: 422, code: 'VALIDATION_ERROR', details: [{ in: 'body', path, message }] });

export function unknownPlaceholders(text) {
  return [...new Set([...String(text ?? '').matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]))].filter((p) => !PLACEHOLDERS.includes(p));
}

export function renderText(text, vars) {
  return String(text ?? '').replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key) => vars[key] ?? '');
}

export function leadVars({ lead, agentName, companyName }) {
  const name = lead.name?.trim() ?? '';
  return { name, firstName: name.split(/\s+/)[0] ?? '', leadCode: lead.leadCode, agent: agentName ?? '', company: companyName ?? '' };
}

export function serializeTemplate(t) {
  return {
    id: t._id.toString(),
    name: t.name,
    channel: t.channel,
    subject: t.subject ?? null,
    body: t.body,
    bodyHtml: t.bodyHtml ?? '',
    blocks: t.blocks ?? null,
    editor: t.editor ?? 'text',
    whatsappTemplateName: t.whatsappTemplateName ?? null,
    language: t.language,
    // Only a WhatsApp template that names an approved Meta template has an approval state ("unverified" until checked).
    approval: t.channel === 'whatsapp' && t.whatsappTemplateName ? { status: t.approval?.status ?? 'unverified', reason: t.approval?.reason ?? null, checkedAt: t.approval?.checkedAt ?? null } : null,
    active: t.active,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}

function check(t) {
  const bad = unknownPlaceholders(`${t.subject ?? ''} ${t.body} ${t.bodyHtml ?? ''}`);
  if (bad.length) throw invalid('body', `Unknown placeholder: ${bad.map((b) => `{{${b}}}`).join(', ')}. Use ${PLACEHOLDERS.map((p) => `{{${p}}}`).join(', ')}.`);
  if (t.channel === 'email' && !t.subject) throw invalid('subject', 'Email templates need a subject');
}

const duplicate = (error) =>
  error.code === 11000 ? new AppError('A template with this name already exists for this channel', { status: 409, code: 'DUPLICATE' }) : error;

export async function listTemplates({ req, query }) {
  const filter = { companyId: req.companyId };
  if (query.channel) filter.channel = query.channel;
  if (query.active !== undefined) filter.active = query.active;
  const rows = await MessageTemplate.find(filter).sort({ channel: 1, name: 1 });
  return rows.map(serializeTemplate);
}

export async function createTemplate({ req, body }) {
  const email = body.channel === 'email';
  const data = {
    ...body,
    subject: email ? body.subject : undefined,
    // The HTML design is for email only, and is cleaned before it is stored.
    bodyHtml: email && body.bodyHtml ? sanitizeEmailHtml(body.bodyHtml) : undefined,
    blocks: email ? body.blocks : undefined,
    editor: email ? body.editor : 'text',
    whatsappTemplateName: body.channel === 'whatsapp' ? body.whatsappTemplateName : undefined,
  };
  check(data);
  let template;
  try {
    template = await MessageTemplate.create({ ...data, companyId: req.companyId, createdBy: req.user._id });
  } catch (error) {
    throw duplicate(error);
  }
  await writeAudit({ req, action: 'template.create', entityType: 'MessageTemplate', entityId: template._id, summary: `Created template ${template.name}`, after: serializeTemplate(template) });
  return serializeTemplate(template);
}

async function load(req, id) {
  const template = await MessageTemplate.findOne({ _id: id, companyId: req.companyId });
  if (!template) throw new AppError('Template not found', { status: 404, code: 'NOT_FOUND' });
  return template;
}

export async function updateTemplate({ req, id, body }) {
  const template = await load(req, id);
  if (body.channel && body.channel !== template.channel) throw invalid('channel', 'The channel of a template cannot be changed. Create a new template instead.');
  const before = serializeTemplate(template);
  const approvedFormBefore = `${template.whatsappTemplateName ?? ''}|${template.language}`;
  for (const key of ['name', 'subject', 'body', 'whatsappTemplateName', 'language', 'active', 'blocks', 'editor']) {
    if (body[key] !== undefined) template[key] = body[key];
  }
  if (body.bodyHtml !== undefined) template.bodyHtml = sanitizeEmailHtml(body.bodyHtml);
  if (template.channel === 'whatsapp') {
    template.bodyHtml = undefined;
    template.blocks = undefined;
    template.editor = 'text';
  }
  if (template.channel === 'whatsapp') template.subject = undefined;
  else template.whatsappTemplateName = undefined;
  // A different Meta template (name or language) has not been checked yet.
  if (`${template.whatsappTemplateName ?? ''}|${template.language}` !== approvedFormBefore) template.approval = undefined;
  check(template);
  try {
    await template.save();
  } catch (error) {
    throw duplicate(error);
  }
  await writeAudit({ req, action: 'template.update', entityType: 'MessageTemplate', entityId: template._id, summary: `Updated template ${template.name}`, before, after: serializeTemplate(template) });
  return serializeTemplate(template);
}

/** Safe to delete: sent messages keep their own copy of the text. */
export async function deleteTemplate({ req, id }) {
  const template = await load(req, id);
  await template.deleteOne();
  await writeAudit({ req, action: 'template.delete', entityType: 'MessageTemplate', entityId: template._id, summary: `Deleted template ${template.name}` });
  return { ok: true };
}

export { load as loadTemplate };

/* ------------------------------------------------------------ approval status */

const ASK_WHATSAPP = 'Use "Check status" on the Templates page.';

/** Why a live send of this template is refused, or null when it may go. Only templates that name a Meta template are checked. */
export function approvalBlock(template) {
  if (!template?.whatsappTemplateName) return null;
  const { status, reason } = template.approval ?? {};
  if (status === 'approved') return null;
  if (status === 'pending') return 'WhatsApp has not approved this template yet. It is still waiting for review.';
  if (status === 'rejected') return `WhatsApp rejected this template${reason ? ` (${reason})` : ''}. Fix it in Meta, then check its status again.`;
  if (status === 'paused') return 'WhatsApp has paused this template, so it cannot be sent right now.';
  return `This template has not been checked with WhatsApp yet. ${ASK_WHATSAPP}`;
}

/** Asks Meta for the current state of the template and saves it. Needs a connected, live WhatsApp integration with a business account id. */
export async function checkTemplateStatus({ req, id }) {
  const template = await load(req, id);
  if (template.channel !== 'whatsapp' || !template.whatsappTemplateName) throw invalid('whatsappTemplateName', 'Only templates that name an approved WhatsApp template can be checked');
  const connection = await getConnected(req.companyId, 'whatsapp');
  if (!connection) throw new AppError('WhatsApp is not connected. Ask an admin to connect it under Integrations.', { status: 409, code: 'NOT_CONNECTED' });
  if (connection.mode === 'simulated') throw new AppError('WhatsApp is in simulated mode, so Meta cannot be asked. Switch it to Live under Integrations.', { status: 409, code: 'SIMULATED' });
  if (!connection.config.businessAccountId) throw invalid('businessAccountId', 'Add the Business account ID to the WhatsApp settings under Integrations first');

  let result;
  try {
    result = await fetchTemplateStatus({ config: connection.config, secrets: connection.secrets, name: template.whatsappTemplateName, language: template.language });
  } catch (error) {
    throw new AppError(error.message, { status: 502, code: 'PROVIDER_ERROR' });
  }
  template.approval = { status: result.status, reason: result.reason, checkedAt: new Date() };
  await template.save();
  await writeAudit({ req, action: 'template.check_status', entityType: 'MessageTemplate', entityId: template._id, summary: `Checked WhatsApp status of ${template.name}: ${result.status}`, meta: { status: result.status } });
  return serializeTemplate(template);
}

/**
 * Meta tells us when it approves, rejects or pauses a template (webhook field "message_template_status_update").
 * Matches the company's templates by Meta template name and language.
 */
export async function applyTemplateStatusEvent(companyId, value) {
  const name = value?.message_template_name;
  if (!name) return;
  const filter = { companyId, channel: 'whatsapp', whatsappTemplateName: name };
  if (value.message_template_language) filter.language = value.message_template_language;
  const reason = value.reason && value.reason !== 'NONE' ? String(value.reason).slice(0, 300) : undefined;
  await MessageTemplate.updateMany(filter, { $set: { approval: { status: mapMetaStatus(value.event), reason, checkedAt: new Date() } } });
}
