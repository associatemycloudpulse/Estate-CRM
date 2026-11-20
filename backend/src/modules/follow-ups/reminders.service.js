// Reminder processing for follow-ups.
//
// One pass (`runFollowUpJobs`) does two things:
//   1. PLAN: for every open task that needs a reminder, an overdue notice, or an escalation, make sure ONE
//      ReminderExecution exists. The collection's unique key (task, kind, due time) is what prevents duplicates, so
//      the pass can safely run twice, or on two servers at once.
//   2. DELIVER: claim executions one at a time (atomically), re-check the real state of the task and the person, then
//      deliver in-app and by email. A transient failure schedules a retry with back-off; five failures end as `failed`.
//
// The queue lives in MongoDB (no Redis in this project): every claim is an atomic update, a worker that dies mid-run
// releases its claim after five minutes, and a restart simply continues from the stored state.
import { emitDashboardChange } from '../../realtime/dashboard-events.js';
import { env } from '../../config/env.js';
import { hasPermission } from '../../helpers/permissions.helper.js';
import { FollowUp } from './follow-up.model.js';
import { MAX_REMINDER_ATTEMPTS, ReminderExecution } from './reminder-execution.model.js';
import { followUpReminderMail } from '../mail/mail.templates.js';
import { isMailConfigured, sendMail } from '../mail/mailer.service.js';
import { emitAutomationEvent } from '../automation/automation.events.js';
import { notify } from '../notifications/notifications.service.js';
import { getSettingsDocument } from '../settings/company-settings.service.js';
import { Team } from '../teams/team.model.js';
import { User } from '../users/user.model.js';

const PLAN_BATCH = 500;
const MAX_CLAIMS_PER_PASS = 1000;
const LEASE_MS = 5 * 60 * 1000;
/** How far back a pass looks for tasks that became overdue (covers a server that was down for a while). */
const OVERDUE_LOOKBACK_MS = 3 * 24 * 60 * 60 * 1000;

const POPULATE = [
  { path: 'leadId', select: 'name leadCode archivedAt' },
  { path: 'ownerId', select: 'name email status teamId' },
  { path: 'customerId', select: 'name' },
];

const fmt = (date) => new Date(date).toISOString().slice(0, 16).replace('T', ' ');
/** Wait before retry number `attempts`: 1 min, 2, 4, 8 ... at most 30 minutes. */
export const backoffMs = (attempts) => Math.min(60_000 * 2 ** Math.max(attempts - 1, 0), 30 * 60_000);
/** Email is used when SMTP is configured (and always under test, where it goes to the outbox). */
const emailEnabled = () => isMailConfigured() || env.nodeEnv === 'test';

/** The people who should hear about an escalation: the owner's team manager, else company admins. */
export async function escalationTargets(companyId, owner) {
  if (owner?.teamId) {
    const team = await Team.findOne({ _id: owner.teamId, companyId });
    if (team?.managerId && !team.managerId.equals(owner._id)) {
      const manager = await User.findOne({ _id: team.managerId, companyId, status: 'active' }).select('name email status');
      if (manager) return [manager];
    }
  }
  const users = await User.find({ companyId, status: 'active', ...(owner ? { _id: { $ne: owner._id } } : {}) })
    .select('name email status roleId')
    .populate({ path: 'roleId', select: 'permissions' });
  return users.filter((u) => hasPermission(u.roleId?.permissions ?? [], 'settings:manage'));
}

/* ------------------------------------------------------------------- plan */

/** Creates the execution if it does not exist yet. The unique index settles races between two workers. */
async function ensureExecution({ f, kind, dueAtKey, now }) {
  try {
    const res = await ReminderExecution.updateOne(
      { followUpId: f._id, kind, dueAtKey },
      { $setOnInsert: { companyId: f.companyId, ownerId: f.ownerId._id ?? f.ownerId, dueAt: f.dueAt, status: 'pending', nextAttemptAt: now } },
      { upsert: true },
    );
    return res.upsertedCount > 0;
  } catch (error) {
    if (error?.code === 11000) return false; // another worker created it a moment ago
    throw error;
  }
}

