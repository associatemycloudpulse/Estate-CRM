// The automation engine: turns queued executions into actions.
//
// Same design as the follow-up reminder engine, so it behaves the same under failure:
//   - the queue lives in MongoDB (AutomationExecution); every claim is one atomic update, so two workers never run the
//     same execution, and a worker that dies mid-run releases its claim after five minutes;
//   - before acting, the engine RE-READS the lead and the record the event came from. If the situation changed (the lead
//     was contacted, the follow-up was completed, the stage moved on) it skips instead of acting on stale news;
//   - a transient failure retries with back-off; actions that already finished are remembered and never repeated;
//   - actions run inside `automationContext`, so nothing an automation does can start another automation.
import { Company } from '../companies/company.model.js';
import { Booking } from '../bookings/booking.model.js';
import { FollowUp } from '../follow-ups/follow-up.model.js';
import { Lead } from '../leads/lead.model.js';
import { Payment } from '../payments/payment.model.js';
import { getSettingsDocument } from '../settings/company-settings.service.js';
import { SiteVisit } from '../site-visits/site-visit.model.js';
import { ACTION_RUNNERS, describeAction } from './automation.actions.js';
import { AutomationExecution } from './automation-execution.model.js';
import { AutomationRule } from './automation-rule.model.js';
import { MAX_EXECUTION_ATTEMPTS } from './automation.constants.js';
import { automationContext, queueExecution } from './automation.events.js';

const LEASE_MS = 5 * 60 * 1000;
const MAX_CLAIMS_PER_PASS = 500;
const DAY = 24 * 60 * 60 * 1000;
const backoffMs = (attempts) => Math.min(60_000 * 2 ** Math.max(attempts - 1, 0), 30 * 60_000);

/**
 * The Super Admin can switch the Automation module off for a company. That also stops rules from RUNNING, not only the
 * company's people from opening the screens: switching a module off must not leave a background job acting for the company.
 */
export async function automationSwitchedOff(companyId) {
  const company = await Company.findById(companyId).select('controls.disabledModules status');
  return Boolean(company?.controls?.disabledModules?.includes('automation') || (company && company.status !== 'active'));
}

/* ------------------------------------------------------------- conditions */

/** The values conditions can read. Only fields listed in CONDITION_FIELDS are ever looked at. */
export function factsOf(lead, eventData = {}) {
  return {
    priority: lead.priority,
    stageKey: lead.stageKey,
    stageCategory: lead.stageCategory,
    sourceId: lead.sourceId ? String(lead.sourceId) : undefined,
    hasOwner: Boolean(lead.ownerId),
    createdVia: lead.createdVia,
    'location.city': lead.location?.city,
    'requirement.purpose': lead.requirement?.purpose,
    'requirement.timeline': lead.requirement?.timeline,
    'score.category': lead.score?.category,
    'event.toStageKey': eventData.toStageKey,
    'event.fromStageKey': eventData.fromStageKey,
  };
}

const same = (a, b) => String(a ?? '').toLowerCase() === String(b ?? '').toLowerCase();

export function conditionHolds(condition, facts) {
  const actual = facts[condition.field];
  const list = Array.isArray(condition.value) ? condition.value : [condition.value];
  switch (condition.operator) {
    case 'eq': return typeof actual === 'boolean' ? actual === (condition.value === true || condition.value === 'true') : same(actual, condition.value);
    case 'ne': return typeof actual === 'boolean' ? actual !== (condition.value === true || condition.value === 'true') : !same(actual, condition.value);
    case 'in': return list.some((v) => same(actual, v));
    case 'nin': return !list.some((v) => same(actual, v));
    case 'exists': return (actual !== undefined && actual !== null && actual !== '') === (condition.value !== false && condition.value !== 'false');
    default: return false;
  }
}

export const allConditionsHold = (conditions, facts) => (conditions ?? []).every((c) => conditionHolds(c, facts));

/* ---------------------------------------------------------------- recheck */

