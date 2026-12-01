import { hasPermission } from '../../helpers/permissions.helper.js';
import { emitAutomationEvent } from '../automation/automation.events.js';
import { nextSequence } from '../../db/counter.model.js';
import { AppError } from '../../utils/AppError.js';
import { buildSort, paginate } from '../../utils/pagination.js';
import { maskPhone } from '../../utils/phone.js';
import { dayBounds } from '../../utils/timezone.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { Company } from '../companies/company.model.js';
import { createFollowUp } from '../follow-ups/follow-ups.service.js';
import { loadLead, logActivity } from '../leads/lead.shared.js';
import { changeStage } from '../leads/leads.service.js';
import { notify } from '../notifications/notifications.service.js';
import { Project } from '../projects/project.model.js';
import { Property } from '../properties/property.model.js';
import { getSettingsDocument } from '../settings/company-settings.service.js';
import { User } from '../users/user.model.js';
import { assertMayGiveWork } from '../teams/team-access.js';
import { SiteVisit } from './site-visit.model.js';
import { VisitReminder } from './visit-reminder.model.js';

const SORTABLE = ['scheduledAt', 'createdAt', 'status'];
const ACTIVE = ['scheduled', 'confirmed'];
const MAX_RANGE_DAYS = 62;
const MAX_RANGE_ITEMS = 1000;
/** The customer is reminded this long before the visit (Part 13 sends it). */
export const CUSTOMER_REMINDER_HOURS = 2;
const POPULATE = [
  { path: 'leadId', select: 'name leadCode phone phoneNormalized email consent' },
  { path: 'projectId', select: 'name' },
  { path: 'propertyId', select: 'title unitNumber' },
  { path: 'agentId', select: 'name' },
];

const notFound = () => new AppError('Site visit not found', { status: 404, code: 'NOT_FOUND' });
const invalid = (path, message) =>
  new AppError('Validation failed', { status: 422, code: 'VALIDATION_ERROR', details: [{ in: 'body', path, message }] });
const fmt = (d) => new Date(d).toISOString().slice(0, 16).replace('T', ' ');
const restrictedOf = (req) => req.restrictedFields ?? [];

/** Visits the caller may see: company, then role data scope (own agent / team / company). */
export function visitScopeFilter(req) {
  const filter = { companyId: req.companyId };
  if (req.dataScope === 'own') filter.agentId = req.user._id;
  else if (req.dataScope === 'team' || req.dataScope === 'branch') {
    filter.$or = req.user.teamId ? [{ agentId: req.user._id }, { teamId: req.user.teamId }] : [{ agentId: req.user._id }];
  }
  return filter;
}

export function serializeVisit(v, { restricted = [] } = {}) {
  const pick = (ref, field) => (ref && typeof ref === 'object' && ref[field] !== undefined ? ref : null);
  const lead = pick(v.leadId, 'name');
  const project = pick(v.projectId, 'name');
  const property = pick(v.propertyId, 'title');
  const agent = pick(v.agentId, 'name');
  const hidePhone = restricted.includes('lead.phone');
  const phone = v.contactPhone ?? lead?.phone ?? null;
  return {
    id: v._id.toString(),
    visitCode: v.visitCode,
    leadId: (lead?._id ?? v.leadId)?.toString(),
    leadName: lead?.name ?? null,
    leadCode: lead?.leadCode ?? null,
    contactName: v.contactName ?? lead?.name ?? null,
    contactPhone: phone && hidePhone ? maskPhone(phone) : phone,
    projectId: (project?._id ?? v.projectId)?.toString() ?? null,
    projectName: project?.name ?? null,
    propertyId: (property?._id ?? v.propertyId)?.toString() ?? null,
    propertyTitle: property?.title ?? null,
    unitNumber: property?.unitNumber ?? null,
    agentId: (agent?._id ?? v.agentId)?.toString(),
    agentName: agent?.name ?? null,
    scheduledAt: v.scheduledAt,
    endsAt: new Date(v.scheduledAt.getTime() + v.durationMinutes * 60_000),
    durationMinutes: v.durationMinutes,
    meetingPoint: v.meetingPoint ?? null,
    purpose: v.purpose ?? 'first_visit',
    notes: v.notes ?? null,
    status: v.status,
    confirmedAt: v.confirmedAt ?? null,
    completedAt: v.completedAt ?? null,
    visitedAt: v.visitedAt ?? null,
    cancelReason: v.cancelReason ?? null,
    rescheduleHistory: (v.rescheduleHistory ?? []).map((h) => ({ from: h.from, to: h.to, reason: h.reason ?? null, at: h.at })),
    outcome: v.status === 'completed'
      ? {
          attendees: v.outcome?.attendees ?? null,
          feedback: v.outcome?.feedback ?? null,
          objections: v.outcome?.objections ?? null,
          interestLevel: v.outcome?.interestLevel ?? null,
          nextStep: v.outcome?.nextStep ?? null,
        }
      : null,
    requestedVia: v.requestedVia,
    createdAt: v.createdAt,
  };
}

