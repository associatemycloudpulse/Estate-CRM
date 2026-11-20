import mongoose from 'mongoose';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { Booking } from '../src/modules/bookings/booking.model.js';
import { FollowUp } from '../src/modules/follow-ups/follow-up.model.js';
import { LeadStageHistory } from '../src/modules/leads/lead-stage-history.model.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { Payment } from '../src/modules/payments/payment.model.js';
import { Project } from '../src/modules/projects/project.model.js';
import { Property } from '../src/modules/properties/property.model.js';
import { SiteVisit } from '../src/modules/site-visits/site-visit.model.js';
import { Team } from '../src/modules/teams/team.model.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));
const oid = () => new mongoose.Types.ObjectId();

// Range R is 10-14 March 2020; the previous equal range is 5-9 March.
const R = 'period=custom&from=2020-03-10&to=2020-03-14';
const at = (day, hour = 12) => new Date(`2020-03-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00Z`);

let c;
let other;
let token;
let otherToken;
let sources;
let teamA;
let teamB;
let agentA;
let agentB;
let projectA;
let projectB;
let L; // leads by name
let seq = 0;
const phone = () => `96${String(30000000 + (seq += 1)).padStart(8, '0')}`;
const get = async (path, t = token) => (await api('get', path, t)).body.data;
const idOf = (u) => u.user._id.toString();

async function lead(key, body, createdAt, extra = {}) {
  const res = await api('post', '/leads', token).send({ name: `Rep ${key}`, phone: phone(), sourceId: sources[0], ...body });
  expect(res.status).toBe(201);
  await Lead.collection.updateOne({ _id: new mongoose.Types.ObjectId(res.body.data.id) }, { $set: { createdAt, ...extra } });
  L[key] = new mongoose.Types.ObjectId(res.body.data.id);
  return res.body.data;
}

const history = (leadId, keys) =>
  keys.map((toStageKey, i) => ({ companyId: c.company._id, leadId, fromStageKey: keys[i - 1], toStageKey, toStageName: toStageKey, toCategory: toStageKey === 'won' ? 'won' : toStageKey === 'lost' ? 'lost' : 'open', createdAt: at(10 + i) }));

