// Part 18 data-integrity tests for payments: the same submission twice, instalments added at the same moment, and a
// waiver racing a payment. Whatever order the requests land in, money and history must stay consistent.
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { AuditLog } from '../src/modules/audit-logs/audit-log.model.js';
import { Payment } from '../src/modules/payments/payment.model.js';
import { bearer, createCompanyAdmin, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));

const PRICE = 600_000_000;
const DAY = 86_400_000;
let seq = 0;
const phone = () => `91${String(80000000 + (seq += 1)).padStart(8, '0')}`;

let a;
let tokenA;
let sourceA;
let projectId;

const newBooking = async () => {
  const lead = (await api('post', '/leads', tokenA).send({ name: 'Racer', phone: phone(), sourceId: sourceA })).body.data;
  const unit = (await api('post', '/properties', tokenA).send({ projectId, unitNumber: `C-${(seq += 1)}`, title: `Race Unit ${seq}`, type: 'apartment', priceMinor: PRICE })).body.data;
  return (await api('post', '/bookings', tokenA).send({ leadId: lead.id, propertyId: unit.id, bookingAmountMinor: 100_000_000 })).body.data;
};
const firstLine = async (bookingId) => (await api('get', `/bookings/${bookingId}/payments`, tokenA)).body.data[0];
const addLine = (bookingId, over = {}) => api('post', `/bookings/${bookingId}/payments`, tokenA).send({ title: 'Extra', amountMinor: 50_000_000, dueDate: new Date(Date.now() + 30 * DAY).toISOString(), ...over });
const pay = (paymentId, over = {}) => api('post', `/payments/${paymentId}/transactions`, tokenA).send({ amountMinor: 40_000_000, paidAt: new Date().toISOString(), mode: 'upi', referenceNo: `UPI-${(seq += 1)}`, ...over });

beforeAll(async () => {
  await Payment.init();
  a = await createCompanyAdmin('payRace');
  tokenA = await loginAs(app, a);
  sourceA = (await api('get', '/settings/lookups', tokenA)).body.data.sources[0].id;
  projectId = (await api('post', '/projects', tokenA).send({ name: 'Race Heights', address: { city: 'Pune' } })).body.data.id;
});

describe('the same payment submitted more than once', () => {
  it('records once when a double-click sends the same key twice in a row', async () => {
    const bk = await newBooking();
    const line = await firstLine(bk.id);
    const key = `key-${Date.now()}-a`;
    const first = await pay(line.id, { idempotencyKey: key });
    const again = await pay(line.id, { idempotencyKey: key });
    expect(first.status).toBe(201);
    expect(again.status).toBe(201); // the repeat is answered with what was recorded
    const stored = await Payment.findById(line.id);
    expect(stored.transactions).toHaveLength(1);
    expect(stored.paidMinor).toBe(40_000_000);
  });

  it('records once when the same key arrives at the same moment', async () => {
    const bk = await newBooking();
    const line = await firstLine(bk.id);
    const key = `key-${Date.now()}-b`;
    const results = await Promise.all([pay(line.id, { idempotencyKey: key }), pay(line.id, { idempotencyKey: key }), pay(line.id, { idempotencyKey: key })]);
    for (const r of results) expect([201, 409]).toContain(r.status);
    expect(results.some((r) => r.status === 201)).toBe(true);
    const stored = await Payment.findById(line.id);
    expect(stored.transactions).toHaveLength(1);
    expect(stored.paidMinor).toBe(40_000_000);
  });

  it('still records two different payments that carry different keys', async () => {
    const bk = await newBooking();
    const line = await firstLine(bk.id);
    expect((await pay(line.id, { idempotencyKey: `key-${Date.now()}-c1` })).status).toBe(201);
    expect((await pay(line.id, { idempotencyKey: `key-${Date.now()}-c2` })).status).toBe(201);
    const stored = await Payment.findById(line.id);
    expect(stored.transactions).toHaveLength(2);
    expect(stored.paidMinor).toBe(80_000_000);
    // receipt numbers are unique and none was reused
    expect(new Set(stored.transactions.map((t) => t.receiptNo)).size).toBe(2);
  });

  it('refuses to reuse a key for a different instalment', async () => {
    const bk = await newBooking();
    const line = await firstLine(bk.id);
    const other = (await addLine(bk.id)).body.data;
    const key = `key-${Date.now()}-d`;
    expect((await pay(line.id, { idempotencyKey: key })).status).toBe(201);
    const clash = await pay(other.id, { idempotencyKey: key });
    expect(clash.status).toBe(409);
    expect((await Payment.findById(other.id)).transactions).toHaveLength(0);
  });
});

describe('instalments added at the same moment', () => {
  it('gives every new line its own sequence number', async () => {
    const bk = await newBooking();
    const results = await Promise.all([1, 2, 3, 4].map((n) => addLine(bk.id, { title: `Line ${n}` })));
    const created = results.filter((r) => r.status === 201);
    expect(created.length).toBeGreaterThan(0);
    for (const r of results) expect([201, 409, 422]).toContain(r.status); // never a raw 500
    const lines = await Payment.find({ bookingId: bk.id });
    const sequences = lines.map((l) => l.sequence);
    expect(new Set(sequences).size).toBe(sequences.length);
    expect(lines).toHaveLength(1 + created.length);
  });

  it('never lets simultaneous additions exceed the agreed price', async () => {
    const bk = await newBooking(); // 100M is already planned of 600M
    const results = await Promise.all([addLine(bk.id, { amountMinor: 300_000_000 }), addLine(bk.id, { amountMinor: 300_000_000 })]);
    for (const r of results) expect([201, 409, 422]).toContain(r.status);
    expect(results.filter((r) => r.status === 201).length).toBeLessThanOrEqual(1);
    const lines = await Payment.find({ bookingId: bk.id });
    expect(lines.reduce((sum, l) => sum + l.amountMinor, 0)).toBeLessThanOrEqual(PRICE);
  });
});

describe('a waiver racing a payment', () => {
  it('never loses money or records an amount that no longer matches the balance', async () => {
    const bk = await newBooking();
    const line = await firstLine(bk.id);
    const [waive, paid] = await Promise.all([
      api('post', `/payments/${line.id}/waive`, tokenA).send({ reason: 'Goodwill discount' }),
      pay(line.id, { idempotencyKey: `key-${Date.now()}-w` }),
    ]);
    for (const r of [waive, paid]) expect([200, 201, 409, 422]).toContain(r.status);
    const stored = await Payment.findById(line.id);
    const live = stored.transactions.filter((t) => !t.voided).reduce((sum, t) => sum + (t.kind === 'payment' ? t.amountMinor : -t.amountMinor), 0);
    expect(stored.paidMinor - stored.refundedMinor).toBe(live); // the stored totals match the transaction history
    if (waive.status === 200) {
      expect(stored.waived?.at).toBeTruthy();
      const entry = await AuditLog.findOne({ entityId: stored._id, action: 'payment.waive' });
      // the waived amount written to the audit trail is the balance that existed when the waiver was applied
      expect(entry.meta.amountMinor).toBe(stored.amountMinor - (stored.paidMinor - stored.refundedMinor));
    } else {
      expect(stored.waived?.at).toBeFalsy();
    }
  });

  it('refuses a payment on an instalment that is already waived', async () => {
    const bk = await newBooking();
    const line = await firstLine(bk.id);
    expect((await api('post', `/payments/${line.id}/waive`, tokenA).send({ reason: 'Agreed with the builder' })).status).toBe(200);
    expect((await pay(line.id)).status).toBe(409);
    expect((await Payment.findById(line.id)).transactions).toHaveLength(0);
  });
});
