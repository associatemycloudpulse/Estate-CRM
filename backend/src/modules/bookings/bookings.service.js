import { emitDashboardChange } from '../../realtime/dashboard-events.js';
import mongoose from 'mongoose';
import { hasPermission } from '../../helpers/permissions.helper.js';
import { nextSequence } from '../../db/counter.model.js';
import { AppError } from '../../utils/AppError.js';
import { buildSearchFilter, buildSort, paginate } from '../../utils/pagination.js';
import { maskPhone } from '../../utils/phone.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { emitAutomationEvent } from '../automation/automation.events.js';
import { Lead } from '../leads/lead.model.js';
import { loadLead, logActivity } from '../leads/lead.shared.js';
import { recordStageChange } from '../leads/lead-stage-history.service.js';
import { notify } from '../notifications/notifications.service.js';
import { Payment } from '../payments/payment.model.js';
import { createInstalment, recalcBooking } from '../payments/payments.service.js';
import { Project } from '../projects/project.model.js';
import { Property } from '../properties/property.model.js';
import { getSettingsDocument } from '../settings/company-settings.service.js';
import { User } from '../users/user.model.js';
import { assertMayGiveWork } from '../teams/team-access.js';
import { AuditLog } from '../audit-logs/audit-log.model.js';
import { Booking, DEAL_STAGES } from './booking.model.js';
import { recordStatusEvent } from '../properties/property-history.service.js';
import { assertBookingActive, bookingScopeFilter, loadBooking } from './booking.shared.js';
import { CustomerProfile } from './customer-profile.model.js';

const SORTABLE = ['bookingDate', 'createdAt', 'agreedPriceMinor', 'status', 'bookingCode'];
const POPULATE = [
  { path: 'leadId', select: 'name leadCode' },
  { path: 'agentId', select: 'name' },
  { path: 'customerProfileId', select: 'name phone email' },
  { path: 'projectId', select: 'name' },
];

const invalid = (path, message) =>
  new AppError('Validation failed', { status: 422, code: 'VALIDATION_ERROR', details: [{ in: 'body', path, message }] });
const conflict = (message, code) => new AppError(message, { status: 409, code });

/* ------------------------------------------------------------ serialisation */

export function serializeBooking(b, { restricted = [] } = {}) {
  const pick = (ref, field) => (ref && typeof ref === 'object' && ref[field] !== undefined ? ref : null);
  const lead = pick(b.leadId, 'name');
  const agent = pick(b.agentId, 'name');
  const customer = pick(b.customerProfileId, 'name');
  const project = pick(b.projectId, 'name');
  const hidePhone = restricted.includes('lead.phone');
  const hideEmail = restricted.includes('lead.email');
  const c = b.cancellation ?? {};
  return {
    id: b._id.toString(),
    bookingCode: b.bookingCode,
    status: b.status,
    dealStage: b.dealStage ?? null,
    leadId: (lead?._id ?? b.leadId)?.toString(),
    leadName: lead?.name ?? null,
    leadCode: lead?.leadCode ?? null,
    customer: customer
      ? { id: customer._id.toString(), name: customer.name, phone: hidePhone ? maskPhone(customer.phone) : customer.phone, email: hideEmail ? null : (customer.email ?? null) }
      : null,
    propertyId: b.propertyId?.toString(),
    property: {
      title: b.propertySnapshot?.title ?? null,
      unitNumber: b.propertySnapshot?.unitNumber ?? null,
      projectName: b.propertySnapshot?.projectName ?? project?.name ?? null,
      listPriceMinor: b.propertySnapshot?.listPriceMinor ?? null,
    },
    projectId: (project?._id ?? b.projectId)?.toString() ?? null,
    agentId: (agent?._id ?? b.agentId)?.toString(),
    agentName: agent?.name ?? null,
    bookingDate: b.bookingDate,
    reservedUntil: b.reservedUntil ?? null,
    dealClosedAt: b.dealClosedAt ?? null,
    agreedPriceMinor: b.agreedPriceMinor,
    bookingAmountMinor: b.bookingAmountMinor,
    discount: b.discount?.amountMinor
      ? {
          amountMinor: b.discount.amountMinor,
          percent: b.discount.percent,
          reason: b.discount.reason ?? null,
          requiresApproval: Boolean(b.discount.requiresApproval),
          approved: Boolean(b.discount.approvedAt),
          approvedAt: b.discount.approvedAt ?? null,
        }
      : null,
    totals: {
      scheduledMinor: b.totals?.scheduledMinor ?? 0,
      paidMinor: b.totals?.paidMinor ?? 0,
      refundedMinor: b.totals?.refundedMinor ?? 0,
      outstandingMinor: b.totals?.outstandingMinor ?? 0,
    },
    paymentStatus: b.paymentStatus,
    verification: {
      agreementStatus: b.verification?.agreementStatus ?? 'pending',
      documentsStatus: b.verification?.documentsStatus ?? 'pending',
      verifiedAt: b.verification?.verifiedAt ?? null,
      notes: b.verification?.notes ?? null,
    },
    confirmedAt: b.confirmation?.confirmedAt ?? null,
    cancellation: c.reason || c.requestedAt || c.rejectedReason
      ? {
          reason: c.reason ?? null,
          requestedAt: c.requestedAt ?? null,
          approved: Boolean(c.approvedAt),
          approvedAt: c.approvedAt ?? null,
          refundDueMinor: c.refundDueMinor ?? 0,
          refundStatus: c.refundStatus ?? null,
          pending: Boolean(c.requestedAt && !c.approvedAt && b.status === 'confirmed'),
          rejectedReason: c.rejectedReason ?? null,
        }
      : null,
    notes: b.notes ?? null,
    createdAt: b.createdAt,
    updatedAt: b.updatedAt,
  };
}