beforeAll(async () => {
  L = {};
  c = await createCompanyAdmin('repHub');
  other = await createCompanyAdmin('repHubB');
  token = await loginAs(app, c);
  otherToken = await loginAs(app, other);
  sources = (await api('get', '/settings/lookups', token)).body.data.sources.map((s) => s.id);
  teamA = await Team.create({ companyId: c.company._id, name: 'North Team' });
  teamB = await Team.create({ companyId: c.company._id, name: 'South Team' });
  const perms = ['dashboard:view', 'lead:view', 'lead:create', 'lead:update', 'report:view', 'followup:view', 'sitevisit:view', 'booking:view'];
  agentA = await createLimitedUser(c.company, perms, 'repA', { teamId: teamA._id });
  agentB = await createLimitedUser(c.company, perms, 'repB', { teamId: teamB._id });
  projectA = await Project.collection.insertOne({ companyId: c.company._id, name: 'Green Valley', slug: 'green-valley' });
  projectB = await Project.collection.insertOne({ companyId: c.company._id, name: 'Sky Towers', slug: 'sky-towers' });
  const pA = projectA.insertedId;
  const pB = projectB.insertedId;

  // Previous range: P1 (6th, won) and P2 (7th).
  await lead('P1', { ownerId: idOf(agentA) }, at(6), { stageCategory: 'won', stageKey: 'won', stageEnteredAt: at(7) });
  await lead('P2', { ownerId: idOf(agentB) }, at(7));
  // Current range.
  await lead('L1', { ownerId: idOf(agentA), priority: 'hot', location: { city: 'Pune', locality: 'Baner' } }, at(10), { interestedProjectIds: [pA], campaignName: 'Diwali', stageKey: 'contacted' });
  await lead('L2', { ownerId: idOf(agentA), priority: 'warm', sourceId: sources[1], location: { city: 'pune ', locality: 'Wakad' } }, at(11), { interestedProjectIds: [pA, pB], campaignName: 'Diwali', stageCategory: 'won', stageKey: 'won', stageEnteredAt: at(12), firstContactedAt: at(11, 13) });
  await lead('L3', { ownerId: idOf(agentB), priority: 'cold', location: { city: 'Mumbai' } }, at(11), { interestedProjectIds: [pB], stageCategory: 'won', stageKey: 'won', stageEnteredAt: at(13) });
  await lead('L4', { priority: 'hot' }, at(13)); // unassigned
  await lead('L5', { ownerId: idOf(agentB), sourceId: sources[1] }, at(12), { stageCategory: 'lost', stageKey: 'lost', stageEnteredAt: at(14), lostReasonKey: 'price_too_high' });

  await LeadStageHistory.collection.insertMany([
    ...history(L.L1, ['new', 'contacted']),
    ...history(L.L2, ['new', 'contacted', 'interested', 'qualified', 'site_visit_scheduled', 'site_visit_completed', 'negotiation', 'won']),
    ...history(L.L3, ['new', 'contacted', 'won']), // skips the middle stages
    ...history(L.L5, ['new', 'contacted', 'interested', 'lost']),
  ]);

  const bookingBase = (leadId, code, agent, team, projectId, price, confirmedDay) => ({
    companyId: c.company._id, leadId, bookingCode: code, propertyId: oid(), projectId, isActive: true, status: 'confirmed', agentId: agent.user._id, teamId: team._id, agreedPriceMinor: price, confirmation: { confirmedAt: at(confirmedDay) }, bookingDate: at(confirmedDay),
  });
  const bookings = [
    bookingBase(L.L2, 'REP-1', agentA, teamA, pA, 750_000_000, 12),
    bookingBase(L.L3, 'REP-2', agentB, teamB, pB, 250_000_000, 12),
    { ...bookingBase(L.L1, 'REP-3', agentA, teamA, pA, 999_000_000, 12), status: 'reserved', confirmation: undefined }, // reserved: not booked
  ];
  const inserted = await Booking.collection.insertMany(bookings);
  const b1 = inserted.insertedIds[0];

  const inst = (n, over) => ({ companyId: c.company._id, bookingId: b1, leadId: L.L2, agentId: agentA.user._id, teamId: teamA._id, sequence: n, title: `Instalment ${n}`, amountMinor: 100_000, paidMinor: 0, refundedMinor: 0, status: 'pending', dueDate: at(12), transactions: [], ...over });
  await Payment.collection.insertMany([
    inst(1, { amountMinor: 100_000, paidMinor: 100_000, status: 'paid', transactions: [{ kind: 'payment', amountMinor: 100_000, paidAt: at(12), mode: 'upi' }] }),
    inst(2, { amountMinor: 200_000, paidMinor: 50_000, status: 'partial', dueDate: new Date('2099-01-01T00:00:00Z'), transactions: [{ kind: 'payment', amountMinor: 50_000, paidAt: at(13), mode: 'upi' }] }), // pending: 150 000 still owed
    inst(3, { amountMinor: 300_000, status: 'overdue', dueDate: at(1) }), // overdue: 300 000
    inst(4, { amountMinor: 900_000, waived: { at: at(2) }, dueDate: at(1) }), // waived: ignored
  ]);

  await SiteVisit.collection.insertMany([
    { companyId: c.company._id, visitCode: 'RV-1', leadId: L.L1, projectId: pA, agentId: agentA.user._id, teamId: teamA._id, status: 'completed', scheduledAt: at(11) },
    { companyId: c.company._id, visitCode: 'RV-2', leadId: L.L3, projectId: pB, agentId: agentB.user._id, teamId: teamB._id, status: 'scheduled', scheduledAt: at(12) },
    { companyId: c.company._id, visitCode: 'RV-3', leadId: L.L3, projectId: pB, agentId: agentB.user._id, teamId: teamB._id, status: 'cancelled', scheduledAt: at(12) },
  ]);

  await FollowUp.collection.insertMany([
    { companyId: c.company._id, leadId: L.L1, ownerId: agentA.user._id, teamId: teamA._id, status: 'completed', dueAt: at(11), completedAt: at(11) },
    { companyId: c.company._id, leadId: L.L1, ownerId: agentA.user._id, teamId: teamA._id, status: 'pending', dueAt: at(12) }, // overdue now
    { companyId: c.company._id, leadId: L.L3, ownerId: agentB.user._id, teamId: teamB._id, status: 'pending', dueAt: at(13) }, // overdue now
  ]);

  await Property.collection.insertMany([
    { companyId: c.company._id, projectId: pA, slug: `unit-0`, status: 'available', priceMinor: 5_000_000 },
    { companyId: c.company._id, projectId: pA, slug: `unit-1`, status: 'available', priceMinor: 6_000_000 },
    { companyId: c.company._id, projectId: pA, slug: `unit-2`, status: 'booked', priceMinor: 7_000_000 },
    { companyId: c.company._id, projectId: pB, slug: `unit-3`, status: 'sold', priceMinor: 8_000_000 },
    { companyId: c.company._id, projectId: pB, slug: `unit-4`, status: 'reserved', priceMinor: 9_000_000 },
  ]);
});