/** Candidates that do not have an execution of `kind` yet (one query for all of them, not one per task). */
async function withoutExecution(candidates, kind, keyOf) {
  if (!candidates.length) return [];
  const existing = await ReminderExecution.find({ followUpId: { $in: candidates.map((c) => c._id) }, kind }).select('followUpId dueAtKey').lean();
  const have = new Set(existing.map((e) => `${e.followUpId}:${e.dueAtKey}`));
  return candidates.filter((c) => !have.has(`${c._id}:${keyOf(c)}`));
}

async function plan(now) {
  // Due soon: inside the task's own reminder lead time, and not yet due.
  const dueSoon = await FollowUp.find({
    status: 'pending',
    dueAt: { $gte: now },
    $expr: { $lte: [{ $subtract: ['$dueAt', { $multiply: ['$reminderMinutesBefore', 60000] }] }, now] },
  })
    .sort({ dueAt: 1 })
    .limit(PLAN_BATCH)
    .select('companyId ownerId dueAt reminderMinutesBefore');
  const reminderKey = (f) => f.dueAt.getTime() - f.reminderMinutesBefore * 60000; // the moment the reminder is meant to fire
  for (const f of await withoutExecution(dueSoon, 'reminder', reminderKey)) {
    await ensureExecution({ f, kind: 'reminder', dueAtKey: reminderKey(f), now });
  }

  // Overdue: past the due time, still pending.
  const overdue = await FollowUp.find({ status: 'pending', dueAt: { $lt: now, $gte: new Date(now.getTime() - OVERDUE_LOOKBACK_MS) } })
    .sort({ dueAt: -1 })
    .limit(PLAN_BATCH * 4)
    .select('companyId ownerId dueAt');
  for (const f of await withoutExecution(overdue, 'overdue', (c) => c.dueAt.getTime())) {
    await ensureExecution({ f, kind: 'overdue', dueAtKey: f.dueAt.getTime(), now });
  }
}

/* ---------------------------------------------------------------- deliver */

class Skip extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

async function loadContext(exec, now) {
  const f = await FollowUp.findById(exec.followUpId).populate(POPULATE);
  if (!f) throw new Skip('deleted');
  // The state of the task NOW decides, not the state when the execution was planned.
  if (f.status !== 'pending') throw new Skip('not_pending');
  if (f.dueAt.getTime() !== exec.dueAt.getTime()) throw new Skip('rescheduled'); // the new time gets its own execution
  const owner = f.ownerId;
  if (!owner || owner.status !== 'active') throw new Skip('owner_inactive');
  if (f.leadId?.archivedAt) throw new Skip('lead_archived');
  if (exec.kind === 'reminder') {
    if (exec.dueAtKey !== f.dueAt.getTime() - f.reminderMinutesBefore * 60000) throw new Skip('reminder_changed');
    if (now >= f.dueAt) throw new Skip('already_due'); // the overdue notice covers it from here
  }
  if (exec.kind !== 'reminder' && now < f.dueAt) throw new Skip('not_due_yet');
  return { f, owner };
}

const subjectOf = (f) => f.leadId?.name ?? f.customerId?.name ?? null;

function copyFor(exec, f, owner, recipient, overdueCount = 0) {
  const subject = subjectOf(f);
  const link = f.leadId?._id ? { kind: 'lead', id: f.leadId._id.toString() } : { kind: 'follow_up', id: f._id.toString() };
  if (exec.kind === 'reminder') {
    return { type: 'followup_reminder', title: `Reminder: ${f.title}`, body: `${subject ?? 'Task'} · due ${fmt(f.dueAt)}`, link };
  }
  if (exec.kind === 'overdue') {
    return { type: 'followup_overdue', title: `Overdue: ${f.title}`, body: `${subject ?? 'Task'} was due ${fmt(f.dueAt)}`, link };
  }
  return { type: 'followup_escalated', title: `${owner.name} has ${overdueCount} overdue follow-ups`, body: `${subject ?? 'Task'}: ${f.title}`, link, recipient };
}

