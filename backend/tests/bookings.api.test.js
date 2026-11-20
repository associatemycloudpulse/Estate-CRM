import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { AuditLog } from '../src/modules/audit-logs/audit-log.model.js';
import { Booking } from '../src/modules/bookings/booking.model.js';
import { runBookingJobs } from '../src/modules/bookings/jobs/bookings.jobs.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { LeadStageHistory } from '../src/modules/leads/lead-stage-history.model.js';
import { Notification } from '../src/modules/notifications/notification.model.js';
import { Payment } from '../src/modules/payments/payment.model.js';
import { Property } from '../src/modules/properties/property.model.js';
import { Team } from '../src/modules/teams/team.model.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));

const LIST = 750_000_000; // ₹75,00,000 in paise
const MANAGER = ['lead:view', 'booking:view', 'booking:approve', 'booking:confirm', 'booking:cancel', 'payment:view', 'payment:record', 'payment:approve', 'property:view'];
const AGENT = ['lead:view', 'lead:create', 'lead:update', 'booking:view', 'booking:create', 'payment:view', 'property:view', 'project:view', 'notification:view'];

let seq = 0;
const phone = () => `92${String(60000000 + (seq += 1)).padStart(8, '0')}`;
const HOUR = 3_600_000;

let a;
let b;
let tokenA;
let tokenB;
let manager;
let tManager;
let projectId;
let sourceA;

const lookups = async (t) => (await api('get', '/settings/lookups', t)).body.data;
const newLead = async (t = tokenA, source = sourceA, over = {}) => (await api('post', '/leads', t).send({ name: 'Buyer One', phone: phone(), sourceId: source, ...over })).body.data;
const newUnit = async (t = tokenA, project = projectId, over = {}) =>
  (await api('post', '/properties', t).send({ projectId: project, unitNumber: `B-${(seq += 1)}`, title: `Tower B-${seq}`, type: 'apartment', priceMinor: LIST, ...over })).body.data;
const reserve = (t, leadId, propertyId, over = {}) => api('post', '/bookings', t).send({ leadId, propertyId, bookingAmountMinor: 50_000_000, ...over });
const fresh = async (over = {}) => {
  const lead = await newLead();
  const unit = await newUnit();
  const res = await reserve(tokenA, lead.id, unit.id, over);
  return { lead, unit, booking: res.body.data, res };
};
const pay = (t, paymentId, over = {}) => api('post', `/payments/${paymentId}/transactions`, t).send({ amountMinor: 50_000_000, paidAt: new Date().toISOString(), mode: 'upi', referenceNo: 'UPI-1', ...over });
const instalments = async (t, bookingId) => (await api('get', `/bookings/${bookingId}/payments`, t)).body.data;
const stage = async (leadId) => (await Lead.findById(leadId)).stageKey;

beforeAll(async () => {
  await Booking.init();
  await Property.init();
  a = await createCompanyAdmin('bkA');
  b = await createCompanyAdmin('bkB');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
  sourceA = (await lookups(tokenA)).sources[0].id;
  projectId = (await api('post', '/projects', tokenA).send({ name: 'Booking Heights', address: { city: 'Mumbai' } })).body.data.id;
  manager = await createLimitedUser(a.company, MANAGER, 'bkmanager', { dataScope: 'company' });
  tManager = await loginAs(app, manager);
});

