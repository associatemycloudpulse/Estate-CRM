import bcrypt from 'bcryptjs';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { AuditLog } from '../src/modules/audit-logs/audit-log.model.js';
import { Booking } from '../src/modules/bookings/booking.model.js';
import { Role } from '../src/modules/roles/role.model.js';
import { User } from '../src/modules/users/user.model.js';
import { Notification } from '../src/modules/notifications/notification.model.js';
import { runPaymentJobs } from '../src/modules/payments/jobs/payments.jobs.js';
import { Payment } from '../src/modules/payments/payment.model.js';
import { instalmentStatus, rollUp, sumTransactions } from '../src/modules/payments/payments.service.js';
import { Team } from '../src/modules/teams/team.model.js';
import { TEST_PASSWORD, bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));

const PRICE = 600_000_000;
const DAY = 86_400_000;
const FINANCE = ['lead:view', 'booking:view', 'payment:view', 'payment:record'];
const AGENT = ['lead:view', 'lead:create', 'lead:update', 'booking:view', 'booking:create', 'payment:view', 'property:view', 'notification:view'];

let seq = 0;
const phone = () => `91${String(70000000 + (seq += 1)).padStart(8, '0')}`;

let a;
let b;
let tokenA;
let tokenB;
let sourceA;
let projectId;

const lookups = async (t) => (await api('get', '/settings/lookups', t)).body.data;
const newBooking = async (token = tokenA, over = {}) => {
  const lead = (await api('post', '/leads', token).send({ name: 'Payer', phone: phone(), sourceId: sourceA })).body.data;
  const unit = (await api('post', '/properties', tokenA).send({ projectId, unitNumber: `P-${(seq += 1)}`, title: `Pay Unit ${seq}`, type: 'apartment', priceMinor: PRICE })).body.data;
  const res = await api('post', '/bookings', token).send({ leadId: lead.id, propertyId: unit.id, bookingAmountMinor: 100_000_000, ...over });
  return res.body.data;
};
const plan = async (t, id) => (await api('get', `/bookings/${id}/payments`, t)).body.data;
const addLine = (t, bookingId, over = {}) => api('post', `/bookings/${bookingId}/payments`, t).send({ title: 'Second instalment', amountMinor: 200_000_000, dueDate: new Date(Date.now() + 30 * DAY).toISOString(), ...over });
const tx = (t, paymentId, over = {}) => api('post', `/payments/${paymentId}/transactions`, t).send({ amountMinor: 100_000_000, paidAt: new Date().toISOString(), mode: 'upi', referenceNo: `UPI-${(seq += 1)}`, ...over });
const booking = async (t, id) => (await api('get', `/bookings/${id}`, t)).body.data;

beforeAll(async () => {
  await Payment.init();
  a = await createCompanyAdmin('payA');
  b = await createCompanyAdmin('payB');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
  sourceA = (await lookups(tokenA)).sources[0].id;
  projectId = (await api('post', '/projects', tokenA).send({ name: 'Pay Heights', address: { city: 'Chennai' } })).body.data.id;
});

describe('back-dating by role', () => {
  const superAdminToken = async () => {
    const role = await Role.findOne({ companyId: a.company._id, key: 'super_admin' });
    const email = `owner-${(seq += 1)}@test.local`;
    await User.create({ companyId: a.company._id, name: 'Owner', email, passwordHash: await bcrypt.hash(TEST_PASSWORD, 4), roleId: role._id, status: 'active', emailVerifiedAt: new Date() });
    return loginAs(app, { email, password: TEST_PASSWORD });
  };

  it('lets only the Super Admin enter old due dates and payments from before the booking', async () => {
    const owner = await superAdminToken();
    const bk = await newBooking();
    const past = new Date(Date.now() - 400 * DAY).toISOString();

    expect((await addLine(tokenA, bk.id, { dueDate: past })).status).toBe(422);
    const old = await addLine(owner, bk.id, { title: 'Old record', dueDate: past });
    expect(old.status).toBe(201);

    const refused = await tx(tokenA, old.body.data.id, { paidAt: past });
    expect(refused.status).toBe(422);
    expect(refused.body.details[0]).toMatchObject({ path: 'paidAt', message: 'The date cannot be earlier than the booking date' });
    expect((await tx(owner, old.body.data.id, { paidAt: past })).status).toBe(201);
    expect((await tx(owner, old.body.data.id, { paidAt: new Date(Date.now() + 3 * DAY).toISOString() })).status).toBe(422); // never the future
  });
});

