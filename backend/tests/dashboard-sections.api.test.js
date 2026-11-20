import mongoose from 'mongoose';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { Booking } from '../src/modules/bookings/booking.model.js';
import { FollowUp } from '../src/modules/follow-ups/follow-up.model.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { Property } from '../src/modules/properties/property.model.js';
import { Team } from '../src/modules/teams/team.model.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));
const oid = () => new mongoose.Types.ObjectId();
const HOUR = 3_600_000;
const ago = (hours) => new Date(Date.now() - hours * HOUR);
const ahead = (hours) => new Date(Date.now() + hours * HOUR);

let c;
let token;
let sources;
let teamA;
let teamB;
let agentA;
let agentB;
let A1;
let A2;
let B1;
let U1;
let U2;
let unitId;
let seq = 0;
const phone = () => `94${String(30000000 + (seq += 1)).padStart(8, '0')}`;
const id = (u) => u.user._id.toString();
const sections = async (query = 'period=year', t = token) => (await api('get', `/dashboard/sections?${query}`, t)).body.data;
const AGENT = ['dashboard:view', 'lead:view', 'lead:create', 'lead:update', 'followup:view'];

async function lead(over, createdAgo) {
  const res = await api('post', '/leads', token).send({ name: 'Sec Lead', phone: phone(), sourceId: sources[0], ...over });
  expect(res.status).toBe(201);
  await Lead.collection.updateOne({ _id: new mongoose.Types.ObjectId(res.body.data.id) }, { $set: { createdAt: ago(createdAgo) } });
  return res.body.data;
}

beforeAll(async () => {
  c = await createCompanyAdmin('dashSec');
  token = await loginAs(app, c);
  sources = (await api('get', '/settings/lookups', token)).body.data.sources.map((s) => s.id);
  teamA = await Team.create({ companyId: c.company._id, name: 'Sec North' });
  teamB = await Team.create({ companyId: c.company._id, name: 'Sec South' });
  agentA = await createLimitedUser(c.company, AGENT, 'secA', { teamId: teamA._id });
  agentB = await createLimitedUser(c.company, AGENT, 'secB', { teamId: teamB._id });

  A1 = await lead({ name: 'Alpha One', ownerId: id(agentA) }, 5);
  A2 = await lead({ name: 'Alpha Two', ownerId: id(agentA), sourceId: sources[1] }, 4);
  B1 = await lead({ name: 'Beta One', ownerId: id(agentB) }, 3);
  U1 = await lead({ name: 'Unassigned Old' }, 50);
  U2 = await lead({ name: 'Unassigned New' }, 2);
  // A1 was contacted two hours after it was created, and won; A2 stays open; B1 is lost.
  await Lead.collection.updateOne({ _id: new mongoose.Types.ObjectId(A1.id) }, { $set: { firstContactedAt: ago(3), stageCategory: 'won', stageKey: 'won' } });
  await Lead.collection.updateOne({ _id: new mongoose.Types.ObjectId(B1.id) }, { $set: { stageCategory: 'lost', stageKey: 'lost' } });

  const fu = (lead, owner, team, title, dueAt, status = 'pending', extra = {}) => ({
    companyId: c.company._id, leadId: new mongoose.Types.ObjectId(lead.id), ownerId: owner.user._id, teamId: team._id, title, type: 'call', status, dueAt, ...extra,
  });
  await FollowUp.collection.insertMany([
    fu(A1, agentA, teamA, 'Call Alpha late', ago(3)),
    fu(B1, agentB, teamB, 'Call Beta late', ago(1)),
    fu(A2, agentA, teamA, 'Visit Alpha Two late', ago(10)),
    fu(A1, agentA, teamA, 'Soon Alpha', ahead(1)),
    fu(A2, agentA, teamA, 'Later Alpha Two', ahead(5)),
    fu(A1, agentA, teamA, 'Done earlier', ago(2), 'completed', { completedAt: ago(1) }),
    ...Array.from({ length: 8 }, (_, i) => fu(A1, agentA, teamA, `Filler ${i}`, ahead(20 + i))),
  ]);

  // Inventory: three units, one sold, one booked; bookings point at the first.
  const project = (await api('post', '/projects', token).send({ name: 'Sec Project', address: { city: 'Pune' } })).body.data;
  const unit = async (n, priceMinor) =>
    (await api('post', '/properties', token).send({ projectId: project.id, unitNumber: `S-${n}`, title: `Sec Unit ${n}`, type: 'apartment', bedrooms: 2, priceMinor })).body.data.id;
  unitId = await unit(1, 500_000_000);
  const sold = await unit(2, 300_000_000);
  const booked = await unit(3, 200_000_000);
  await unit(4, 100_000_000);
  await Property.collection.updateOne({ _id: new mongoose.Types.ObjectId(sold) }, { $set: { status: 'sold' } });
  await Property.collection.updateOne({ _id: new mongoose.Types.ObjectId(booked) }, { $set: { status: 'booked' } });

  const booking = (n, agent, team, lead, price, daysAgo, propertyId = oid()) => ({
    companyId: c.company._id, bookingCode: `SEC-${n}`, propertyId, isActive: true, status: 'confirmed', leadId: new mongoose.Types.ObjectId(lead.id),
    agentId: agent.user._id, teamId: team._id, agreedPriceMinor: price, bookingDate: ago(daysAgo * 24), confirmation: { confirmedAt: ago(daysAgo * 24) },
  });
  await Booking.collection.insertMany([
    booking(1, agentA, teamA, A1, 500_000_000, 1, new mongoose.Types.ObjectId(unitId)),
    booking(2, agentA, teamA, A2, 111_000_000, 2),
    booking(3, agentB, teamB, B1, 222_000_000, 3),
    booking(4, agentB, teamB, B1, 333_000_000, 4),
    booking(5, agentA, teamA, A1, 444_000_000, 5),
    booking(6, agentA, teamA, A1, 555_000_000, 6),
  ]);

  // Activity: a team note by the admin and a private note by agent A.
  await api('post', `/leads/${A1.id}/notes`, token).send({ text: 'Team can read this', visibility: 'team' });
  await api('post', `/leads/${A1.id}/notes`, await loginAs(app, agentA)).send({ text: 'Only agent A can read this', visibility: 'private' });
});

