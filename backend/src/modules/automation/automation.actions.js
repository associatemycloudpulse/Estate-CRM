// What an automation can DO. Each action reuses the module that already owns that job (assignment, follow-ups,
// notifications, messaging) so rules, consent and limits stay in one place, and each one records what it made as a
// reference, never as a copy.
//
// An action returns { status: 'done' | 'skipped', resultRef?, message }. A skip is a normal outcome (the lead already has
// an owner, the customer withdrew consent) and is shown in history with the reason. A thrown error is a failure; one marked
// `permanent` is not retried.
import { env } from '../../config/env.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { Company } from '../companies/company.model.js';
import { Communication } from '../communications/communication.model.js';
import { MessageTemplate } from '../communications/message-template.model.js';
import { announceConversation } from '../communications/communications.realtime.js';
import { attemptDelivery } from '../communications/delivery.service.js';
import { placeholdersIn } from '../communications/providers/senders.js';
import { contextVars, missingMessage } from '../communications/template-context.service.js';
import { approvalBlock, leadVars, renderText } from '../communications/templates.service.js';
import { remainingToday } from '../communications/usage.service.js';
import { renderHtml, sanitizeEmailHtml } from '../campaigns/email-html.js';
import { eligibleUser } from '../follow-ups/follow-up-assignees.service.js';
import { dedupeKeyFor, findDuplicate, isDedupeConflict, toDueMinute } from '../follow-ups/follow-up.dedupe.js';
import { FollowUp } from '../follow-ups/follow-up.model.js';
import { FollowUpEvent } from '../follow-ups/follow-up-event.model.js';
import { syncNextFollowUp } from '../follow-ups/follow-ups.service.js';
import { escalationTargets } from '../follow-ups/reminders.service.js';
import { getConnected } from '../integrations/integrations.service.js';
import { Lead } from '../leads/lead.model.js';
import { assignToEligibleAgent } from '../leads/lead-assignment.service.js';
import { logActivity } from '../leads/lead.shared.js';
import { notify } from '../notifications/notifications.service.js';
import { User } from '../users/user.model.js';
import { WORKFLOW_FIELDS } from './automation.constants.js';

const AUTOMATION = { _id: null, name: 'Automation' };
const done = (message, resultRef) => ({ status: 'done', message, resultRef });
const skipped = (message) => ({ status: 'skipped', message });
const permanent = (message) => Object.assign(new Error(message), { permanent: true });

/** The stand-in for "the person who did it" when no person did: services written for a logged-in user accept it. */
export const systemRequest = (companyId) => ({ companyId, user: AUTOMATION, permissions: [], headers: {} });

const activeOwner = (lead) => (lead.ownerId ? User.findOne({ _id: lead.ownerId, companyId: lead.companyId, status: 'active' }) : null);
const clip = (text, n) => String(text ?? '').slice(0, n);
const fmt = (date) => new Date(date).toISOString().slice(0, 16).replace('T', ' ');

async function audit(ctx, summary, extra = {}) {
  await writeAudit({ companyId: ctx.companyId, actor: AUTOMATION, action: `automation.${ctx.action.type}`, entityType: 'Lead', entityId: ctx.lead._id, summary, meta: { executionId: ctx.exec._id.toString(), ruleId: ctx.rule._id.toString(), ...extra } });
}

/** Timeline entry on the lead. `data.automationExecutionId` lets the lead page link back to the run. */
const timeline = (ctx, type, summary, data = {}) => logActivity(systemRequest(ctx.companyId), ctx.lead._id, type, summary, { automationExecutionId: ctx.exec._id.toString(), ruleName: ctx.rule.name, ...data });

/* ------------------------------------------------------------ the actions */