describe('instalment due date', () => {
  it('refuses a past date for a new or edited instalment, but lets an old one be saved on its own date', async () => {
    const bk = await newBooking();
    const past = new Date(Date.now() - 400 * DAY).toISOString();
    const refused = await addLine(tokenA, bk.id, { dueDate: past });
    expect(refused.status).toBe(422);
    expect(refused.body.details[0].path).toBe('dueDate');

    const today = await addLine(tokenA, bk.id, { title: 'Due today', dueDate: new Date().toISOString() });
    expect(today.status).toBe(201);
    const line = today.body.data;
    expect((await api('patch', `/payments/${line.id}`, tokenA).send({ dueDate: past })).status).toBe(422);

    const old = new Date(Date.now() - 10 * DAY);
    await Payment.updateOne({ _id: line.id }, { $set: { dueDate: old } });
    const resaved = await api('patch', `/payments/${line.id}`, tokenA).send({ title: 'Renamed', dueDate: old.toISOString() });
    expect(resaved.status).toBe(200);
    expect(resaved.body.data.title).toBe('Renamed');
  });
});

describe('instalment rules (pure)', () => {
  const base = { amountMinor: 1000, paidMinor: 0, refundedMinor: 0, dueDate: new Date('2026-11-10') };
  const today = new Date('2026-11-17');

  it('moves pending -> partial -> paid as money arrives', () => {
    expect(instalmentStatus(base)).toBe('pending');
    expect(instalmentStatus({ ...base, paidMinor: 400 })).toBe('partial');
    expect(instalmentStatus({ ...base, paidMinor: 1000 })).toBe('paid');
    expect(instalmentStatus({ ...base, paidMinor: 1200 })).toBe('paid');
  });

  it('flags overdue only when the job asks, and only with a balance', () => {
    expect(instalmentStatus(base, { checkOverdue: true, todayStart: today })).toBe('overdue');
    expect(instalmentStatus({ ...base, paidMinor: 400 }, { checkOverdue: true, todayStart: today })).toBe('overdue');
    expect(instalmentStatus({ ...base, paidMinor: 400 }, { todayStart: today })).toBe('partial'); // receiving money un-flags until the next run
    expect(instalmentStatus({ ...base, paidMinor: 1000 }, { checkOverdue: true, todayStart: today })).toBe('paid');
    expect(instalmentStatus({ ...base, dueDate: new Date('2026-11-17') }, { checkOverdue: true, todayStart: today })).toBe('pending'); // due today is not late
  });

  it('refunds and waivers', () => {
    expect(instalmentStatus({ ...base, paidMinor: 1000, refundedMinor: 1000 })).toBe('refunded');
    expect(instalmentStatus({ ...base, paidMinor: 1000, refundedMinor: 400 })).toBe('partial');
    expect(instalmentStatus({ ...base, waived: { at: new Date() } })).toBe('paid');
  });

  it('sums only live transactions', () => {
    expect(sumTransactions([
      { kind: 'payment', amountMinor: 500 }, { kind: 'payment', amountMinor: 300, voided: true },
      { kind: 'refund', amountMinor: 100 }, { kind: 'refund', amountMinor: 50, voided: true },
    ])).toEqual({ paidMinor: 500, refundedMinor: 100 });
  });

  it('rolls instalments up to a booking status with outstanding = agreed - paid + refunded', () => {
    const ins = (paid, refunded, status = 'pending', amount = 500) => ({ amountMinor: amount, paidMinor: paid, refundedMinor: refunded, status });
    expect(rollUp({ agreedPriceMinor: 1000, instalments: [] })).toMatchObject({ paymentStatus: 'pending', totals: { outstandingMinor: 1000 } });
    expect(rollUp({ agreedPriceMinor: 1000, instalments: [ins(200, 0, 'partial')] })).toMatchObject({ paymentStatus: 'partial', totals: { paidMinor: 200, outstandingMinor: 800, scheduledMinor: 500 } });
    expect(rollUp({ agreedPriceMinor: 1000, instalments: [ins(500, 0, 'paid'), ins(500, 0, 'paid')] })).toMatchObject({ paymentStatus: 'paid', totals: { outstandingMinor: 0 } });
    expect(rollUp({ agreedPriceMinor: 1000, instalments: [ins(0, 0, 'overdue'), ins(0, 0)] }).paymentStatus).toBe('overdue');
    expect(rollUp({ agreedPriceMinor: 1000, instalments: [ins(500, 500, 'refunded')] })).toMatchObject({ paymentStatus: 'refunded', totals: { outstandingMinor: 1000 } });
  });
});

