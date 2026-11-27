import { shortMoney } from '../../utils/money.js';
import mongoose from 'mongoose';
import { nextSequence } from '../../db/counter.model.js';
import { AppError } from '../../utils/AppError.js';
import { SYSTEM_ROLES } from '../../constants/roles.js';
import { buildSort, paginate } from '../../utils/pagination.js';
import { dayBounds } from '../../utils/timezone.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { Booking } from '../bookings/booking.model.js';
import { assertBookingActive, bookingScopeFilter, loadBooking } from '../bookings/booking.shared.js';
import { logActivity } from '../leads/lead.shared.js';
import { getSettingsDocument } from '../settings/company-settings.service.js';
import { CustomerProfile } from '../bookings/customer-profile.model.js';
import { Payment } from './payment.model.js';

const SORTABLE = ['dueDate', 'amountMinor', 'status', 'createdAt'];
const POPULATE = [{ path: 'bookingId', select: 'bookingCode propertySnapshot status' }];
const OPEN = ['pending', 'partial', 'overdue'];

const notFound = () => new AppError('Instalment not found', { status: 404, code: 'NOT_FOUND' });
const invalid = (path, message) =>
  new AppError('Validation failed', { status: 422, code: 'VALIDATION_ERROR', details: [{ in: 'body', path, message }] });
const conflict = () =>
  new AppError('This instalment was changed by someone else. Reload and try again.', { status: 409, code: 'CONCURRENT_UPDATE' });

/* ------------------------------------------------------------- pure rules */

/**
 * Status of one instalment (docs §4.4). `checkOverdue` is true only in the overdue job:
 * receiving money moves an overdue line to Partial until the job flags the remaining balance again.
 */
export function instalmentStatus(p, { checkOverdue = false, todayStart = new Date() } = {}) {
  const paid = p.paidMinor ?? 0;
  const refunded = p.refundedMinor ?? 0;
  if (paid > 0 && refunded >= paid) return 'refunded';
  const net = paid - refunded;
  if (net >= p.amountMinor || p.waived?.at) return 'paid';
  if (checkOverdue && new Date(p.dueDate) < todayStart) return 'overdue';
  if (net > 0) return 'partial';
  return 'pending';
}

/** Totals from the live (non-voided) transactions of an instalment. */
export function sumTransactions(transactions) {
  let paid = 0;
  let refunded = 0;
  for (const t of transactions) {
    if (t.voided) continue;
    if (t.kind === 'payment') paid += t.amountMinor;
    else refunded += t.amountMinor;
  }
  return { paidMinor: paid, refundedMinor: refunded };
}

/** Booking-level roll-up of its instalments. `outstanding = agreed − paid + refunded` (docs §3.20). */
export function rollUp({ agreedPriceMinor, instalments }) {
  const paid = instalments.reduce((s, i) => s + i.paidMinor, 0);
  const refunded = instalments.reduce((s, i) => s + i.refundedMinor, 0);
  const scheduled = instalments.reduce((s, i) => s + i.amountMinor, 0);
  const outstanding = Math.max(agreedPriceMinor - paid + refunded, 0);
  let paymentStatus = 'pending';
  if (instalments.length === 0) paymentStatus = 'pending';
  else if (paid > 0 && refunded >= paid) paymentStatus = 'refunded';
  else if (outstanding <= 0) paymentStatus = 'paid';
  else if (instalments.some((i) => i.status === 'overdue')) paymentStatus = 'overdue';
  else if (paid - refunded > 0) paymentStatus = 'partial';
  return { totals: { scheduledMinor: scheduled, paidMinor: paid, refundedMinor: refunded, outstandingMinor: outstanding }, paymentStatus };
}

/* ------------------------------------------------------------ serialisation */

