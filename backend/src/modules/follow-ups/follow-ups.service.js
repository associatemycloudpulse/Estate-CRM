import { emitDashboardChange } from '../../realtime/dashboard-events.js';
import { listAssignees, resolveAssignee } from './follow-up-assignees.service.js';
import { dedupeKeyFor, findDuplicate, identityOf, isDedupeConflict, toDueMinute } from './follow-up.dedupe.js';
import { FollowUp } from './follow-up.model.js';
import { FollowUpEvent } from './follow-up-event.model.js';
import { ReminderExecution } from './reminder-execution.model.js';
import { FOLLOW_UP_OUTCOMES, confirmsContact } from './follow-up.constants.js';
import { CustomerProfile } from '../bookings/customer-profile.model.js';
import { Lead } from '../leads/lead.model.js';
import { LeadActivity } from '../leads/lead-activity.model.js';
import { AppError } from '../../utils/AppError.js';
import { hasPermission } from '../../helpers/permissions.helper.js';
import { buildSearchFilter, buildSort, paginate } from '../../utils/pagination.js';
import { dayBounds } from '../../utils/timezone.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { getSettingsDocument } from '../settings/company-settings.service.js';
import { assertTypeOffered } from '../settings/crm-options.service.js';
import { invalid, loadLead, logActivity } from '../leads/lead.shared.js';
import { notify } from '../notifications/notifications.service.js';

const SORTABLE = ['dueAt', 'createdAt', 'status', 'completedAt'];
const POPULATE = [
  { path: 'leadId', select: 'name leadCode' },
  { path: 'ownerId', select: 'name' },
  { path: 'customerId', select: 'name' },
];
const DEFAULT_TITLE = {
  call: 'Call',
  whatsapp: 'WhatsApp message',
  email: 'Email',
  meeting: 'Meeting',
  site_visit: 'Site visit',
  task: 'Task',
};
const MAX_CALENDAR_DAYS = 62;
const MAX_CALENDAR_ITEMS = 1000;

const notFound = () => new AppError('Follow-up not found', { status: 404, code: 'NOT_FOUND' });
const fmt = (date) => new Date(date).toISOString().slice(0, 16).replace('T', ' ');
const idOf = (value) => (value?._id ?? value)?.toString() ?? null;

/* ------------------------------------------------------------------ scope */

/** Follow-ups visible to the caller: company, then role data scope (own / team / company). */
export function followUpScopeFilter(req) {
  const filter = { companyId: req.companyId };
  if (req.dataScope === 'own') filter.ownerId = req.user._id;
  else if (req.dataScope === 'team' || req.dataScope === 'branch') {
    filter.$or = req.user.teamId ? [{ ownerId: req.user._id }, { teamId: req.user.teamId }] : [{ ownerId: req.user._id }];
  }
  return filter;
}

export function serializeFollowUp(f, now = new Date()) {
  const lead = f.leadId && typeof f.leadId === 'object' && f.leadId.name ? f.leadId : null;
  const owner = f.ownerId && typeof f.ownerId === 'object' && f.ownerId.name ? f.ownerId : null;
  const customer = f.customerId && typeof f.customerId === 'object' && f.customerId.name ? f.customerId : null;
  const pending = f.status === 'pending';
  const overdueMs = pending ? now.getTime() - f.dueAt.getTime() : 0;
  return {
    id: f._id.toString(),
    leadId: idOf(f.leadId),
    leadName: lead?.name ?? null,
    leadCode: lead?.leadCode ?? null,
    customerId: idOf(f.customerId),
    customerName: customer?.name ?? null,
    ownerId: idOf(f.ownerId),
    ownerName: owner?.name ?? null,
    type: f.type,
    title: f.title,
    description: f.notes ?? null,
    notes: f.notes ?? null, // older name of `description`
    priority: f.priority ?? 'normal',
    dueAt: f.dueAt,
    status: f.status,
    inProgress: pending && Boolean(f.startedAt),
    startedAt: f.startedAt ?? null,
    isOverdue: overdueMs > 0,
    overdueMinutes: overdueMs > 0 ? Math.floor(overdueMs / 60000) : 0,
    reminderMinutesBefore: f.reminderMinutesBefore,
    completedAt: f.completedAt ?? null,
    outcomeCode: f.outcomeCode ?? null,
    outcomeLabel: f.outcomeCode ? FOLLOW_UP_OUTCOMES[f.outcomeCode]?.label ?? null : null,
    outcome: f.outcome ?? null,
    contactConfirmed: confirmsContact(f.outcomeCode),
    cancelledAt: f.cancelledAt ?? null,
    cancelReason: f.cancelReason ?? null,
    rescheduleCount: f.rescheduleCount ?? 0,
    lastRescheduledAt: f.lastRescheduledAt ?? null,
    createdAt: f.createdAt,
    updatedAt: f.updatedAt,
  };
}