describe('payment plan', () => {
  it('adds instalments in sequence and keeps the plan within the agreed price', async () => {
    const bk = await newBooking();
    const second = await addLine(tokenA, bk.id);
    expect(second.status).toBe(201);
    expect(second.body.data).toMatchObject({ sequence: 2, title: 'Second instalment', amountMinor: 200_000_000, status: 'pending', balanceMinor: 200_000_000 });
    expect((await booking(tokenA, bk.id)).totals.scheduledMinor).toBe(300_000_000);

    const tooMuch = await addLine(tokenA, bk.id, { amountMinor: 400_000_000 }); // 100 + 200 + 400 > 600
    expect(tooMuch.status).toBe(422);
    expect(tooMuch.body.details[0].path).toBe('amountMinor');
    expect((await addLine(tokenA, bk.id, { amountMinor: 300_000_000 })).status).toBe(201); // exactly fills the price
    expect((await addLine(tokenA, bk.id, { amountMinor: 1 })).status).toBe(422);
    expect((await addLine(tokenA, bk.id, { amountMinor: 0, title: 'x' })).status).toBe(422);
    expect(await AuditLog.countDocuments({ entityId: second.body.data.id, action: 'payment.instalment_add' })).toBe(1);
  });

  it('edits an instalment only while it has no money against it', async () => {
    const bk = await newBooking();
    const line = (await addLine(tokenA, bk.id)).body.data;
    const edited = await api('patch', `/payments/${line.id}`, tokenA).send({ title: 'Renamed', amountMinor: 150_000_000 });
    expect(edited.body.data).toMatchObject({ title: 'Renamed', amountMinor: 150_000_000 });
    expect((await api('patch', `/payments/${line.id}`, tokenA).send({ amountMinor: 900_000_000 })).status).toBe(422);
    expect((await api('patch', `/payments/${line.id}`, tokenA).send({})).status).toBe(422);
    await tx(tokenA, line.id, { amountMinor: 50_000_000 });
    const locked = await api('patch', `/payments/${line.id}`, tokenA).send({ title: 'Too late' });
    expect(locked.status).toBe(409);
    expect(locked.body.code).toBe('HAS_TRANSACTIONS');
  });

  it('refuses new instalments on cancelled bookings', async () => {
    const bk = await newBooking();
    await api('post', `/bookings/${bk.id}/cancel`, tokenA).send({ reason: 'Not proceeding' });
    const res = await addLine(tokenA, bk.id);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('BOOKING_NOT_ACTIVE');
  });
});