describe('GET /dashboard/sections', () => {
  it('lists recent leads newest first, up to eight', async () => {
    const s = await sections();
    expect(s.recentLeads.map((l) => l.name)).toEqual(['Unassigned New', 'Beta One', 'Alpha Two', 'Alpha One', 'Unassigned Old']);
    expect(s.recentLeads[0]).toMatchObject({ leadCode: expect.stringMatching(/^LD-/), ownerName: null });
    expect(s.recentLeads[2]).toMatchObject({ ownerName: 'User secA', sourceName: expect.any(String) });
  });

  it('lists recent activity with the lead it belongs to, newest first, and hides private notes from everyone but the author', async () => {
    const s = await sections();
    const texts = s.recentActivity.map((a) => a.summary);
    expect(texts[0]).toBe('Team can read this');
    expect(texts).not.toContain('Only agent A can read this');
    expect(s.recentActivity[0]).toMatchObject({ type: 'note', leadName: 'Alpha One', leadId: A1.id, actorName: 'Test Admin' });
    expect(s.recentActivity.length).toBeLessThanOrEqual(10);
    expect(s.recentActivity.map((a) => a.occurredAt)).toEqual([...s.recentActivity.map((a) => a.occurredAt)].sort().reverse());

    const mine = await sections('period=year', await loginAs(app, agentA));
    expect(mine.recentActivity.map((a) => a.summary)).toContain('Only agent A can read this');
    expect(mine.recentActivity.every((a) => ['Alpha One', 'Alpha Two'].includes(a.leadName))).toBe(true);
  });

  it('lists upcoming follow-ups soonest first and overdue ones most overdue first', async () => {
    const s = await sections();
    expect(s.upcomingFollowUps.items.map((f) => f.title).slice(0, 2)).toEqual(['Soon Alpha', 'Later Alpha Two']);
    expect(s.upcomingFollowUps.items).toHaveLength(8); // capped, while the total says how many exist
    expect(s.upcomingFollowUps.total).toBe(10);
    expect(s.upcomingFollowUps.items[0]).toMatchObject({ leadName: 'Alpha One', ownerName: 'User secA', overdueMinutes: 0 });

    expect(s.overdueFollowUps.items.map((f) => f.title)).toEqual(['Visit Alpha Two late', 'Call Alpha late', 'Call Beta late']);
    expect(s.overdueFollowUps.total).toBe(3);
    expect(s.overdueFollowUps.items[0].overdueMinutes).toBeGreaterThanOrEqual(599);
    expect(s.overdueFollowUps.items.some((f) => f.title === 'Done earlier')).toBe(false); // completed tasks are neither
  });

  it('filters follow-ups by agent, team and source', async () => {
    expect((await sections(`period=year&ownerId=${id(agentB)}`)).overdueFollowUps.items.map((f) => f.title)).toEqual(['Call Beta late']);
    expect((await sections(`period=year&teamId=${teamA._id}`)).overdueFollowUps.total).toBe(2);
    const second = await sections(`period=year&sourceId=${sources[1]}`); // only Alpha Two came from the second source
    expect(second.overdueFollowUps.items.map((f) => f.title)).toEqual(['Visit Alpha Two late']);
    expect(second.upcomingFollowUps.items.map((f) => f.title)).toEqual(['Later Alpha Two']);
    expect(second.recentLeads.map((l) => l.name)).toEqual(['Alpha Two']);
  });

  it('lists unassigned open leads, longest waiting first, only for people who can assign', async () => {
    const s = await sections();
    expect(s.unassignedLeads.total).toBe(2);
    expect(s.unassignedLeads.items.map((l) => l.name)).toEqual(['Unassigned Old', 'Unassigned New']);
    const agent = await sections('period=year', await loginAs(app, agentA));
    expect(agent.unassignedLeads).toBeNull();
    // An agent filter and the unassigned queue contradict each other, so the queue is left out.
    expect((await sections(`period=year&ownerId=${id(agentA)}`)).unassignedLeads).toBeNull();
    expect((await sections(`period=year&sourceId=${sources[1]}`)).unassignedLeads.total).toBe(0);
  });

  it('ranks agents by outcomes in the period, with response time and follow-up discipline', async () => {
    const s = await sections();
    expect(s.agentPerformance.map((a) => a.name)).toEqual(['User secA', 'User secB']);
    expect(s.agentPerformance[0]).toMatchObject({
      leads: 2, won: 1, open: 1, lost: 0, contacted: 1, conversionRate: 50, teamName: 'Sec North', followUpsCompleted: 1, followUpsOverdue: 2,
    });
    expect(s.agentPerformance[0].avgFirstResponseMinutes).toBe(120); // created 5h ago, contacted 3h ago
    expect(s.agentPerformance[1]).toMatchObject({ leads: 1, lost: 1, won: 0, conversionRate: 0, avgFirstResponseMinutes: null });
    const team = await sections(`period=year&teamId=${teamB._id}`);
    expect(team.agentPerformance.map((a) => a.name)).toEqual(['User secB']);
  });

  it('needs report:view for agent performance, and an agent only ever sees themselves', async () => {
    const t = await loginAs(app, agentA);
    expect((await sections('period=year', t)).agentPerformance).toBeNull();
    const reporter = await createLimitedUser(c.company, [...AGENT, 'report:view'], 'secRep', { dataScope: 'own', teamId: teamA._id });
    await Lead.collection.updateOne({ _id: new mongoose.Types.ObjectId(A2.id) }, { $set: { ownerId: reporter.user._id } });
    const own = await sections('period=year', await loginAs(app, reporter));
    expect(own.agentPerformance.map((a) => a.name)).toEqual(['User secRep']);
    await Lead.collection.updateOne({ _id: new mongoose.Types.ObjectId(A2.id) }, { $set: { ownerId: agentA.user._id } });
  });

  it('shows the latest five bookings with the lead, unit and agent, for roles that may view bookings', async () => {
    const s = await sections();
    expect(s.recentBookings.map((b) => b.bookingCode)).toEqual(['SEC-1', 'SEC-2', 'SEC-3', 'SEC-4', 'SEC-5']);
    expect(s.recentBookings[0]).toMatchObject({ leadName: 'Alpha One', propertyTitle: 'Sec Unit 1', unitNumber: 'S-1', agentName: 'User secA', agreedPriceMinor: 500_000_000, status: 'confirmed' });
    expect(s.recentBookings[1].propertyTitle).toBeNull(); // that unit no longer exists: shown without inventing a name
    expect((await sections(`period=year&ownerId=${id(agentB)}`)).recentBookings.map((b) => b.bookingCode)).toEqual(['SEC-3', 'SEC-4']);
    expect((await sections(`period=year&sourceId=${sources[1]}`)).recentBookings.map((b) => b.bookingCode)).toEqual(['SEC-2']);

    expect((await sections('period=year', await loginAs(app, agentA))).recentBookings).toBeNull();
    const viewer = await createLimitedUser(c.company, [...AGENT, 'booking:view'], 'secBook', { dataScope: 'own' });
    expect((await sections('period=year', await loginAs(app, viewer))).recentBookings).toEqual([]);
  });

  it('summarises the inventory by status, with the value still on sale', async () => {
    const s = await sections();
    expect(s.inventory.total).toBe(4);
    expect(Object.fromEntries(s.inventory.byStatus.map((x) => [x.key, x.units]))).toEqual({ available: 2, reserved: 0, booked: 1, sold: 1, unavailable: 0 });
    expect(s.inventory.availableValueMinor).toBe(600_000_000);
    expect(s.inventory.soldOrBookedPercent).toBe(50);
    expect((await sections('period=year', await loginAs(app, agentA))).inventory).toBeNull();
    const viewer = await createLimitedUser(c.company, [...AGENT, 'property:view'], 'secInv', { dataScope: 'own' });
    expect((await sections('period=year', await loginAs(app, viewer))).inventory.total).toBe(4); // inventory is company-wide
  });

  it('never shows another company, needs dashboard:view, and validates like the overview', async () => {
    const other = await createCompanyAdmin('dashSecOther');
    const t = await loginAs(app, other);
    const s = await sections('period=year', t);
    expect(s.recentLeads).toEqual([]);
    expect(s.recentActivity).toEqual([]);
    expect(s.upcomingFollowUps).toEqual({ total: 0, items: [] });
    expect(s.overdueFollowUps.total).toBe(0);
    expect(s.agentPerformance).toEqual([]);
    expect(s.recentBookings).toEqual([]);
    expect(s.inventory.total).toBe(0);

    const noView = await createLimitedUser(c.company, ['lead:view'], 'secNoView', { dataScope: 'company' });
    expect((await api('get', '/dashboard/sections', await loginAs(app, noView))).status).toBe(403);
    expect((await request(app).get('/api/v1/dashboard/sections')).status).toBe(401);
    expect((await api('get', '/dashboard/sections?period=custom', token)).status).toBe(422);
  });
});