/** Keeps the lead's `nextFollowUpAt` (and the title/type of that next action) equal to its earliest pending follow-up. */
export async function syncNextFollowUp(companyId, leadId) {
  if (!leadId) return;
  const next = await FollowUp.findOne({ companyId, leadId, status: 'pending' }).sort({ dueAt: 1 }).select('dueAt type title');
  await Lead.updateOne(
    { _id: leadId, companyId },
    next
      ? { $set: { nextFollowUpAt: next.dueAt, nextActionType: next.type, nextActionTitle: next.title } }
      : { $unset: { nextFollowUpAt: 1, nextActionType: 1, nextActionTitle: 1 } },
  );
}

async function loadFollowUp(req, id) {
  const f = await FollowUp.findOne({ _id: id, ...followUpScopeFilter(req) }).populate(POPULATE);
  if (!f) throw notFound();
  return f;
}

/**
 * A task just saved, read back for the answer. Not limited to the caller's scope: someone may hand a task to a person
 * whose tasks they do not list, and the save must still be answered as the success it was.
 */
async function reload(req, id) {
  const f = await FollowUp.findOne({ _id: id, companyId: req.companyId }).populate(POPULATE);
  if (!f) throw notFound();
  return f;
}

/** The people a task can be given to, and who gets it when nobody is chosen (for `leadId`, when given). */
export async function followUpAssignees({ req, query }) {
  const lead = query.leadId ? await loadLead(req, query.leadId, { populate: false }) : null;
  return listAssignees({ req, lead });
}

/** The lead a new task is for, refused when it can no longer be worked on. */
async function leadForNewTask(req, leadId) {
  if (!leadId) return null;
  const lead = await loadLead(req, leadId, { populate: false });
  if (lead.archivedAt) throw new AppError('Archived leads are read-only. Restore the lead first.', { status: 409, code: 'ARCHIVED' });
  return lead;
}

/** One entry in the task's own history. */
async function recordEvent(req, f, type, { text, data } = {}) {
  return FollowUpEvent.create({
    companyId: req.companyId,
    followUpId: f._id,
    leadId: idOf(f.leadId) ?? undefined,
    type,
    actorId: req.user._id,
    actorName: req.user.name,
    text,
    data,
  });
}

/** One entry in the lead's timeline (only for tasks linked to a lead). */
async function leadTimeline(req, f, summary, data = {}) {
  const leadId = idOf(f.leadId);
  if (leadId) await logActivity(req, leadId, 'follow_up', summary, { followUpId: f._id.toString(), ...data });
}

const assertPending = (f) => {
  if (f.status !== 'pending') {
    throw new AppError(`This follow-up is already ${f.status}`, { status: 409, code: 'NOT_PENDING' });
  }
};

/* ------------------------------------------------------------------ reads */