export function serializeInstalment(p) {
  const booking = p.bookingId && typeof p.bookingId === 'object' && p.bookingId.bookingCode ? p.bookingId : null;
  const balance = Math.max(p.amountMinor - (p.paidMinor - p.refundedMinor), 0);
  return {
    id: p._id.toString(),
    bookingId: (booking?._id ?? p.bookingId)?.toString(),
    bookingCode: booking?.bookingCode ?? null,
    propertyTitle: booking?.propertySnapshot?.title ?? null,
    sequence: p.sequence,
    title: p.title,
    amountMinor: p.amountMinor,
    dueDate: p.dueDate,
    paidMinor: p.paidMinor,
    refundedMinor: p.refundedMinor,
    balanceMinor: p.waived?.at ? 0 : balance,
    status: p.status,
    waived: p.waived?.at ? { at: p.waived.at, reason: p.waived.reason ?? null } : null,
    transactions: p.transactions.map((t) => ({
      id: t._id.toString(),
      kind: t.kind,
      amountMinor: t.amountMinor,
      paidAt: t.paidAt,
      mode: t.mode,
      referenceNo: t.referenceNo ?? null,
      receiptNo: t.receiptNo ?? null,
      note: t.note ?? null,
      recordedAt: t.recordedAt,
      voided: t.voided,
      voidReason: t.voidReason ?? null,
    })),
    createdAt: p.createdAt,
  };
}

/* --------------------------------------------------------------- recompute */

/** Recalculates and stores a booking's totals and payment status from its instalments. Returns the roll-up. */
export async function recalcBooking(companyId, bookingId, { actor } = {}) {
  const [booking, instalments] = await Promise.all([
    Booking.findOne({ _id: bookingId, companyId }),
    Payment.find({ companyId, bookingId }).select('amountMinor paidMinor refundedMinor status'),
  ]);
  if (!booking) return null;
  const result = rollUp({ agreedPriceMinor: booking.agreedPriceMinor, instalments });
  booking.totals = result.totals;
  booking.paymentStatus = result.paymentStatus;

  // Once the refund owed on a cancelled booking has been paid out, close the refund loop.
  const due = booking.cancellation?.refundDueMinor ?? 0;
  const becameProcessed = due > 0 && booking.cancellation.refundStatus === 'pending' && result.totals.refundedMinor >= due;
  if (becameProcessed) booking.cancellation.refundStatus = 'processed';
  await booking.save();

  if (becameProcessed) {
    await writeAudit({
      companyId,
      actor,
      action: 'booking.refund_processed',
      entityType: 'Booking',
      entityId: booking._id,
      summary: `Refund processed for ${booking.bookingCode}`,
      meta: { refundedMinor: result.totals.refundedMinor, refundDueMinor: due },
    });
  }
  return result;
}

async function settings(companyId) {
  const s = await getSettingsDocument(companyId);
  return { todayStart: dayBounds(new Date(), s.timezone).start };
}

/** Only the Super Admin may back-date, to enter old bookings and historical records. */
const mayBackDate = (req) => req.roleKey === SYSTEM_ROLES.SUPER_ADMIN;

/** The calendar day of a moment, on the company's own calendar. */
async function companyDay(companyId) {
  const { timezone } = await getSettingsDocument(companyId);
  return (date) => dayBounds(new Date(date), timezone).start.getTime();
}

/**
 * A new due date must be today or later. `current` is the date the line already has: saving an old line again on that same
 * day (to fix its title or amount) stays allowed.
 */
async function assertDueDate(req, dueDate, current) {
  if (mayBackDate(req)) return;
  const dayOf = await companyDay(req.companyId);
  if (dayOf(dueDate) >= dayOf(new Date())) return;
  if (current && dayOf(dueDate) === dayOf(current)) return;
  throw invalid('dueDate', 'The due date cannot be in the past');
}

/** Money cannot move before the booking it belongs to was made. */
async function assertPaidOn(req, paidAt, booking) {
  if (mayBackDate(req)) return;
  const dayOf = await companyDay(req.companyId);
  if (dayOf(paidAt) < dayOf(booking.bookingDate)) throw invalid('paidAt', 'The date cannot be earlier than the booking date');
}

/* ------------------------------------------------------------------- reads */

export async function listForBooking({ req, bookingId }) {
  await loadBooking(req, bookingId);
  const rows = await Payment.find({ companyId: req.companyId, bookingId }).sort({ sequence: 1 });
  return rows.map(serializeInstalment);
}

export async function listInstalments({ req, query }) {
  const { todayStart } = await settings(req.companyId);
  const and = [{ ...bookingScopeFilter(req) }];
  if (query.status === 'overdue') and.push({ status: { $in: ['pending', 'partial', 'overdue'] }, dueDate: { $lt: todayStart }, 'waived.at': { $exists: false } });
  else if (query.status) and.push({ status: query.status });
  if (query.bookingId) and.push({ bookingId: query.bookingId });
  if (query.agentId) and.push({ agentId: query.agentId });
  if (query.from || query.to) {
    and.push({ dueDate: { ...(query.from ? { $gte: query.from } : {}), ...(query.to ? { $lt: query.to } : {}) } });
  }
  const result = await paginate(Payment, { $and: and }, {
    page: query.page,
    limit: query.limit,
    sort: buildSort(query.sort, SORTABLE, { dueDate: 1 }),
    populate: POPULATE,
    lean: false,
  });
  return { data: result.data.map(serializeInstalment), meta: result.meta };
}