describe('recording payments', () => {
  it('records part then full payment: statuses, receipts, balances and booking totals', async () => {
    const bk = await newBooking();
    const [line] = await plan(tokenA, bk.id);
    const part = await tx(tokenA, line.id, { amountMinor: 40_000_000 });
    expect(part.status).toBe(201);
    expect(part.body.data).toMatchObject({ status: 'partial', paidMinor: 40_000_000, balanceMinor: 60_000_000 });
    expect(part.body.data.transactions[0]).toMatchObject({ kind: 'payment', mode: 'upi', voided: false, receiptNo: expect.stringMatching(/^RC-\d{6}$/) });
    expect(await booking(tokenA, bk.id)).toMatchObject({ paymentStatus: 'partial', totals: { paidMinor: 40_000_000, outstandingMinor: PRICE - 40_000_000 } });

    const rest = await tx(tokenA, line.id, { amountMinor: 60_000_000 });
    expect(rest.body.data).toMatchObject({ status: 'paid', paidMinor: 100_000_000, balanceMinor: 0 });
    const receipts = rest.body.data.transactions.map((t) => t.receiptNo);
    expect(new Set(receipts).size).toBe(2);
    expect(Number(receipts[1].slice(3))).toBe(Number(receipts[0].slice(3)) + 1);
    expect(await AuditLog.countDocuments({ entityId: line.id, action: 'payment.record' })).toBe(2);
  });

  it('rolls the booking up to paid once the whole price is received', async () => {
    const bk = await newBooking();
    const lines = [(await plan(tokenA, bk.id))[0], (await addLine(tokenA, bk.id, { amountMinor: 500_000_000 })).body.data];
    await tx(tokenA, lines[0].id, { amountMinor: 100_000_000 });
    expect((await booking(tokenA, bk.id)).paymentStatus).toBe('partial');
    await tx(tokenA, lines[1].id, { amountMinor: 500_000_000 });
    expect(await booking(tokenA, bk.id)).toMatchObject({ paymentStatus: 'paid', totals: { paidMinor: PRICE, outstandingMinor: 0 } });
  });

  it('rejects over-payment, missing references (except cash), future dates and bad input', async () => {
    const bk = await newBooking();
    const [line] = await plan(tokenA, bk.id);
    const over = await tx(tokenA, line.id, { amountMinor: 100_000_001 });
    expect(over.status).toBe(422);
    expect(over.body.details[0].path).toBe('amountMinor');
    const noRef = await tx(tokenA, line.id, { referenceNo: undefined });
    expect(noRef.status).toBe(422);
    expect(noRef.body.details[0].path).toBe('referenceNo');
    expect((await tx(tokenA, line.id, { mode: 'cash', referenceNo: undefined, amountMinor: 1_000_000 })).status).toBe(201);
    expect((await tx(tokenA, line.id, { paidAt: new Date(Date.now() + 3 * DAY).toISOString() })).status).toBe(422);
    expect((await tx(tokenA, line.id, { amountMinor: -5 })).status).toBe(422);
    expect((await tx(tokenA, line.id, { mode: 'barter' })).status).toBe(422);
    expect((await tx(tokenA, line.id, { paidAt: 'yesterday-ish' })).status).toBe(422);
  });

  it('lets exactly one of two simultaneous full payments through (no over-payment)', async () => {
    const bk = await newBooking();
    const [line] = await plan(tokenA, bk.id);
    const results = await Promise.all([tx(tokenA, line.id), tx(tokenA, line.id), tx(tokenA, line.id)]);
    const codes = results.map((r) => r.status).sort();
    expect(codes.filter((c) => c === 201)).toHaveLength(1);
    expect(codes.filter((c) => c === 409 || c === 422)).toHaveLength(2);
    const stored = await Payment.findById(line.id);
    expect(stored.paidMinor).toBe(100_000_000);
    expect(stored.transactions).toHaveLength(1);
    expect(stored.status).toBe('paid');
  });

  it('does not take payment on cancelled bookings', async () => {
    const bk = await newBooking();
    const [line] = await plan(tokenA, bk.id);
    await api('post', `/bookings/${bk.id}/cancel`, tokenA).send({ reason: 'Out' });
    const res = await tx(tokenA, line.id);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('BOOKING_NOT_ACTIVE');
  });
});