describe('reserve a unit', () => {
  it('reserves: unit Reserved, booking code, snapshot, profile, booking-amount instalment, totals, audit', async () => {
    const { lead, unit, res } = await fresh();
    expect(res.status).toBe(201);
    const bk = res.body.data;
    expect(bk).toMatchObject({
      status: 'reserved', bookingCode: expect.stringMatching(/^BK-\d{6}$/), agreedPriceMinor: LIST, bookingAmountMinor: 50_000_000,
      leadName: 'Buyer One', agentName: 'Test Admin', paymentStatus: 'pending', dealStage: null, discount: null,
      property: { title: unit.title, unitNumber: unit.unitNumber, projectName: 'Booking Heights', listPriceMinor: LIST },
      totals: { scheduledMinor: 50_000_000, paidMinor: 0, refundedMinor: 0, outstandingMinor: LIST },
    });
    expect(bk.customer).toMatchObject({ name: 'Buyer One' });
    const holdMs = new Date(bk.reservedUntil) - new Date(bk.bookingDate);
    expect(holdMs).toBe(48 * HOUR); // company default hold
    const prop = await Property.findById(unit.id);
    expect(prop).toMatchObject({ status: 'reserved' });
    expect(prop.activeBookingId.toString()).toBe(bk.id);
    expect(await stage(lead.id)).toBe('new'); // reserving does not make a lead Won
    const plan = await instalments(tokenA, bk.id);
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({ title: 'Booking amount', amountMinor: 50_000_000, sequence: 1, status: 'pending' });
    expect((await Lead.findById(lead.id)).customerProfileId).toBeTruthy();
    expect(await AuditLog.countDocuments({ entityId: bk.id, action: 'booking.reserve' })).toBe(1);
  });

  it('reuses the customer profile when the same lead books again, and numbers codes in order', async () => {
    const lead = await newLead();
    const first = (await reserve(tokenA, lead.id, (await newUnit()).id)).body.data;
    const second = (await reserve(tokenA, lead.id, (await newUnit()).id)).body.data;
    expect(second.customer.id).toBe(first.customer.id);
    expect(Number(second.bookingCode.slice(3))).toBe(Number(first.bookingCode.slice(3)) + 1);
  });

  it('honours a custom hold and a zero booking amount (no instalment is created)', async () => {
    const lead = await newLead();
    const res = await reserve(tokenA, lead.id, (await newUnit()).id, { bookingAmountMinor: 0, reservationHours: 6 });
    expect(new Date(res.body.data.reservedUntil) - new Date(res.body.data.bookingDate)).toBe(6 * HOUR);
    expect(await instalments(tokenA, res.body.data.id)).toEqual([]);
  });

  it('validates input and business rules', async () => {
    const lead = await newLead();
    const unit = await newUnit();
    const bad = await api('post', '/bookings', tokenA).send({ leadId: 'x', propertyId: 'y', bookingAmountMinor: -1 });
    expect(bad.status).toBe(422);
    expect(bad.body.details.map((d) => d.path)).toEqual(expect.arrayContaining(['leadId', 'propertyId', 'bookingAmountMinor']));
    expect((await reserve(tokenA, lead.id, unit.id, { bookingAmountMinor: LIST + 1 })).status).toBe(422); // more than the price
    expect((await reserve(tokenA, lead.id, 'c'.repeat(24))).status).toBe(422); // unknown property
    expect((await reserve(tokenA, lead.id, unit.id, { agreedPriceMinor: 10.5 })).status).toBe(422);
    expect((await reserve(tokenA, lead.id, unit.id, { reservationHours: 0 })).status).toBe(422);
  });

  it('refuses unavailable units, archived/closed leads, and other-company data', async () => {
    const unit = await newUnit();
    await api('post', `/properties/${unit.id}/status`, tokenA).send({ status: 'unavailable' });
    const blocked = await reserve(tokenA, (await newLead()).id, unit.id);
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('PROPERTY_UNAVAILABLE');

    const archived = await newLead();
    await api('post', `/leads/${archived.id}/archive`, tokenA);
    expect((await reserve(tokenA, archived.id, (await newUnit()).id)).status).toBe(409);
    const lost = await newLead();
    await api('post', `/leads/${lost.id}/stage`, tokenA).send({ stageKey: 'lost', lostReasonKey: 'other' });
    const closed = await reserve(tokenA, lost.id, (await newUnit()).id);
    expect(closed.status).toBe(409);
    expect(closed.body.code).toBe('LEAD_CLOSED');

    const foreignLead = await newLead(tokenB, (await lookups(tokenB)).sources[0].id);
    expect((await reserve(tokenA, foreignLead.id, (await newUnit()).id)).status).toBe(404);
    const pb = (await api('post', '/projects', tokenB).send({ name: 'B Proj', address: { city: 'Delhi' } })).body.data.id;
    const foreignUnit = await newUnit(tokenB, pb);
    expect((await reserve(tokenA, (await newLead()).id, foreignUnit.id)).status).toBe(422);
  });

  it('lets only one of many simultaneous reservations win the same unit', async () => {
    const unit = await newUnit();
    const leads = await Promise.all(Array.from({ length: 5 }, () => newLead()));
    const results = await Promise.all(leads.map((l) => reserve(tokenA, l.id, unit.id)));
    const codes = results.map((r) => r.status).sort();
    expect(codes).toEqual([201, 409, 409, 409, 409]);
    const winner = results.find((r) => r.status === 201).body.data;
    expect(results.filter((r) => r.status === 409).every((r) => ['PROPERTY_UNAVAILABLE', 'DOUBLE_BOOKING'].includes(r.body.code))).toBe(true);
    expect(await Booking.countDocuments({ propertyId: unit.id, isActive: true })).toBe(1);
    const prop = await Property.findById(unit.id);
    expect(prop.status).toBe('reserved');
    expect(prop.activeBookingId.toString()).toBe(winner.id);
  });

  it('is backed by a database-level guard: a second active booking for a unit cannot be inserted', async () => {
    const { unit, booking } = await fresh();
    const original = await Booking.findById(booking.id);
    const clone = { ...original.toObject(), _id: undefined, bookingCode: 'BK-CLONE1', isActive: true };
    delete clone._id;
    await expect(Booking.create(clone)).rejects.toMatchObject({ code: 11000 });
    expect(await Booking.countDocuments({ propertyId: unit.id })).toBe(1);
  });

  it('requires an approver for large discounts and keeps small ones automatic', async () => {
    const small = await fresh({ agreedPriceMinor: 725_000_000 }); // 3.33%
    expect(small.booking.discount).toMatchObject({ amountMinor: 25_000_000, requiresApproval: false });
    const lead = await newLead();
    const noReason = await reserve(tokenA, lead.id, (await newUnit()).id, { agreedPriceMinor: 700_000_000 }); // 6.67%
    expect(noReason.status).toBe(422);
    expect(noReason.body.details[0].path).toBe('discountReason');
    const big = await reserve(tokenA, lead.id, (await newUnit()).id, { agreedPriceMinor: 700_000_000, discountReason: 'Loyal customer' });
    expect(big.body.data.discount).toMatchObject({ amountMinor: 50_000_000, percent: 6.67, requiresApproval: true, approved: false });
  });

  it('lets agents book for themselves only; managers can pick another agent who is notified', async () => {
    const agent = await createLimitedUser(a.company, AGENT, 'bkagent');
    const tAgent = await loginAs(app, agent);
    const mine = await newLead(tAgent);
    const own = await reserve(tAgent, mine.id, (await newUnit()).id);
    expect(own.status).toBe(201);
    expect(own.body.data.agentId).toBe(agent.user._id.toString());
    expect((await reserve(tAgent, mine.id, (await newUnit()).id, { agentId: a.user._id.toString() })).status).toBe(403);

    const lead = await newLead();
    const assigned = await reserve(tokenA, lead.id, (await newUnit()).id, { agentId: agent.user._id.toString() });
    expect(assigned.body.data.agentName).toBe('User bkagent');
    expect((await Notification.findOne({ userId: agent.user._id, type: 'booking_event' })).title).toContain('New booking');
  });
});