async function load(req, id) {
  const visit = await SiteVisit.findOne({ _id: id, ...visitScopeFilter(req) }).populate(POPULATE);
  if (!visit) throw notFound();
  return visit;
}

function assertActive(visit) {
  if (!ACTIVE.includes(visit.status)) {
    throw new AppError(`This visit is already ${visit.status.replace('_', ' ')}. Schedule a new visit instead.`, {
      status: 409,
      code: 'NOT_ACTIVE',
    });
  }
}

/**
 * A customer may come before the booked time. Completing such a visit needs to say when it really happened, and no visit
 * can have happened in the future. The booked time is kept as it was.
 */
function actualVisitTime(visit, visitedAt) {
  const latest = Date.now() + 5 * 60_000; // allow for a slow clock on the user's device
  if (visitedAt && visitedAt.getTime() > latest) throw invalid('visitedAt', 'The visit time cannot be in the future');
  if (!visitedAt && visit.scheduledAt.getTime() > latest) {
    throw invalid('visitedAt', 'This visit has not reached its scheduled time. Enter when the customer actually visited.');
  }
  return visitedAt;
}

function assertFuture(date, path = 'scheduledAt') {
  if (date.getTime() < Date.now() - 5 * 60_000) throw invalid(path, 'Choose a time in the future');
}

/** Refuses a time that overlaps another scheduled/confirmed visit of the same agent (unless forced). */
async function assertNoConflict({ companyId, agentId, start, minutes, excludeId, force }) {
  if (force) return;
  const end = new Date(start.getTime() + minutes * 60_000);
  const clash = await SiteVisit.findOne({
    companyId,
    agentId,
    status: { $in: ACTIVE },
    ...(excludeId ? { _id: { $ne: excludeId } } : {}),
    scheduledAt: { $lt: end },
    $expr: { $gt: [{ $add: ['$scheduledAt', { $multiply: ['$durationMinutes', 60000] }] }, start] },
  }).select('visitCode scheduledAt');
  if (clash) {
    throw new AppError(`The agent already has visit ${clash.visitCode} at ${fmt(clash.scheduledAt)}. Pick another time or confirm anyway.`, {
      status: 409,
      code: 'SLOT_CONFLICT',
      details: { visitCode: clash.visitCode },
    });
  }
}

/** The same customer must not be booked twice at overlapping times: that is always a mistake, so it cannot be forced. */
async function assertLeadFree({ companyId, leadId, start, minutes, excludeId }) {
  const end = new Date(start.getTime() + minutes * 60_000);
  const clash = await SiteVisit.findOne({
    companyId,
    leadId,
    status: { $in: ACTIVE },
    ...(excludeId ? { _id: { $ne: excludeId } } : {}),
    scheduledAt: { $lt: end },
    $expr: { $gt: [{ $add: ['$scheduledAt', { $multiply: ['$durationMinutes', 60000] }] }, start] },
  }).select('visitCode scheduledAt');
  if (clash) {
    throw new AppError(`This lead already has visit ${clash.visitCode} at ${fmt(clash.scheduledAt)}. Reschedule that one instead.`, {
      status: 409,
      code: 'LEAD_ALREADY_BOOKED',
      details: { visitCode: clash.visitCode },
    });
  }
}

