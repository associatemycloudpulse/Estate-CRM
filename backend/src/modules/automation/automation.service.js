// Rules, previews, test runs and run history. What actually runs is in automation.engine.js; this file is what a person
// does with it: write a rule, test it, switch it on and off, look at what happened.
import mongoose from 'mongoose';
import { AppError } from '../../utils/AppError.js';
import { paginate } from '../../utils/pagination.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { MessageTemplate } from '../communications/message-template.model.js';
import { Lead } from '../leads/lead.model.js';
import { leadScopeFilter, loadLead } from '../leads/lead.shared.js';
import { getSettingsDocument } from '../settings/company-settings.service.js';
import { runInBackground } from '../../utils/background.js';
import { describeAction } from './automation.actions.js';
import { allConditionsHold, factsOf } from './automation.engine.js';
import { ACTION_LABELS, CONDITION_FIELDS, TRIGGER_LABELS } from './automation.constants.js';
import { AutomationExecution } from './automation-execution.model.js';
import { AutomationRule } from './automation-rule.model.js';

const notFound = () => new AppError('Automation not found', { status: 404, code: 'NOT_FOUND' });
const invalid = (path, message) => new AppError('Validation failed', { status: 422, code: 'VALIDATION_ERROR', details: [{ in: 'body', path, message }] });

/** Plain words for a skip reason, shown in history. */
export const SKIP_REASON_TEXT = {
  condition_false: 'The conditions did not match this lead',
  rule_disabled: 'The rule was switched off before it ran',
  lead_unavailable: 'The lead was archived or merged',
  owner_changed: 'The lead was reassigned before the rule ran',
  already_contacted: 'The lead was contacted in the meantime',
  stage_moved_on: 'The lead moved to another stage before the rule ran',
  follow_up_closed: 'The follow-up was completed or cancelled before the rule ran',
  visit_changed: 'The site visit changed before the rule ran',
  booking_changed: 'The booking changed before the rule ran',
  payment_settled: 'The payment was settled before the rule ran',
  module_disabled: 'The Automation module is switched off for this company by the Super Admin',
  daily_limit: 'The daily limit for this lead was already reached',
  cooldown: 'The rule ran for this lead too recently (cooldown)',
  nothing_to_do: 'Every action was skipped (see the action details)',
};

/* ------------------------------------------------------------- serializers */

export function serializeRule(rule, stats = null) {
  return {
    id: rule._id.toString(),
    name: rule.name,
    description: rule.description ?? '',
    enabled: rule.enabled,
    trigger: { event: rule.trigger.event, label: TRIGGER_LABELS[rule.trigger.event], params: { minutes: rule.trigger.params?.minutes ?? null } },
    conditions: rule.conditions.map((c) => ({ field: c.field, operator: c.operator, value: c.value ?? null })),
    actions: rule.actions.map((a) => ({ type: a.type, label: ACTION_LABELS[a.type], params: a.params ?? {} })),
    limits: { maxRunsPerLeadPerDay: rule.limits.maxRunsPerLeadPerDay, cooldownMinutes: rule.limits.cooldownMinutes },
    version: rule.version,
    lastTestedAt: rule.lastTestedAt ?? null,
    // A rule can only be switched on after its CURRENT version was tested.
    testedCurrentVersion: rule.lastTestedVersion === rule.version,
    enabledAt: rule.enabledAt ?? null,
    createdAt: rule.createdAt,
    updatedAt: rule.updatedAt,
    stats,
  };
}