/**
 * Payment and refund history across bookings: one row per money movement, newest first, voided ones marked.
 * Rows come from the stored transactions, the same records receipts are built from.
 */
export async function listTransactions({ req, query }) {
  const match = { ...bookingScopeFilter(req), ...(query.bookingId ? { bookingId: new mongoose.Types.ObjectId(query.bookingId) } : {}) };
  const row = query.kind ? { 'transactions.kind': query.kind } : {};
  if (query.from || query.to) row['transactions.paidAt'] = { ...(query.from ? { $gte: query.from } : {}), ...(query.to ? { $lt: query.to } : {}) };
  const limit = Math.min(query.limit ?? 20, 100);
  const page = Math.max(query.page ?? 1, 1);
  const [out] = await Payment.aggregate([
    { $match: match },
    { $unwind: '$transactions' },
    { $match: row },
    { $sort: { 'transactions.paidAt': -1, 'transactions._id': -1 } },
    {
      $facet: {
        rows: [
          { $skip: (page - 1) * limit },
          { $limit: limit },
          { $lookup: { from: Booking.collection.name, localField: 'bookingId', foreignField: '_id', as: 'booking' } },
          { $lookup: { from: CustomerProfile.collection.name, localField: 'customerProfileId', foreignField: '_id', as: 'customer' } },
        ],
        total: [{ $count: 'n' }],
      },
    },
  ]);
  const total = out.total[0]?.n ?? 0;
  const data = out.rows.map((r) => ({
    id: r.transactions._id.toString(),
    instalmentId: r._id.toString(),
    instalmentTitle: r.title,
    bookingId: r.bookingId.toString(),
    bookingCode: r.booking[0]?.bookingCode ?? null,
    customerName: r.customer[0]?.name ?? null,
    kind: r.transactions.kind,
    amountMinor: r.transactions.amountMinor,
    paidAt: r.transactions.paidAt,
    mode: r.transactions.mode,
    referenceNo: r.transactions.referenceNo ?? null,
    receiptNo: r.transactions.receiptNo ?? null,
    note: r.transactions.note ?? null,
    voided: Boolean(r.transactions.voided),
  }));
  return { data, meta: { page, limit, total, totalPages: Math.max(Math.ceil(total / limit), 1), hasNext: page * limit < total, hasPrev: page > 1 } };
}

/** Header numbers: money overdue, due soon and collected recently, within the caller's scope. */
export async function paymentSummary({ req }) {
  const { todayStart } = await settings(req.companyId);
  const scope = bookingScopeFilter(req);
  const in30 = new Date(todayStart.getTime() + 30 * 86_400_000);
  const ago30 = new Date(Date.now() - 30 * 86_400_000);
  const balance = { $max: [{ $subtract: ['$amountMinor', { $subtract: ['$paidMinor', '$refundedMinor'] }] }, 0] };
  const open = { ...scope, status: { $in: OPEN }, 'waived.at': { $exists: false } };

  const [overdue, upcoming, collected] = await Promise.all([
    Payment.aggregate([{ $match: { ...open, dueDate: { $lt: todayStart } } }, { $group: { _id: null, n: { $sum: 1 }, amount: { $sum: balance } } }]),
    Payment.aggregate([{ $match: { ...open, dueDate: { $gte: todayStart, $lt: in30 } } }, { $group: { _id: null, n: { $sum: 1 }, amount: { $sum: balance } } }]),
    Payment.aggregate([
      { $match: scope },
      { $unwind: '$transactions' },
      { $match: { 'transactions.voided': false, 'transactions.paidAt': { $gte: ago30 } } },
      { $group: { _id: '$transactions.kind', amount: { $sum: '$transactions.amountMinor' } } },
    ]),
  ]);
  const got = Object.fromEntries(collected.map((c) => [c._id, c.amount]));
  return {
    overdue: { count: overdue[0]?.n ?? 0, amountMinor: overdue[0]?.amount ?? 0 },
    dueNext30Days: { count: upcoming[0]?.n ?? 0, amountMinor: upcoming[0]?.amount ?? 0 },
    collectedLast30DaysMinor: (got.payment ?? 0) - (got.refund ?? 0),
  };
}