describe('refunds, voids and waivers', () => {
  it('refunds need payment:approve and cannot exceed what was received', async () => {
    const bk = await newBooking();
    const [line] = await plan(tokenA, bk.id);
    await tx(tokenA, line.id, { amountMinor: 60_000_000 });
    const finance = await createLimitedUser(a.company, FINANCE, 'payfin', { dataScope: 'company' });
    const tFin = await loginAs(app, finance);
    const denied = await tx(tFin, line.id, { kind: 'refund', amountMinor: 10_000_000 });
    expect(denied.status).toBe(403);
    expect(denied.body.details.required).toEqual(['payment:approve']);
    expect((await tx(tFin, line.id, { amountMinor: 1_000_000 })).status).toBe(201); // finance can still record payments

    expect((await tx(tokenA, line.id, { kind: 'refund', amountMinor: 70_000_000 })).status).toBe(422); // more than the 61M received
    const part = await tx(tokenA, line.id, { kind: 'refund', amountMinor: 20_000_000 });
    expect(part.status).toBe(201);
    expect(part.body.data).toMatchObject({ refundedMinor: 20_000_000, status: 'partial' });
    expect(part.body.data.transactions.at(-1)).toMatchObject({ kind: 'refund', receiptNo: expect.stringMatching(/^RF-\d{6}$/) });
    const full = await tx(tokenA, line.id, { kind: 'refund', amountMinor: 41_000_000 });
    expect(full.body.data.status).toBe('refunded');
    expect(await AuditLog.countDocuments({ entityId: line.id, action: 'payment.refund' })).toBe(2);
  });

  it('voids a mistaken payment (never deletes), recomputes, and blocks voids that would strand a refund', async () => {
    const bk = await newBooking();
    const [line] = await plan(tokenA, bk.id);
    const first = (await tx(tokenA, line.id, { amountMinor: 100_000_000 })).body.data.transactions[0];
    expect(await booking(tokenA, bk.id)).toMatchObject({ paymentStatus: 'partial' });

    expect((await api('post', `/payments/${line.id}/transactions/${first.id}/void`, tokenA).send({})).status).toBe(422);
    const voided = await api('post', `/payments/${line.id}/transactions/${first.id}/void`, tokenA).send({ reason: 'Wrong instalment' });
    expect(voided.status).toBe(200);
    expect(voided.body.data).toMatchObject({ status: 'pending', paidMinor: 0 });
    expect(voided.body.data.transactions[0]).toMatchObject({ voided: true, voidReason: 'Wrong instalment' });
    expect((await booking(tokenA, bk.id)).totals.paidMinor).toBe(0);
    expect((await api('post', `/payments/${line.id}/transactions/${first.id}/void`, tokenA).send({ reason: 'Again' })).body.code).toBe('ALREADY_VOIDED');
    expect((await api('get', `/bookings/${bk.id}/payments`, tokenA)).body.data[0].transactions).toHaveLength(1); // kept for history
    // The voided money can be recorded again.
    expect((await tx(tokenA, line.id, { amountMinor: 100_000_000 })).body.data.status).toBe('paid');

    const pay = (await api('get', `/bookings/${bk.id}/payments`, tokenA)).body.data[0].transactions.find((t) => !t.voided);
    await tx(tokenA, line.id, { kind: 'refund', amountMinor: 30_000_000 });
    const stranded = await api('post', `/payments/${line.id}/transactions/${pay.id}/void`, tokenA).send({ reason: 'Oops' });
    expect(stranded.status).toBe(422);
    expect(await AuditLog.countDocuments({ entityId: line.id, action: 'payment.void' })).toBe(1);
  });

  it('waives an unpaid balance with a reason, and not a settled instalment', async () => {
    const bk = await newBooking();
    const [line] = await plan(tokenA, bk.id);
    await tx(tokenA, line.id, { amountMinor: 30_000_000 });
    expect((await api('post', `/payments/${line.id}/waive`, tokenA).send({})).status).toBe(422);
    const res = await api('post', `/payments/${line.id}/waive`, tokenA).send({ reason: 'Goodwill' });
    expect(res.body.data).toMatchObject({ status: 'paid', balanceMinor: 0 });
    expect(res.body.data.waived.reason).toBe('Goodwill');
    expect((await api('post', `/payments/${line.id}/waive`, tokenA).send({ reason: 'Twice' })).body.code).toBe('WAIVED');
    expect((await tx(tokenA, line.id, { amountMinor: 1_000_000 })).body.code).toBe('WAIVED');

    const bk2 = await newBooking();
    const [paid] = await plan(tokenA, bk2.id);
    await tx(tokenA, paid.id);
    expect((await api('post', `/payments/${paid.id}/waive`, tokenA).send({ reason: 'Nope' })).body.code).toBe('SETTLED');
  });

  it('needs payment:approve to void or waive', async () => {
    const bk = await newBooking();
    const [line] = await plan(tokenA, bk.id);
    const paid = (await tx(tokenA, line.id, { amountMinor: 10_000_000 })).body.data.transactions[0];
    const finance = await createLimitedUser(a.company, FINANCE, 'payfin2', { dataScope: 'company' });
    const t = await loginAs(app, finance);
    expect((await api('post', `/payments/${line.id}/transactions/${paid.id}/void`, t).send({ reason: 'No access' })).status).toBe(403);
    expect((await api('post', `/payments/${line.id}/waive`, t).send({ reason: 'No access' })).status).toBe(403);
  });
});

