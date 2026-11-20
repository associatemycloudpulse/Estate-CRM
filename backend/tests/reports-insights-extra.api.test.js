import mongoose from 'mongoose';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { FollowUp } from '../src/modules/follow-ups/follow-up.model.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { Payment } from '../src/modules/payments/payment.model.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));
const oid = () => new mongoose.Types.ObjectId();
const DAY = 86_400_000;

let a;
let b;
let tokenA;
let tokenB;
let sourceA;
let seq = 0;
const phone = () => `92${String(60000000 + (seq += 1)).padStart(8, '0')}`;

const makeLead = async (token, over = {}) =>
  (await api('post', '/leads', token).send({ name: 'Insight Extra', phone: phone(), sourceId: sourceA, ...over })).body.data;
const instalment = (company, over = {}) => ({
  companyId: company._id,
  bookingId: oid(),
  sequence: 1,
  title: 'Instalment',
  amountMinor: 100_000,
  dueDate: new Date(Date.now() - 2 * DAY),
  ...over,
});
const txn = (daysAgo, amountMinor, kind = 'payment', extra = {}) => ({ kind, amountMinor, paidAt: new Date(Date.now() - daysAgo * DAY), mode: 'upi', ...extra });

beforeAll(async () => {
  a = await createCompanyAdmin('insxA');
  b = await createCompanyAdmin('insxB');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
  sourceA = (await api('get', '/settings/lookups', tokenA)).body.data.sources[0].id;
});

describe('revenue over time', () => {
  it('adds up payments per day, takes refunds off, ignores voided money and money outside the range', async () => {
    await Payment.create([
      instalment(a.company, { sequence: 1, paidMinor: 80_000, transactions: [txn(1, 50_000), txn(1, 30_000), txn(3, 5_000, 'refund'), txn(2, 9_999, 'payment', { voided: true })] }),
      instalment(a.company, { sequence: 2, paidMinor: 10_000, transactions: [txn(40, 10_000)] }), // outside a 7-day range
    ]);
    const res = await api('get', '/reports/insights?from=' + new Date(Date.now() - 7 * DAY).toISOString().slice(0, 10), tokenA);
    expect(res.status).toBe(200);
    const revenue = res.body.data.revenue;
    expect(revenue.bucket).toBe('day');
    expect(revenue.series.length).toBeGreaterThanOrEqual(7);
    expect(revenue.totalMinor).toBe(50_000 + 30_000 - 5_000); // voided and out-of-range money is not counted
    const days = revenue.series.filter((p) => p.amountMinor !== 0);
    expect(days.map((p) => p.amountMinor).sort((x, y) => x - y)).toEqual([-5_000, 80_000]);
    expect(revenue.series.every((p) => /^\d{4}-\d{2}-\d{2}$/.test(p.key))).toBe(true);
  });

  it('switches to one point per month for a long range, zero-filled', async () => {
    const from = new Date(Date.now() - 200 * DAY).toISOString().slice(0, 10);
    const revenue = (await api('get', `/reports/insights?from=${from}`, tokenA)).body.data.revenue;
    expect(revenue.bucket).toBe('month');
    expect(revenue.series.length).toBeGreaterThanOrEqual(6);
    expect(revenue.series.every((p) => /^\d{4}-\d{2}$/.test(p.key))).toBe(true);
    expect(revenue.totalMinor).toBe(50_000 + 30_000 - 5_000 + 10_000); // the 40-day-old payment is inside this range
  });

  it('is hidden (null, not zero) from people who cannot view payments, and never shows another company’s money', async () => {
    const agent = await createLimitedUser(a.company, ['lead:view', 'report:view', 'followup:view'], 'insxagent', { dataScope: 'company' });
    const res = await api('get', '/reports/insights', await loginAs(app, agent));
    expect(res.status).toBe(200);
    expect(res.body.data.revenue).toBeNull();
    expect(res.body.data.targets.collection).toBeNull();
    const other = (await api('get', '/reports/insights', tokenB)).body.data;
    expect(other.revenue.totalMinor).toBe(0);
  });

  it('shows an agent with own-data scope only the money of their own bookings', async () => {
    const agent = await createLimitedUser(a.company, ['lead:view', 'report:view', 'payment:view'], 'insxown');
    await Payment.create(instalment(a.company, { sequence: 3, agentId: agent.user._id, paidMinor: 7_000, transactions: [txn(1, 7_000)] }));
    const own = (await api('get', '/reports/insights', await loginAs(app, agent))).body.data.revenue;
    expect(own.totalMinor).toBe(7_000);
  });
});