export function serializeExecution(e, { rule, lead } = {}) {
  const populatedRule = rule ?? (e.ruleId?.name ? e.ruleId : null);
  const populatedLead = lead ?? (e.leadId?.leadCode ? e.leadId : null);
  return {
    id: e._id.toString(),
    ruleId: (populatedRule?._id ?? e.ruleId)?.toString(),
    ruleName: populatedRule?.name ?? null,
    ruleVersion: e.ruleVersion,
    event: e.event,
    eventLabel: TRIGGER_LABELS[e.event],
    lead: populatedLead ? { id: populatedLead._id.toString(), name: populatedLead.name, leadCode: populatedLead.leadCode } : { id: (e.leadId?._id ?? e.leadId)?.toString(), name: null, leadCode: null },
    source: e.source?.kind ? { kind: e.source.kind, id: e.source.id } : null,
    mode: e.mode,
    status: e.status,
    skipReason: e.skipReason ?? null,
    skipReasonText: e.skipReason ? (SKIP_REASON_TEXT[e.skipReason] ?? e.skipReason) : null,
    actionResults: (e.actionResults ?? []).map((r) => ({ index: r.index, type: r.type, label: ACTION_LABELS[r.type], status: r.status, message: r.message ?? null, error: r.error ?? null, resultRef: r.resultRef?.kind ? { kind: r.resultRef.kind, id: r.resultRef.id } : null })),
    attempts: e.attempts,
    lastError: e.lastError ?? null,
    startedAt: e.startedAt ?? null,
    finishedAt: e.finishedAt ?? null,
    createdAt: e.createdAt,
  };
}

/* ------------------------------------------------------------------ checks */

/** Checks what the schema cannot: that the templates a rule names are this company's, on the right channel, and usable. */
async function checkDefinition(companyId, body) {
  for (const [i, action] of body.actions.entries()) {
    if (action.type !== 'send_whatsapp_template' && action.type !== 'send_email_template') continue;
    const channel = action.type === 'send_whatsapp_template' ? 'whatsapp' : 'email';
    const template = await MessageTemplate.findOne({ _id: action.params.templateId, companyId, channel });
    if (!template) throw invalid(`actions.${i}.params.templateId`, `Choose one of your ${channel === 'whatsapp' ? 'WhatsApp' : 'email'} templates`);
    if (!template.active) throw invalid(`actions.${i}.params.templateId`, 'This template is switched off');
    if (channel === 'whatsapp' && !template.whatsappTemplateName) throw invalid(`actions.${i}.params.templateId`, 'Only a template approved by WhatsApp can be sent automatically');
  }
  const stageEvent = body.trigger.event === 'lead.stage_changed';
  if (!stageEvent && body.conditions.some((c) => c.field.startsWith('event.'))) throw invalid('conditions', 'Stage conditions only work with the "Lead stage changed" trigger');
  if (body.conditions.some((c) => !CONDITION_FIELDS.includes(c.field))) throw invalid('conditions', 'Unknown condition field');
  for (const [i, c] of body.conditions.entries()) {
    if (['in', 'nin'].includes(c.operator) && !Array.isArray(c.value)) throw invalid(`conditions.${i}.value`, 'Give a list of values');
  }
}

const duplicateName = (error) => (error?.code === 11000 ? invalid('name', 'A rule with this name already exists') : error);

async function loadRule(req, id) {
  const rule = await AutomationRule.findOne({ _id: id, companyId: req.companyId, archivedAt: null });
  if (!rule) throw notFound();
  return rule;
}

/* -------------------------------------------------------------- rule CRUD */

/** Runs in the last 7 days per rule, derived from the history (never stored twice). */
async function statsFor(companyId, ruleIds) {
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const rows = await AutomationExecution.aggregate([
    { $match: { companyId: new mongoose.Types.ObjectId(String(companyId)), ruleId: { $in: ruleIds }, mode: 'live', createdAt: { $gte: since } } },
    { $group: { _id: { rule: '$ruleId', status: '$status' }, n: { $sum: 1 }, last: { $max: '$createdAt' } } },
  ]);
  const out = new Map();
  for (const r of rows) {
    const key = String(r._id.rule);
    const s = out.get(key) ?? { runs7d: 0, succeeded7d: 0, failed7d: 0, skipped7d: 0, lastRunAt: null };
    s.runs7d += r.n;
    if (r._id.status === 'succeeded') s.succeeded7d += r.n;
    if (['failed', 'partially_failed'].includes(r._id.status)) s.failed7d += r.n;
    if (r._id.status === 'skipped') s.skipped7d += r.n;
    if (!s.lastRunAt || r.last > s.lastRunAt) s.lastRunAt = r.last;
    out.set(key, s);
  }
  return out;
}