async function assignAgent(ctx) {
  if (ctx.lead.ownerId) return skipped('The lead already has an owner, so it was not reassigned');
  const toUser = await assignToEligibleAgent({ req: systemRequest(ctx.companyId), lead: ctx.lead, settings: ctx.settings });
  if (!toUser) return skipped('No eligible agent is available right now (inactive, unavailable or at capacity)');
  return done(`Assigned to ${toUser.name}`, { kind: 'user', id: toUser._id.toString() });
}

/**
 * Creates a task for `owner`, once: `automationKey` is unique, so a retry returns the task that already exists. A task
 * that another rule or a person already made (the same duplicate rules as manual tasks) is skipped.
 */
async function createTask(ctx, { owner, type, title, notes, priority, dueAt }) {
  const automationKey = `${ctx.exec._id}:${ctx.index}`;
  const alreadyMade = (task) => done('The task already exists', { kind: 'follow_up', id: task._id.toString() });
  const own = await FollowUp.findOne({ automationKey }); // a retry: this action made it before, whatever its status now
  if (own) return alreadyMade(own);

  const identity = { leadId: ctx.lead._id, ownerId: owner._id, type, title: clip(title, 120).trim(), dueAt: toDueMinute(dueAt) };
  const matching = () => skipped('A matching open follow-up already exists, so a second one was not created');
  if (await findDuplicate(ctx.companyId, identity)) return matching();

  let task;
  try {
    task = await FollowUp.create({
      ...identity,
      companyId: ctx.companyId,
      teamId: owner.teamId ?? undefined,
      notes: notes ? clip(notes, 1000) : undefined,
      priority,
      reminderMinutesBefore: ctx.settings.followUp.defaultReminderMinutesBefore,
      automationKey,
      dedupeKey: dedupeKeyFor(identity),
    });
  } catch (error) {
    if (error?.code !== 11000) throw error;
    const twin = await FollowUp.findOne({ automationKey });
    if (twin) return alreadyMade(twin);
    if (!isDedupeConflict(error)) throw error;
    return matching();
  }
  dueAt = identity.dueAt;
  await syncNextFollowUp(ctx.companyId, ctx.lead._id);
  await FollowUpEvent.create({ companyId: ctx.companyId, followUpId: task._id, leadId: ctx.lead._id, type: 'created', actorName: AUTOMATION.name, text: `Created by automation "${ctx.rule.name}"`, data: { dueAt } });
  await timeline(ctx, 'follow_up', `Follow-up scheduled by automation: ${task.title} on ${fmt(dueAt)}`, { followUpId: task._id.toString() });
  await notify({ companyId: ctx.companyId, userId: owner._id, type: 'followup_assigned', title: `New follow-up: ${task.title}`, body: `${ctx.lead.name} · due ${fmt(dueAt)}`, link: { kind: 'lead', id: ctx.lead._id.toString() } });
  await audit(ctx, `Created follow-up for ${ctx.lead.leadCode}`, { followUpId: task._id.toString() });
  return done(`Follow-up created for ${owner.name}, due ${fmt(dueAt)}`, { kind: 'follow_up', id: task._id.toString() });
}

async function createFollowUp(ctx) {
  const { type = 'call', title, dueInMinutes = 60, priority = 'normal', description } = ctx.action.params;
  const owner = await activeOwner(ctx.lead);
  if (!owner) return skipped('The lead has no active owner to give the follow-up to');
  if (!(await eligibleUser(ctx.companyId, owner._id))) return skipped(`The lead owner ${owner.name} cannot work on follow-ups`);
  return createTask(ctx, { owner, type, title: title || `Follow up with ${ctx.lead.name}`, notes: description, priority, dueAt: new Date(Date.now() + dueInMinutes * 60_000) });
}