const ctx = (req) => ({ restricted: req.restrictedFields ?? [] });

async function fresh(req, id) {
  const b = await Booking.findOne({ _id: id, ...bookingScopeFilter(req) }).populate(POPULATE);
  // A write the caller was just allowed to make may leave the booking outside their read scope; fall back to the same company only, never another tenant.
  return serializeBooking(b ?? (await Booking.findOne({ _id: id, companyId: req.companyId }).populate(POPULATE)), ctx(req));
}

/* ------------------------------------------------------------------ helpers */

async function wonAndCancelledStages(companyId) {
  const s = await getSettingsDocument(companyId);
  const find = (category) => s.pipelineStages.find((x) => x.category === category && x.active);
  return { won: find('won'), cancelled: find('cancelled') };
}

async function setLeadOutcome({ req, leadId, category, summary }) {
  const stage = (await wonAndCancelledStages(req.companyId))[category];
  if (!stage) return;
  const lead = await Lead.findOne({ _id: leadId, companyId: req.companyId });
  if (!lead || lead.stageKey === stage.key) return;
  const from = lead.stageKey;
  const enteredAt = lead.stageEnteredAt;
  const now = new Date();
  const fromStage = (await getSettingsDocument(req.companyId)).pipelineStages.find((s) => s.key === from);
  lead.stageKey = stage.key;
  lead.stageCategory = stage.category;
  lead.stageEnteredAt = now;
  lead.lostReasonKey = undefined;
  lead.lostNote = undefined;
  await lead.save();
  await recordStageChange({ companyId: req.companyId, leadId: lead._id, from: fromStage ?? { key: from, name: from }, to: stage, enteredAt, actor: req.user, via: 'booking', now });
  await logActivity(req, lead._id, 'stage_changed', summary, { from, to: stage.key, viaBooking: true });
  await writeAudit({ req, action: 'lead.stage_change', entityType: 'Lead', entityId: lead._id, summary: `${lead.leadCode}: ${summary}`, before: { stageKey: from }, after: { stageKey: stage.key } });
}

async function findOrCreateProfile(req, lead, agentId) {
  const existing = await CustomerProfile.findOne({ companyId: req.companyId, leadIds: lead._id });
  if (existing) return existing;
  const profile = await CustomerProfile.create({
    companyId: req.companyId,
    name: lead.name,
    phone: lead.phone,
    phoneNormalized: lead.phoneNormalized,
    email: lead.email,
    leadIds: [lead._id],
    ownerId: agentId,
  });
  await Lead.updateOne({ _id: lead._id }, { $set: { customerProfileId: profile._id } });
  return profile;
}

/** Puts the unit back on the market, but only if this booking is still the one holding it. */
export async function releaseProperty(companyId, propertyId, bookingId, fromStatuses = ['reserved', 'booked', 'sold'], { actor, reason } = {}) {
  const before = await Property.findOneAndUpdate(
    { _id: propertyId, companyId, activeBookingId: bookingId, status: { $in: fromStatuses } },
    { $set: { status: 'available', statusChangedAt: new Date() }, $unset: { activeBookingId: 1 } },
  );
  if (before) {
    await recordStatusEvent({ companyId, propertyId, projectId: before.projectId, kind: 'released', fromStatus: before.status, toStatus: 'available', bookingId, reason, actor });
  }
}

