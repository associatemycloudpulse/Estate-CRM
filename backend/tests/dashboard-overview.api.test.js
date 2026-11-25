import mongoose from 'mongoose';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { Booking } from '../src/modules/bookings/booking.model.js';
import { bucketFor, compare, dayKeys, localParts, monthKeys, resolvePeriod, zonedStart } from '../src/modules/dashboard/dashboard-period.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { SiteVisit } from '../src/modules/site-visits/site-visit.model.js';
import { Team } from '../src/modules/teams/team.model.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));

/* ------------------------------------------------------------------ period maths */

const IST = 'Asia/Kolkata';
const iso = (d) => d.toISOString();

describe('dashboard periods', () => {
  // Wednesday 18 Nov 2026, 15:30 in Kolkata.
  const now = new Date('2026-11-18T10:00:00Z');

  it('finds the start of a local day in any time zone, including across daylight saving', () => {
    expect(iso(zonedStart(2026, 11, 18, IST))).toBe('2026-11-17T18:30:00.000Z');
    expect(iso(zonedStart(2026, 3, 8, 'America/New_York'))).toBe('2026-03-08T05:00:00.000Z');
    expect(iso(zonedStart(2026, 3, 9, 'America/New_York'))).toBe('2026-03-09T04:00:00.000Z'); // clocks moved forward
    expect(iso(zonedStart(2026, 11, 18, 'Pacific/Auckland'))).toBe('2026-11-17T11:00:00.000Z'); // UTC+13: a day ahead of noon UTC
    expect(iso(zonedStart(2026, 13, 1, IST))).toBe(iso(zonedStart(2027, 1, 1, IST))); // month overflow
    expect(localParts(now, IST)).toMatchObject({ y: 2026, m: 11, d: 18, weekday: 3 });
  });

  it('today compares with the same hours of yesterday', () => {
    const p = resolvePeriod({ period: 'today' }, IST, now);
    expect(iso(p.from)).toBe('2026-11-17T18:30:00.000Z');
    expect(iso(p.to)).toBe('2026-11-18T18:30:00.000Z');
    expect(iso(p.previous.from)).toBe('2026-11-16T18:30:00.000Z');
    expect(p.previous.to.getTime() - p.previous.from.getTime()).toBe(now.getTime() - p.from.getTime()); // 15.5 elapsed hours
  });

  it('week starts on Monday and compares with the same span of last week', () => {
    const p = resolvePeriod({ period: 'week' }, IST, now);
    expect(iso(p.from)).toBe('2026-11-15T18:30:00.000Z'); // Monday 16 Nov, 00:00 IST
    expect(iso(p.to)).toBe('2026-11-22T18:30:00.000Z');
    expect(iso(p.previous.from)).toBe('2026-11-08T18:30:00.000Z');
    expect(p.previous.to.getTime() - p.previous.from.getTime()).toBe(now.getTime() - p.from.getTime());
    expect(p.days).toBe(7);
  });

  it('on a Sunday the week still began on the Monday before', () => {
    const p = resolvePeriod({ period: 'week' }, IST, new Date('2026-11-22T06:00:00Z'));
    expect(iso(p.from)).toBe('2026-11-15T18:30:00.000Z');
  });

  it('month and year use calendar boundaries and the previous calendar month / year', () => {
    const m = resolvePeriod({ period: 'month' }, IST, now);
    expect(iso(m.from)).toBe('2026-10-31T18:30:00.000Z');
    expect(iso(m.to)).toBe('2026-11-30T18:30:00.000Z');
    expect(iso(m.previous.from)).toBe('2026-09-30T18:30:00.000Z');
    expect(m.days).toBe(30);

    const y = resolvePeriod({ period: 'year' }, IST, now);
    expect(iso(y.from)).toBe('2025-12-31T18:30:00.000Z');
    expect(iso(y.to)).toBe('2026-12-31T18:30:00.000Z');
    expect(iso(y.previous.from)).toBe('2024-12-31T18:30:00.000Z');
    expect(y.days).toBe(365);
  });

  it('never lets the previous window run into the current period', () => {
    // 31 March: the elapsed span is longer than February, so the previous window stops at the start of March.
    const p = resolvePeriod({ period: 'month' }, IST, new Date('2026-03-31T10:00:00Z'));
    expect(p.previous.to.getTime()).toBeLessThanOrEqual(p.from.getTime());
    expect(iso(p.previous.from)).toBe('2026-01-31T18:30:00.000Z'); // 1 February, 00:00 IST
    expect(iso(p.previous.to)).toBe('2026-02-28T18:30:00.000Z'); // stops at the end of February (= start of March)
  });

  it('a custom range includes its end date and compares with the equal range just before', () => {
    const p = resolvePeriod({ period: 'custom', from: '2020-03-10', to: '2020-03-14' }, IST, now);
    expect(iso(p.from)).toBe('2020-03-09T18:30:00.000Z');
    expect(iso(p.to)).toBe('2020-03-14T18:30:00.000Z'); // 14 March is included
    expect(iso(p.previous.from)).toBe('2020-03-04T18:30:00.000Z');
    expect(iso(p.previous.to)).toBe('2020-03-09T18:30:00.000Z');
    expect(p.days).toBe(5);
  });

  it('lists day and month buckets, one per calendar day even across a clock change', () => {
    expect(dayKeys(new Date('2020-03-09T18:30:00Z'), new Date('2020-03-12T18:30:00Z'), IST)).toEqual(['2020-03-10', '2020-03-11', '2020-03-12']);
    const march = resolvePeriod({ period: 'month' }, 'America/New_York', new Date('2026-03-20T12:00:00Z'));
    expect(dayKeys(march.from, march.to, 'America/New_York')).toHaveLength(31);
    const year = resolvePeriod({ period: 'year' }, IST, now);
    expect(monthKeys(year.from, year.to, IST)).toEqual(Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`));
    expect(bucketFor(31).unit).toBe('day');
    expect(bucketFor(92).unit).toBe('day');
    expect(bucketFor(93)).toMatchObject({ unit: 'month', format: '%Y-%m' });
  });

  it('compares figures: change, percentage and direction, with nothing invented when there is no previous value', () => {
    expect(compare(12, 8)).toEqual({ value: 12, previous: 8, change: 4, changePct: 50, direction: 'up' });
    expect(compare(6, 8)).toMatchObject({ change: -2, changePct: -25, direction: 'down' });
    expect(compare(5, 5)).toMatchObject({ change: 0, changePct: 0, direction: 'flat' });
    expect(compare(5, 0)).toMatchObject({ change: 5, changePct: null, direction: 'up' }); // growth from zero has no percentage
    expect(compare(5, null)).toEqual({ value: 5, previous: null, change: null, changePct: null, direction: null });
  });
});

/* ------------------------------------------------------------------- the endpoint */

let c;
let token;
let sources;
let teamA;
let teamB;
let agentA;
let agentB;
const R = 'period=custom&from=2020-03-10&to=2020-03-14';
const at = (day, hour = 12) => new Date(`2020-03-${day}T${String(hour).padStart(2, '0')}:00:00Z`);
let seq = 0;
const phone = () => `95${String(20000000 + (seq += 1)).padStart(8, '0')}`;
const overview = async (query, t = token) => (await api('get', `/dashboard/overview?${query}`, t)).body.data;
const id = (u) => u.user._id.toString();

async function lead(over, createdAt, extra = {}) {
  const res = await api('post', '/leads', token).send({ name: 'Dash Lead', phone: phone(), sourceId: sources[0], ...over });
  expect(res.status).toBe(201);
  // createdAt is immutable in Mongoose, so back-date through the driver.
  await Lead.collection.updateOne({ _id: new mongoose.Types.ObjectId(res.body.data.id) }, { $set: { createdAt, ...extra } });
  return res.body.data;
}

beforeAll(async () => {
  c = await createCompanyAdmin('dashOv');
  token = await loginAs(app, c);
  sources = (await api('get', '/settings/lookups', token)).body.data.sources.map((s) => s.id);
  teamA = await Team.create({ companyId: c.company._id, name: 'North Team' });
  teamB = await Team.create({ companyId: c.company._id, name: 'South Team' });
  const perms = ['dashboard:view', 'lead:view', 'lead:create', 'lead:update'];
  agentA = await createLimitedUser(c.company, perms, 'ovA', { teamId: teamA._id });
  agentB = await createLimitedUser(c.company, perms, 'ovB', { teamId: teamB._id });

  // Range R is 10-14 March 2020; the previous range is 5-9 March.
  await lead({ ownerId: id(agentA), requirement: { budgetMaxMinor: 9_000_000 } }, at('01')); // E1: before both ranges
  await lead({ ownerId: id(agentA), sourceId: sources[0] }, at('06'), { stageCategory: 'won', stageKey: 'won', stageEnteredAt: at('07') }); // P1 (won inside the previous range)
  await lead({ ownerId: id(agentB), sourceId: sources[1] }, at('07')); // P2
  await lead({ ownerId: id(agentA), priority: 'hot', sourceId: sources[0] }, at('10')); // L1
  await lead({ ownerId: id(agentA), priority: 'warm', sourceId: sources[1] }, at('11'), { stageCategory: 'won', stageKey: 'won', stageEnteredAt: at('12') }); // L2 (converted 12th)
  await lead({ ownerId: id(agentB), priority: 'cold', sourceId: sources[0] }, at('11'), { stageCategory: 'won', stageKey: 'won', stageEnteredAt: at('13') }); // L3 (converted 13th)
  await lead({ priority: 'hot', sourceId: sources[0], requirement: { budgetMinMinor: 4_000_000 } }, at('13')); // L4, unassigned

  const base = { companyId: c.company._id, leadId: (await Lead.findOne({ createdAt: at('10') }))._id };
  // Written straight to the collection: only the fields the dashboard reads are needed. Codes and units must stay unique.
  const unit = () => new mongoose.Types.ObjectId();
  await Booking.collection.insertMany([
    { ...base, bookingCode: 'DASH-1', propertyId: unit(), isActive: true, status: 'confirmed', agentId: agentA.user._id, teamId: teamA._id, agreedPriceMinor: 750_000_000, confirmation: { confirmedAt: at('12') }, bookingDate: at('12') },
    { ...base, bookingCode: 'DASH-2', propertyId: unit(), isActive: true, status: 'confirmed', agentId: agentB.user._id, teamId: teamB._id, agreedPriceMinor: 250_000_000, confirmation: { confirmedAt: at('07') }, bookingDate: at('07') },
    { ...base, bookingCode: 'DASH-3', propertyId: unit(), isActive: true, status: 'reserved', agentId: agentA.user._id, teamId: teamA._id, agreedPriceMinor: 999_000_000, bookingDate: at('12') }, // not confirmed: not booked value
  ]);
  const soon = (days) => new Date(Date.now() + days * 86_400_000);
  await SiteVisit.collection.insertMany([
    { companyId: c.company._id, visitCode: 'DV-1', leadId: base.leadId, agentId: agentA.user._id, teamId: teamA._id, status: 'scheduled', scheduledAt: soon(2) },
    { companyId: c.company._id, visitCode: 'DV-2', leadId: base.leadId, agentId: agentB.user._id, teamId: teamB._id, status: 'confirmed', scheduledAt: soon(3) },
    { companyId: c.company._id, visitCode: 'DV-3', leadId: base.leadId, agentId: agentA.user._id, teamId: teamA._id, status: 'scheduled', scheduledAt: soon(20) }, // beyond a week
    { companyId: c.company._id, visitCode: 'DV-4', leadId: base.leadId, agentId: agentA.user._id, teamId: teamA._id, status: 'cancelled', scheduledAt: soon(1) },
  ]);
});

describe('GET /dashboard/overview', () => {
  it('returns the period, previous period, filters and every metric group', async () => {
    const d = await overview('');
    expect(d.range).toMatchObject({ period: 'month', label: 'This month', timeZone: expect.any(String), unit: 'day' });
    expect(new Date(d.range.previous.to) <= new Date(d.range.from)).toBe(true);
    expect(d.filters).toEqual({ ownerId: null, teamId: null, sourceId: null });
    expect(Object.keys(d.metrics)).toEqual(
      expect.arrayContaining(['totalLeads', 'newLeads', 'activePipeline', 'converted', 'conversionRate', 'todaysLeads', 'pendingFollowUps', 'overdueFollowUps', 'upcomingSiteVisits', 'bookedValueMinor', 'pipelineValueMinor']),
    );
    expect(Object.keys(d.charts)).toEqual(expect.arrayContaining(['stage', 'priority', 'source', 'agent', 'team', 'creationTrend', 'conversionTrend']));
  });

  it('counts leads in the range and compares them with the previous equal range', async () => {
    const m = (await overview(R)).metrics;
    expect(m.newLeads).toMatchObject({ value: 4, previous: 2, change: 2, changePct: 100, direction: 'up' });
    expect(m.totalLeads).toMatchObject({ value: 7, previous: 3 }); // everything created up to each range's end
    expect(m.converted).toMatchObject({ value: 2, previous: 1, changePct: 100 });
    expect(m.conversionRate).toMatchObject({ value: 50, previous: 50, direction: 'flat' });
    expect(m.todaysLeads.value).toBe(0); // the test leads are dated 2020
  });

  it('measures the open pipeline and the stated budget on open leads only', async () => {
    const m = (await overview(R)).metrics;
    expect(m.activePipeline).toMatchObject({ value: 4, previous: null, changePct: null }); // E1, P2, L1, L4 are open; won ones are not
    // E1 states a maximum, L4 only a minimum: the upper end of each stated budget is used.
    expect(m.pipelineValueMinor).toMatchObject({ value: 13_000_000, previous: null });
    expect(m.pipelineLeadsWithBudget).toBe(2);
  });

  it('breaks the leads of the range down by stage, priority, source, agent and team', async () => {
    const { charts } = await overview(R);
    const stage = Object.fromEntries(charts.stage.map((s) => [s.key, s.count]));
    expect(stage).toMatchObject({ new: 2, won: 2 });
    expect(charts.stage.find((s) => s.key === 'won')).toMatchObject({ category: 'won', name: expect.any(String) });
    expect(charts.priority).toEqual([
      { key: 'hot', count: 2 },
      { key: 'warm', count: 1 },
      { key: 'cold', count: 1 },
      { key: 'not_assessed', count: 0 },
    ]);
    expect(charts.source.map((s) => [s.count])).toEqual([[3], [1]]);
    expect(charts.agent).toEqual([
      expect.objectContaining({ name: 'User ovA', count: 2 }),
      expect.objectContaining({ name: 'Unassigned', count: 1 }),
      expect.objectContaining({ name: 'User ovB', count: 1 }),
    ]);
    expect(charts.team.map((t) => [t.name, t.count])).toEqual([['North Team', 2], ['No team', 1], ['South Team', 1]]);
  });

  it('charts creation per day against the previous range, and conversions per day', async () => {
    const { charts, range } = await overview(R);
    expect(range.unit).toBe('day');
    expect(charts.creationTrend.map((p) => [p.key, p.count, p.previous])).toEqual([
      ['2020-03-10', 1, 0],
      ['2020-03-11', 2, 1],
      ['2020-03-12', 0, 1],
      ['2020-03-13', 1, 0],
      ['2020-03-14', 0, 0],
    ]);
    expect(charts.conversionTrend).toEqual([
      { key: '2020-03-10', created: 1, converted: 0, rate: 0 },
      { key: '2020-03-11', created: 2, converted: 0, rate: 0 },
      { key: '2020-03-12', created: 0, converted: 1, rate: null }, // nothing created that day: no rate
      { key: '2020-03-13', created: 1, converted: 1, rate: 100 },
      { key: '2020-03-14', created: 0, converted: 0, rate: null },
    ]);
  });

  it('charts per month for ranges longer than three months', async () => {
    const d = await overview('period=custom&from=2020-01-01&to=2020-06-30');
    expect(d.range.unit).toBe('month');
    expect(d.charts.creationTrend.map((p) => p.key)).toEqual(['2020-01', '2020-02', '2020-03', '2020-04', '2020-05', '2020-06']);
    expect(d.charts.creationTrend.find((p) => p.key === '2020-03').count).toBe(7);
    expect(d.metrics.newLeads.value).toBe(7);
  });

  it('shows booked value and upcoming visits from their own modules, counting only what is confirmed / within a week', async () => {
    const m = (await overview(R)).metrics;
    expect(m.bookedValueMinor).toMatchObject({ value: 750_000_000, previous: 250_000_000, changePct: 200, direction: 'up' });
    expect(m.bookings).toMatchObject({ value: 1, previous: 1 });
    expect(m.upcomingSiteVisits.value).toBe(2); // scheduled + confirmed inside 7 days; not the cancelled or the far one
  });

  it('counts pending and overdue follow-ups for the caller', async () => {
    const { FollowUp } = await import('../src/modules/follow-ups/follow-up.model.js');
    const leadDoc = await Lead.findOne({ createdAt: at('10') });
    await FollowUp.collection.insertMany([
      { companyId: c.company._id, leadId: leadDoc._id, ownerId: agentA.user._id, teamId: teamA._id, title: 'Late', status: 'pending', dueAt: new Date(Date.now() - 3600_000) },
      { companyId: c.company._id, leadId: leadDoc._id, ownerId: agentA.user._id, teamId: teamA._id, title: 'Soon', status: 'pending', dueAt: new Date(Date.now() + 3600_000) },
      { companyId: c.company._id, leadId: leadDoc._id, ownerId: agentA.user._id, teamId: teamA._id, title: 'Done', status: 'completed', dueAt: new Date(Date.now() - 3600_000) },
    ]);
    const m = (await overview(R)).metrics;
    expect(m.pendingFollowUps.value).toBe(2); // overdue ones are pending too
    expect(m.overdueFollowUps.value).toBe(1);
    const mine = (await overview(`${R}&ownerId=${id(agentB)}`)).metrics;
    expect(mine.pendingFollowUps.value).toBe(0);
  });
});

describe('dashboard filters', () => {
  it('narrows every figure to one agent', async () => {
    const d = await overview(`${R}&ownerId=${id(agentA)}`);
    expect(d.filters.ownerId).toBe(id(agentA));
    expect(d.metrics.newLeads).toMatchObject({ value: 2, previous: 1 });
    expect(d.metrics.converted.value).toBe(1);
    expect(d.metrics.bookedValueMinor.value).toBe(750_000_000);
    expect(d.metrics.upcomingSiteVisits.value).toBe(1);
    expect(d.charts.agent.map((a) => a.name)).toEqual(['User ovA']);
  });

  it('narrows to one team', async () => {
    const d = await overview(`${R}&teamId=${teamB._id}`);
    expect(d.metrics.newLeads.value).toBe(1);
    expect(d.metrics.bookedValueMinor.value).toBe(0);
    expect(d.metrics.bookedValueMinor.previous).toBe(250_000_000);
    expect(d.metrics.upcomingSiteVisits.value).toBe(1);
    expect(d.charts.team.map((t) => t.name)).toEqual(['South Team']);
  });

  it('narrows to one source, including the bookings and visits of its leads', async () => {
    const d = await overview(`${R}&sourceId=${sources[1]}`);
    expect(d.metrics.newLeads.value).toBe(1); // only L2 came from the second source
    expect(d.charts.source).toHaveLength(1);
    // The bookings and visits belong to a lead from the first source, so this filter shows none of them.
    expect(d.metrics.bookedValueMinor.value).toBe(0);
    expect(d.metrics.upcomingSiteVisits.value).toBe(0);
    const first = await overview(`${R}&sourceId=${sources[0]}`);
    expect(first.metrics.bookedValueMinor.value).toBe(750_000_000);
    expect(first.metrics.upcomingSiteVisits.value).toBe(2);
  });

  it('combines filters and returns zeros for a filter that matches nothing', async () => {
    const both = await overview(`${R}&ownerId=${id(agentA)}&sourceId=${sources[0]}`);
    expect(both.metrics.newLeads.value).toBe(1);
    const none = await overview(`${R}&teamId=64b000000000000000000001`);
    expect(none.metrics.newLeads.value).toBe(0);
    expect(none.charts.agent).toEqual([]);
    expect(none.charts.creationTrend.every((p) => p.count === 0)).toBe(true);
  });
});

describe('dashboard visibility', () => {
  it('shows an agent only their own leads, bookings and visits, whatever they filter by', async () => {
    const t = await loginAs(app, agentA);
    const d = await overview(R, t);
    expect(d.metrics.newLeads.value).toBe(2); // L1 and L2
    expect(d.metrics.activePipeline.value).toBe(2); // E1 and L1
    expect(d.charts.agent.map((a) => a.name)).toEqual(['User ovA']);
    // Asking for someone else's numbers cannot widen the scope.
    const other = await overview(`${R}&ownerId=${id(agentB)}`, t);
    expect(other.metrics.newLeads.value).toBe(0);
    expect(other.metrics.totalLeads.value).toBe(0);
  });

  it('hides booking and visit figures from roles without those permissions, instead of showing zeros', async () => {
    const t = await loginAs(app, agentA);
    const d = await overview(R, t);
    expect(d.modules).toEqual({ siteVisits: false, bookings: false });
    expect(d.metrics.bookedValueMinor).toBeNull();
    expect(d.metrics.bookings).toBeNull();
    expect(d.metrics.upcomingSiteVisits).toBeNull();

    const withModules = await createLimitedUser(c.company, ['dashboard:view', 'lead:view', 'booking:view', 'sitevisit:view'], 'ovMods', { dataScope: 'own' });
    const wm = await overview(R, await loginAs(app, withModules));
    expect(wm.modules).toEqual({ siteVisits: true, bookings: true });
    expect(wm.metrics.bookedValueMinor.value).toBe(0); // they may view bookings, but own none
  });

  it('scopes a team lead to their team', async () => {
    const lead = await createLimitedUser(c.company, ['dashboard:view', 'lead:view', 'booking:view', 'sitevisit:view'], 'ovLead', { dataScope: 'team', teamId: teamA._id });
    const d = await overview(R, await loginAs(app, lead));
    expect(d.metrics.newLeads.value).toBe(2);
    expect(d.metrics.bookedValueMinor.value).toBe(750_000_000);
    expect(d.charts.team.map((t) => t.name)).toEqual(['North Team']);
  });

  it('never shows another company, and needs dashboard:view', async () => {
    const other = await createCompanyAdmin('dashOvOther');
    const d = await overview(R, await loginAs(app, other));
    expect(d.metrics.totalLeads.value).toBe(0);
    expect(d.charts.stage.every((s) => s.count === 0)).toBe(true);
    // Another company's filter ids reveal nothing of ours.
    const probe = await overview(`${R}&teamId=${teamA._id}`, await loginAs(app, other));
    expect(probe.metrics.newLeads.value).toBe(0);

    const noView = await createLimitedUser(c.company, ['lead:view'], 'ovNoView', { dataScope: 'company' });
    expect((await api('get', '/dashboard/overview', await loginAs(app, noView))).status).toBe(403);
    expect((await request(app).get('/api/v1/dashboard/overview')).status).toBe(401);
  });
});

describe('dashboard validation', () => {
  it.each([
    ['unknown period', 'period=decade'],
    ['custom without dates', 'period=custom'],
    ['custom without an end date', 'period=custom&from=2020-03-01'],
    ['start after end', 'period=custom&from=2020-03-10&to=2020-03-01'],
    ['an impossible date', 'period=custom&from=2020-02-31&to=2020-03-05'],
    ['a malformed date', 'period=custom&from=10/03/2020&to=14/03/2020'],
    ['more than a year', 'period=custom&from=2019-01-01&to=2020-06-01'],
    ['a bad agent id', 'ownerId=nope'],
    ['a bad team id', 'teamId=1'],
  ])('rejects %s with a field error', async (_name, query) => {
    const res = await api('get', `/dashboard/overview?${query}`, token);
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });

  it('accepts a range of exactly one leap year', async () => {
    expect((await api('get', '/dashboard/overview?period=custom&from=2020-01-01&to=2020-12-31', token)).status).toBe(200);
  });
});

describe('dashboard indexes', () => {
  it('has indexes behind the date, agent, team and conversion aggregations', async () => {
    await Lead.init();
    await Booking.init();
    const keys = (await Lead.collection.indexes()).map((i) => Object.keys(i.key).join(','));
    expect(keys).toEqual(expect.arrayContaining([
      'companyId,createdAt',
      'companyId,stageCategory,stageEnteredAt',
      'companyId,ownerId,createdAt',
      'companyId,teamId,createdAt',
    ]));
    const bookingKeys = (await Booking.collection.indexes()).map((i) => Object.keys(i.key).join(','));
    expect(bookingKeys).toContain('companyId,status,confirmation.confirmedAt');
  });
});