describe('confirm: unit becomes Booked and the lead becomes Won', () => {
  it('confirms a reserved booking', async () => {
    const { lead, unit, booking } = await fresh();
    const res = await api('post', `/bookings/${booking.id}/confirm`, tManager);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'confirmed', dealStage: 'token_received', reservedUntil: null });
    expect(res.body.data.confirmedAt).toBeTruthy();
    expect((await Property.findById(unit.id)).status).toBe('booked');
    const l = await Lead.findById(lead.id);
    expect(l).toMatchObject({ stageKey: 'won', stageCategory: 'won' });
    expect(await AuditLog.countDocuments({ entityId: booking.id, action: 'booking.confirm' })).toBe(1);
    const won = await LeadStageHistory.findOne({ leadId: lead.id, toStageKey: 'won' });
    expect(won).toMatchObject({ via: 'booking', toCategory: 'won' });
    expect(String(won.actorId)).toBe(String(manager.user._id));
  });

  it('is the only way a lead becomes Won: the stage endpoint still refuses', async () => {
    const lead = await newLead();
    const res = await api('post', `/leads/${lead.id}/stage`, tokenA).send({ stageKey: 'won' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('WON_REQUIRES_BOOKING');
    expect(await stage(lead.id)).toBe('new');
  });

  it('only confirms a reserved booking, once', async () => {
    const { booking } = await fresh();
    await api('post', `/bookings/${booking.id}/confirm`, tManager);
    const again = await api('post', `/bookings/${booking.id}/confirm`, tManager);
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('NOT_RESERVED');
  });

  it('cannot confirm while a large discount is unapproved; a different person must approve it', async () => {
    const { booking } = await fresh({ agreedPriceMinor: 700_000_000, discountReason: 'Bulk deal' });
    const blocked = await api('post', `/bookings/${booking.id}/confirm`, tManager);
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('DISCOUNT_NOT_APPROVED');

    // The admin created the booking, so the admin cannot approve their own discount.
    const self = await api('post', `/bookings/${booking.id}/approve-discount`, tokenA);
    expect(self.status).toBe(403);
    expect(self.body.code).toBe('SELF_APPROVAL');

    const ok = await api('post', `/bookings/${booking.id}/approve-discount`, tManager);
    expect(ok.body.data.discount).toMatchObject({ approved: true });
    expect((await api('post', `/bookings/${booking.id}/approve-discount`, tManager)).status).toBe(409);
    expect((await api('post', `/bookings/${booking.id}/confirm`, tManager)).status).toBe(200);
    expect(await AuditLog.countDocuments({ entityId: booking.id, action: 'booking.discount_approve' })).toBe(1);
  });

  it('rejects approving a discount that does not need approval', async () => {
    const { booking } = await fresh();
    expect((await api('post', `/bookings/${booking.id}/approve-discount`, tManager)).body.code).toBe('NO_APPROVAL_NEEDED');
  });

  it('can extend a reservation hold, only while reserved', async () => {
    const { booking } = await fresh();
    const before = new Date(booking.reservedUntil).getTime();
    const res = await api('post', `/bookings/${booking.id}/extend`, tManager).send({ hours: 24 });
    expect(new Date(res.body.data.reservedUntil).getTime()).toBe(before + 24 * HOUR);
    expect((await api('post', `/bookings/${booking.id}/extend`, tManager).send({ hours: 0 })).status).toBe(422);
    await api('post', `/bookings/${booking.id}/confirm`, tManager);
    expect((await api('post', `/bookings/${booking.id}/extend`, tManager).send({ hours: 5 })).status).toBe(409);
  });

  it('needs booking:confirm', async () => {
    const { booking } = await fresh();
    const agent = await createLimitedUser(a.company, AGENT, 'bkconf', { dataScope: 'company' });
    expect((await api('post', `/bookings/${booking.id}/confirm`, await loginAs(app, agent))).status).toBe(403);
  });
});