/** Visit milestones suggest a lead stage, but never move a lead backwards or out of a closed state. */
async function advanceLeadStage(req, lead, targetKey) {
  const settings = await getSettingsDocument(req.companyId);
  const target = settings.pipelineStages.find((s) => s.key === targetKey && s.active);
  const current = settings.pipelineStages.find((s) => s.key === lead.stageKey);
  if (!target || !current || lead.stageCategory !== 'open' || current.order >= target.order) return;
  try {
    await changeStage({ req, id: lead._id, body: { stageKey: targetKey }, via: 'site_visit' });
  } catch {
    // A stage with unmet required fields just stays put; the visit itself is still valid.
  }
}

/* ------------------------------------------------------------ history */

function pushEvent(visit, req, kind, detail) {
  visit.history.push({ kind, at: new Date(), by: req.user._id, byName: req.user.name, detail: detail?.slice(0, 400) });
}

/** Tells the agent about a change someone else made. Never notifies people about their own actions. */
async function tellAgent(req, visit, title, body) {
  const agentId = (visit.agentId?._id ?? visit.agentId).toString();
  if (agentId === req.user._id.toString()) return;
  await notify({
    companyId: req.companyId,
    userId: agentId,
    type: 'visit_changed',
    title: `${title}: ${visit.leadId?.name ?? 'Lead'}`,
    body,
    link: { kind: 'lead', id: (visit.leadId?._id ?? visit.leadId).toString() },
  });
}

/* ------------------------------------------------ customer reminders (Part 13 sends them) */

/**
 * Queues the WhatsApp / email reminder for the customer, replacing any earlier one. Nothing is sent here: the rows
 * wait with status `pending` until Part 13 connects a provider. A channel is skipped when the lead has no address or
 * has withdrawn consent for it.
 */
async function queueCustomerReminders(req, visit) {
  await cancelCustomerReminders(visit);
  const lead = visit.leadId;
  if (!lead || typeof lead !== 'object' || lead.name === undefined) return;
  const [settings, company] = await Promise.all([getSettingsDocument(req.companyId), Company.findById(req.companyId).select('name')]);
  const when = new Intl.DateTimeFormat('en-GB', { timeZone: settings.timezone, dateStyle: 'medium', timeStyle: 'short' }).format(visit.scheduledAt);
  const place = visit.projectId?.name ?? 'our project';
  const meet = visit.meetingPoint ? ` Meeting point: ${visit.meetingPoint}.` : '';
  const first = (visit.contactName ?? lead.name).split(' ')[0];
  const text = `Hi ${first}, a reminder of your site visit to ${place} on ${when}.${meet} ${company?.name ?? ''}`.trim();
  const sendAt = new Date(Math.max(Date.now(), visit.scheduledAt.getTime() - CUSTOMER_REMINDER_HOURS * 3_600_000));

  const rows = [];
  if (lead.phoneNormalized && lead.consent?.whatsapp?.status !== 'withdrawn') rows.push({ channel: 'whatsapp', to: lead.phoneNormalized, body: text });
  if (lead.email && lead.consent?.email?.status !== 'withdrawn') rows.push({ channel: 'email', to: lead.email, subject: `Site visit reminder: ${place}`, body: text });
  if (rows.length) {
    await VisitReminder.insertMany(rows.map((r) => ({ companyId: req.companyId, visitId: visit._id, leadId: lead._id, sendAt, ...r })));
  }
}

async function cancelCustomerReminders(visit) {
  await VisitReminder.updateMany({ visitId: visit._id, status: 'pending' }, { $set: { status: 'cancelled' } });
}

/* ---------------------------------------------------------------- reads */

export async function listVisits({ req, query }) {
  const settings = await getSettingsDocument(req.companyId);
  const now = new Date();
  const { start, end } = dayBounds(now, settings.timezone);
  const and = [visitScopeFilter(req)];
  if (query.status) and.push({ status: query.status });
  for (const key of ['leadId', 'projectId', 'agentId']) if (query[key]) and.push({ [key]: query[key] });
  if (query.bucket === 'today') and.push({ scheduledAt: { $gte: start, $lt: end } });
  if (query.bucket === 'upcoming') and.push({ status: { $in: ACTIVE }, scheduledAt: { $gte: now } });
  if (query.bucket === 'past') and.push({ $or: [{ scheduledAt: { $lt: now } }, { status: { $nin: ACTIVE } }] });
  if (query.from || query.to) {
    and.push({ scheduledAt: { ...(query.from ? { $gte: query.from } : {}), ...(query.to ? { $lt: query.to } : {}) } });
  }
  const sort = query.bucket === 'past' ? { scheduledAt: -1 } : { scheduledAt: 1 };
  const result = await paginate(SiteVisit, { $and: and }, {
    page: query.page,
    limit: query.limit,
    sort: buildSort(query.sort, SORTABLE, sort),
    populate: POPULATE,
    lean: false,
  });
  return { data: result.data.map((v) => serializeVisit(v, { restricted: restrictedOf(req) })), meta: result.meta };
}