async function createEscalationTask(ctx) {
  const { title, dueInMinutes = 60 } = ctx.action.params;
  const owner = await activeOwner(ctx.lead);
  const [manager] = await escalationTargets(ctx.companyId, owner);
  const assignee = (await eligibleUser(ctx.companyId, manager?._id)) ?? (await eligibleUser(ctx.companyId, owner?._id));
  if (!assignee) return skipped('There is nobody to give the escalation task to');
  return createTask(ctx, {
    owner: { _id: assignee._id, name: assignee.name, teamId: assignee.teamId?._id },
    type: 'task',
    title: title || `Escalation: ${ctx.lead.name} (${ctx.lead.leadCode})`,
    notes: `Raised by automation "${ctx.rule.name}".`,
    priority: 'urgent',
    dueAt: new Date(Date.now() + dueInMinutes * 60_000),
  });
}

const alertText = (ctx) => ({
  title: clip(ctx.action.params.title || `Attention: ${ctx.lead.name}`, 160),
  body: clip(ctx.action.params.message || `${ctx.lead.leadCode} · ${ctx.rule.name}`, 400),
});

async function notifyPeople(ctx, people, label) {
  const { title, body } = alertText(ctx);
  let sent = 0;
  for (const person of people) {
    const doc = await notify({ companyId: ctx.companyId, userId: person._id, type: 'automation', title, body, link: { kind: 'lead', id: ctx.lead._id.toString() } });
    if (doc === null) throw new Error('The notification could not be saved');
    sent += 1;
  }
  await audit(ctx, `Notified ${label} about ${ctx.lead.leadCode}`);
  return done(`Notified ${sent} ${sent === 1 ? 'person' : 'people'}`);
}

async function notifyAgent(ctx) {
  const owner = await activeOwner(ctx.lead);
  if (!owner) return skipped('The lead has no active owner to notify');
  return notifyPeople(ctx, [owner], 'the agent');
}

async function notifyManager(ctx) {
  const owner = await activeOwner(ctx.lead);
  const managers = await escalationTargets(ctx.companyId, owner);
  if (!managers.length) return skipped('No manager was found to notify');
  return notifyPeople(ctx, managers, 'the manager');
}

/**
 * Sends an approved template. Consent, connection, template approval, missing visit/booking data and the daily limit are
 * checked here exactly as for a person sending (communications.service), and a blocked send is a skip with the reason,
 * never a pretend success. The message is created once per execution and action (unique automationKey).
 */