describe('cancel', () => {
  it('cancels a reserved booking with the cancel permission and releases the unit', async () => {
    const { lead, unit, booking } = await fresh();
    expect((await api('post', `/bookings/${booking.id}/cancel`, tManager).send({})).status).toBe(422);
    const res = await api('post', `/bookings/${booking.id}/cancel`, tManager).send({ reason: 'Customer withdrew' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'cancelled' });
    expect(res.body.data.cancellation).toMatchObject({ reason: 'Customer withdrew', refundStatus: 'not_applicable' });
    const prop = await Property.findById(unit.id);
    expect(prop.status).toBe('available');
    expect(prop.activeBookingId).toBeUndefined();
    expect(await stage(lead.id)).toBe('new');
    expect((await Booking.findById(booking.id)).isActive).toBe(false);
    // The unit can be reserved again straight away.
    expect((await reserve(tokenA, (await newLead()).id, unit.id)).status).toBe(201);
  });

  it('records a refund due when money was already received on a reserved booking', async () => {
    const { booking } = await fresh();
    const plan = await instalments(tokenA, booking.id);
    await pay(tokenA, plan[0].id);
    const res = await api('post', `/bookings/${booking.id}/cancel`, tManager).send({ reason: 'Changed mind' });
    expect(res.body.data.cancellation).toMatchObject({ refundDueMinor: 50_000_000, refundStatus: 'pending' });
  });

  it('cancelling a confirmed booking needs a request and a different approver, and makes the lead Cancelled (not Lost)', async () => {
    const { lead, unit, booking } = await fresh();
    await api('post', `/bookings/${booking.id}/confirm`, tManager);
    expect((await api('post', `/bookings/${booking.id}/cancel`, tManager).send({ reason: 'Direct cancel' })).status).toBe(409); // must go through a request

    const plan = await instalments(tokenA, booking.id);
    await pay(tokenA, plan[0].id);

    expect((await api('post', `/bookings/${booking.id}/cancel-request`, tManager).send({})).status).toBe(422);
    expect((await api('post', `/bookings/${booking.id}/cancel-request`, tManager).send({ reason: 'Loan rejected', refundDueMinor: 90_000_000 })).status).toBe(422); // more than received
    const requested = await api('post', `/bookings/${booking.id}/cancel-request`, tManager).send({ reason: 'Loan rejected' });
    expect(requested.status).toBe(200);
    expect(requested.body.data.cancellation).toMatchObject({ pending: true, refundDueMinor: 50_000_000, reason: 'Loan rejected' });
    expect((await api('post', `/bookings/${booking.id}/cancel-request`, tManager).send({ reason: 'Again please' })).body.code).toBe('ALREADY_REQUESTED');

    // Still confirmed and still holding the unit until approved.
    expect((await Property.findById(unit.id)).status).toBe('booked');
    const self = await api('post', `/bookings/${booking.id}/cancel-approve`, tManager);
    expect(self.status).toBe(403);
    expect(self.body.code).toBe('SELF_APPROVAL');

    const approved = await api('post', `/bookings/${booking.id}/cancel-approve`, tokenA);
    expect(approved.status).toBe(200);
    expect(approved.body.data).toMatchObject({ status: 'cancelled' });
    expect(approved.body.data.cancellation).toMatchObject({ approved: true, refundStatus: 'pending', pending: false });
    expect((await Property.findById(unit.id)).status).toBe('available');
    const l = await Lead.findById(lead.id);
    expect(l).toMatchObject({ stageKey: 'cancelled', stageCategory: 'cancelled' });
    expect(l.stageCategory).not.toBe('lost'); // a cancelled booking is not a lost prospect
    expect(l.lostReasonKey).toBeUndefined();
    expect(await AuditLog.countDocuments({ entityId: booking.id, action: 'booking.cancel_approve' })).toBe(1);
  });

  it('closes the refund loop when the refund is paid out', async () => {
    const { booking } = await fresh();
    await api('post', `/bookings/${booking.id}/confirm`, tManager);
    const plan = await instalments(tokenA, booking.id);
    await pay(tokenA, plan[0].id);
    await api('post', `/bookings/${booking.id}/cancel-request`, tManager).send({ reason: 'Loan rejected' });
    await api('post', `/bookings/${booking.id}/cancel-approve`, tokenA);

    const refund = await api('post', `/payments/${plan[0].id}/transactions`, tokenA).send({
      kind: 'refund', amountMinor: 50_000_000, paidAt: new Date().toISOString(), mode: 'bank_transfer', referenceNo: 'NEFT-9',
    });
    expect(refund.status).toBe(201);
    expect(refund.body.data).toMatchObject({ status: 'refunded', refundedMinor: 50_000_000 });
    const got = (await api('get', `/bookings/${booking.id}`, tokenA)).body.data;
    expect(got.cancellation.refundStatus).toBe('processed');
    expect(got.paymentStatus).toBe('refunded');
    expect(await AuditLog.countDocuments({ entityId: booking.id, action: 'booking.refund_processed' })).toBe(1);
  });

  it('lets an approver reject a cancellation request, leaving the booking confirmed', async () => {
    const { booking } = await fresh();
    await api('post', `/bookings/${booking.id}/confirm`, tManager);
    await api('post', `/bookings/${booking.id}/cancel-request`, tManager).send({ reason: 'Maybe cancel' });
    expect((await api('post', `/bookings/${booking.id}/cancel-reject`, tokenA).send({})).status).toBe(422);
    const res = await api('post', `/bookings/${booking.id}/cancel-reject`, tokenA).send({ reason: 'Customer has reconsidered' });
    expect(res.body.data.status).toBe('confirmed');
    expect(res.body.data.cancellation).toMatchObject({ pending: false, rejectedReason: 'Customer has reconsidered' });
    expect((await api('post', `/bookings/${booking.id}/cancel-approve`, tokenA)).body.code).toBe('NO_REQUEST');
  });
});