export async function getVisit({ req, id }) {
  return serializeVisit(await load(req, id), { restricted: restrictedOf(req) });
}

/** Rows in a date range, each filed under the day the team sees in the company timezone. */
async function rangeRows({ req, query }) {
  const days = (query.to.getTime() - query.from.getTime()) / 86_400_000;
  if (days <= 0 || days > MAX_RANGE_DAYS) throw invalid('to', `Choose a range of 1 to ${MAX_RANGE_DAYS} days`);
  const settings = await getSettingsDocument(req.companyId);
  const and = [visitScopeFilter(req), { scheduledAt: { $gte: query.from, $lt: query.to } }];
  if (query.status) and.push({ status: query.status });
  else if (!query.includeCancelled) and.push({ status: { $ne: 'cancelled' } });
  if (query.agentId) and.push({ agentId: query.agentId });
  if (query.projectId) and.push({ projectId: query.projectId });
  const rows = await SiteVisit.find({ $and: and }).sort({ scheduledAt: 1 }).limit(MAX_RANGE_ITEMS + 1).populate(POPULATE);
  const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: settings.timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const truncated = rows.length > MAX_RANGE_ITEMS;
  const items = rows.slice(0, MAX_RANGE_ITEMS).map((v) => ({ ...serializeVisit(v, { restricted: restrictedOf(req) }), date: dayFormat.format(v.scheduledAt) }));
  return { items, truncated, timezone: settings.timezone };
}

/** Visits in a range plus a per-day summary: what the calendar draws. Cancelled visits are left out unless asked for. */
export async function visitCalendar({ req, query }) {
  const { items, truncated, timezone } = await rangeRows({ req, query });
  const byDay = new Map();
  for (const item of items) {
    const entry = byDay.get(item.date) ?? { date: item.date, total: 0, scheduled: 0, confirmed: 0, completed: 0, cancelled: 0, no_show: 0 };
    entry.total += 1;
    entry[item.status] += 1;
    byDay.set(item.date, entry);
  }
  return { data: items, days: [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)), meta: { truncated, timezone } };
}

/** Each agent's visits in a range, so a manager sees who is busy when. Agents see only themselves (data scope). */
export async function agentSchedule({ req, query }) {
  const { items, truncated, timezone } = await rangeRows({ req, query });
  const byAgent = new Map();
  for (const item of items) {
    const entry = byAgent.get(item.agentId) ?? { agentId: item.agentId, agentName: item.agentName, total: 0, upcoming: 0, completed: 0, visits: [] };
    entry.total += 1;
    if (ACTIVE.includes(item.status)) entry.upcoming += 1;
    if (item.status === 'completed') entry.completed += 1;
    entry.visits.push(item);
    byAgent.set(item.agentId, entry);
  }
  const data = [...byAgent.values()].sort((a, b) => (a.agentName ?? '').localeCompare(b.agentName ?? ''));
  return { data, meta: { truncated, timezone } };
}

/** Everything that happened to a visit, newest first. Visits made before history existed get one rebuilt from their fields. */
export async function visitHistory({ req, id }) {
  const visit = await load(req, id);
  let events = (visit.history ?? []).map((e) => ({ kind: e.kind, at: e.at, byName: e.byName ?? null, detail: e.detail ?? null }));
  if (!events.length) {
    events = [{ kind: 'scheduled', at: visit.createdAt, byName: null, detail: `Scheduled for ${fmt(visit.scheduledAt)}` }];
    for (const h of visit.rescheduleHistory ?? []) events.push({ kind: 'rescheduled', at: h.at, byName: null, detail: `${fmt(h.from)} → ${fmt(h.to)}${h.reason ? `: ${h.reason}` : ''}` });
    if (visit.status !== 'scheduled') {
      const kind = visit.status;
      events.push({ kind, at: visit.completedAt ?? visit.confirmedAt ?? visit.updatedAt, byName: null, detail: visit.cancelReason ?? null });
    }
  }
  return events.sort((a, b) => new Date(b.at) - new Date(a.at));
}