describe('leads report', () => {
  it('counts new, won, lost and unassigned leads and compares with the previous equal range', async () => {
    const r = await get(`/reports/leads?${R}`);
    expect(r.totals.new).toMatchObject({ value: 5, previous: 2, change: 3, changePct: 150, direction: 'up' });
    expect(r.totals.won).toMatchObject({ value: 2, previous: 1 });
    expect(r.totals.lost.value).toBe(1);
    expect(r.totals.unassignedNew).toBe(1);
    expect(r.totals.total).toBe(7); // every active lead, whatever its date
  });

  it('breaks leads down by source, stage, priority, city, locality and project', async () => {
    const r = await get(`/reports/leads?${R}`);
    expect(r.bySource.reduce((n, s) => n + s.count, 0)).toBe(5);
    expect(Object.fromEntries(r.byStage.map((s) => [s.key, s.count]))).toMatchObject({ won: 2, lost: 1, contacted: 1, new: 1 });
    expect(Object.fromEntries(r.byPriority.map((s) => [s.key, s.count]))).toMatchObject({ hot: 2, warm: 2, cold: 1 });
    expect(r.byCity.items.find((i) => i.name.toLowerCase().trim() === 'pune').count).toBe(2); // "Pune" and "pune " are one city
    expect(r.byCity.unspecified).toBe(2); // L4 and L5 have no city
    expect(r.byLocality.items.map((i) => i.name).sort()).toEqual(['Baner', 'Wakad']);
    const projects = Object.fromEntries(r.byProject.items.map((p) => [p.name, p.count]));
    expect(projects).toEqual({ 'Green Valley': 2, 'Sky Towers': 2 }); // L2 is interested in both
  });

  it('lists lost leads with their reasons', async () => {
    const r = await get(`/reports/leads?${R}`);
    expect(r.lost.reasons).toEqual([expect.objectContaining({ key: 'price_too_high', count: 1 })]);
  });

  it('reconciles with the lead records: the paginated list has the same count', async () => {
    const r = await get(`/reports/leads?${R}`);
    const list = (await api('get', `/reports/leads/list?${R}&limit=2&page=1`, token)).body;
    expect(list.meta.total).toBe(r.totals.new.value);
    expect(list.data).toHaveLength(2);
    expect(list.meta.totalPages).toBe(3);
    const direct = await Lead.countDocuments({ companyId: c.company._id, createdAt: { $gte: at(10, 0), $lt: at(15, 0) } });
    expect(direct).toBe(r.totals.new.value);
  });

  it('narrows to one agent, project, source or campaign, and never beyond the caller’s own scope', async () => {
    expect((await get(`/reports/leads?${R}&ownerId=${idOf(agentA)}`)).totals.new.value).toBe(2);
    expect((await get(`/reports/leads?${R}&projectId=${projectB.insertedId}`)).totals.new.value).toBe(2);
    expect((await get(`/reports/leads?${R}&sourceId=${sources[1]}`)).totals.new.value).toBe(2);
    expect((await get(`/reports/leads?${R}&campaign=Diwali`)).totals.new.value).toBe(2);
    expect((await get(`/reports/leads?${R}&teamId=${teamB._id}`)).totals.new.value).toBe(2); // L3 and L5 took their owner's team
    // An agent with own-data scope only ever sees their own leads, even when asking for someone else's.
    const own = await loginAs(app, agentA);
    expect((await get(`/reports/leads?${R}`, own)).totals.new.value).toBe(2);
    expect((await get(`/reports/leads?${R}&ownerId=${idOf(agentB)}`, own)).totals.new.value).toBe(0);
  });

  it('is isolated per company', async () => {
    const r = await get(`/reports/leads?${R}`, otherToken);
    expect(r.totals.new.value).toBe(0);
    expect(r.totals.total).toBe(0);
  });

  it('turns the comparison off when asked and validates the filters', async () => {
    expect((await get(`/reports/leads?${R}&compare=false`)).totals.new.previous).toBeNull();
    expect((await api('get', '/reports/leads?period=custom&from=2020-03-10', token)).status).toBe(422);
    expect((await api('get', '/reports/leads?projectId=nope', token)).status).toBe(422);
  });
});