/** Delivers to every channel that has not worked yet. Throws on a transient failure so the execution is retried. */
async function deliver(exec, f, owner, now) {
  const settings = await getSettingsDocument(f.companyId);
  const recipients = exec.kind === 'escalation' ? await escalationTargets(f.companyId, owner) : [owner];
  const has = (list, user) => list.some((id) => id.equals(user._id));

  let overdueCount = 0;
  if (exec.kind === 'escalation') {
    const threshold = settings.followUp.escalationAfterOverdueCount;
    overdueCount = await FollowUp.countDocuments({ companyId: f.companyId, ownerId: owner._id, status: 'pending', dueAt: { $lt: now } });
    if (threshold <= 0 || overdueCount < threshold) throw new Skip('no_longer_needed');
  }

  for (const user of recipients) {
    const copy = copyFor(exec, f, owner, user, overdueCount);
    if (!has(exec.deliveredTo, user)) {
      const doc = await notify({ companyId: f.companyId, userId: user._id, type: copy.type, title: copy.title, body: copy.body, link: copy.link });
      if (!doc) throw new Error('The in-app notification could not be saved');
      await ReminderExecution.updateOne({ _id: exec._id }, { $addToSet: { deliveredTo: user._id } });
      exec.deliveredTo.push(user._id);
    }
    if (emailEnabled() && user.email && !has(exec.emailedTo, user)) {
      await sendMail({ to: user.email, ...followUpReminderMail({ name: user.name, title: f.title, subject: subjectOf(f), dueAt: f.dueAt, kind: exec.kind, followUpId: f._id.toString(), ownerName: owner.name }) });
      await ReminderExecution.updateOne({ _id: exec._id }, { $addToSet: { emailedTo: user._id } });
      exec.emailedTo.push(user._id);
    }
  }
}

async function claimNext(now) {
  return ReminderExecution.findOneAndUpdate(
    { $or: [{ status: 'pending', nextAttemptAt: { $lte: now } }, { status: 'processing', lockedUntil: { $lt: now } }] },
    { $set: { status: 'processing', lockedUntil: new Date(now.getTime() + LEASE_MS) }, $inc: { attempts: 1 } },
    { sort: { nextAttemptAt: 1 }, returnDocument: 'after' },
  );
}

/** Queues an escalation after an overdue notice when the owner has too many overdue tasks. */
async function planEscalation(f, now) {
  const settings = await getSettingsDocument(f.companyId);
  const threshold = settings.followUp.escalationAfterOverdueCount;
  if (threshold <= 0) return;
  const count = await FollowUp.countDocuments({ companyId: f.companyId, ownerId: f.ownerId._id, status: 'pending', dueAt: { $lt: now } });
  if (count >= threshold) await ensureExecution({ f, kind: 'escalation', dueAtKey: f.dueAt.getTime(), now });
}