export async function listFollowUps({ req, query }) {
  const settings = await getSettingsDocument(req.companyId);
  const now = new Date();
  const { end } = dayBounds(now, settings.timezone);

  const and = [followUpScopeFilter(req)];
  switch (query.bucket) {
    case 'mine':
      and.push({ ownerId: req.user._id, status: 'pending' });
      break;
    case 'overdue':
      and.push({ status: 'pending', dueAt: { $lt: now } });
      break;
    case 'today':
      and.push({ status: 'pending', dueAt: { $gte: now, $lt: end } });
      break;
    case 'upcoming':
      and.push({ status: 'pending', dueAt: { $gte: end } });
      break;
    case 'completed':
      and.push({ status: 'completed' });
      break;
    case 'cancelled':
      and.push({ status: 'cancelled' });
      break;
    default:
      break;
  }
  if (query.status) and.push({ status: query.status });
  if (query.type) and.push({ type: query.type });
  if (query.priority) and.push({ priority: query.priority });
  if (query.leadId) and.push({ leadId: query.leadId });
  if (query.customerId) and.push({ customerId: query.customerId });
  if (query.ownerId) and.push({ ownerId: query.ownerId });
  if (query.from || query.to) {
    and.push({ dueAt: { ...(query.from ? { $gte: query.from } : {}), ...(query.to ? { $lt: query.to } : {}) } });
  }
  const search = buildSearchFilter(query.search, ['title', 'notes']);
  if (search.$or) and.push(search);

  const fallbackSort = query.bucket === 'completed' ? { completedAt: -1 } : query.bucket === 'cancelled' ? { cancelledAt: -1 } : { dueAt: 1 };
  const result = await paginate(FollowUp, { $and: and }, {
    page: query.page,
    limit: query.limit,
    sort: buildSort(query.sort, SORTABLE, fallbackSort),
    populate: POPULATE,
    lean: false,
  });
  return { data: result.data.map((f) => serializeFollowUp(f, now)), meta: result.meta };
}

export async function getFollowUp({ req, id }) {
  return serializeFollowUp(await loadFollowUp(req, id));
}

/** Counts for the tab badges and navigation. */
export async function followUpCounts({ req }) {
  const settings = await getSettingsDocument(req.companyId);
  const now = new Date();
  const { end } = dayBounds(now, settings.timezone);
  const scope = followUpScopeFilter(req);
  const [overdue, today, upcoming, completed, cancelled, mine, all] = await Promise.all([
    FollowUp.countDocuments({ ...scope, status: 'pending', dueAt: { $lt: now } }),
    FollowUp.countDocuments({ ...scope, status: 'pending', dueAt: { $gte: now, $lt: end } }),
    FollowUp.countDocuments({ ...scope, status: 'pending', dueAt: { $gte: end } }),
    FollowUp.countDocuments({ ...scope, status: 'completed' }),
    FollowUp.countDocuments({ ...scope, status: 'cancelled' }),
    FollowUp.countDocuments({ ...scope, ownerId: req.user._id, status: 'pending' }),
    FollowUp.countDocuments(scope),
  ]);
  return { overdue, today, upcoming, completed, cancelled, mine, all };
}

/**
 * Tasks inside a date range for the calendar, plus a per-day summary in the COMPANY timezone (so a task at 23:30
 * lands on the day the team sees, not on the UTC day). Cancelled tasks are left out unless asked for.
 */
export async function followUpCalendar({ req, query }) {
  const days = (query.to.getTime() - query.from.getTime()) / 86_400_000;
  if (days <= 0 || days > MAX_CALENDAR_DAYS) {
    throw invalid('to', `Choose a range of 1 to ${MAX_CALENDAR_DAYS} days`);
  }
  const settings = await getSettingsDocument(req.companyId);
  const now = new Date();
  const and = [followUpScopeFilter(req), { dueAt: { $gte: query.from, $lt: query.to } }];
  if (!query.includeCancelled) and.push({ status: { $ne: 'cancelled' } });
  if (query.type) and.push({ type: query.type });
  if (query.priority) and.push({ priority: query.priority });
  if (query.ownerId) and.push({ ownerId: query.ownerId });

  const rows = await FollowUp.find({ $and: and }).sort({ dueAt: 1 }).limit(MAX_CALENDAR_ITEMS + 1).populate(POPULATE);
  const truncated = rows.length > MAX_CALENDAR_ITEMS;
  const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: settings.timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
  // `date` is the day (YYYY-MM-DD) the team sees in the company timezone: the calendar files each task under it.
  const items = rows.slice(0, MAX_CALENDAR_ITEMS).map((f) => ({ ...serializeFollowUp(f, now), date: dayFormat.format(f.dueAt) }));
  const byDay = new Map();
  for (const item of items) {
    const { date } = item;
    const entry = byDay.get(date) ?? { date, total: 0, pending: 0, overdue: 0, completed: 0, cancelled: 0 };
    entry.total += 1;
    if (item.status === 'pending') entry.pending += 1;
    if (item.status === 'completed') entry.completed += 1;
    if (item.status === 'cancelled') entry.cancelled += 1;
    if (item.isOverdue) entry.overdue += 1;
    byDay.set(date, entry);
  }
  return { data: items, days: [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)), meta: { truncated, timezone: settings.timezone } };
}