export async function listRules({ req, query }) {
  const filter = { companyId: req.companyId, archivedAt: null };
  if (query.enabled !== undefined) filter.enabled = query.enabled === 'true';
  if (query.event) filter['trigger.event'] = query.event;
  const rules = await AutomationRule.find(filter).sort({ createdAt: -1 });
  const stats = await statsFor(req.companyId, rules.map((r) => r._id));
  const empty = { runs7d: 0, succeeded7d: 0, failed7d: 0, skipped7d: 0, lastRunAt: null };
  return rules.map((r) => serializeRule(r, stats.get(r._id.toString()) ?? empty));
}

export async function getRule({ req, id }) {
  const rule = await loadRule(req, id);
  const stats = await statsFor(req.companyId, [rule._id]);
  return serializeRule(rule, stats.get(rule._id.toString()) ?? { runs7d: 0, succeeded7d: 0, failed7d: 0, skipped7d: 0, lastRunAt: null });
}

export async function createRule({ req, body }) {
  await checkDefinition(req.companyId, body);
  let rule;
  try {
    rule = await AutomationRule.create({ ...body, companyId: req.companyId, enabled: false, createdBy: req.user._id, updatedBy: req.user._id });
  } catch (error) {
    throw duplicateName(error);
  }
  await writeAudit({ req, action: 'automation.rule_create', entityType: 'AutomationRule', entityId: rule._id, summary: `Created automation "${rule.name}"`, after: serializeRule(rule) });
  return serializeRule(rule);
}

/**
 * Editing changes the rule's behaviour, so it starts a new version and the rule is switched off until that version is
 * tested and enabled again. A rule never keeps running on a definition nobody tested.
 */
export async function updateRule({ req, id, body }) {
  const rule = await loadRule(req, id);
  await checkDefinition(req.companyId, body);
  const before = serializeRule(rule);
  const wasEnabled = rule.enabled;
  Object.assign(rule, { name: body.name, description: body.description, trigger: body.trigger, conditions: body.conditions, actions: body.actions, limits: body.limits });
  rule.version += 1;
  rule.enabled = false;
  rule.enabledAt = undefined;
  rule.enabledBy = undefined;
  rule.updatedBy = req.user._id;
  try {
    await rule.save();
  } catch (error) {
    throw duplicateName(error);
  }
  await writeAudit({ req, action: 'automation.rule_update', entityType: 'AutomationRule', entityId: rule._id, summary: `Edited automation "${rule.name}" (version ${rule.version})${wasEnabled ? '; switched off until tested again' : ''}`, before, after: serializeRule(rule) });
  return serializeRule(rule);
}

export async function setEnabled({ req, id, enabled }) {
  const rule = await loadRule(req, id);
  if (rule.enabled === enabled) return serializeRule(rule);
  if (enabled && rule.lastTestedVersion !== rule.version) {
    throw new AppError('Run a test for this version of the rule before switching it on', { status: 409, code: 'TEST_REQUIRED' });
  }
  if (enabled) await checkDefinition(req.companyId, { trigger: rule.trigger.toObject(), conditions: rule.conditions.map((c) => c.toObject()), actions: rule.actions.map((a) => a.toObject()) }); // a template may have been switched off since the test
  rule.enabled = enabled;
  rule.enabledAt = enabled ? new Date() : undefined;
  rule.enabledBy = enabled ? req.user._id : undefined;
  rule.updatedBy = req.user._id;
  await rule.save();
  // Queued executions of a rule that was just switched off are skipped by the engine ("rule_disabled"): nothing runs after the switch.
  await writeAudit({ req, action: enabled ? 'automation.rule_enable' : 'automation.rule_disable', entityType: 'AutomationRule', entityId: rule._id, summary: `${enabled ? 'Enabled' : 'Disabled'} automation "${rule.name}"`, meta: { version: rule.version } });
  return serializeRule(rule);
}