/* ------------------------------------------------------------------ writes */

async function loadInstalment(req, id) {
  const p = await Payment.findOne({ _id: id, ...bookingScopeFilter(req) });
  if (!p) throw notFound();
  return p;
}

/** Adds an instalment line to an active booking; the plan can never exceed the agreed price. */
export async function createInstalment({ req, bookingId, body, bookingDoc }) {
  const booking = bookingDoc ?? (await loadBooking(req, bookingId));
  assertBookingActive(booking, 'take new instalments');
  await assertDueDate(req, body.dueDate);
  const overPlan = () => invalid('amountMinor', `The instalments would add up to more than the agreed price (${shortMoney(booking.agreedPriceMinor)}).`);
  let p;
  let sequence;
  // Two people adding an instalment at the same moment both compute the same next number; the unique index
  // (booking, sequence) lets only one win, and the loser simply recomputes and tries again.
  for (let attempt = 0; ; attempt += 1) {
    const existing = await Payment.find({ companyId: req.companyId, bookingId: booking._id }).select('amountMinor sequence');
    if (existing.reduce((s, i) => s + i.amountMinor, 0) + body.amountMinor > booking.agreedPriceMinor) throw overPlan();
    sequence = existing.reduce((m, i) => Math.max(m, i.sequence), 0) + 1;
    try {
      p = await Payment.create({
        companyId: req.companyId,
        bookingId: booking._id,
        leadId: booking.leadId,
        customerProfileId: booking.customerProfileId,
        agentId: booking.agentId,
        teamId: booking.teamId,
        sequence,
        title: body.title,
        amountMinor: body.amountMinor,
        dueDate: body.dueDate,
      });
      break;
    } catch (error) {
      if (error?.code === 11000 && attempt < 4) continue;
      throw error;
    }
  }
  // The cap was checked before the insert, so two simultaneous adds could each pass it. Check the real total again now
  // that this line exists; if the plan is over the price, take this line back out (the other request does the same, so
  // the price is never exceeded and the person can simply try again).
  const total = (await Payment.find({ companyId: req.companyId, bookingId: booking._id }).select('amountMinor')).reduce((sum, i) => sum + i.amountMinor, 0);
  if (total > booking.agreedPriceMinor) {
    await Payment.deleteOne({ _id: p._id, companyId: req.companyId, 'transactions.0': { $exists: false } });
    throw overPlan();
  }
  await recalcBooking(req.companyId, booking._id, { actor: req.user });
  await writeAudit({
    req,
    action: 'payment.instalment_add',
    entityType: 'Payment',
    entityId: p._id,
    summary: `Added instalment "${p.title}" to ${booking.bookingCode}`,
    after: { amountMinor: p.amountMinor, dueDate: p.dueDate, sequence },
  });
  return serializeInstalment(p);
}

/** Edit an instalment that has no money against it yet. */
export async function updateInstalment({ req, id, body }) {
  let p = await loadInstalment(req, id);
  if (p.transactions.length) throw new AppError('An instalment with payments recorded cannot be edited. Void or refund first.', { status: 409, code: 'HAS_TRANSACTIONS' });
  const booking = await loadBooking(req, p.bookingId);
  assertBookingActive(booking, 'change its instalments');
  if (body.dueDate !== undefined) await assertDueDate(req, body.dueDate, p.dueDate);
  if (body.amountMinor !== undefined) {
    const others = await Payment.find({ companyId: req.companyId, bookingId: p.bookingId, _id: { $ne: p._id } }).select('amountMinor');
    if (others.reduce((s, i) => s + i.amountMinor, 0) + body.amountMinor > booking.agreedPriceMinor) {
      throw invalid('amountMinor', 'The instalments would add up to more than the agreed price.');
    }
  }
  const before = { title: p.title, amountMinor: p.amountMinor, dueDate: p.dueDate };
  const set = {};
  for (const key of ['title', 'amountMinor', 'dueDate']) if (body[key] !== undefined) set[key] = body[key];
  set.status = instalmentStatus({ ...p.toObject(), ...set });
  // Guarded: if a payment was recorded or the line was waived while this edit was being made, do not overwrite it.
  const updated = await Payment.findOneAndUpdate(
    { _id: p._id, companyId: req.companyId, 'transactions.0': { $exists: false }, 'waived.at': { $exists: false } },
    { $set: set },
    { new: true },
  );
  if (!updated) throw conflict();
  if (set.amountMinor !== undefined) {
    const planned = (await Payment.find({ companyId: req.companyId, bookingId: p.bookingId }).select('amountMinor')).reduce((sum, i) => sum + i.amountMinor, 0);
    if (planned > booking.agreedPriceMinor) {
      await Payment.updateOne({ _id: p._id, companyId: req.companyId, 'transactions.0': { $exists: false } }, { $set: { ...before, status: p.status } });
      throw invalid('amountMinor', 'The instalments would add up to more than the agreed price.');
    }
  }
  p = updated;
  await recalcBooking(req.companyId, p.bookingId, { actor: req.user });
  await writeAudit({ req, action: 'payment.instalment_update', entityType: 'Payment', entityId: p._id, summary: `Updated instalment "${p.title}"`, before, after: { title: p.title, amountMinor: p.amountMinor, dueDate: p.dueDate } });
  return serializeInstalment(p);
}