describe('agent and team report', () => {
  it('gives per-agent leads, conversion, response time, follow-up completion, overdue, workload, visits and bookings', async () => {
    const r = await get(`/reports/team?${R}`);
    const a = r.agents.find((x) => x.userId === idOf(agentA));
    const b = r.agents.find((x) => x.userId === idOf(agentB));
    expect(a).toMatchObject({ leads: 2, won: 1, conversionRate: 50, avgResponseMinutes: 60, followUpsDue: 2, followUpsDone: 1, followUpCompletionRate: 50, followUpsOverdue: 1, visitsCompleted: 1, bookings: 1, bookingValueMinor: 750_000_000 });
    expect(b).toMatchObject({ leads: 2, won: 1, lost: 1, conversionRate: 50, followUpsDue: 1, followUpsDone: 0, followUpsOverdue: 1, visitsCompleted: 0, visitsScheduled: 1, bookings: 1, bookingValueMinor: 250_000_000 });
    expect(a.openLeads).toBeGreaterThanOrEqual(1);
  });

  it('rolls agents up into teams and compares with the previous range', async () => {
    const r = await get(`/reports/team?${R}`);
    expect(r.teams.find((t) => t.name === 'North Team')).toMatchObject({ agents: 1, leads: 2, won: 1, conversionRate: 50, bookings: 1 });
    expect(r.teams.find((t) => t.name === 'South Team')).toMatchObject({ leads: 2, lost: 1, followUpsOverdue: 1 });
    expect(r.totals.leads).toMatchObject({ value: 4, previous: 2 }); // owned leads only: A has 2, B has 2 (previous: P1 and P2)
    expect(r.totals.followUpsOverdue).toBe(2);
  });

  it('hides visit and booking figures from a role that may not view them (null, not zero)', async () => {
    const lim = await createLimitedUser(c.company, ['report:view', 'lead:view'], 'repLim', { dataScope: 'company' });
    const r = await get(`/reports/team?${R}`, await loginAs(app, lim));
    expect(r.totals.bookings).toBeNull();
    expect(r.totals.visitsCompleted).toBeNull();
    expect(r.agents[0].bookings).toBeNull();
  });
});

describe('paging the agent and project tables', () => {
  it('pages the agents table on the server while teams and totals still cover every agent', async () => {
    const second = await get(`/reports/team?${R}&limit=1&page=2`);
    expect(second.agents).toHaveLength(1);
    expect(second.agentsMeta).toMatchObject({ page: 2, limit: 1, total: 2, totalPages: 2, hasNext: false, hasPrev: true });
    const first = await get(`/reports/team?${R}&limit=1&page=1`);
    expect(first.agents[0].userId).not.toBe(second.agents[0].userId); // different people on different pages
    expect(second.totals.leads.value).toBe(4); // not just the agent on this page
    expect(second.teams.map((t) => t.name).sort()).toEqual(['North Team', 'South Team']); // the team table is not paged
  });

  it('pages the projects table while the inventory and totals cover every project', async () => {
    const page = await get(`/reports/estate?${R}&limit=1&page=2`);
    expect(page.projects).toHaveLength(1);
    expect(page.projectsMeta).toMatchObject({ page: 2, total: 2, totalPages: 2 });
    expect(page.inventory.total).toBe(5);
    expect(page.totals.bookingValueMinor.value).toBe(1_000_000_000);
    expect(page.totals.enquiries).toBe(4);
  });

  it('exports every row, whatever the page', async () => {
    const csv = await api('get', `/reports/export?report=team&format=csv&${R}`, token);
    expect(csv.text).toContain(agentA.user.name);
    expect(csv.text).toContain(agentB.user.name);
  });
});