export async function archiveRule({ req, id }) {
  const rule = await loadRule(req, id);
  rule.archivedAt = new Date();
  rule.enabled = false;
  await rule.save();
  await writeAudit({ req, action: 'automation.rule_archive', entityType: 'AutomationRule', entityId: rule._id, summary: `Deleted automation "${rule.name}" (its history is kept)` });
  return { ok: true };
}

/* ------------------------------------------------------ preview and test */

const conditionText = (c) => `${c.field} ${{ eq: 'is', ne: 'is not', in: 'is one of', nin: 'is none of', exists: c.value === false ? 'is empty' : 'is set' }[c.operator]}${c.operator === 'exists' ? '' : ` ${Array.isArray(c.value) ? c.value.join(', ') : c.value}`}`;

/**
 * Shows what a (possibly unsaved) rule would do, without running or saving anything: the rule in words, which of the
 * latest leads it would apply to right now, and what its actions would do for the first of them.
 */
export async function previewRule({ req, body }) {
  await checkDefinition(req.companyId, body);
  const leads = await Lead.find({ ...leadScopeFilter(req), stageCategory: 'open', archivedAt: null }).sort({ createdAt: -1 }).limit(25);
  const usesEvent = body.conditions.some((c) => c.field.startsWith('event.'));
  const sample = leads.map((lead) => ({ id: lead._id.toString(), name: lead.name, leadCode: lead.leadCode, matches: usesEvent ? null : allConditionsHold(body.conditions, factsOf(lead)) }));
  const first = usesEvent ? null : leads.find((l) => allConditionsHold(body.conditions, factsOf(l)));
  const settings = await getSettingsDocument(req.companyId);
  const actionPreview = first ? await Promise.all(body.actions.map(async (action, index) => ({ index, type: action.type, label: ACTION_LABELS[action.type], ...(await describeAction({ companyId: req.companyId, lead: first, action, settings })) }))) : [];
  return {
    summary: {
      when: TRIGGER_LABELS[body.trigger.event] + (body.trigger.event === 'lead.not_contacted' ? ` (${body.trigger.params.minutes} minutes without contact)` : ''),
      conditions: body.conditions.map(conditionText),
      actions: body.actions.map((a) => ACTION_LABELS[a.type]),
      limits: `At most ${body.limits.maxRunsPerLeadPerDay} run(s) per lead per day, ${body.limits.cooldownMinutes} minute cooldown`,
    },
    sample: { checked: leads.length, matching: usesEvent ? null : sample.filter((s) => s.matches).length, leads: sample.slice(0, 10), conditionsNeedEvent: usesEvent },
    actionPreview: actionPreview.length ? { leadId: first._id.toString(), leadName: first.name, actions: actionPreview } : null,
  };
}

/**
 * Test mode: runs the rule's conditions and checks for ONE lead as if the event had just happened, and records what each
 * action WOULD do (including why it would be blocked). Nothing is sent, assigned, created or changed. The run is saved in
 * the history as a test, and passing it for this version is what allows the rule to be switched on.
 */
export async function testRule({ req, id, body }) {
  const rule = await loadRule(req, id);
  const lead = await loadLead(req, body.leadId, { populate: false });
  const eventData = body.eventData ?? {};
  const results = [];
  let status;
  let skipReason;
  if (!allConditionsHold(rule.conditions, factsOf(lead, eventData))) {
    status = 'skipped';
    skipReason = 'condition_false';
  } else {
    const settings = await getSettingsDocument(req.companyId);
    for (const [index, action] of rule.actions.entries()) {
      results.push({ index, type: action.type, ...(await describeAction({ companyId: req.companyId, lead, action, settings })) });
    }
    status = results.some((r) => r.status === 'would_run') ? 'succeeded' : 'skipped';
    if (status === 'skipped') skipReason = 'nothing_to_do';
  }
  const now = new Date();
  const execution = await AutomationExecution.create({
    companyId: req.companyId,
    ruleId: rule._id,
    ruleVersion: rule.version,
    event: rule.trigger.event,
    leadId: lead._id,
    eventData,
    dedupeKey: `test:${new mongoose.Types.ObjectId()}`,
    mode: 'test',
    status,
    skipReason,
    actionResults: results,
    attempts: 1,
    startedAt: now,
    finishedAt: now,
    requestedBy: req.user._id,
  });
  rule.lastTestedAt = now;
  rule.lastTestedVersion = rule.version;
  await rule.save();
  await writeAudit({ req, action: 'automation.rule_test', entityType: 'AutomationRule', entityId: rule._id, summary: `Tested automation "${rule.name}" on ${lead.leadCode}`, meta: { status, version: rule.version } });
  return serializeExecution(execution, { rule, lead });
}