/** The task's history, newest first: changes, reschedules, outcomes and notes. */
export async function followUpHistory({ req, id }) {
  const f = await loadFollowUp(req, id);
  const rows = await FollowUpEvent.find({ companyId: req.companyId, followUpId: f._id, deletedAt: null }).sort({ createdAt: -1 }).limit(200).lean();
  return rows.map((e) => ({
    id: e._id.toString(),
    type: e.type,
    text: e.text ?? null,
    data: e.data ?? null,
    actorName: e.actorName ?? null,
    isMine: e.actorId?.toString() === req.user._id.toString(),
    editedAt: e.editedAt ?? null,
    at: e.createdAt,
  }));
}

/** Reminder executions of one task: what was planned, sent, skipped (and why) or failed. */
export async function followUpReminders({ req, id }) {
  const f = await loadFollowUp(req, id);
  const rows = await ReminderExecution.find({ companyId: req.companyId, followUpId: f._id }).sort({ createdAt: -1 }).limit(50).lean();
  return rows.map((r) => ({
    id: r._id.toString(),
    kind: r.kind,
    status: r.status,
    dueAt: r.dueAt,
    attempts: r.attempts,
    nextAttemptAt: r.status === 'pending' ? r.nextAttemptAt : null,
    sentAt: r.sentAt ?? null,
    skipReason: r.skipReason ?? null,
    lastError: r.lastError ?? null,
    channels: { inApp: r.deliveredTo.length > 0, email: r.emailedTo.length > 0 },
  }));
}

/* ----------------------------------------------------------------- writes */

async function resolveCustomer(req, customerId) {
  const customer = await CustomerProfile.findOne({ _id: customerId, companyId: req.companyId }).select('name');
  if (!customer) throw invalid('customerId', 'Choose a customer from your company');
  return customer;
}

/**
 * The 409 for a task that already exists. The existing task's id (for the link) is given only to someone who may open
 * that task.
 */
async function duplicateError(req, existing) {
  const visible =
    existing && hasPermission(req.permissions, 'followup:view') && (await FollowUp.exists({ _id: existing._id, ...followUpScopeFilter(req) }));
  return new AppError('This follow-up already exists for the same date and time.', {
    status: 409,
    code: 'DUPLICATE_FOLLOWUP',
    details: visible ? { existingFollowUpId: existing._id.toString() } : undefined,
  });
}

async function assertNoDuplicate(req, identity, excludeId) {
  const existing = await findDuplicate(req.companyId, identity, excludeId);
  if (existing) throw await duplicateError(req, existing);
}

/** Runs a save; when the unique index refuses it (two requests at once), answers like the check above. */
async function saveUnlessDuplicate(req, identity, save, excludeId) {
  try {
    return await save();
  } catch (error) {
    if (!isDedupeConflict(error)) throw error;
    throw await duplicateError(req, await findDuplicate(req.companyId, identity, excludeId));
  }
}