/* --------------------------------------------------------------- writes */

async function resolveAgent(req, lead, agentId) {
  const wantsOther = agentId && agentId !== req.user._id.toString();
  if (wantsOther && !hasPermission(req.permissions, 'lead:assign')) {
    throw new AppError('You can only schedule visits for yourself', { status: 403, code: 'FORBIDDEN', details: { required: ['lead:assign'] } });
  }
  const id = agentId ?? lead?.ownerId?.toString() ?? req.user._id.toString();
  const agent = id === req.user._id.toString() ? req.user : await User.findOne({ _id: id, companyId: req.companyId, status: 'active' });
  if (!agent) throw invalid('agentId', 'Choose an active user from your company');
  if (agentId) assertMayGiveWork(req, agent, lead); // team-limited callers cannot pick another team's agent
  return agent;
}

async function resolvePlace(req, { projectId, propertyId }) {
  let project = projectId;
  if (propertyId) {
    const property = await Property.findOne({ _id: propertyId, companyId: req.companyId });
    if (!property) throw invalid('propertyId', 'Unknown property');
    project = project ?? property.projectId?.toString();
  }
  if (project && !(await Project.exists({ _id: project, companyId: req.companyId }))) throw invalid('projectId', 'Unknown project');
  return project;
}

export async function createVisit({ req, body }) {
  const lead = await loadLead(req, body.leadId, { populate: false });
  if (lead.archivedAt) throw new AppError('Archived leads are read-only. Restore the lead first.', { status: 409, code: 'ARCHIVED' });
  assertFuture(body.scheduledAt);

  const projectId = await resolvePlace(req, body);
  const agent = await resolveAgent(req, lead, body.agentId);
  await assertLeadFree({ companyId: req.companyId, leadId: lead._id, start: body.scheduledAt, minutes: body.durationMinutes });
  await assertNoConflict({ companyId: req.companyId, agentId: agent._id, start: body.scheduledAt, minutes: body.durationMinutes, force: body.force });

  const seq = await nextSequence(req.companyId, 'site-visit');
  const visit = await SiteVisit.create({
    companyId: req.companyId,
    visitCode: `SV-${String(seq).padStart(6, '0')}`,
    leadId: lead._id,
    projectId,
    propertyId: body.propertyId,
    agentId: agent._id,
    teamId: agent.teamId ?? undefined,
    scheduledAt: body.scheduledAt,
    durationMinutes: body.durationMinutes,
    meetingPoint: body.meetingPoint,
    purpose: body.purpose,
    notes: body.notes,
    contactName: body.contactName,
    contactPhone: body.contactPhone,
    history: [{ kind: 'scheduled', at: new Date(), by: req.user._id, byName: req.user.name, detail: `Scheduled for ${fmt(body.scheduledAt)}` }],
    createdBy: req.user._id,
  });
  const saved = await SiteVisit.findOne({ _id: visit._id }).populate(POPULATE);
  const out = serializeVisit(saved, { restricted: restrictedOf(req) });

  await logActivity(req, lead._id, 'site_visit', `Site visit ${visit.visitCode} scheduled for ${fmt(visit.scheduledAt)}`, { visitId: visit._id.toString() });
  await advanceLeadStage(req, lead, 'site_visit_scheduled');
  await writeAudit({ req, action: 'site_visit.create', entityType: 'SiteVisit', entityId: visit._id, summary: `Scheduled ${visit.visitCode} for ${lead.leadCode}`, after: out });
  await queueCustomerReminders(req, saved);
  emitAutomationEvent({ companyId: req.companyId, event: 'site_visit.scheduled', leadId: lead._id, source: { kind: 'site_visit', id: visit._id.toString() }, occurrence: `${visit._id}:${visit.scheduledAt.getTime()}` });
  if (!agent._id.equals(req.user._id)) {
    await notify({
      companyId: req.companyId,
      userId: agent._id,
      type: 'visit_assigned',
      title: `Site visit assigned: ${lead.name}`,
      body: `${visit.visitCode} · ${fmt(visit.scheduledAt)}`,
      link: { kind: 'lead', id: lead._id.toString() },
    });
  }
  return out;
}