describe('overdue job', () => {
  it('flags late instalments once, notifies the agent, and rolls the booking up to overdue', async () => {
    const bk = await newBooking();
    const [line] = await plan(tokenA, bk.id);
    await Payment.updateOne({ _id: line.id }, { $set: { dueDate: new Date(Date.now() - 3 * DAY) } });
    const first = await runPaymentJobs();
    expect(first.overdue).toBeGreaterThanOrEqual(1);
    expect((await Payment.findById(line.id)).status).toBe('overdue');
    expect((await booking(tokenA, bk.id)).paymentStatus).toBe('overdue');
    expect((await runPaymentJobs()).overdue).toBe(0); // idempotent
    expect(await Notification.countDocuments({ userId: a.user._id, type: 'payment_overdue', title: 'Payment overdue: Booking amount', 'link.id': bk.leadId })).toBe(1);
  });

  it('leaves paid, waived, future and cancelled-booking instalments alone; partial ones become overdue', async () => {
    const paid = await newBooking();
    const [paidLine] = await plan(tokenA, paid.id);
    await tx(tokenA, paidLine.id);
    await Payment.updateOne({ _id: paidLine.id }, { $set: { dueDate: new Date(Date.now() - 5 * DAY) } });

    const future = await newBooking();
    const cancelled = await newBooking();
    const [cancelledLine] = await plan(tokenA, cancelled.id);
    await api('post', `/bookings/${cancelled.id}/cancel`, tokenA).send({ reason: 'Out' });
    await Payment.updateOne({ _id: cancelledLine.id }, { $set: { dueDate: new Date(Date.now() - 5 * DAY) } });

    const partial = await newBooking();
    const [partialLine] = await plan(tokenA, partial.id);
    await tx(tokenA, partialLine.id, { amountMinor: 20_000_000 });
    await Payment.updateOne({ _id: partialLine.id }, { $set: { dueDate: new Date(Date.now() - 2 * DAY) } });

    await runPaymentJobs();
    expect((await Payment.findById(paidLine.id)).status).toBe('paid');
    expect((await Payment.findOne({ bookingId: future.id })).status).toBe('pending');
    expect((await Payment.findById(cancelledLine.id)).status).not.toBe('overdue');
    expect((await Payment.findById(partialLine.id)).status).toBe('overdue');
  });

  it('flips an overdue instalment to partial when part-payment arrives, and to paid when settled', async () => {
    const bk = await newBooking();
    const [line] = await plan(tokenA, bk.id);
    await Payment.updateOne({ _id: line.id }, { $set: { dueDate: new Date(Date.now() - 3 * DAY) } });
    await runPaymentJobs();
    expect((await tx(tokenA, line.id, { amountMinor: 30_000_000 })).body.data.status).toBe('partial');
    expect((await tx(tokenA, line.id, { amountMinor: 70_000_000 })).body.data.status).toBe('paid');
    expect((await booking(tokenA, bk.id)).paymentStatus).not.toBe('overdue');
  });
});