describe('expiry job', () => {
  it('expires holds that have run out, frees the unit, notifies the agent, and is idempotent', async () => {
    const { unit, booking } = await fresh();
    await Booking.updateOne({ _id: booking.id }, { $set: { reservedUntil: new Date(Date.now() - HOUR) } });
    const stats = await runBookingJobs();
    expect(stats.expired).toBeGreaterThanOrEqual(1);
    const bk = await Booking.findById(booking.id);
    expect(bk).toMatchObject({ status: 'expired', isActive: false });
    expect(bk.reservedUntil).toBeUndefined();
    const prop = await Property.findById(unit.id);
    expect(prop.status).toBe('available');
    expect(prop.activeBookingId).toBeUndefined();
    expect((await runBookingJobs()).expired).toBe(0);
    expect(await AuditLog.countDocuments({ entityId: booking.id, action: 'booking.expire' })).toBe(1);
    expect(await Notification.countDocuments({ userId: a.user._id, title: `Reservation expired: ${booking.bookingCode}` })).toBe(1);
    expect((await reserve(tokenA, (await newLead()).id, unit.id)).status).toBe(201); // back on the market
  });

  it('leaves live holds and confirmed bookings alone', async () => {
    const live = await fresh();
    const confirmed = await fresh();
    await api('post', `/bookings/${confirmed.booking.id}/confirm`, tManager);
    await Booking.updateOne({ _id: confirmed.booking.id }, { $set: { reservedUntil: new Date(Date.now() - HOUR) } }); // stale field must not matter
    await runBookingJobs();
    expect((await Booking.findById(live.booking.id)).status).toBe('reserved');
    expect((await Booking.findById(confirmed.booking.id)).status).toBe('confirmed');
    expect((await Property.findById(confirmed.unit.id)).status).toBe('booked');
  });

  it('does not free a unit that a newer booking now holds, and notes money owed', async () => {
    const { unit, booking } = await fresh();
    const plan = await instalments(tokenA, booking.id);
    await pay(tokenA, plan[0].id);
    await Booking.updateOne({ _id: booking.id }, { $set: { reservedUntil: new Date(Date.now() - HOUR) } });
    // Simulate the unit having moved on to a different booking.
    const other = new Booking()._id;
    await Property.updateOne({ _id: unit.id }, { $set: { activeBookingId: other } });
    await runBookingJobs();
    expect((await Property.findById(unit.id)).status).toBe('reserved');
    const bk = await Booking.findById(booking.id);
    expect(bk.status).toBe('expired');
    expect(bk.cancellation).toMatchObject({ refundDueMinor: 50_000_000, refundStatus: 'pending' });
  });
});