/** Why the event no longer applies (a reason code), or null when the lead and source record still match what was reported. */
async function staleReason(exec, lead) {
  if (!lead || lead.archivedAt || lead.mergedAt) return 'lead_unavailable';
  const sourceId = exec.source?.id;
  switch (exec.event) {
    case 'lead.assigned':
      return String(lead.ownerId ?? '') === String(exec.eventData?.ownerId ?? '') ? null : 'owner_changed';
    case 'lead.not_contacted':
      return !lead.firstContactedAt && lead.stageCategory === 'open' ? null : 'already_contacted';
    case 'lead.stage_changed':
      return lead.stageKey === exec.eventData?.toStageKey ? null : 'stage_moved_on';
    case 'follow_up.due':
    case 'follow_up.overdue':
      return (await FollowUp.exists({ _id: sourceId, status: 'pending' })) ? null : 'follow_up_closed';
    case 'site_visit.scheduled':
      return (await SiteVisit.exists({ _id: sourceId, status: { $in: ['scheduled', 'confirmed'] } })) ? null : 'visit_changed';
    case 'site_visit.completed':
      return (await SiteVisit.exists({ _id: sourceId, status: 'completed' })) ? null : 'visit_changed';
    case 'booking.confirmed':
      return (await Booking.exists({ _id: sourceId, status: 'confirmed' })) ? null : 'booking_changed';
    case 'payment.overdue':
      return (await Payment.exists({ _id: sourceId, status: 'overdue' })) ? null : 'payment_settled';
    default:
      return null;
  }
}

/** Loop protection per lead: a daily cap and a cooldown, counted over runs that actually did something. */
async function limitReason(rule, exec, now) {
  const base = { companyId: exec.companyId, ruleId: rule._id, leadId: exec.leadId, mode: 'live', status: { $in: ['succeeded', 'partially_failed'] }, _id: { $ne: exec._id } };
  const today = await AutomationExecution.countDocuments({ ...base, finishedAt: { $gte: new Date(now.getTime() - DAY) } });
  if (today >= rule.limits.maxRunsPerLeadPerDay) return 'daily_limit';
  if (rule.limits.cooldownMinutes > 0 && (await AutomationExecution.exists({ ...base, finishedAt: { $gte: new Date(now.getTime() - rule.limits.cooldownMinutes * 60_000) } }))) return 'cooldown';
  return null;
}

/* ---------------------------------------------------------------- process */

const finish = (exec, set, now) => AutomationExecution.updateOne({ _id: exec._id }, { $set: { ...set, finishedAt: now }, $unset: { lockedUntil: 1 } });

async function claimNext(now) {
  return AutomationExecution.findOneAndUpdate(
    { mode: 'live', $or: [{ status: 'queued', nextAttemptAt: { $lte: now } }, { status: 'running', lockedUntil: { $lt: now } }] },
    { $set: { status: 'running', lockedUntil: new Date(now.getTime() + LEASE_MS), startedAt: now }, $inc: { attempts: 1 } },
    { sort: { nextAttemptAt: 1 }, returnDocument: 'after' },
  );
}