async function process(exec, now, stats) {
  try {
    const { f, owner } = await loadContext(exec, now);
    await deliver(exec, f, owner, now);
    await ReminderExecution.updateOne(
      { _id: exec._id },
      { $set: { status: 'sent', sentAt: now, finishedAt: now }, $unset: { lockedUntil: 1, lastError: 1 } },
    );
    stats.sent[exec.kind] += 1;
    // Automation rules on follow-up due / overdue start from the same, already de-duplicated reminder execution.
    if (exec.kind === 'reminder' || exec.kind === 'overdue') {
      emitAutomationEvent({
        companyId: f.companyId,
        event: exec.kind === 'reminder' ? 'follow_up.due' : 'follow_up.overdue',
        leadId: f.leadId?._id ?? f.leadId,
        source: { kind: 'follow_up', id: f._id.toString() },
        occurrence: `${f._id}:${exec.dueAtKey}`,
      });
    }
    if (exec.kind === 'overdue') {
      void emitDashboardChange(f.companyId, 'followup_overdue', { leadId: f.leadId?._id ?? f.leadId, ownerIds: [String(f.ownerId?._id ?? f.ownerId)], teamIds: [f.teamId ? String(f.teamId) : null] });
      await planEscalation(f, now);
    }
  } catch (error) {
    if (error instanceof Skip) {
      await ReminderExecution.updateOne({ _id: exec._id }, { $set: { status: 'skipped', skipReason: error.reason, finishedAt: now }, $unset: { lockedUntil: 1 } });
      stats.skipped += 1;
      return;
    }
    const message = String(error?.message ?? error).slice(0, 300);
    if (exec.attempts >= MAX_REMINDER_ATTEMPTS) {
      await ReminderExecution.updateOne({ _id: exec._id }, { $set: { status: 'failed', lastError: message, finishedAt: now }, $unset: { lockedUntil: 1 } });
      stats.failed += 1;
      console.error(`[reminders] giving up on ${exec.kind} for follow-up ${exec.followUpId} after ${exec.attempts} attempts: ${message}`);
      return;
    }
    await ReminderExecution.updateOne(
      { _id: exec._id },
      { $set: { status: 'pending', lastError: message, nextAttemptAt: new Date(now.getTime() + backoffMs(exec.attempts)) }, $unset: { lockedUntil: 1 } },
    );
    stats.retried += 1;
  }
}

/**
 * Plans and delivers reminders. `now` can be given so tests (and catch-up runs) control the clock.
 * Returns how many of each kind were delivered, plus skipped / retried / failed counts.
 */
export async function runFollowUpJobs({ now = new Date() } = {}) {
  const stats = { sent: { reminder: 0, overdue: 0, escalation: 0 }, skipped: 0, retried: 0, failed: 0 };
  await plan(now);
  for (let i = 0; i < MAX_CLAIMS_PER_PASS; i += 1) {
    const exec = await claimNext(now);
    if (!exec) break;
    await process(exec, now, stats);
  }
  return { reminders: stats.sent.reminder, overdue: stats.sent.overdue, escalations: stats.sent.escalation, skipped: stats.skipped, retried: stats.retried, failed: stats.failed };
}

/**
 * Older versions kept "already notified" markers on the task itself. Turn them into executions marked as sent, so the
 * first run of the new engine does not notify about things people were already told. Safe to run again.
 */
export async function migrateLegacyReminderMarkers() {
  const collection = FollowUp.collection;
  const filter = { $or: [{ reminderSentAt: { $ne: null } }, { overdueNotifiedAt: { $ne: null } }, { escalatedAt: { $ne: null } }] };
  let migrated = 0;
  for await (const doc of collection.find(filter)) {
    const marks = [
      ['reminder', doc.reminderSentAt, doc.dueAt.getTime() - (doc.reminderMinutesBefore ?? 0) * 60000],
      ['overdue', doc.overdueNotifiedAt, doc.dueAt.getTime()],
      ['escalation', doc.escalatedAt, doc.dueAt.getTime()],
    ];
    for (const [kind, at, dueAtKey] of marks) {
      if (!at) continue;
      await ReminderExecution.updateOne(
        { followUpId: doc._id, kind, dueAtKey },
        { $setOnInsert: { companyId: doc.companyId, ownerId: doc.ownerId, dueAt: doc.dueAt, status: 'sent', skipReason: 'migrated', attempts: 1, sentAt: at, finishedAt: at } },
        { upsert: true },
      );
      migrated += 1;
    }
    await collection.updateOne({ _id: doc._id }, { $unset: { reminderSentAt: 1, overdueNotifiedAt: 1, escalatedAt: 1 } });
  }
  return migrated;
}