describe('verification and deal stages', () => {
  it('moves one step at a time, and closing needs verification and settled instalments', async () => {
    const { unit, booking } = await fresh();
    const stageCall = (dealStage, t = tManager) => api('post', `/bookings/${booking.id}/deal-stage`, t).send({ dealStage });
    expect((await stageCall('agreement_pending')).body.code).toBe('NOT_CONFIRMED'); // not confirmed yet
    await api('post', `/bookings/${booking.id}/confirm`, tManager);

    const skip = await stageCall('registered');
    expect(skip.status).toBe(409);
    expect(skip.body.code).toBe('INVALID_DEAL_STAGE');
    for (const s of ['agreement_pending', 'agreement_signed', 'registration_pending', 'registered']) {
      expect((await stageCall(s)).body.data.dealStage).toBe(s);
    }

    const unpaid = await stageCall('closed');
    expect(unpaid.status).toBe(409);
    expect(unpaid.body.code).toBe('PAYMENTS_OUTSTANDING');
    const plan = await instalments(tokenA, booking.id);
    await pay(tokenA, plan[0].id);

    const unverified = await stageCall('closed');
    expect(unverified.body.code).toBe('NOT_VERIFIED');
    const half = await api('patch', `/bookings/${booking.id}/verification`, tManager).send({ agreementStatus: 'verified' });
    expect(half.body.data.verification).toMatchObject({ agreementStatus: 'verified', documentsStatus: 'pending', verifiedAt: null });
    expect((await stageCall('closed')).body.code).toBe('NOT_VERIFIED');
    const full = await api('patch', `/bookings/${booking.id}/verification`, tManager).send({ documentsStatus: 'verified', notes: 'All originals seen' });
    expect(full.body.data.verification.verifiedAt).toBeTruthy();

    const closed = await stageCall('closed');
    expect(closed.body.data).toMatchObject({ dealStage: 'closed', status: 'confirmed' });
    expect(closed.body.data.dealClosedAt).toBeTruthy();
    expect((await Property.findById(unit.id)).status).toBe('sold');
    expect((await stageCall('closed')).body.code).toBe('INVALID_DEAL_STAGE');
    expect(await AuditLog.countDocuments({ entityId: booking.id, action: 'booking.close' })).toBe(1);
  });

  it('closing also needs a payment plan, and waiving settles an instalment', async () => {
    const { booking } = await fresh({ bookingAmountMinor: 0 });
    await api('post', `/bookings/${booking.id}/confirm`, tManager);
    for (const s of ['agreement_pending', 'agreement_signed', 'registration_pending', 'registered']) {
      await api('post', `/bookings/${booking.id}/deal-stage`, tManager).send({ dealStage: s });
    }
    await api('patch', `/bookings/${booking.id}/verification`, tManager).send({ agreementStatus: 'verified', documentsStatus: 'verified' });
    expect((await api('post', `/bookings/${booking.id}/deal-stage`, tManager).send({ dealStage: 'closed' })).body.code).toBe('PAYMENTS_OUTSTANDING'); // no plan yet

    const line = (await api('post', `/bookings/${booking.id}/payments`, tManager).send({ title: 'Balance', amountMinor: 100_000_000, dueDate: new Date().toISOString() })).body.data;
    expect((await api('post', `/bookings/${booking.id}/deal-stage`, tManager).send({ dealStage: 'closed' })).body.code).toBe('PAYMENTS_OUTSTANDING');
    await api('post', `/payments/${line.id}/waive`, tManager).send({ reason: 'Settled in kind' });
    expect((await api('post', `/bookings/${booking.id}/deal-stage`, tManager).send({ dealStage: 'closed' })).status).toBe(200);
  });

  it('does not allow verification on a closed-out booking', async () => {
    const { booking } = await fresh();
    await api('post', `/bookings/${booking.id}/cancel`, tManager).send({ reason: 'Not proceeding' });
    expect((await api('patch', `/bookings/${booking.id}/verification`, tManager).send({ agreementStatus: 'verified' })).status).toBe(409);
    expect((await api('patch', `/bookings/${booking.id}/verification`, tManager).send({})).status).toBe(422);
  });
});