describe('listing, summary and access', () => {
  let c;
  let tokenC;
  let agent;
  let tAgent;
  let ownBooking;
  let otherBooking;

  beforeAll(async () => {
    c = await createCompanyAdmin('payList');
    tokenC = await loginAs(app, c);
    const src = (await lookups(tokenC)).sources[0].id;
    const proj = (await api('post', '/projects', tokenC).send({ name: 'Pay List', address: { city: 'Kochi' } })).body.data.id;
    const team = await Team.create({ companyId: c.company._id, name: 'Pay Team' });
    agent = await createLimitedUser(c.company, AGENT, 'paylist', { dataScope: 'own', teamId: team._id });
    tAgent = await loginAs(app, agent);
    const make = async (t, price = PRICE) => {
      const lead = (await api('post', '/leads', t).send({ name: 'Lister', phone: phone(), sourceId: src })).body.data;
      const unit = (await api('post', '/properties', tokenC).send({ projectId: proj, unitNumber: `L-${(seq += 1)}`, title: `List ${seq}`, type: 'apartment', priceMinor: price })).body.data;
      return (await api('post', '/bookings', t).send({ leadId: lead.id, propertyId: unit.id, bookingAmountMinor: 100_000_000 })).body.data;
    };
    ownBooking = await make(tAgent);
    otherBooking = await make(tokenC);
    const [o1] = await plan(tokenC, otherBooking.id);
    await addLine(tokenC, otherBooking.id, { title: 'Later', amountMinor: 100_000_000, dueDate: new Date(Date.now() + 10 * DAY).toISOString() });
    await tx(tokenC, o1.id, { amountMinor: 100_000_000 });
    const [own1] = await plan(tokenC, ownBooking.id);
    await Payment.updateOne({ _id: own1.id }, { $set: { dueDate: new Date(Date.now() - 4 * DAY) } });
  });

  it('lists instalments with filters and pagination', async () => {
    const all = await api('get', '/payments?limit=2&page=2', tokenC);
    expect(all.body.meta).toMatchObject({ page: 2, limit: 2, total: 3 });
    expect((await api('get', '/payments?status=paid', tokenC)).body.meta.total).toBe(1);
    expect((await api('get', `/payments?bookingId=${otherBooking.id}`, tokenC)).body.meta.total).toBe(2);
    expect((await api('get', '/payments?status=overdue', tokenC)).body.data.map((p) => p.bookingId)).toEqual([ownBooking.id]); // by due date, even before the job runs
    const from = new Date(Date.now() + 5 * DAY).toISOString();
    expect((await api('get', `/payments?from=${encodeURIComponent(from)}`, tokenC)).body.data.map((p) => p.title)).toEqual(['Later']);
    expect((await api('get', '/payments?status=bogus', tokenC)).status).toBe(422);
    const row = (await api('get', `/payments?bookingId=${ownBooking.id}`, tokenC)).body.data[0];
    expect(row).toMatchObject({ bookingCode: ownBooking.bookingCode, propertyTitle: ownBooking.property.title });
  });

  it('summarises overdue, upcoming and collected money', async () => {
    const s = (await api('get', '/payments/summary', tokenC)).body.data;
    expect(s.overdue).toEqual({ count: 1, amountMinor: 100_000_000 });
    expect(s.dueNext30Days).toEqual({ count: 1, amountMinor: 100_000_000 });
    expect(s.collectedLast30DaysMinor).toBe(100_000_000);
  });

  it('limits agents to their own bookings’ payments and isolates companies', async () => {
    const mine = await api('get', '/payments', tAgent);
    expect(mine.body.data.map((p) => p.bookingId)).toEqual([ownBooking.id]);
    expect((await api('get', `/payments?bookingId=${otherBooking.id}`, tAgent)).body.data).toEqual([]);
    const [theirs] = await plan(tokenC, otherBooking.id);
    expect((await api('patch', `/payments/${theirs.id}`, tAgent).send({ title: 'Hijack' })).status).toBe(403);
    expect((await tx(tAgent, theirs.id)).status).toBe(403); // agents cannot record payments
    expect((await tx(tokenB, theirs.id)).status).toBe(404);
    expect((await api('get', `/bookings/${otherBooking.id}/payments`, tAgent)).status).toBe(404);
    expect((await api('get', '/payments', tokenB)).body.data).toEqual([]);
    const s = (await api('get', '/payments/summary', tAgent)).body.data;
    expect(s.collectedLast30DaysMinor).toBe(0);
    expect(s.overdue.count).toBe(1);
  });

  it('requires payment permissions and authentication', async () => {
    const none = await createLimitedUser(c.company, ['lead:view'], 'paynone');
    expect((await api('get', '/payments', await loginAs(app, none))).status).toBe(403);
    expect((await request(app).get('/api/v1/payments')).status).toBe(401);
    expect(await Booking.countDocuments({ companyId: b.company._id })).toBe(0);
    expect(tokenB).toBeTruthy();
  });
});