async function netPaid(companyId, bookingId) {
  const rows = await Payment.find({ companyId, bookingId }).select('paidMinor refundedMinor');
  return rows.reduce((s, r) => s + r.paidMinor - r.refundedMinor, 0);
}

const approverOtherThanCreator = (b, req) => {
  if (b.createdBy && b.createdBy.equals(req.user._id)) {
    throw new AppError('Someone other than the person who created this must approve it', { status: 403, code: 'SELF_APPROVAL' });
  }
};

/* -------------------------------------------------------------------- reads */

export async function listBookings({ req, query }) {
  const and = [bookingScopeFilter(req)];
  for (const key of ['status', 'paymentStatus', 'dealStage', 'leadId', 'propertyId', 'projectId', 'agentId']) {
    if (query[key]) and.push({ [key]: query[key] });
  }
  if (query.from || query.to) and.push({ bookingDate: { ...(query.from ? { $gte: query.from } : {}), ...(query.to ? { $lt: query.to } : {}) } });
  if (query.pendingApproval === 'discount') {
    and.push({ status: 'reserved', 'discount.requiresApproval': true, 'discount.approvedAt': { $exists: false } });
  } else if (query.pendingApproval === 'cancellation') {
    and.push({ status: 'confirmed', 'cancellation.requestedAt': { $exists: true }, 'cancellation.approvedAt': { $exists: false } });
  } else if (query.pendingApproval === 'true') {
    and.push({
      $or: [
        { status: 'reserved', 'discount.requiresApproval': true, 'discount.approvedAt': { $exists: false } },
        { status: 'confirmed', 'cancellation.requestedAt': { $exists: true }, 'cancellation.approvedAt': { $exists: false } },
      ],
    });
  }
  if (query.search) and.push(buildSearchFilter(query.search, ['bookingCode', 'propertySnapshot.title', 'propertySnapshot.unitNumber', 'propertySnapshot.projectName']));

  const result = await paginate(Booking, { $and: and }, {
    page: query.page,
    limit: query.limit,
    sort: buildSort(query.sort, SORTABLE, { createdAt: -1 }),
    populate: POPULATE,
    lean: false,
  });
  return { data: result.data.map((b) => serializeBooking(b, ctx(req))), meta: result.meta };
}

export async function getBooking({ req, id }) {
  await loadBooking(req, id);
  return fresh(req, id);
}