describe('list, summary and access', () => {
  let c;
  let tokenC;
  let agent;
  let tAgent;
  let owned;
  let others;

  beforeAll(async () => {
    c = await createCompanyAdmin('bkList');
    tokenC = await loginAs(app, c);
    const src = (await lookups(tokenC)).sources[0].id;
    const proj = (await api('post', '/projects', tokenC).send({ name: 'List Heights', address: { city: 'Goa' } })).body.data.id;
    const team = await Team.create({ companyId: c.company._id, name: 'Book Team' });
    agent = await createLimitedUser(c.company, AGENT, 'bklist', { dataScope: 'own', teamId: team._id });
    tAgent = await loginAs(app, agent);

    const make = async (t, over = {}) => {
      const lead = await newLead(t, src);
      const unit = await newUnit(tokenC, proj);
      return (await reserve(t, lead.id, unit.id, over)).body.data;
    };
    owned = await make(tAgent);
    others = [await make(tokenC), await make(tokenC, { agreedPriceMinor: 700_000_000, discountReason: 'Big' })];
    const confirmed = await make(tokenC);
    await api('post', `/bookings/${confirmed.id}/confirm`, tokenC);
  });

  it('lists with filters, search and pagination', async () => {
    const all = await api('get', '/bookings?limit=2&page=2', tokenC);
    expect(all.body.meta).toMatchObject({ page: 2, limit: 2, total: 4 });
    expect((await api('get', '/bookings?status=confirmed', tokenC)).body.meta.total).toBe(1);
    expect((await api('get', '/bookings?status=reserved', tokenC)).body.meta.total).toBe(3);
    expect((await api('get', `/bookings?search=${owned.bookingCode}`, tokenC)).body.data.map((x) => x.id)).toEqual([owned.id]);
    expect((await api('get', `/bookings?agentId=${agent.user._id}`, tokenC)).body.data.map((x) => x.id)).toEqual([owned.id]);
    expect((await api('get', '/bookings?pendingApproval=true', tokenC)).body.data.map((x) => x.id)).toEqual([others[1].id]);
    expect((await api('get', '/bookings?paymentStatus=paid', tokenC)).body.meta.total).toBe(0);
    expect((await api('get', '/bookings?status=nope', tokenC)).status).toBe(422);
    expect((await api('get', `/bookings?leadId=${owned.leadId}`, tokenC)).body.meta.total).toBe(1);
    const future = new Date(Date.now() + 10 * 24 * HOUR).toISOString();
    expect((await api('get', `/bookings?from=${encodeURIComponent(future)}`, tokenC)).body.meta.total).toBe(0);
  });

  it('summarises counts, expiring holds and pending approvals', async () => {
    const s = (await api('get', '/bookings/summary', tokenC)).body.data;
    expect(s.counts).toEqual({ reserved: 3, confirmed: 1, cancelled: 0, expired: 0 });
    expect(s.pendingDiscountApprovals).toBe(1);
    expect(s.pendingCancellations).toBe(0);
    expect(s.confirmedValueMinor).toBe(LIST);
    expect(s.expiringIn24h).toBe(0);
    await Booking.updateOne({ _id: others[0].id }, { $set: { reservedUntil: new Date(Date.now() + 2 * HOUR) } });
    expect((await api('get', '/bookings/summary', tokenC)).body.data.expiringIn24h).toBe(1);
  });

  it('limits agents to their own bookings and isolates companies', async () => {
    expect((await api('get', '/bookings', tAgent)).body.data.map((x) => x.id)).toEqual([owned.id]);
    expect((await api('get', `/bookings/${others[0].id}`, tAgent)).status).toBe(404);
    expect((await api('post', `/bookings/${others[0].id}/confirm`, tAgent)).status).toBe(403);
    expect((await api('get', `/bookings/${owned.id}`, tokenB)).status).toBe(404);
    expect((await api('post', `/bookings/${owned.id}/confirm`, tokenB)).status).toBe(404);
    expect((await api('get', '/bookings?search=BK-', tokenB)).body.data.every((x) => x.id !== owned.id)).toBe(true);
    expect((await api('get', `/bookings/${owned.id}/payments`, tokenB)).status).toBe(404);
  });

  it('masks restricted contact details on the customer', async () => {
    const restricted = await createLimitedUser(c.company, AGENT, 'bkmask', { dataScope: 'company', restrictedFields: ['lead.phone', 'lead.email'] });
    const got = (await api('get', `/bookings/${owned.id}`, await loginAs(app, restricted))).body.data;
    expect(got.customer.phone).toContain('•');
    expect(got.customer.email).toBeNull();
    expect((await api('get', `/bookings/${owned.id}`, tokenC)).body.data.customer.phone).not.toContain('•');
  });

  it('requires the right permissions', async () => {
    const none = await createLimitedUser(c.company, ['lead:view'], 'bknone');
    const t = await loginAs(app, none);
    expect((await api('get', '/bookings', t)).status).toBe(403);
    expect((await api('post', '/bookings', t).send({ leadId: owned.leadId, propertyId: owned.propertyId })).status).toBe(403);
    expect((await request(app).get('/api/v1/bookings')).status).toBe(401);
  });
});