async function transition({ req, id, apply, action, summary, activity, event, notifyTitle }) {
  const visit = await load(req, id);
  assertActive(visit);
  const before = serializeVisit(visit);
  await apply(visit);
  pushEvent(visit, req, event.kind, event.detail?.(visit));
  await visit.save();
  const fresh = await load(req, id);
  const after = serializeVisit(fresh, { restricted: restrictedOf(req) });
  await logActivity(req, visit.leadId._id, 'site_visit', activity(visit), { visitId: id });
  await writeAudit({ req, action, entityType: 'SiteVisit', entityId: visit._id, summary: summary(visit), before, after });
  if (notifyTitle) await tellAgent(req, fresh, notifyTitle, `${visit.visitCode} · ${fmt(visit.scheduledAt)}`);
  return { visit, fresh, after };
}

export async function confirmVisit({ req, id }) {
  const visit = await load(req, id);
  if (visit.status === 'confirmed') return serializeVisit(visit, { restricted: restrictedOf(req) });
  const { after } = await transition({
    req,
    id,
    apply: (v) => {
      v.status = 'confirmed';
      v.confirmedAt = new Date();
    },
    action: 'site_visit.confirm',
    summary: (v) => `Confirmed ${v.visitCode}`,
    activity: (v) => `Site visit ${v.visitCode} confirmed`,
    event: { kind: 'confirmed' },
    notifyTitle: 'Site visit confirmed',
  });
  return after;
}

export async function rescheduleVisit({ req, id, body }) {
  assertFuture(body.scheduledAt);
  const current = await load(req, id);
  assertActive(current);
  await assertLeadFree({ companyId: req.companyId, leadId: current.leadId._id, start: body.scheduledAt, minutes: current.durationMinutes, excludeId: current._id });
  await assertNoConflict({ companyId: req.companyId, agentId: current.agentId._id, start: body.scheduledAt, minutes: current.durationMinutes, excludeId: current._id, force: body.force });
  const from = current.scheduledAt;
  const { fresh, after } = await transition({
    req,
    id,
    apply: (v) => {
      v.rescheduleHistory.push({ from: v.scheduledAt, to: body.scheduledAt, reason: body.reason, by: req.user._id, at: new Date() });
      v.scheduledAt = body.scheduledAt;
      v.status = 'scheduled';
      v.confirmedAt = undefined;
      v.reminderSentAt = undefined;
    },
    action: 'site_visit.reschedule',
    summary: (v) => `Rescheduled ${v.visitCode}`,
    activity: (v) => `Site visit ${v.visitCode} rescheduled to ${fmt(body.scheduledAt)}: ${body.reason}`,
    event: { kind: 'rescheduled', detail: () => `${fmt(from)} → ${fmt(body.scheduledAt)}: ${body.reason}` },
    notifyTitle: 'Site visit rescheduled',
  });
  await queueCustomerReminders(req, fresh);
  return after;
}

export async function cancelVisit({ req, id, body }) {
  const { fresh, after } = await transition({
    req,
    id,
    apply: (v) => {
      v.status = 'cancelled';
      v.cancelReason = body.reason;
    },
    action: 'site_visit.cancel',
    summary: (v) => `Cancelled ${v.visitCode}`,
    activity: (v) => `Site visit ${v.visitCode} cancelled: ${body.reason}`,
    event: { kind: 'cancelled', detail: () => body.reason },
    notifyTitle: 'Site visit cancelled',
  });
  await cancelCustomerReminders(fresh);
  return after;
}

export async function markNoShow({ req, id }) {
  const current = await load(req, id);
  assertActive(current);
  if (current.scheduledAt.getTime() > Date.now()) {
    throw new AppError('A visit can be marked no-show only after its scheduled time', { status: 409, code: 'TOO_EARLY' });
  }
  const { fresh, after } = await transition({
    req,
    id,
    apply: (v) => {
      v.status = 'no_show';
    },
    action: 'site_visit.no_show',
    summary: (v) => `${v.visitCode} marked no-show`,
    activity: (v) => `Customer did not attend site visit ${v.visitCode}`,
    event: { kind: 'no_show', detail: () => 'Customer did not attend' },
    notifyTitle: 'Site visit marked no-show',
  });
  await cancelCustomerReminders(fresh);
  return after;
}