/**
 * Records a payment or refund. The update is guarded by the totals we validated against
 * (compare-and-set), so two simultaneous requests can never both pass the "not over-paid" check.
 */
export async function addTransaction({ req, id, body }) {
  const p = await loadInstalment(req, id);
  // A repeat of a submission already recorded (double-click, retry after a timeout) answers with what was recorded.
  if (body.idempotencyKey) {
    const done = await Payment.findOne({ _id: p._id, companyId: req.companyId, 'transactions.idempotencyKey': body.idempotencyKey });
    if (done) return serializeInstalment(done);
  }
  const booking = await loadBooking(req, p.bookingId);
  if (body.kind === 'payment') assertBookingActive(booking, 'take payments');
  if (body.paidAt.getTime() > Date.now() + 5 * 60_000) throw invalid('paidAt', 'The date cannot be in the future');
  await assertPaidOn(req, body.paidAt, booking);
  if (body.mode !== 'cash' && !body.referenceNo) throw invalid('referenceNo', 'Enter the transaction reference (not needed for cash)');
  if (p.waived?.at) throw new AppError('This instalment has been waived', { status: 409, code: 'WAIVED' });

  const net = p.paidMinor - p.refundedMinor;
  if (body.kind === 'payment' && p.paidMinor - p.refundedMinor + body.amountMinor > p.amountMinor) {
    throw invalid('amountMinor', `Only ${(p.amountMinor - net) / 100} is still due on this instalment`);
  }
  if (body.kind === 'refund' && body.amountMinor > net) throw invalid('amountMinor', `A refund cannot exceed the ${net / 100} received`);

  const seq = await nextSequence(req.companyId, body.kind === 'payment' ? 'receipt' : 'refund-receipt');
  const receiptNo = `${body.kind === 'payment' ? 'RC' : 'RF'}-${String(seq).padStart(6, '0')}`;
  const tx = {
    kind: body.kind,
    amountMinor: body.amountMinor,
    paidAt: body.paidAt,
    mode: body.mode,
    referenceNo: body.referenceNo,
    receiptNo,
    note: body.note,
    recordedBy: req.user._id,
    recordedAt: new Date(),
    idempotencyKey: body.idempotencyKey,
    voided: false,
  };
  const paidMinor = p.paidMinor + (body.kind === 'payment' ? body.amountMinor : 0);
  const refundedMinor = p.refundedMinor + (body.kind === 'refund' ? body.amountMinor : 0);
  const status = instalmentStatus({ ...p.toObject(), paidMinor, refundedMinor });

  let updated;
  try {
    updated = await Payment.findOneAndUpdate(
      // 'waived.at' absent: a payment cannot land on an instalment that was waived a moment ago.
      { _id: p._id, companyId: req.companyId, paidMinor: p.paidMinor, refundedMinor: p.refundedMinor, 'waived.at': { $exists: false } },
      { $push: { transactions: tx }, $set: { paidMinor, refundedMinor, status } },
      { new: true },
    );
  } catch (error) {
    if (error?.code !== 11000) throw error;
    updated = null; // the same key (or receipt number) was stored by a request that finished first
  }
  if (!updated) {
    if (body.idempotencyKey) {
      const done = await Payment.findOne({ _id: p._id, companyId: req.companyId, 'transactions.idempotencyKey': body.idempotencyKey });
      if (done) return serializeInstalment(done); // the twin request won the race: report its result, record nothing twice
    }
    throw conflict();
  }

  await recalcBooking(req.companyId, p.bookingId, { actor: req.user });
  const action = body.kind === 'payment' ? 'payment.record' : 'payment.refund';
  await writeAudit({
    req,
    action,
    entityType: 'Payment',
    entityId: p._id,
    summary: `${body.kind === 'payment' ? 'Received' : 'Refunded'} ${shortMoney(body.amountMinor)} on ${booking.bookingCode} (${receiptNo})`,
    meta: { bookingId: booking._id.toString(), kind: body.kind, amountMinor: body.amountMinor, mode: body.mode, receiptNo },
  });
  await logActivity(req, booking.leadId, 'payment', `${body.kind === 'payment' ? 'Payment' : 'Refund'} of ${shortMoney(body.amountMinor)} recorded (${receiptNo})`, {
    bookingId: booking._id.toString(),
  });
  return serializeInstalment(updated);
}