/** Runs the actions of one claimed execution. Returns a stats key. */
export async function processExecution(exec, now = new Date()) {
  const rule = await AutomationRule.findOne({ _id: exec.ruleId, companyId: exec.companyId });
  if (!rule || !rule.enabled || rule.archivedAt) {
    await finish(exec, { status: 'skipped', skipReason: 'rule_disabled' }, now);
    return 'skipped';
  }
  if (await automationSwitchedOff(exec.companyId)) {
    await finish(exec, { status: 'skipped', skipReason: 'module_disabled' }, now);
    return 'skipped';
  }
  const lead = await Lead.findOne({ _id: exec.leadId, companyId: exec.companyId });
  const stale = await staleReason(exec, lead);
  if (stale) {
    await finish(exec, { status: 'skipped', skipReason: stale }, now);
    return 'skipped';
  }
  if (!allConditionsHold(rule.conditions, factsOf(lead, exec.eventData))) {
    await finish(exec, { status: 'skipped', skipReason: 'condition_false' }, now);
    return 'skipped';
  }
  const limited = await limitReason(rule, exec, now);
  if (limited) {
    await finish(exec, { status: 'skipped', skipReason: limited }, now);
    return 'skipped';
  }

  const settings = await getSettingsDocument(exec.companyId);
  const results = [...exec.actionResults];
  let retry = null;
  for (const [index, action] of rule.actions.entries()) {
    if (results.some((r) => r.index === index && (r.status === 'done' || r.status === 'skipped' || r.status === 'failed'))) continue; // finished on an earlier attempt
    const ctx = { exec, rule, action, index, lead, settings, companyId: exec.companyId };
    try {
      const outcome = await automationContext.run({ executionId: exec._id }, () => ACTION_RUNNERS[action.type](ctx));
      results.push({ index, type: action.type, status: outcome.status, message: outcome.message, resultRef: outcome.resultRef });
    } catch (error) {
      const message = String(error?.message ?? error).slice(0, 300);
      if (error?.permanent || exec.attempts >= MAX_EXECUTION_ATTEMPTS) {
        results.push({ index, type: action.type, status: 'failed', error: message });
      } else {
        retry = message; // stop here: later actions wait, so the order of actions is kept
        break;
      }
    }
    await AutomationExecution.updateOne({ _id: exec._id }, { $set: { actionResults: results } });
  }

  if (retry) {
    await AutomationExecution.updateOne({ _id: exec._id }, { $set: { status: 'queued', actionResults: results, lastError: retry, nextAttemptAt: new Date(now.getTime() + backoffMs(exec.attempts)) }, $unset: { lockedUntil: 1 } });
    return 'retried';
  }
  const failed = results.filter((r) => r.status === 'failed');
  const acted = results.filter((r) => r.status === 'done');
  const status = failed.length ? (acted.length ? 'partially_failed' : 'failed') : acted.length ? 'succeeded' : 'skipped';
  await finish(exec, { status, actionResults: results, ...(failed.length ? { lastError: failed[0].error } : {}), ...(status === 'skipped' ? { skipReason: 'nothing_to_do' } : {}) }, now);
  if (failed.length) console.error(`[automation] rule ${rule._id} failed for lead ${exec.leadId}: ${failed[0].error}`);
  return status === 'skipped' ? 'skipped' : failed.length ? 'failed' : 'succeeded';
}

/** Claims and processes queued executions until none are due. */
export async function drainQueue({ now = new Date() } = {}) {
  const stats = { succeeded: 0, failed: 0, skipped: 0, retried: 0 };
  for (let i = 0; i < MAX_CLAIMS_PER_PASS; i += 1) {
    const exec = await claimNext(now);
    if (!exec) break;
    try {
      stats[await processExecution(exec, now)] += 1;
    } catch (error) {
      // An unexpected crash: release the claim so the lease timeout does not hold it for five minutes, and retry or give up.
      const message = String(error?.message ?? error).slice(0, 300);
      const giveUp = exec.attempts >= MAX_EXECUTION_ATTEMPTS;
      await AutomationExecution.updateOne({ _id: exec._id }, { $set: giveUp ? { status: 'failed', lastError: message, finishedAt: now } : { status: 'queued', lastError: message, nextAttemptAt: new Date(now.getTime() + backoffMs(exec.attempts)) }, $unset: { lockedUntil: 1 } });
      stats[giveUp ? 'failed' : 'retried'] += 1;
    }
  }
  return stats;
}

/* ---------------------------------------------- "not contacted" detection */

/**
 * `lead.not_contacted` has no moment that announces it: it is the ABSENCE of contact. This scan finds open leads that
 * are older than a rule's wait and still have no first contact, and queues one execution per rule and lead.
 */
export async function planNotContacted(now = new Date()) {
  const rules = await AutomationRule.find({ enabled: true, archivedAt: null, 'trigger.event': 'lead.not_contacted' });
  let queued = 0;
  for (const rule of rules) {
    if (await automationSwitchedOff(rule.companyId)) continue;
    const minutes = rule.trigger.params?.minutes ?? 60;
    const leads = await Lead.find({ companyId: rule.companyId, stageCategory: 'open', archivedAt: null, mergedAt: null, firstContactedAt: null, createdAt: { $lte: new Date(now.getTime() - minutes * 60_000) } }).sort({ createdAt: 1 }).limit(500).select('_id');
    for (const lead of leads) {
      if (await queueExecution({ companyId: rule.companyId, rule, event: 'lead.not_contacted', leadId: lead._id, source: { kind: 'lead', id: lead._id.toString() }, occurrence: 'not_contacted', now })) queued += 1;
    }
  }
  return queued;
}

/** One scheduler pass: look for not-contacted leads, then work through the queue. */
export async function runAutomationJobs({ now = new Date() } = {}) {
  const planned = await planNotContacted(now);
  const stats = await drainQueue({ now });
  return { planned, ...stats };
}

export { describeAction };