describe('real estate report', () => {
  it('reports enquiries, visits, bookings and inventory per project, and they add up', async () => {
    const r = await get(`/reports/estate?${R}`);
    const g = r.projects.find((p) => p.name === 'Green Valley');
    const s = r.projects.find((p) => p.name === 'Sky Towers');
    expect(g).toMatchObject({ enquiries: 2, visitsScheduled: 1, visitsCompleted: 1, bookings: 1, bookingValueMinor: 750_000_000 });
    expect(g.inventory).toMatchObject({ available: 2, booked: 1, total: 3, valueMinor: 18_000_000 });
    expect(s).toMatchObject({ enquiries: 2, visitsScheduled: 1, bookings: 1, bookingValueMinor: 250_000_000 });
    expect(s.inventory).toMatchObject({ sold: 1, reserved: 1, total: 2 });
    expect(r.inventory).toMatchObject({ available: 2, reserved: 1, booked: 1, sold: 1, total: 5 });
    expect(r.totals.bookings.value).toBe(2); // the reserved booking is not a booking yet
    expect(r.totals.bookingValueMinor.value).toBe(1_000_000_000);
    expect(r.projects.reduce((n, p) => n + p.bookingValueMinor, 0)).toBe(r.totals.bookingValueMinor.value);
  });

  it('shows collections, pending and overdue instalments by the documented rules', async () => {
    const r = await get(`/reports/estate?${R}`);
    expect(r.payments.collected).toMatchObject({ paymentsMinor: 150_000, netMinor: 150_000, transactions: 2 }); // 100 000 on the 12th and 50 000 on the 13th
  });

  it('counts only what falls inside the range', async () => {
    const r = await get('/reports/estate?period=custom&from=2020-03-12&to=2020-03-12');
    expect(r.payments.collected.netMinor).toBe(100_000); // 12 March only
    expect(r.payments.pending).toMatchObject({ count: 1, outstandingMinor: 150_000 });
    expect(r.payments.overdue).toMatchObject({ count: 1, outstandingMinor: 300_000 }); // the waived instalment is left out
  });

  it('hides payments, bookings and visits from roles without those permissions', async () => {
    const lim = await createLimitedUser(c.company, ['report:view', 'lead:view'], 'repLim2', { dataScope: 'company' });
    const r = await get(`/reports/estate?${R}`, await loginAs(app, lim));
    expect(r.payments).toBeNull();
    expect(r.totals.bookings).toBeNull();
    expect(r.projects[0].visitsCompleted).toBeNull();
    expect(r.projects.find((p) => p.name === 'Green Valley').enquiries).toBe(2); // lead figures are still there
  });
});

describe('marketing report', () => {
  it('reports leads, bookings and booked value by source without inventing spend', async () => {
    const r = await get(`/reports/marketing?${R}`);
    const s0 = r.bySource.find((s) => s.leads === 3);
    const s1 = r.bySource.find((s) => s.leads === 2);
    expect(s0).toMatchObject({ won: 1, booked: 1, bookingConversion: 33.3, bookedValueMinor: 250_000_000, costPerLeadMinor: null });
    expect(s1).toMatchObject({ won: 1, booked: 1, bookingConversion: 50, bookedValueMinor: 750_000_000 });
    expect(r.spend.available).toBe(false);
    expect(r.totals.leads.value).toBe(5);
    expect(r.totals.leadsBooked.value).toBe(2);
    expect(r.totals.bookingConversion).toBe(40);
  });

  it('reports campaigns with their bookings and says how many leads cannot be attributed', async () => {
    const r = await get(`/reports/marketing?${R}`);
    expect(r.campaigns.data).toEqual([expect.objectContaining({ name: 'Diwali', leads: 2, booked: 1, bookingConversion: 50, bookedValueMinor: 750_000_000 })]);
    expect(r.campaigns.meta.total).toBe(1);
    expect(r.attribution).toMatchObject({ leadsWithCampaign: 2, leadsWithoutCampaign: 3 });
  });
});

describe('conversion analytics', () => {
  it('counts how many leads reached each stage and the conversion between neighbouring stages', async () => {
    const r = await get(`/reports/conversion?${R}`);
    expect(r.funnel.map((f) => f.reached)).toEqual([5, 4, 3, 2, 2, 2, 2, 2]);
    const step = (from) => r.steps.find((s) => s.fromKey === from);
    expect(step('new')).toMatchObject({ reachedFrom: 5, reachedTo: 4, conversionRate: 80, dropOff: 1, dropOffRate: 20 });
    expect(step('contacted')).toMatchObject({ conversionRate: 75, dropOff: 1 });
    expect(step('interested')).toMatchObject({ conversionRate: 66.7, dropOff: 1 });
    expect(step('qualified').conversionRate).toBe(100);
    expect(step('negotiation')).toMatchObject({ toKey: 'won', conversionRate: 100 });
    expect(r.steps).toHaveLength(7);
    expect(r.biggestDropOff).toMatchObject({ from: expect.any(String), dropOffRate: 33.3 });
  });

  it('gives the overall lead-to-booking conversion and compares it with the previous range', async () => {
    const r = await get(`/reports/conversion?${R}`);
    expect(r.overall).toMatchObject({ leads: 5, reachedWon: 2, leadToWonRate: 40, leadsBooked: 2, leadToBookingRate: 40 });
    expect(r.cohort).toMatchObject({ value: 5, previous: 2 });
  });

  it('counts a lead that skipped stages as having reached the ones it jumped over', async () => {
    const r = await get(`/reports/conversion?${R}&ownerId=${idOf(agentB)}`); // L3 (Contacted -> Won) and L5 (lost at Interested)
    expect(r.funnel.map((f) => f.reached)).toEqual([2, 2, 2, 1, 1, 1, 1, 1]);
  });
});