describe('target achievement', () => {
  it('measures collection against what was due in the period, capped at each instalment’s own amount', async () => {
    const fresh = await createCompanyAdmin('insxC');
    const token = await loginAs(app, fresh);
    await Payment.create([
      instalment(fresh.company, { sequence: 1, amountMinor: 100_000, paidMinor: 100_000 }), // fully paid
      instalment(fresh.company, { sequence: 2, amountMinor: 100_000, paidMinor: 150_000 }), // overpaid: counts for 100 000 only
      instalment(fresh.company, { sequence: 3, amountMinor: 200_000, paidMinor: 50_000, refundedMinor: 10_000 }), // 40 000 net
      instalment(fresh.company, { sequence: 4, amountMinor: 999_000, paidMinor: 0, waived: { at: new Date() } }), // waived: not a target
      instalment(fresh.company, { sequence: 5, amountMinor: 500_000, dueDate: new Date(Date.now() + 40 * DAY) }), // due after the range
    ]);
    const targets = (await api('get', '/reports/insights', token)).body.data.targets;
    expect(targets.collection).toMatchObject({ target: 400_000, achieved: 240_000, percent: 60, count: 3 });
  });

  it('measures follow-ups done against follow-ups due, leaving cancelled ones out, and has no percentage when nothing was due', async () => {
    const fresh = await createCompanyAdmin('insxD');
    const token = await loginAs(app, fresh);
    expect((await api('get', '/reports/insights', token)).body.data.targets.followUps).toEqual({ target: 0, achieved: 0, percent: null });
    const lead = (await api('post', '/leads', token).send({ name: 'FU Lead', phone: phone(), sourceId: (await api('get', '/settings/lookups', token)).body.data.sources[0].id })).body.data;
    const base = { companyId: fresh.company._id, leadId: lead.id, ownerId: fresh.user._id, title: 'Call', type: 'call' };
    await FollowUp.create([
      { ...base, dueAt: new Date(Date.now() - DAY), status: 'completed', completedAt: new Date() },
      { ...base, dueAt: new Date(Date.now() - 2 * DAY), status: 'completed', completedAt: new Date() },
      { ...base, dueAt: new Date(Date.now() - 3 * DAY), status: 'pending' },
      { ...base, dueAt: new Date(Date.now() - 4 * DAY), status: 'cancelled' },
    ]);
    const t = (await api('get', '/reports/insights', token)).body.data.targets;
    expect(t.followUps).toEqual({ target: 3, achieved: 2, percent: 66.7 });
    expect(t.siteVisits).toEqual({ target: 0, achieved: 0, percent: null });
  });
});

describe('follow-up activity', () => {
  it('counts follow-ups by weekday (Monday first) and 3-hour slot, with how many were completed', async () => {
    const fresh = await createCompanyAdmin('insxE');
    const token = await loginAs(app, fresh);
    const lead = (await api('post', '/leads', token).send({ name: 'Heat Lead', phone: phone(), sourceId: (await api('get', '/settings/lookups', token)).body.data.sources[0].id })).body.data;
    const base = { companyId: fresh.company._id, leadId: lead.id, ownerId: fresh.user._id, title: 'Call', type: 'call' };
    // 10:30 and 11:00 India time on a known Wednesday fall in the 09-12 slot; 15:00 falls in the 15-18 slot.
    const wed = (h, m) => new Date(Date.UTC(2026, 10, 18, h - 5, m - 30)); // 18 Nov 2026 is a Wednesday; IST = UTC+5:30
    await FollowUp.create([
      { ...base, dueAt: wed(10, 30), status: 'completed', completedAt: new Date() },
      { ...base, dueAt: wed(11, 0), status: 'pending' },
      { ...base, dueAt: wed(15, 0), status: 'pending' },
    ]);
    const res = await api('get', '/reports/insights?from=2026-11-16&to=2026-11-22', token);
    const heat = res.body.data.followUpActivity;
    expect(heat).toMatchObject({ slotHours: 3, total: 3, completed: 1 });
    expect(heat.cells.find((c) => c.day === 2 && c.slot === 3)).toEqual({ day: 2, slot: 3, total: 2, completed: 1 }); // Wednesday = 2 (Monday = 0), 09-12 = slot 3
    expect(heat.cells.find((c) => c.day === 2 && c.slot === 5)).toEqual({ day: 2, slot: 5, total: 1, completed: 0 });
    expect(heat.cells).toHaveLength(2);
  });

  it('only counts follow-ups the person may see', async () => {
    const agent = await createLimitedUser(a.company, ['lead:view', 'report:view', 'followup:view'], 'insxfu');
    const res = await api('get', '/reports/insights', await loginAs(app, agent));
    expect(res.body.data.followUpActivity.total).toBe(0); // own scope, and none of the follow-ups above are theirs
  });
});