/** Everything a new task will be made of, checked but not yet saved. */
async function draftFollowUp(req, body, fallbackToSelf) {
  await assertTypeOffered({ companyId: req.companyId, kind: 'follow-up-types', key: body.type });
  const lead = await leadForNewTask(req, body.leadId);
  const customer = body.customerId ? await resolveCustomer(req, body.customerId) : null;
  const { owner, warning } = await resolveAssignee(req, lead, body.ownerId, { fallbackToSelf });
  const subject = lead?.name ?? customer?.name ?? '';
  const identity = {
    leadId: lead?._id,
    customerId: customer?._id,
    ownerId: owner._id,
    type: body.type,
    title: body.title ?? `${DEFAULT_TITLE[body.type]} ${subject}`.trim(),
    dueAt: toDueMinute(body.dueAt),
  };
  return { lead, owner, warning, subject, identity };
}

export async function createFollowUp({ req, body, fallbackToSelf = false }) {
  const { lead, owner, warning, subject, identity } = await draftFollowUp(req, body, fallbackToSelf);
  await assertNoDuplicate(req, identity);
  const settings = await getSettingsDocument(req.companyId);

  const followUp = await saveUnlessDuplicate(req, identity, () =>
    FollowUp.create({
      ...identity,
      companyId: req.companyId,
      teamId: owner.teamId?._id ?? owner.teamId ?? undefined,
      createdBy: req.user._id,
      notes: body.description ?? body.notes,
      priority: body.priority ?? 'normal',
      reminderMinutesBefore: body.reminderMinutesBefore ?? settings.followUp.defaultReminderMinutesBefore,
      dedupeKey: dedupeKeyFor(identity),
    }),
  );
  await syncNextFollowUp(req.companyId, lead?._id);
  await recordEvent(req, followUp, 'created', { text: `Scheduled for ${fmt(followUp.dueAt)}`, data: { dueAt: followUp.dueAt, ownerId: owner._id.toString() } });
  await leadTimeline(req, followUp, `Follow-up scheduled: ${followUp.title} on ${fmt(followUp.dueAt)}`);
  await writeAudit({
    req,
    action: 'followup.create',
    entityType: 'FollowUp',
    entityId: followUp._id,
    summary: `Scheduled follow-up${lead ? ` for ${lead.leadCode}` : ''}`,
    after: { leadId: lead?._id.toString() ?? null, ownerId: owner._id.toString(), dueAt: followUp.dueAt, type: followUp.type },
  });
  if (!owner._id.equals(req.user._id)) {
    await notify({
      companyId: req.companyId,
      userId: owner._id,
      type: 'followup_assigned',
      title: `New follow-up: ${followUp.title}`,
      body: `${subject || 'Task'} · due ${fmt(followUp.dueAt)}`,
      link: lead ? { kind: 'lead', id: lead._id.toString() } : { kind: 'follow_up', id: followUp._id.toString() },
    });
  }
  const saved = serializeFollowUp(await reload(req, followUp._id));
  return warning ? { ...saved, assignmentWarning: warning } : saved;
}

const sameMinute = (a, b) => toDueMinute(a).getTime() === toDueMinute(b).getTime();

/** Moves the due time of a loaded, pending task and records it. The caller saves. Returns true when the time changed. */
function applyDueChange(f, dueAt) {
  if (!dueAt || sameMinute(dueAt, f.dueAt)) return false;
  f.dueAt = toDueMinute(dueAt);
  f.rescheduleCount = (f.rescheduleCount ?? 0) + 1;
  f.lastRescheduledAt = new Date();
  return true;
}