async function sendTemplate(ctx, channel) {
  const { lead, companyId } = ctx;
  const label = channel === 'whatsapp' ? 'WhatsApp' : 'Email';
  if (lead.consent?.[channel]?.status === 'withdrawn') return skipped(`The customer withdrew ${label} consent`);
  const to = channel === 'whatsapp' ? lead.phoneNormalized : lead.email;
  if (!to) return skipped(channel === 'email' ? 'The lead has no email address' : 'The lead has no valid phone number');

  const template = await MessageTemplate.findOne({ _id: ctx.action.params.templateId, companyId, channel });
  if (!template || !template.active) throw permanent('The template was deleted or switched off');
  const connection = await getConnected(companyId, channel);
  if (!connection) return skipped(`${label} is not connected`);
  let approved = null;
  if (channel === 'whatsapp') {
    if (!template.whatsappTemplateName) return skipped('Only a template approved by WhatsApp can be sent automatically');
    const blocked = connection.mode === 'live' ? approvalBlock(template) : null;
    if (blocked) return skipped(blocked);
    approved = template;
  }

  const owner = await activeOwner(lead);
  const company = await Company.findById(companyId).select('name');
  const vars = leadVars({ lead, agentName: owner?.name, companyName: company?.name });
  const used = [...placeholdersIn(template.body), ...placeholdersIn(template.subject ?? ''), ...placeholdersIn(template.bodyHtml ?? '')];
  const context = await contextVars({ companyId, lead, needed: used });
  const unmet = missingMessage(context.missing);
  if (unmet) return skipped(unmet);
  Object.assign(vars, context.vars);
  const text = renderText(template.body, vars);
  const subject = renderText(template.subject, vars);
  const html = channel === 'email' && template.bodyHtml ? renderHtml(sanitizeEmailHtml(template.bodyHtml), vars) : undefined;

  if (connection.mode === 'live') {
    const usage = await remainingToday(companyId, channel, connection.config);
    if (usage.remaining <= 0) return skipped(`The daily ${label} limit has been reached`);
  }

  const automationKey = `${ctx.exec._id}:${ctx.index}`;
  let record;
  try {
    record = await Communication.create({
      companyId,
      leadId: lead._id,
      channel,
      direction: 'out',
      subject: channel === 'email' ? subject : undefined,
      body: text,
      html,
      templateId: template._id,
      status: 'queued',
      automationKey,
      delivery: approved ? { template: { name: approved.whatsappTemplateName, language: approved.language, params: placeholdersIn(approved.body).map((p) => vars[p] ?? '') } } : undefined,
    });
  } catch (error) {
    if (error?.code !== 11000) throw error;
    const twin = await Communication.findOne({ automationKey });
    return done('The message was already sent', { kind: 'communication', id: twin._id.toString() }); // a crash after sending: never send twice
  }
  const outcome = await attemptDelivery({ record, connection, to, subject, extras: html ? { html } : {} });
  announceConversation(companyId, lead._id, outcome === 'failed' ? 'failed' : 'sent');
  const note = outcome === 'sent' ? 'sent' : outcome === 'simulated' ? 'recorded as a simulation (not sent)' : outcome === 'failed' ? 'failed' : 'queued to retry';
  await timeline(ctx, 'message', `Automation: ${label} ${note}: ${clip(text, 80)}`, { communicationId: record._id.toString(), channel });
  await audit(ctx, `${label} ${note} to ${lead.leadCode}`, { communicationId: record._id.toString(), outcome });
  // The customer was not "contacted by a person": lastContactedAt is left alone so the not-contacted rules stay honest.
  if (outcome === 'failed') throw permanent(`${label} message was not sent: ${record.error ?? 'provider error'}`);
  return done(`${label} ${note}`, { kind: 'communication', id: record._id.toString() });
}

/** Changes only the workflow fields on the allow-list (priority, tags). Stage, owner, consent and money are never touched. */
async function updateWorkflowFields(ctx) {
  const { priority, addTags = [] } = ctx.action.params;
  const lead = await Lead.findOne({ _id: ctx.lead._id, companyId: ctx.companyId });
  const set = {};
  const changes = [];
  if (priority && priority !== lead.priority) {
    set.priority = priority;
    changes.push(`priority ${lead.priority} → ${priority}`);
  }
  const tags = [...new Set([...(lead.tags ?? []), ...addTags.map((t) => clip(t, 40))])].slice(0, 20);
  if (tags.length !== (lead.tags ?? []).length) {
    set.tags = tags;
    changes.push(`tags: ${addTags.join(', ')}`);
  }
  if (!changes.length) return skipped('The lead already has these values');
  if (Object.keys(set).some((key) => !WORKFLOW_FIELDS.includes(key))) throw permanent('That field cannot be changed by automation');
  await Lead.updateOne({ _id: lead._id }, { $set: set });
  await timeline(ctx, set.priority ? 'priority_changed' : 'updated', `Automation updated: ${changes.join('; ')}`, { change: changes });
  await audit(ctx, `Updated ${lead.leadCode}: ${changes.join('; ')}`);
  return done(changes.join('; '));
}

export const ACTION_RUNNERS = {
  assign_agent: assignAgent,
  create_follow_up: createFollowUp,
  notify_agent: notifyAgent,
  notify_manager: notifyManager,
  send_whatsapp_template: (ctx) => sendTemplate(ctx, 'whatsapp'),
  send_email_template: (ctx) => sendTemplate(ctx, 'email'),
  create_escalation_task: createEscalationTask,
  update_workflow_fields: updateWorkflowFields,
};

/* ----------------------------------------------------------------- dry run */