describe('leads by location', () => {
  it('groups the same city written differently, ranks by count, and counts leads with no city', async () => {
    const fresh = await createCompanyAdmin('insxF');
    const token = await loginAs(app, fresh);
    const source = (await api('get', '/settings/lookups', token)).body.data.sources[0].id;
    const add = (city) => api('post', '/leads', token).send({ name: `Loc ${(seq += 1)}`, phone: phone(), sourceId: source, ...(city ? { location: { city } } : {}) });
    for (const city of ['Pune', 'pune ', 'PUNE', 'Mumbai', 'Mumbai', 'Nagpur', undefined]) expect((await add(city)).status).toBe(201);
    const loc = (await api('get', '/reports/insights', token)).body.data.locations;
    expect(loc.items.map((i) => [i.name.toLowerCase(), i.count])).toEqual([['pune', 3], ['mumbai', 2], ['nagpur', 1]]);
    expect(loc).toMatchObject({ unspecified: 1, total: 7, otherLocations: 0, otherCount: 0 });
  });

  it('keeps the top locations and rolls the rest into one count', async () => {
    const fresh = await createCompanyAdmin('insxG');
    const token = await loginAs(app, fresh);
    const source = (await api('get', '/settings/lookups', token)).body.data.sources[0].id;
    for (let i = 0; i < 14; i += 1) await api('post', '/leads', token).send({ name: `City ${i}`, phone: phone(), sourceId: source, location: { city: `City${String(i).padStart(2, '0')}` } });
    const loc = (await api('get', '/reports/insights', token)).body.data.locations;
    expect(loc.items).toHaveLength(12);
    expect(loc).toMatchObject({ otherLocations: 2, otherCount: 2, total: 14 });
  });

  it('does not include archived leads or another company’s leads', async () => {
    const fresh = await createCompanyAdmin('insxH');
    const token = await loginAs(app, fresh);
    const source = (await api('get', '/settings/lookups', token)).body.data.sources[0].id;
    const kept = (await api('post', '/leads', token).send({ name: 'Kept', phone: phone(), sourceId: source, location: { city: 'Goa' } })).body.data;
    const archived = (await api('post', '/leads', token).send({ name: 'Archived', phone: phone(), sourceId: source, location: { city: 'Goa' } })).body.data;
    await Lead.updateOne({ _id: archived.id }, { $set: { archivedAt: new Date() } });
    expect(kept.id).toBeTruthy();
    const loc = (await api('get', '/reports/insights', token)).body.data.locations;
    expect(loc.items).toEqual([{ name: 'Goa', count: 1, won: 0 }]);
  });
});

describe('access and input', () => {
  it('needs a login and the report permission', async () => {
    expect((await request(app).get('/api/v1/reports/insights')).status).toBe(401);
    const none = await createLimitedUser(a.company, ['lead:view'], 'insxnone');
    expect((await api('get', '/reports/insights', await loginAs(app, none))).status).toBe(403);
  });

  it('rejects a backwards or over-long range like the other reports do', async () => {
    expect((await api('get', '/reports/insights?from=2026-03-10&to=2026-03-01', tokenA)).status).toBe(422);
    expect((await api('get', '/reports/insights?from=2024-01-01&to=2026-01-01', tokenA)).status).toBe(422);
  });

  it('returns every section with an empty, well-formed shape for a company with no data', async () => {
    const fresh = await createCompanyAdmin('insxI');
    const data = (await api('get', '/reports/insights', await loginAs(app, fresh))).body.data;
    expect(data.revenue.totalMinor).toBe(0);
    expect(data.followUpActivity).toMatchObject({ total: 0, cells: [] });
    expect(data.locations).toMatchObject({ items: [], total: 0 });
    expect(data.targets.collection).toMatchObject({ target: 0, percent: null });
  });
});