/** Change a pending task: title, type, description, priority, reminder, owner, and (rescheduling) its due time. */
export async function updateFollowUp({ req, id, body }) {
  const f = await loadFollowUp(req, id);
  assertPending(f);
  await assertTypeOffered({ companyId: req.companyId, kind: 'follow-up-types', key: body.type, current: f.type });
  const before = serializeFollowUp(f);
  const previousDue = f.dueAt;
  const previousKey = dedupeKeyFor(identityOf(f));
  const changed = [];
  let newOwner = null;

  if (body.ownerId && body.ownerId !== idOf(f.ownerId)) {
    ({ owner: newOwner } = await resolveAssignee(req, null, body.ownerId));
    f.ownerId = newOwner._id;
    f.teamId = newOwner.teamId?._id ?? newOwner.teamId ?? undefined;
    changed.push('owner');
  }
  const description = body.description ?? body.notes;
  const fields = { type: body.type, title: body.title, notes: description, priority: body.priority, reminderMinutesBefore: body.reminderMinutesBefore };
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined && value !== f[key]) {
      f[key] = value;
      changed.push(key === 'notes' ? 'description' : key);
    }
  }
  const rescheduled = applyDueChange(f, body.dueAt);
  // Checked only when the change makes it a "different task": editing the notes of an older duplicate stays possible.
  const identity = identityOf(f);
  if (dedupeKeyFor(identity) !== previousKey) {
    await assertNoDuplicate(req, identity, f._id);
    f.dedupeKey = dedupeKeyFor(identity);
  }
  await saveUnlessDuplicate(req, identity, () => f.save(), f._id);
  await syncNextFollowUp(req.companyId, idOf(f.leadId));

  if (newOwner) {
    await recordEvent(req, f, 'reassigned', {
      text: `Assigned to ${newOwner.name}`,
      data: { from: before.ownerName, to: newOwner.name, fromId: before.ownerId, toId: newOwner._id.toString() },
    });
    if (!newOwner._id.equals(req.user._id)) {
      const leadId = idOf(f.leadId);
      await notify({
        companyId: req.companyId,
        userId: newOwner._id,
        type: 'followup_assigned',
        title: `Follow-up assigned to you: ${f.title}`,
        body: `Due ${fmt(f.dueAt)}`,
        link: leadId ? { kind: 'lead', id: leadId } : { kind: 'follow_up', id: f._id.toString() },
      });
    }
  }
  if (rescheduled) {
    await recordEvent(req, f, 'rescheduled', { text: body.reason, data: { from: previousDue, to: f.dueAt } });
    await leadTimeline(req, f, `Follow-up rescheduled to ${fmt(f.dueAt)}: ${f.title}`, { from: previousDue, to: f.dueAt });
  }
  if (changed.some((c) => c !== 'owner')) {
    await recordEvent(req, f, 'updated', { text: `Changed ${changed.filter((c) => c !== 'owner').join(', ')}` });
  }
  const saved = await reload(req, id);
  await writeAudit({
    req,
    action: rescheduled ? 'followup.reschedule' : 'followup.update',
    entityType: 'FollowUp',
    entityId: f._id,
    summary: `${rescheduled ? 'Rescheduled' : 'Updated'} follow-up`,
    before,
    after: serializeFollowUp(saved),
  });
  return serializeFollowUp(saved);
}

/** Moves a pending task to a new time, with an optional reason. A new time means a new reminder (see ReminderExecution). */
export async function rescheduleFollowUp({ req, id, body }) {
  const f = await loadFollowUp(req, id);
  assertPending(f);
  if (sameMinute(body.dueAt, f.dueAt)) throw invalid('dueAt', 'Choose a different date or time');
  return updateFollowUp({ req, id, body: { dueAt: body.dueAt, reason: body.reason } });
}

/** The agent has begun the work: the task shows as "in progress" but stays pending until it is completed. */
export async function startFollowUp({ req, id }) {
  const f = await loadFollowUp(req, id);
  assertPending(f);
  if (f.startedAt) return serializeFollowUp(f);
  f.startedAt = new Date();
  f.startedBy = req.user._id;
  await f.save();
  await recordEvent(req, f, 'started', { text: 'Marked in progress' });
  await writeAudit({ req, action: 'followup.start', entityType: 'FollowUp', entityId: f._id, summary: 'Started follow-up' });
  return serializeFollowUp(await loadFollowUp(req, id));
}

/**
 * Records on the lead what the outcome means. ONLY an outcome that confirms the customer was reached moves the lead's
 * first/last contacted dates. An attempt that reached nobody (no answer, busy...) is kept as the last attempt, so the
 * lead is never shown as contacted when it was not. The lead's stage is never changed here.
 */