/** Completion needs the outcome; it may also schedule the follow-up and moves the lead to "Site Visit Completed". */
export async function completeVisit({ req, id, body }) {
  const { visit, fresh, after } = await transition({
    req,
    id,
    apply: (v) => {
      v.visitedAt = actualVisitTime(v, body.visitedAt);
      v.status = 'completed';
      v.completedAt = new Date();
      v.outcome = body.outcome;
    },
    action: 'site_visit.complete',
    summary: (v) => `Completed ${v.visitCode}`,
    activity: (v) => `Site visit ${v.visitCode} completed — interest: ${body.outcome.interestLevel}. Next: ${body.outcome.nextStep}`,
    event: {
      kind: 'completed',
      detail: (v) => `${v.visitedAt ? `Visited ${fmt(v.visitedAt)} (scheduled ${fmt(v.scheduledAt)}). ` : ''}Interest: ${body.outcome.interestLevel}. Next: ${body.outcome.nextStep}`,
    },
    notifyTitle: 'Site visit completed',
  });
  await cancelCustomerReminders(fresh);
  emitAutomationEvent({ companyId: req.companyId, event: 'site_visit.completed', leadId: visit.leadId._id ?? visit.leadId, source: { kind: 'site_visit', id: visit._id.toString() }, occurrence: visit._id.toString() });

  // The visit is already completed. If the lead was reassigned and is no longer visible to this agent, the lead's
  // stage and follow-up are the new owner's to update: say so instead of failing a visit that was saved.
  let lead = null;
  try {
    lead = await loadLead(req, visit.leadId._id, { populate: false });
  } catch (error) {
    if (error.status !== 404) throw error;
  }
  let followUp = null;
  let warning = lead ? null : 'The visit was completed. The lead is no longer assigned to you, so its stage and follow-up were not changed.';
  if (lead) await advanceLeadStage(req, lead, 'site_visit_completed');
  if (lead && body.followUp) {
    try {
      followUp = await createFollowUp({
        req,
        fallbackToSelf: true,
        body: { leadId: lead._id.toString(), type: body.followUp.type, dueAt: body.followUp.dueAt, title: `Follow up after ${visit.visitCode}`, notes: body.outcome.nextStep },
      });
      warning = followUp.assignmentWarning ?? warning;
    } catch (error) {
      warning = `The visit was saved, but the follow-up could not be scheduled: ${error.message}`;
    }
  }
  return { visit: after, followUp, warning };
}

/**
 * Edits the details of a visit: place, purpose, notes, who attends, and (with lead:assign) the agent.
 * Everything except notes needs the visit to still be open. Changing the agent re-checks their diary.
 */