export async function bookingSummary({ req }) {
  const scope = bookingScopeFilter(req);
  const soon = new Date(Date.now() + 24 * 3_600_000);
  const [byStatus, expiring, discountPending, cancelPending, value] = await Promise.all([
    Booking.aggregate([{ $match: scope }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
    Booking.countDocuments({ ...scope, status: 'reserved', reservedUntil: { $lt: soon } }),
    Booking.countDocuments({ ...scope, status: 'reserved', 'discount.requiresApproval': true, 'discount.approvedAt': { $exists: false } }),
    Booking.countDocuments({ ...scope, status: 'confirmed', 'cancellation.requestedAt': { $exists: true }, 'cancellation.approvedAt': { $exists: false } }),
    Booking.aggregate([{ $match: { ...scope, status: 'confirmed' } }, { $group: { _id: null, v: { $sum: '$agreedPriceMinor' } } }]),
  ]);
  const counts = Object.fromEntries(['reserved', 'confirmed', 'cancelled', 'expired'].map((s) => [s, 0]));
  for (const r of byStatus) counts[r._id] = r.n;
  return { counts, expiringIn24h: expiring, pendingDiscountApprovals: discountPending, pendingCancellations: cancelPending, confirmedValueMinor: value[0]?.v ?? 0 };
}

/** Notes and selling agent of an open booking. Moving it to another agent also moves its instalments, so reports stay right. */
export async function updateBooking({ req, id, body }) {
  const b = await loadBooking(req, id);
  assertBookingActive(b, 'be edited');
  const before = { notes: b.notes ?? null, agentId: b.agentId.toString() };
  let agent = null;
  if (body.agentId && body.agentId !== before.agentId) {
    if (!hasPermission(req.permissions, 'lead:assign')) {
      throw new AppError('You do not have permission to change the agent', { status: 403, code: 'FORBIDDEN', details: { required: ['lead:assign'] } });
    }
    agent = await User.findOne({ _id: body.agentId, companyId: req.companyId, status: 'active' });
    if (!agent) throw invalid('agentId', 'Choose an active user from your company');
    assertMayGiveWork(req, agent);
    b.agentId = agent._id;
    b.teamId = agent.teamId ?? undefined;
  }
  if (body.notes !== undefined) b.notes = body.notes || undefined;
  await b.save();
  if (agent) await Payment.updateMany({ companyId: req.companyId, bookingId: b._id }, { $set: { agentId: agent._id, teamId: agent.teamId ?? undefined } });
  const changed = [agent ? 'agent' : null, body.notes !== undefined && (b.notes ?? null) !== before.notes ? 'notes' : null].filter(Boolean);
  await writeAudit({ req, action: 'booking.update', entityType: 'Booking', entityId: b._id, summary: `Edited ${b.bookingCode}${changed.length ? `: ${changed.join(', ')}` : ''}`, before, after: { notes: b.notes ?? null, agentId: b.agentId.toString() } });
  if (agent && !agent._id.equals(req.user._id)) {
    await notify({ companyId: req.companyId, userId: agent._id, type: 'booking_event', title: `Booking assigned: ${b.bookingCode}`, body: b.propertySnapshot?.title, link: { kind: 'lead', id: b.leadId.toString() } });
  }
  return fresh(req, id);
}

/**
 * Deal history, newest first: every booking event and every payment, refund, void and waiver of its instalments.
 * It is read from the append-only audit trail, so nothing can be edited or removed afterwards (cancellations included).
 */
export async function bookingHistory({ req, id }) {
  const b = await loadBooking(req, id);
  const instalmentIds = (await Payment.find({ companyId: req.companyId, bookingId: b._id }).select('_id')).map((p) => p._id.toString());
  const rows = await AuditLog.find({
    companyId: req.companyId,
    $or: [{ entityType: 'Booking', entityId: b._id.toString() }, { entityType: 'Payment', entityId: { $in: instalmentIds } }],
  }).sort({ createdAt: -1 }).limit(300).lean();
  return rows.map((r) => ({ id: r._id.toString(), action: r.action, summary: r.summary ?? r.action, actorName: r.actorName ?? null, at: r.createdAt }));
}

/* ----------------------------------------------------------------- reserve */

export async function createBooking({ req, body }) {
  const lead = await loadLead(req, body.leadId, { populate: false });
  if (lead.archivedAt) throw conflict('Archived leads are read-only. Restore the lead first.', 'ARCHIVED');
  if (lead.stageCategory !== 'open') throw conflict(`A ${lead.stageCategory} lead cannot make a new booking.`, 'LEAD_CLOSED');

  const property = await Property.findOne({ _id: body.propertyId, companyId: req.companyId, archivedAt: null });
  if (!property) throw invalid('propertyId', 'Unknown property');
  if (property.status !== 'available') {
    throw conflict(`This unit is ${property.status}. Only available units can be reserved.`, 'PROPERTY_UNAVAILABLE');
  }

  const settings = await getSettingsDocument(req.companyId);
  const list = property.priceMinor;
  const agreed = body.agreedPriceMinor ?? list;
  if (body.bookingAmountMinor > agreed) throw invalid('bookingAmountMinor', 'The booking amount cannot exceed the agreed price');
  const discountMinor = Math.max(list - agreed, 0);
  const percent = list ? Math.round((discountMinor / list) * 10000) / 100 : 0;
  const requiresApproval = discountMinor > 0 && percent > settings.booking.discountApprovalThresholdPercent;
  if (requiresApproval && !body.discountReason) throw invalid('discountReason', `A discount above ${settings.booking.discountApprovalThresholdPercent}% needs a reason`);

  const wantsOther = body.agentId && body.agentId !== req.user._id.toString();
  if (wantsOther && !hasPermission(req.permissions, 'lead:assign')) {
    throw new AppError('You can only create bookings for yourself', { status: 403, code: 'FORBIDDEN', details: { required: ['lead:assign'] } });
  }
  const agentId = body.agentId ?? lead.ownerId?.toString() ?? req.user._id.toString();
  const agent = agentId === req.user._id.toString() ? req.user : await User.findOne({ _id: agentId, companyId: req.companyId, status: 'active' });
  if (!agent) throw invalid('agentId', 'Choose an active user from your company');
  if (body.agentId) assertMayGiveWork(req, agent, lead);

  const project = property.projectId ? await Project.findById(property.projectId).select('name') : null;
  const profile = await findOrCreateProfile(req, lead, agent._id);
  const bookingId = new mongoose.Types.ObjectId();
  const now = new Date();
  const holdHours = body.reservationHours ?? settings.booking.reservationHoldHours;

  // 1. Claim the unit. Only one request can flip it from "available"; everyone else gets a 409 here.
  const claimed = await Property.findOneAndUpdate(
    { _id: property._id, companyId: req.companyId, status: 'available', archivedAt: null },
    { $set: { status: 'reserved', activeBookingId: bookingId, statusChangedAt: now } },
  );
  if (!claimed) throw conflict('Someone else has just reserved this unit.', 'PROPERTY_UNAVAILABLE');
  await recordStatusEvent({ companyId: req.companyId, propertyId: property._id, projectId: property.projectId, kind: 'reserved', fromStatus: 'available', toStatus: 'reserved', bookingId, actor: req.user });

  // 2. Create the booking. The unique "one active booking per unit" index is a second, database-level guard.
  let booking;
  try {
    const seq = await nextSequence(req.companyId, 'booking');
    booking = await Booking.create({
      _id: bookingId,
      companyId: req.companyId,
      bookingCode: `BK-${String(seq).padStart(6, '0')}`,
      leadId: lead._id,
      customerProfileId: profile._id,
      projectId: property.projectId,
      propertyId: property._id,
      propertySnapshot: { title: property.title, unitNumber: property.unitNumber, projectName: project?.name, listPriceMinor: list },
      agentId: agent._id,
      teamId: agent.teamId ?? undefined,
      createdBy: req.user._id,
      status: 'reserved',
      isActive: true,
      bookingDate: now,
      reservedUntil: new Date(now.getTime() + holdHours * 3_600_000),
      agreedPriceMinor: agreed,
      discount: discountMinor ? { amountMinor: discountMinor, percent, reason: body.discountReason, requiresApproval } : undefined,
      bookingAmountMinor: body.bookingAmountMinor,
      notes: body.notes,
    });
  } catch (error) {
    await releaseProperty(req.companyId, property._id, bookingId, ['reserved'], { actor: req.user, reason: 'Booking could not be created' });
    if (error.code === 11000) throw conflict('This unit already has an active booking.', 'DOUBLE_BOOKING');
    throw error;
  }

  if (body.bookingAmountMinor > 0) {
    await createInstalment({ req, bookingId: booking._id, bookingDoc: booking, body: { title: 'Booking amount', amountMinor: body.bookingAmountMinor, dueDate: now } });
  }
  await recalcBooking(req.companyId, booking._id, { actor: req.user });

  await logActivity(req, lead._id, 'booking', `Unit ${property.unitNumber ?? property.title} reserved (${booking.bookingCode})`, { bookingId: booking._id.toString() });
  await writeAudit({
    req,
    action: 'booking.reserve',
    entityType: 'Booking',
    entityId: booking._id,
    summary: `Reserved ${property.title} for ${lead.leadCode} (${booking.bookingCode})`,
    after: { propertyId: property._id.toString(), agreedPriceMinor: agreed, discountPercent: percent, requiresApproval },
  });
  if (!agent._id.equals(req.user._id)) {
    await notify({ companyId: req.companyId, userId: agent._id, type: 'booking_event', title: `New booking: ${booking.bookingCode}`, body: `${lead.name} · ${property.title}`, link: { kind: 'lead', id: lead._id.toString() } });
  }
  return fresh(req, booking._id);
}

/* ------------------------------------------------------- discount, extend */

export async function approveDiscount({ req, id }) {
  const b = await loadBooking(req, id);
  if (!b.discount?.requiresApproval) throw conflict('This booking has no discount that needs approval.', 'NO_APPROVAL_NEEDED');
  if (b.discount.approvedAt) throw conflict('The discount is already approved.', 'ALREADY_APPROVED');
  assertBookingActive(b, 'approve a discount');
  approverOtherThanCreator(b, req);
  b.discount.approvedBy = req.user._id;
  b.discount.approvedAt = new Date();
  await b.save();
  await writeAudit({ req, action: 'booking.discount_approve', entityType: 'Booking', entityId: b._id, summary: `Approved ${b.discount.percent}% discount on ${b.bookingCode}`, meta: { amountMinor: b.discount.amountMinor, percent: b.discount.percent } });
  return fresh(req, id);
}

export async function extendReservation({ req, id, hours }) {
  const b = await loadBooking(req, id);
  if (b.status !== 'reserved') throw conflict('Only a reserved booking has a hold to extend.', 'NOT_RESERVED');
  const base = Math.max(b.reservedUntil?.getTime() ?? 0, Date.now());
  const before = b.reservedUntil;
  b.reservedUntil = new Date(base + hours * 3_600_000);
  await b.save();
  await writeAudit({ req, action: 'booking.extend', entityType: 'Booking', entityId: b._id, summary: `Extended hold on ${b.bookingCode} by ${hours}h`, before: { reservedUntil: before }, after: { reservedUntil: b.reservedUntil } });
  return fresh(req, id);
}

/* ------------------------------------------------------------------ confirm */

/** The booking confirmation milestone: the unit becomes Booked and the lead becomes Won. */
export async function confirmBooking({ req, id }) {
  const b = await loadBooking(req, id);
  if (b.status !== 'reserved') throw conflict(`Only a reserved booking can be confirmed (this one is ${b.status}).`, 'NOT_RESERVED');
  if (b.discount?.requiresApproval && !b.discount.approvedAt) {
    throw conflict('The discount on this booking must be approved before it can be confirmed.', 'DISCOUNT_NOT_APPROVED');
  }

  const now = new Date();
  // Availability is checked again here, at the moment of confirmation: the unit must still be reserved for THIS booking
  // and not archived or taken off the market. The unit is claimed first, so nothing can confirm without it.
  const unit = await Property.findOneAndUpdate(
    { _id: b.propertyId, companyId: req.companyId, activeBookingId: b._id, status: 'reserved', archivedAt: null },
    { $set: { status: 'booked', statusChangedAt: now } },
  );
  if (!unit) {
    throw conflict('This unit is no longer reserved for this booking, so it cannot be confirmed. Check the unit before trying again.', 'PROPERTY_NOT_HELD');
  }
  const confirmed = await Booking.findOneAndUpdate(
    { _id: b._id, companyId: req.companyId, status: 'reserved' },
    { $set: { status: 'confirmed', isActive: true, dealStage: 'token_received', confirmation: { confirmedBy: req.user._id, confirmedAt: now } }, $unset: { reservedUntil: 1 } },
    { new: true },
  );
  if (!confirmed) {
    // The booking lapsed in the meantime: hand the unit back exactly as it was.
    await Property.updateOne({ _id: b.propertyId, companyId: req.companyId, activeBookingId: b._id, status: 'booked' }, { $set: { status: 'reserved', statusChangedAt: now } });
    throw conflict('This booking is no longer reserved (it may have just expired).', 'NOT_RESERVED');
  }
  await recordStatusEvent({ companyId: req.companyId, propertyId: b.propertyId, projectId: unit.projectId, kind: 'booked', fromStatus: 'reserved', toStatus: 'booked', bookingId: b._id, actor: req.user });
  await setLeadOutcome({ req, leadId: b.leadId, category: 'won', summary: `Booking ${b.bookingCode} confirmed — lead is now Won` });
  await logActivity(req, b.leadId, 'booking', `Booking ${b.bookingCode} confirmed`, { bookingId: b._id.toString() });
  void emitDashboardChange(req.companyId, 'booking_confirmed', { leadId: b.leadId, ownerIds: [String(b.agentId)], teamIds: [b.teamId ? String(b.teamId) : null] });
  await writeAudit({ req, action: 'booking.confirm', entityType: 'Booking', entityId: b._id, summary: `Confirmed ${b.bookingCode}`, before: { status: 'reserved' }, after: { status: 'confirmed' } });
  emitAutomationEvent({ companyId: req.companyId, event: 'booking.confirmed', leadId: b.leadId, source: { kind: 'booking', id: b._id.toString() }, occurrence: b._id.toString() });
  if (!b.agentId.equals(req.user._id)) {
    await notify({ companyId: req.companyId, userId: b.agentId, type: 'booking_event', title: `Booking confirmed: ${b.bookingCode}`, body: b.propertySnapshot?.title, link: { kind: 'lead', id: b.leadId.toString() } });
  }
  return fresh(req, id);
}

/* ------------------------------------------------------------------- cancel */

/** Withdraws a booking that is still only reserved (no approval needed). */
export async function cancelReserved({ req, id, body }) {
  const b = await loadBooking(req, id);
  if (b.status !== 'reserved') throw conflict('Only a reserved booking can be cancelled directly. A confirmed booking needs a cancellation request.', 'NOT_RESERVED');
  const paid = await netPaid(req.companyId, b._id);
  const cancelled = await Booking.findOneAndUpdate(
    { _id: b._id, companyId: req.companyId, status: 'reserved' },
    {
      $set: {
        status: 'cancelled',
        isActive: false,
        cancellation: { requestedBy: req.user._id, requestedAt: new Date(), reason: body.reason, approvedBy: req.user._id, approvedAt: new Date(), refundDueMinor: paid, refundStatus: paid > 0 ? 'pending' : 'not_applicable' },
      },
      $unset: { reservedUntil: 1 },
    },
    { new: true },
  );
  if (!cancelled) throw conflict('This booking is no longer reserved.', 'NOT_RESERVED');
  await releaseProperty(req.companyId, b.propertyId, b._id, ['reserved'], { actor: req.user, reason: body.reason });
  await logActivity(req, b.leadId, 'booking', `Booking ${b.bookingCode} cancelled: ${body.reason}`, { bookingId: b._id.toString() });
  await writeAudit({ req, action: 'booking.cancel', entityType: 'Booking', entityId: b._id, summary: `Cancelled ${b.bookingCode}`, meta: { reason: body.reason, refundDueMinor: paid } });
  return fresh(req, id);
}

/** Step 1 of cancelling a confirmed booking: someone asks, a different person approves. */
export async function requestCancellation({ req, id, body }) {
  const b = await loadBooking(req, id);
  if (b.status !== 'confirmed') throw conflict('Only a confirmed booking needs a cancellation request.', 'NOT_CONFIRMED');
  if (b.cancellation?.requestedAt && !b.cancellation.approvedAt) throw conflict('A cancellation request is already waiting for approval.', 'ALREADY_REQUESTED');
  const paid = await netPaid(req.companyId, b._id);
  if ((body.refundDueMinor ?? paid) > paid) throw invalid('refundDueMinor', `The refund cannot exceed the ${paid / 100} received`);
  b.cancellation = { requestedBy: req.user._id, requestedAt: new Date(), reason: body.reason, refundDueMinor: body.refundDueMinor ?? paid };
  await b.save();
  await writeAudit({ req, action: 'booking.cancel_request', entityType: 'Booking', entityId: b._id, summary: `Cancellation requested for ${b.bookingCode}`, meta: { reason: body.reason, refundDueMinor: b.cancellation.refundDueMinor } });
  return fresh(req, id);
}

export async function approveCancellation({ req, id }) {
  const b = await loadBooking(req, id);
  const c = b.cancellation;
  if (b.status !== 'confirmed' || !c?.requestedAt || c.approvedAt) throw conflict('There is no cancellation request waiting for approval.', 'NO_REQUEST');
  if (c.requestedBy.equals(req.user._id)) throw new AppError('Someone other than the person who requested the cancellation must approve it', { status: 403, code: 'SELF_APPROVAL' });

  const cancelled = await Booking.findOneAndUpdate(
    { _id: b._id, companyId: req.companyId, status: 'confirmed' },
    { $set: { status: 'cancelled', isActive: false, 'cancellation.approvedBy': req.user._id, 'cancellation.approvedAt': new Date(), 'cancellation.refundStatus': c.refundDueMinor > 0 ? 'pending' : 'not_applicable' } },
    { new: true },
  );
  if (!cancelled) throw conflict('This booking has changed. Reload and try again.', 'CONCURRENT_UPDATE');
  await releaseProperty(req.companyId, b.propertyId, b._id, undefined, { actor: req.user, reason: 'Confirmed booking cancelled' });
  // A cancelled confirmed booking is a different outcome from a lost prospect: the lead becomes Cancelled, not Lost.
  await setLeadOutcome({ req, leadId: b.leadId, category: 'cancelled', summary: `Booking ${b.bookingCode} cancelled — lead is now Cancelled` });
  await logActivity(req, b.leadId, 'booking', `Booking ${b.bookingCode} cancelled`, { bookingId: b._id.toString() });
  await writeAudit({ req, action: 'booking.cancel_approve', entityType: 'Booking', entityId: b._id, summary: `Approved cancellation of ${b.bookingCode}`, meta: { refundDueMinor: c.refundDueMinor } });
  await notify({ companyId: req.companyId, userId: b.agentId, type: 'booking_event', title: `Booking cancelled: ${b.bookingCode}`, body: c.reason, link: { kind: 'lead', id: b.leadId.toString() } });
  return fresh(req, id);
}

export async function rejectCancellation({ req, id, body }) {
  const b = await loadBooking(req, id);
  const c = b.cancellation;
  if (b.status !== 'confirmed' || !c?.requestedAt || c.approvedAt) throw conflict('There is no cancellation request waiting for approval.', 'NO_REQUEST');
  b.cancellation = { rejectedReason: body.reason };
  await b.save();
  await writeAudit({ req, action: 'booking.cancel_reject', entityType: 'Booking', entityId: b._id, summary: `Rejected cancellation of ${b.bookingCode}`, meta: { reason: body.reason } });
  return fresh(req, id);
}

/* ------------------------------------------------- verification, deal stage */

export async function updateVerification({ req, id, body }) {
  const b = await loadBooking(req, id);
  assertBookingActive(b, 'be verified');
  const before = { ...b.verification.toObject() };
  for (const key of ['agreementStatus', 'documentsStatus']) if (body[key] !== undefined) b.verification[key] = body[key];
  if (body.notes !== undefined) b.verification.notes = body.notes ?? undefined;
  const complete = b.verification.agreementStatus === 'verified' && b.verification.documentsStatus === 'verified';
  b.verification.verifiedBy = complete ? req.user._id : undefined;
  b.verification.verifiedAt = complete ? new Date() : undefined;
  await b.save();
  await writeAudit({ req, action: 'booking.verification', entityType: 'Booking', entityId: b._id, summary: `Updated verification of ${b.bookingCode}`, before, after: b.verification.toObject() });
  return fresh(req, id);
}

/** Moves the deal one step forward. Closing needs verified documents and every instalment paid or waived. */
export async function advanceDealStage({ req, id, body }) {
  const b = await loadBooking(req, id);
  if (b.status !== 'confirmed') throw conflict('The deal stage only moves on a confirmed booking.', 'NOT_CONFIRMED');
  const current = DEAL_STAGES.indexOf(b.dealStage ?? 'token_received');
  const next = DEAL_STAGES.indexOf(body.dealStage);
  if (next !== current + 1) {
    throw conflict(b.dealStage === 'closed' ? 'This deal is already closed.' : `The next stage after "${DEAL_STAGES[current]}" is "${DEAL_STAGES[current + 1]}".`, 'INVALID_DEAL_STAGE');
  }
  if (body.dealStage === 'closed') {
    const instalments = await Payment.find({ companyId: req.companyId, bookingId: b._id }).select('status waived');
    const unsettled = instalments.filter((i) => !(i.status === 'paid' || i.waived?.at));
    if (!instalments.length || unsettled.length) {
      throw conflict(instalments.length ? `${unsettled.length} instalment(s) are still unpaid. Pay or waive them before closing.` : 'Add and settle the payment plan before closing.', 'PAYMENTS_OUTSTANDING');
    }
    if (b.verification.agreementStatus !== 'verified' || b.verification.documentsStatus !== 'verified') {
      throw conflict('The agreement and documents must be verified before closing.', 'NOT_VERIFIED');
    }
  }
  const before = b.dealStage;
  b.dealStage = body.dealStage;
  if (body.dealStage === 'closed') b.dealClosedAt = new Date();
  await b.save();
  if (body.dealStage === 'closed') {
    const sold = await Property.findOneAndUpdate({ _id: b.propertyId, companyId: req.companyId, activeBookingId: b._id, status: 'booked' }, { $set: { status: 'sold', statusChangedAt: new Date() } });
    if (sold) await recordStatusEvent({ companyId: req.companyId, propertyId: b.propertyId, projectId: sold.projectId, kind: 'sold', fromStatus: 'booked', toStatus: 'sold', bookingId: b._id, actor: req.user });
  }
  await logActivity(req, b.leadId, 'booking', `Booking ${b.bookingCode}: deal stage ${body.dealStage.replace(/_/g, ' ')}`, { bookingId: b._id.toString() });
  await writeAudit({ req, action: body.dealStage === 'closed' ? 'booking.close' : 'booking.deal_stage', entityType: 'Booking', entityId: b._id, summary: `${b.bookingCode} moved to ${body.dealStage}`, before: { dealStage: before }, after: { dealStage: body.dealStage } });
  return fresh(req, id);
}