/**
 * What an action WOULD do for this lead, with every check that could block it, and no side effects. Used by test mode
 * and preview so a rule is understood before it is switched on.
 */
export async function describeAction(ctx) {
  const { lead, companyId, action } = ctx;
  const owner = await activeOwner(lead);
  switch (action.type) {
    case 'assign_agent':
      return lead.ownerId ? { status: 'would_skip', message: 'The lead already has an owner, so it would not be reassigned' } : { status: 'would_run', message: 'Would assign the next eligible agent (rules, capacity and availability apply)' };
    case 'create_follow_up':
      return owner ? { status: 'would_run', message: `Would create a ${action.params.type ?? 'call'} follow-up for ${owner.name}, due in ${action.params.dueInMinutes ?? 60} minutes` } : { status: 'would_skip', message: 'The lead has no active owner to give the follow-up to' };
    case 'create_escalation_task': {
      const [manager] = await escalationTargets(companyId, owner);
      const who = manager ?? owner;
      return who ? { status: 'would_run', message: `Would create an urgent task for ${who.name}` } : { status: 'would_skip', message: 'There is nobody to give the escalation task to' };
    }
    case 'notify_agent':
      return owner ? { status: 'would_run', message: `Would notify ${owner.name}` } : { status: 'would_skip', message: 'The lead has no active owner to notify' };
    case 'notify_manager': {
      const managers = await escalationTargets(companyId, owner);
      return managers.length ? { status: 'would_run', message: `Would notify ${managers.map((m) => m.name).join(', ')}` } : { status: 'would_skip', message: 'No manager was found to notify' };
    }
    case 'send_whatsapp_template':
    case 'send_email_template':
      return dryRunSend(ctx, action.type === 'send_whatsapp_template' ? 'whatsapp' : 'email');
    case 'update_workflow_fields': {
      const changes = [];
      if (action.params.priority && action.params.priority !== lead.priority) changes.push(`priority ${lead.priority} → ${action.params.priority}`);
      if (action.params.addTags?.length) changes.push(`add tags ${action.params.addTags.join(', ')}`);
      return changes.length ? { status: 'would_run', message: `Would update: ${changes.join('; ')}` } : { status: 'would_skip', message: 'The lead already has these values' };
    }
    default:
      return { status: 'would_skip', message: 'Unknown action' };
  }
}

async function dryRunSend(ctx, channel) {
  const { lead, companyId } = ctx;
  const label = channel === 'whatsapp' ? 'WhatsApp' : 'Email';
  const block = (message) => ({ status: 'would_skip', message });
  if (lead.consent?.[channel]?.status === 'withdrawn') return block(`The customer withdrew ${label} consent, so nothing would be sent`);
  if (!(channel === 'whatsapp' ? lead.phoneNormalized : lead.email)) return block(channel === 'email' ? 'The lead has no email address' : 'The lead has no valid phone number');
  const template = await MessageTemplate.findOne({ _id: ctx.action.params.templateId, companyId, channel });
  if (!template || !template.active) return block('The template was deleted or switched off');
  const connection = await getConnected(companyId, channel);
  if (!connection) return block(`${label} is not connected`);
  if (channel === 'whatsapp') {
    if (!template.whatsappTemplateName) return block('Only a template approved by WhatsApp can be sent automatically');
    const blocked = connection.mode === 'live' ? approvalBlock(template) : null;
    if (blocked) return block(blocked);
  }
  const used = [...placeholdersIn(template.body), ...placeholdersIn(template.subject ?? ''), ...placeholdersIn(template.bodyHtml ?? '')];
  const context = await contextVars({ companyId, lead, needed: used });
  const unmet = missingMessage(context.missing);
  if (unmet) return block(unmet);
  return { status: 'would_run', message: `Would send "${template.name}" by ${label}${connection.mode === 'simulated' || env.nodeEnv === 'test' ? ' (simulated: nothing leaves the system)' : ''}` };
}