async function applyOutcomeToLead(f, outcomeCode, when) {
  const leadId = idOf(f.leadId);
  if (!leadId || !outcomeCode) return;
  await Lead.updateOne({ _id: leadId, companyId: f.companyId }, { $set: { lastContactOutcome: outcomeCode }, $max: { lastContactAttemptAt: when } });
  if (!confirmsContact(outcomeCode)) return;
  await Lead.updateOne({ _id: leadId, companyId: f.companyId, firstContactedAt: null }, { $set: { firstContactedAt: when } });
  await Lead.updateOne({ _id: leadId, companyId: f.companyId }, { $max: { lastContactedAt: when } });
}

export async function completeFollowUp({ req, id, body }) {
  const f = await loadFollowUp(req, id);
  assertPending(f);
  const nextBody = body.next
    ? { leadId: idOf(f.leadId) ?? undefined, customerId: idOf(f.customerId) ?? undefined, ownerId: undefined, ...body.next }
    : null;
  // Everything the next task needs is checked first, so a task is never left completed behind an error.
  if (nextBody) {
    const { identity } = await draftFollowUp(req, nextBody, true);
    await assertNoDuplicate(req, identity, f._id); // this task is about to be completed, so it does not count
  }
  const now = new Date();
  f.status = 'completed';
  f.completedAt = now;
  f.completedBy = req.user._id;
  f.outcomeCode = body.outcomeCode;
  f.outcome = body.outcome;
  await f.save();

  await applyOutcomeToLead(f, body.outcomeCode, now);
  await syncNextFollowUp(req.companyId, idOf(f.leadId));
  void emitDashboardChange(req.companyId, 'followup_completed', { leadId: idOf(f.leadId), ownerIds: [String(f.ownerId?._id ?? f.ownerId)], teamIds: [f.teamId ? String(f.teamId) : null] });
  const label = body.outcomeCode ? FOLLOW_UP_OUTCOMES[body.outcomeCode].label : null;
  await recordEvent(req, f, 'completed', { text: body.outcome, data: { outcomeCode: body.outcomeCode ?? null, contactConfirmed: confirmsContact(body.outcomeCode) } });
  await leadTimeline(req, f, `Follow-up completed: ${f.title}${label ? ` — ${label}` : ''}${body.outcome ? ` (${body.outcome})` : ''}`, {
    outcomeCode: body.outcomeCode ?? null,
  });
  await writeAudit({
    req,
    action: 'followup.complete',
    entityType: 'FollowUp',
    entityId: f._id,
    summary: 'Completed follow-up',
    meta: { onTime: f.dueAt.getTime() >= now.getTime(), outcomeCode: body.outcomeCode ?? null },
  });

  let next = null;
  let nextWarning;
  if (nextBody) {
    try {
      next = await createFollowUp({ req, body: nextBody, fallbackToSelf: true });
    } catch (error) {
      // Someone created the same next task in the meantime. This one is already completed, so say so instead of failing.
      if (error.code !== 'DUPLICATE_FOLLOWUP') throw error;
      nextWarning = 'The next follow-up already exists, so a second one was not created.';
    }
  }
  return { followUp: serializeFollowUp(await loadFollowUp(req, id)), next, ...(nextWarning ? { nextWarning } : {}) };
}

/** Adds or corrects the outcome of a task that is already completed. Contact is only ever added, never taken back. */
export async function updateFollowUpOutcome({ req, id, body }) {
  const f = await loadFollowUp(req, id);
  if (f.status !== 'completed') throw new AppError('Only a completed follow-up has an outcome to edit', { status: 409, code: 'NOT_COMPLETED' });
  const before = { outcomeCode: f.outcomeCode ?? null, outcome: f.outcome ?? null };
  if (body.outcomeCode !== undefined) f.outcomeCode = body.outcomeCode;
  if (body.outcome !== undefined) f.outcome = body.outcome;
  await f.save();
  if (body.outcomeCode) await applyOutcomeToLead(f, body.outcomeCode, f.completedAt);
  await recordEvent(req, f, 'outcome_updated', { text: body.outcome, data: { from: before, to: { outcomeCode: f.outcomeCode ?? null, outcome: f.outcome ?? null } } });
  const label = f.outcomeCode ? FOLLOW_UP_OUTCOMES[f.outcomeCode].label : null;
  await leadTimeline(req, f, `Outcome updated: ${f.title}${label ? ` — ${label}` : ''}`, { outcomeCode: f.outcomeCode ?? null });
  await writeAudit({ req, action: 'followup.outcome', entityType: 'FollowUp', entityId: f._id, summary: 'Updated follow-up outcome', before, after: { outcomeCode: f.outcomeCode ?? null, outcome: f.outcome ?? null } });
  return serializeFollowUp(await loadFollowUp(req, id));
}