describe('Part 12: payment and refund history', () => {
  it('lists every payment and refund newest first, with receipts, filters and paging', async () => {
    const bk = await newBooking();
    const [line] = await plan(tokenA, bk.id);
    await Booking.updateOne({ _id: bk.id }, { $set: { bookingDate: new Date(Date.now() - 3 * DAY) } }); // booked before the first payment
    await tx(tokenA, line.id, { amountMinor: 60_000_000, paidAt: new Date(Date.now() - 2 * DAY).toISOString() });
    await tx(tokenA, line.id, { amountMinor: 40_000_000 });
    await tx(tokenA, line.id, { kind: 'refund', amountMinor: 10_000_000 });

    const all = await api('get', `/payments/transactions?bookingId=${bk.id}`, tokenA);
    expect(all.status).toBe(200);
    expect(all.body.data.map((t) => t.kind)).toEqual(['refund', 'payment', 'payment']);
    expect(all.body.data[0]).toMatchObject({ bookingCode: expect.stringMatching(/^BK-/), customerName: expect.any(String), receiptNo: expect.stringMatching(/^RF-/), amountMinor: 10_000_000, voided: false });
    expect(all.body.meta).toMatchObject({ total: 3, page: 1, hasNext: false });

    expect((await api('get', `/payments/transactions?bookingId=${bk.id}&kind=refund`, tokenA)).body.data).toHaveLength(1);
    const since = new Date(Date.now() - DAY).toISOString();
    const recent = await api('get', `/payments/transactions?bookingId=${bk.id}&from=${encodeURIComponent(since)}`, tokenA);
    expect(recent.body.data).toHaveLength(2);
    expect((await api('get', `/payments/transactions?bookingId=${bk.id}&limit=2&page=2`, tokenA)).body.data).toHaveLength(1);
  });

  it('marks a voided payment instead of hiding it', async () => {
    const bk = await newBooking();
    const [line] = await plan(tokenA, bk.id);
    const first = (await tx(tokenA, line.id)).body.data.transactions[0];
    await api('post', `/payments/${line.id}/transactions/${first.id}/void`, tokenA).send({ reason: 'Wrong instalment' });
    const res = await api('get', `/payments/transactions?bookingId=${bk.id}`, tokenA);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].voided).toBe(true);
  });

  it('stays inside the caller company and permission', async () => {
    const bk = await newBooking();
    const [line] = await plan(tokenA, bk.id);
    await tx(tokenA, line.id);
    expect((await api('get', `/payments/transactions?bookingId=${bk.id}`, tokenB)).body.data).toEqual([]);
    const noView = await createLimitedUser(a.company, ['booking:view'], 'paynoview', { dataScope: 'company' });
    expect((await api('get', '/payments/transactions', await loginAs(app, noView))).status).toBe(403);
    expect((await api('get', '/payments/transactions?kind=wire', tokenA)).status).toBe(422);
  });
});