describe('exports', () => {
  it('needs the export permission as well as report access', async () => {
    const viewer = await createLimitedUser(c.company, ['report:view', 'lead:view'], 'repViewer', { dataScope: 'company' });
    const res = await api('get', `/reports/export?report=leads&format=csv&${R}`, await loginAs(app, viewer));
    expect(res.status).toBe(403);
    expect((await api('get', `/reports/leads?${R}`, await loginAs(app, viewer))).status).toBe(200); // the screen itself is allowed
  });

  it('exports CSV with the period, filters and the same numbers as the screen', async () => {
    const res = await api('get', `/reports/export?report=leads&format=csv&${R}&ownerId=${idOf(agentA)}`, token);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/leads-report-2020-03-10-to-2020-03-14\.csv/);
    expect(res.text).toContain(`Agent,${agentA.user.name}`);
    expect(res.text).toContain('Custom range: 2020-03-10 to 2020-03-14');
    expect(res.text).toContain('New leads,2,'); // the filter was applied
  });

  it('exports XLSX and PDF files', async () => {
    const x = await api('get', `/reports/export?report=team&format=xlsx&${R}`, token).buffer(true).parse((r, cb) => { const d = []; r.on('data', (b) => d.push(b)); r.on('end', () => cb(null, Buffer.concat(d))); });
    expect(x.status).toBe(200);
    expect(x.body.subarray(0, 2).toString()).toBe('PK'); // an xlsx is a zip
    const p = await api('get', `/reports/export?report=estate&format=pdf&${R}`, token).buffer(true).parse((r, cb) => { const d = []; r.on('data', (b) => d.push(b)); r.on('end', () => cb(null, Buffer.concat(d))); });
    expect(p.status).toBe(200);
    expect(p.body.subarray(0, 4).toString()).toBe('%PDF');
  });

  it('leaves out what the caller may not view and applies the caller’s own data scope', async () => {
    const lim = await createLimitedUser(c.company, ['report:view', 'lead:view', 'lead:export'], 'repExp', { dataScope: 'company' });
    const res = await api('get', `/reports/export?report=estate&format=csv&${R}`, await loginAs(app, lim));
    expect(res.status).toBe(200);
    expect(res.text).not.toContain('Payments'); // no payment:view, so no payment table
    expect(res.text).not.toContain('750000'); // and no booking value
    const own = await loginAs(app, agentA);
    const mine = await api('get', `/reports/export?report=leads&format=csv&${R}`, own);
    expect(mine.status).toBe(403); // agentA lacks lead:export
  });

  it('writes every export to the audit log', async () => {
    const log = await api('get', '/audit-logs?action=report.export', token);
    expect(log.body.data.length).toBeGreaterThanOrEqual(3);
    expect(log.body.data[0]).toMatchObject({ action: 'report.export', entityType: 'Report' });
  });

  it('rejects an unknown report or format', async () => {
    expect((await api('get', `/reports/export?report=nope&format=csv&${R}`, token)).status).toBe(422);
    expect((await api('get', `/reports/export?report=leads&format=docx&${R}`, token)).status).toBe(422);
  });
});

describe('access', () => {
  it('requires report:view and a login for every hub endpoint', async () => {
    const noReport = await createLimitedUser(c.company, ['lead:view'], 'repNo', { dataScope: 'company' });
    const t = await loginAs(app, noReport);
    for (const path of ['leads', 'leads/list', 'team', 'estate', 'marketing', 'conversion']) {
      expect((await api('get', `/reports/${path}?${R}`, t)).status).toBe(403);
      expect((await request(app).get(`/api/v1/reports/${path}?${R}`)).status).toBe(401);
    }
  });
});

describe('uses a period preset', () => {
  it('resolves today / week / month / year and returns the previous equivalent range', async () => {
    for (const period of ['today', 'week', 'month', 'year']) {
      const r = await get(`/reports/leads?period=${period}`);
      expect(r.period).toBe(period);
      expect(new Date(r.previous.to) <= new Date(r.from)).toBe(true);
    }
  });
});