export async function cancelFollowUp({ req, id, body = {} }) {
  const f = await loadFollowUp(req, id);
  assertPending(f);
  f.status = 'cancelled';
  f.cancelledAt = new Date();
  f.cancelledBy = req.user._id;
  f.cancelReason = body.reason;
  await f.save();
  await syncNextFollowUp(req.companyId, idOf(f.leadId));
  await recordEvent(req, f, 'cancelled', { text: body.reason });
  await leadTimeline(req, f, `Follow-up cancelled: ${f.title}${body.reason ? ` (${body.reason})` : ''}`);
  await writeAudit({ req, action: 'followup.cancel', entityType: 'FollowUp', entityId: f._id, summary: 'Cancelled follow-up' });
  return serializeFollowUp(await loadFollowUp(req, id));
}

/** A note on the task, allowed in any status (a completed task can still gain a remark). */
export async function addFollowUpNote({ req, id, body }) {
  const f = await loadFollowUp(req, id);
  const event = await recordEvent(req, f, 'note', { text: body.text });
  await leadTimeline(req, f, noteSummary(f, body.text), { noteEventId: event._id.toString() });
  return followUpHistory({ req, id });
}

/** The copy of a task note shown on the lead's timeline. */
const noteSummary = (f, text) => `Note on follow-up "${f.title}": ${text.length > 120 ? `${text.slice(0, 117)}...` : text}`;

async function loadOwnNote(req, f, noteId) {
  const note = await FollowUpEvent.findOne({ _id: noteId, companyId: req.companyId, followUpId: f._id, type: 'note', deletedAt: null });
  if (!note) throw new AppError('Note not found', { status: 404, code: 'NOT_FOUND' });
  if (note.actorId?.toString() !== req.user._id.toString()) {
    throw new AppError('You can only change your own notes', { status: 403, code: 'FORBIDDEN' });
  }
  return note;
}

/** Keeps the lead timeline's copy in step. Notes written before the copy carried the note id are left as they were. */
async function syncNoteOnTimeline(req, f, noteId, change) {
  const leadId = idOf(f.leadId);
  if (leadId) await LeadActivity.updateOne({ companyId: req.companyId, leadId, type: 'follow_up', 'data.noteEventId': noteId }, { $set: change });
}

export async function updateFollowUpNote({ req, id, noteId, body }) {
  const f = await loadFollowUp(req, id);
  const note = await loadOwnNote(req, f, noteId);
  note.text = body.text;
  note.editedAt = new Date();
  await note.save();
  await syncNoteOnTimeline(req, f, noteId, { summary: noteSummary(f, body.text) });
  await writeAudit({ req, action: 'followup.note_updated', entityType: 'FollowUp', entityId: f._id, summary: 'Edited a follow-up note', meta: { noteId } });
  return followUpHistory({ req, id });
}

export async function deleteFollowUpNote({ req, id, noteId }) {
  const f = await loadFollowUp(req, id);
  const note = await loadOwnNote(req, f, noteId);
  note.deletedAt = new Date();
  await note.save();
  await syncNoteOnTimeline(req, f, noteId, { deletedAt: note.deletedAt });
  await writeAudit({ req, action: 'followup.note_deleted', entityType: 'FollowUp', entityId: f._id, summary: 'Deleted a follow-up note', meta: { noteId } });
  return followUpHistory({ req, id });
}