describe('Part 12: edit, deal history and documents', () => {
  const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
  const upload = (t, id, name, buf = PDF) => api('post', `/bookings/${id}/documents`, t).attach('file', buf, { filename: name, contentType: 'application/pdf' }).field('caption', 'Signed agreement');

  it('edits notes and the agent of an open booking, moving its instalments to the new agent', async () => {
    const { booking } = await fresh();
    const res = await api('patch', `/bookings/${booking.id}`, tokenA).send({ notes: 'Wants parking', agentId: manager.user._id.toString() });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ notes: 'Wants parking', agentId: manager.user._id.toString() });
    expect((await Payment.find({ bookingId: booking.id })).every((p) => p.agentId.equals(manager.user._id))).toBe(true);
    expect((await api('patch', `/bookings/${booking.id}`, tokenA).send({})).status).toBe(422);
    expect((await api('patch', `/bookings/${booking.id}`, tokenA).send({ agentId: b.user._id.toString() })).status).toBe(422); // other company
    expect((await api('patch', `/bookings/${booking.id}`, tokenB).send({ notes: 'x' })).status).toBe(404);
  });

  it('refuses edits from people without booking:create or lead:assign, and on a cancelled booking', async () => {
    const { booking } = await fresh();
    expect((await api('patch', `/bookings/${booking.id}`, tManager).send({ notes: 'x' })).status).toBe(403);
    const agent = await createLimitedUser(a.company, AGENT, 'bkeditor', { dataScope: 'company' });
    const tAgent = await loginAs(app, agent);
    expect((await api('patch', `/bookings/${booking.id}`, tAgent).send({ agentId: manager.user._id.toString() })).status).toBe(403);
    await api('post', `/bookings/${booking.id}/cancel`, tokenA).send({ reason: 'Buyer left' });
    const res = await api('patch', `/bookings/${booking.id}`, tokenA).send({ notes: 'late' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('BOOKING_NOT_ACTIVE');
  });

  it('keeps a deal history of booking events and payments, newest first, and keeps it after cancellation', async () => {
    const { booking } = await fresh();
    const [line] = await instalments(tokenA, booking.id);
    await api('patch', `/bookings/${booking.id}`, tokenA).send({ notes: 'Edited' });
    await pay(tokenA, line.id);
    await api('post', `/bookings/${booking.id}/cancel`, tokenA).send({ reason: 'Buyer left' });

    const res = await api('get', `/bookings/${booking.id}/history`, tokenA);
    expect(res.status).toBe(200);
    const actions = res.body.data.map((e) => e.action);
    expect(actions).toEqual(expect.arrayContaining(['booking.reserve', 'booking.update', 'payment.record', 'booking.cancel']));
    expect(actions.indexOf('booking.cancel')).toBeLessThan(actions.indexOf('booking.reserve')); // newest first
    expect(res.body.data[0]).toMatchObject({ summary: expect.any(String), actorName: 'Test Admin' });
    expect((await api('get', `/bookings/${booking.id}/history`, tokenB)).status).toBe(404);
  });

  it('attaches, lists, downloads and removes booking documents, with scope and content checks', async () => {
    const { booking } = await fresh();
    const up = await upload(tokenA, booking.id, 'agreement.pdf');
    expect(up.status).toBe(201);
    expect(up.body.data).toMatchObject({ kind: 'booking_document', mimeType: 'application/pdf', name: 'agreement.pdf', caption: 'Signed agreement' });
    const list = await api('get', `/bookings/${booking.id}/documents`, tokenA);
    expect(list.body.data.map((d) => d.id)).toEqual([up.body.data.id]);
    const file = await api('get', `/bookings/${booking.id}/documents/${up.body.data.id}/file`, tokenA);
    expect(file.status).toBe(200);
    expect(file.headers['x-content-type-options']).toBe('nosniff');

    expect((await upload(tokenA, booking.id, 'fake.pdf', Buffer.from('not a pdf'))).body.code).toBe('FILE_CONTENT_MISMATCH');
    expect((await api('post', `/bookings/${booking.id}/documents`, tokenA).attach('file', Buffer.from('MZ'), { filename: 'run.exe' })).body.code).toBe('FILE_TYPE_NOT_ALLOWED');
    expect((await api('get', `/bookings/${booking.id}/documents`, tokenB)).status).toBe(404); // another company
    expect((await api('post', `/bookings/${booking.id}/documents`, tManager).attach('file', PDF, { filename: 'a.pdf' })).status).toBe(403); // manager cannot change
    expect((await api('get', `/bookings/${booking.id}/documents`, tManager)).status).toBe(200); // but can view
    expect((await api('delete', `/bookings/${booking.id}/documents/${up.body.data.id}`, tokenA)).status).toBe(200);
    expect((await api('get', `/bookings/${booking.id}/documents`, tokenA)).body.data).toEqual([]);
  });
});