export async function updateVisit({ req, id, body }) {
  const visit = await load(req, id);
  const onlyNotes = Object.keys(body).every((k) => k === 'force' || k === 'notes' || body[k] === undefined);
  if (!onlyNotes) assertActive(visit);

  const before = serializeVisit(visit);
  const changes = [];
  const set = (field, value, label) => {
    const next = value === '' ? undefined : value;
    if ((visit[field] ?? undefined) === next) return;
    visit[field] = next;
    changes.push(label);
  };

  if (body.projectId !== undefined || body.propertyId !== undefined) {
    const curProject = visit.projectId?._id?.toString();
    const curProperty = visit.propertyId?._id?.toString();
    const movesProject = body.projectId !== undefined && body.projectId !== curProject;
    // A unit belongs to one project, so moving the visit to another project drops the old unit unless a new one is given.
    const propertyId = body.propertyId !== undefined ? body.propertyId || undefined : movesProject ? undefined : curProperty;
    const projectId = await resolvePlace(req, { projectId: body.projectId ?? (propertyId ? undefined : curProject), propertyId });
    if ((curProject ?? '') !== (projectId ?? '')) { visit.projectId = projectId; changes.push('project'); }
    if ((curProperty ?? '') !== (propertyId ?? '')) { visit.propertyId = propertyId; changes.push('unit'); }
  }
  if (body.meetingPoint !== undefined) set('meetingPoint', body.meetingPoint, 'meeting point');
  if (body.purpose !== undefined) set('purpose', body.purpose, 'purpose');
  if (body.notes !== undefined) set('notes', body.notes, 'notes');
  if (body.contactName !== undefined) set('contactName', body.contactName, 'contact name');
  if (body.contactPhone !== undefined) set('contactPhone', body.contactPhone, 'contact phone');

  let reassignedFrom = null;
  if (body.agentId && body.agentId !== (visit.agentId._id ?? visit.agentId).toString()) {
    if (!hasPermission(req.permissions, 'lead:assign')) {
      throw new AppError('You do not have permission to change the agent', { status: 403, code: 'FORBIDDEN', details: { required: ['lead:assign'] } });
    }
    const agent = await resolveAgent(req, null, body.agentId);
    await assertNoConflict({ companyId: req.companyId, agentId: agent._id, start: visit.scheduledAt, minutes: visit.durationMinutes, excludeId: visit._id, force: body.force });
    reassignedFrom = visit.agentId;
    visit.agentId = agent._id;
    visit.teamId = agent.teamId ?? undefined;
    visit.reminderSentAt = undefined; // the new agent gets their own reminder
  }

  if (!changes.length && !reassignedFrom) return serializeVisit(visit, { restricted: restrictedOf(req) });
  if (changes.length) pushEvent(visit, req, 'edited', `Changed ${changes.join(', ')}`);
  if (reassignedFrom) pushEvent(visit, req, 'reassigned', `Agent changed from ${reassignedFrom.name ?? 'previous agent'}`);
  await visit.save();

  const fresh = await load(req, id);
  const after = serializeVisit(fresh, { restricted: restrictedOf(req) });
  await logActivity(req, fresh.leadId._id, 'site_visit', `Site visit ${fresh.visitCode} updated: ${[...changes, ...(reassignedFrom ? ['agent'] : [])].join(', ')}`, { visitId: id });
  await writeAudit({ req, action: 'site_visit.update', entityType: 'SiteVisit', entityId: fresh._id, summary: `Updated ${fresh.visitCode}`, before, after });

  if (reassignedFrom) {
    await notify({ companyId: req.companyId, userId: fresh.agentId._id, type: 'visit_assigned', title: `Site visit assigned: ${fresh.leadId.name}`, body: `${fresh.visitCode} · ${fmt(fresh.scheduledAt)}`, link: { kind: 'lead', id: fresh.leadId._id.toString() } });
    if (!reassignedFrom._id.equals(req.user._id)) {
      await notify({ companyId: req.companyId, userId: reassignedFrom._id, type: 'visit_changed', title: `Site visit reassigned: ${fresh.leadId.name}`, body: `${fresh.visitCode} moved to ${fresh.agentId.name}`, link: { kind: 'lead', id: fresh.leadId._id.toString() } });
    }
  } else if (changes.some((c) => c !== 'notes')) {
    await tellAgent(req, fresh, 'Site visit updated', `${fresh.visitCode} · ${changes.join(', ')}`);
  }
  if (active(fresh) && changes.some((c) => ['meeting point', 'project', 'unit', 'contact name'].includes(c))) await queueCustomerReminders(req, fresh);
  return after;
}

const active = (v) => ACTIVE.includes(v.status);

/** Saves or corrects the feedback of a completed visit. The previous interest level stays visible in the history. */
export async function saveFeedback({ req, id, body }) {
  const visit = await load(req, id);
  if (visit.status !== 'completed') {
    throw new AppError('Feedback can be saved once the visit is completed', { status: 409, code: 'NOT_COMPLETED' });
  }
  const before = serializeVisit(visit);
  const was = visit.outcome?.interestLevel;
  visit.outcome = body;
  pushEvent(visit, req, 'feedback_updated', `Interest ${was ? `${was} → ` : ''}${body.interestLevel}. Next: ${body.nextStep}`);
  await visit.save();
  const after = serializeVisit(await load(req, id), { restricted: restrictedOf(req) });
  await logActivity(req, visit.leadId._id, 'site_visit', `Feedback for ${visit.visitCode} updated — interest: ${body.interestLevel}`, { visitId: id });
  await writeAudit({ req, action: 'site_visit.feedback', entityType: 'SiteVisit', entityId: visit._id, summary: `Updated feedback of ${visit.visitCode}`, before, after });
  return after;
}