/** Corrects a mistake: transactions are never deleted, only voided with a reason. */
export async function voidTransaction({ req, id, transactionId, body }) {
  const p = await loadInstalment(req, id);
  const tx = p.transactions.id(transactionId);
  if (!tx) throw new AppError('Transaction not found', { status: 404, code: 'NOT_FOUND' });
  if (tx.voided) throw new AppError('This transaction is already voided', { status: 409, code: 'ALREADY_VOIDED' });

  const remaining = p.transactions.map((t) => (t._id.equals(tx._id) ? { ...t.toObject(), voided: true } : t.toObject()));
  const { paidMinor, refundedMinor } = sumTransactions(remaining);
  if (refundedMinor > paidMinor) {
    throw invalid('transactionId', 'Voiding this payment would leave a refund larger than the money received. Void the refund first.');
  }
  const status = instalmentStatus({ ...p.toObject(), paidMinor, refundedMinor });
  const updated = await Payment.findOneAndUpdate(
    { _id: p._id, companyId: req.companyId, paidMinor: p.paidMinor, refundedMinor: p.refundedMinor, transactions: { $elemMatch: { _id: tx._id, voided: false } } },
    {
      $set: {
        paidMinor,
        refundedMinor,
        status,
        'transactions.$.voided': true,
        'transactions.$.voidedBy': req.user._id,
        'transactions.$.voidedAt': new Date(),
        'transactions.$.voidReason': body.reason,
      },
    },
    { new: true },
  );
  if (!updated) throw conflict();

  await recalcBooking(req.companyId, p.bookingId, { actor: req.user });
  await writeAudit({
    req,
    action: 'payment.void',
    entityType: 'Payment',
    entityId: p._id,
    summary: `Voided ${tx.receiptNo}`,
    meta: { receiptNo: tx.receiptNo, amountMinor: tx.amountMinor, kind: tx.kind, reason: body.reason },
  });
  return serializeInstalment(updated);
}

/** Writes off the unpaid balance of an instalment (approval-level action). */
export async function waiveInstalment({ req, id, body }) {
  const p = await loadInstalment(req, id);
  if (p.waived?.at) throw new AppError('This instalment is already waived', { status: 409, code: 'WAIVED' });
  if (p.status === 'paid' || p.status === 'refunded') throw new AppError('A settled instalment cannot be waived', { status: 409, code: 'SETTLED' });
  // Guarded by the totals just read: a payment recorded at the same moment makes this fail with a conflict (and the
  // person reloads and sees the real balance) instead of waiving an amount that has since changed.
  const waivedAmount = p.amountMinor - (p.paidMinor - p.refundedMinor);
  const updated = await Payment.findOneAndUpdate(
    { _id: p._id, companyId: req.companyId, paidMinor: p.paidMinor, refundedMinor: p.refundedMinor, 'waived.at': { $exists: false } },
    { $set: { waived: { by: req.user._id, at: new Date(), reason: body.reason }, status: 'paid' } },
    { new: true },
  );
  if (!updated) throw conflict();
  await recalcBooking(req.companyId, p.bookingId, { actor: req.user });
  await writeAudit({ req, action: 'payment.waive', entityType: 'Payment', entityId: p._id, summary: `Waived "${p.title}"`, meta: { reason: body.reason, amountMinor: waivedAmount } });
  return serializeInstalment(updated);
}