/* ---------------------------------------------------------------- history */

export async function listExecutions({ req, query }) {
  const filter = { companyId: req.companyId };
  if (query.ruleId) filter.ruleId = query.ruleId;
  if (query.leadId) filter.leadId = query.leadId;
  if (query.mode) filter.mode = query.mode;
  if (query.failures === 'true') filter.status = { $in: ['failed', 'partially_failed'] };
  else if (query.status) filter.status = query.status;
  // The same window as the "last 7 days" figures on the rules list, so a figure and the list it opens agree.
  if (query.days) filter.createdAt = { $gte: new Date(Date.now() - query.days * 24 * 60 * 60 * 1000) };
  const page = await paginate(AutomationExecution, filter, {
    page: query.page,
    limit: query.limit,
    sort: { createdAt: -1 },
    populate: [{ path: 'ruleId', select: 'name' }, { path: 'leadId', select: 'name leadCode' }],
  });
  return { data: page.data.map((e) => serializeExecution(e)), meta: page.meta };
}

export async function getExecution({ req, id }) {
  const e = await AutomationExecution.findOne({ _id: id, companyId: req.companyId }).populate([{ path: 'ruleId', select: 'name' }, { path: 'leadId', select: 'name leadCode' }]);
  if (!e) throw notFound();
  return serializeExecution(e);
}

/** Puts a failed run back in the queue. Actions that already worked are kept and not repeated; the state checks run again. */
export async function retryExecution({ req, id }) {
  const e = await AutomationExecution.findOne({ _id: id, companyId: req.companyId, mode: 'live', status: { $in: ['failed', 'partially_failed'] } });
  if (!e) throw new AppError('Only a failed run can be retried', { status: 409, code: 'NOT_FAILED' });
  const claimed = await AutomationExecution.findOneAndUpdate(
    { _id: e._id, status: { $in: ['failed', 'partially_failed'] } },
    { $set: { status: 'queued', attempts: 0, nextAttemptAt: new Date(), actionResults: e.actionResults.filter((r) => r.status !== 'failed') }, $unset: { lastError: 1, finishedAt: 1, skipReason: 1 } },
    { new: true },
  );
  if (!claimed) throw new AppError('Only a failed run can be retried', { status: 409, code: 'NOT_FAILED' });
  await writeAudit({ req, action: 'automation.execution_retry', entityType: 'AutomationExecution', entityId: e._id, summary: 'Retried a failed automation run' });
  runInBackground(async () => (await import('./automation.engine.js')).drainQueue(), 'automation retry');
  return getExecution({ req, id });
}

/** Counts for the history tabs. */
export async function executionCounts({ req }) {
  const rows = await AutomationExecution.aggregate([{ $match: { companyId: new mongoose.Types.ObjectId(String(req.companyId)), mode: 'live' } }, { $group: { _id: '$status', n: { $sum: 1 } } }]);
  const by = Object.fromEntries(rows.map((r) => [r._id, r.n]));
  return { all: Object.values(by).reduce((a, b) => a + b, 0), failures: (by.failed ?? 0) + (by.partially_failed ?? 0), succeeded: by.succeeded ?? 0, skipped: by.skipped ?? 0, queued: (by.queued ?? 0) + (by.running ?? 0) };
}

/** Lists for the editor's pickers: what a rule may be built from. */
export function automationCatalog() {
  return {
    triggers: Object.entries(TRIGGER_LABELS).map(([value, label]) => ({ value, label })),
    actions: Object.entries(ACTION_LABELS).map(([value, label]) => ({ value, label })),
    conditionFields: CONDITION_FIELDS,
  };
}
