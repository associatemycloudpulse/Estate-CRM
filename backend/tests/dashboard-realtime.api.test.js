// Live dashboard refresh: the server tells open dashboards to refetch, but only those whose role and data scope cover the change.
import http from 'node:http';
import request from 'supertest';
import { io as connect } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { Booking } from '../src/modules/bookings/booking.model.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { Property } from '../src/modules/properties/property.model.js';
import { runFollowUpJobs } from '../src/modules/follow-ups/reminders.service.js';
import { Team } from '../src/modules/teams/team.model.js';
import { DASHBOARD_EVENT, canSeeDashboardChange } from '../src/realtime/dashboard-events.js';
import { closeRealtime, initRealtime } from '../src/realtime/index.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));

/* ----------------------------------------------------------------------- who may be told */

const person = (over = {}) => ({ userId: 'me', teamId: 'tA', permissions: ['dashboard:view'], dataScope: 'own', ...over });

describe('canSeeDashboardChange', () => {
  it('needs dashboard:view', () => {
    expect(canSeeDashboardChange(person({ permissions: ['lead:view'], dataScope: 'company' }), { ownerIds: ['me'] })).toBe(false);
    expect(canSeeDashboardChange(person({ permissions: ['*'], dataScope: 'company' }), { ownerIds: ['x'] })).toBe(true);
    expect(canSeeDashboardChange(undefined, { ownerIds: ['me'] })).toBe(false);
  });

  it('tells an own-scope person only about their own leads', () => {
    expect(canSeeDashboardChange(person(), { ownerIds: ['me'] })).toBe(true);
    expect(canSeeDashboardChange(person(), { ownerIds: ['someone'] })).toBe(false);
    expect(canSeeDashboardChange(person(), { ownerIds: ['someone'], teamIds: ['tA'] })).toBe(false); // own scope ignores teams
    expect(canSeeDashboardChange(person(), { ownerIds: ['someone', 'me'] })).toBe(true); // e.g. a lead moved to or from them
  });

  it('tells a team-scope person about their own and their team\'s leads', () => {
    const lead = person({ dataScope: 'team' });
    expect(canSeeDashboardChange(lead, { ownerIds: ['x'], teamIds: ['tA'] })).toBe(true);
    expect(canSeeDashboardChange(lead, { ownerIds: ['x'], teamIds: ['tB'] })).toBe(false);
    expect(canSeeDashboardChange(lead, { ownerIds: ['me'], teamIds: [] })).toBe(true);
    expect(canSeeDashboardChange(person({ dataScope: 'team', teamId: null }), { ownerIds: ['x'], teamIds: [null] })).toBe(false);
  });

  it('tells a company-scope person about everything with an owner', () => {
    expect(canSeeDashboardChange(person({ dataScope: 'company' }), { ownerIds: ['anyone'], teamIds: [] })).toBe(true);
  });

  it('tells only people who can assign (and see the whole company) about unassigned leads', () => {
    const none = { ownerIds: [null], teamIds: [null] };
    expect(canSeeDashboardChange(person({ dataScope: 'company', permissions: ['dashboard:view', 'lead:assign'] }), none)).toBe(true);
    expect(canSeeDashboardChange(person({ dataScope: 'company' }), none)).toBe(false);
    expect(canSeeDashboardChange(person({ dataScope: 'team', permissions: ['dashboard:view', 'lead:assign'] }), none)).toBe(false);
    expect(canSeeDashboardChange(person({ permissions: ['dashboard:view', 'lead:assign'] }), none)).toBe(false);
  });
});

/* ------------------------------------------------------------------ over a real socket */

const AGENT = ['dashboard:view', 'lead:view', 'lead:create', 'lead:update', 'followup:view', 'followup:manage'];
let server;
let url;
let c;
let other;
let token;
let sourceId;
let teamA;
let teamB;
let agentA;
let agentB;
let teamLead;
let noView;
let owner;
let seq = 0;
const sockets = [];
const phone = () => `93${String(40000000 + (seq += 1)).padStart(8, '0')}`;
const id = (u) => u.user._id.toString();

const open = (t) =>
  new Promise((resolve, reject) => {
    const s = connect(url, { auth: { token: t }, transports: ['websocket'], reconnection: false });
    sockets.push(s);
    s.on('connect', () => resolve(s));
    s.on('connect_error', reject);
  });

/** Collects dashboard signals for a person; `since()` resolves after `ms` with everything received. */
function listen(socket) {
  const got = [];
  socket.on(DASHBOARD_EVENT, (payload) => got.push(payload));
  return {
    got,
    wait: async (ms = 700) => {
      await new Promise((r) => setTimeout(r, ms));
      return got.splice(0);
    },
  };
}

let listeners;
const mk = async (over = {}) => (await api('post', '/leads', token).send({ name: 'Live Lead', phone: phone(), sourceId, ...over })).body.data;
const settle = async () => {
  await new Promise((r) => setTimeout(r, 600));
  for (const l of Object.values(listeners)) l.got.splice(0);
};
const reasons = (list) => list.map((e) => e.reason);

beforeAll(async () => {
  server = http.createServer(app);
  initRealtime(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${server.address().port}`;

  c = await createCompanyAdmin('dashRt');
  other = await createCompanyAdmin('dashRtOther');
  token = await loginAs(app, c);
  sourceId = (await api('get', '/settings/lookups', token)).body.data.sources[0].id;
  teamA = await Team.create({ companyId: c.company._id, name: 'Rt North' });
  teamB = await Team.create({ companyId: c.company._id, name: 'Rt South' });
  agentA = await createLimitedUser(c.company, AGENT, 'rtA', { teamId: teamA._id });
  agentB = await createLimitedUser(c.company, AGENT, 'rtB', { teamId: teamB._id });
  teamLead = await createLimitedUser(c.company, AGENT, 'rtLead', { dataScope: 'team', teamId: teamA._id });
  noView = await createLimitedUser(c.company, ['lead:view'], 'rtNoView', { dataScope: 'company' });
  owner = await createCompanyAdmin('dashRtOwner'); // a company admin of a third company, for isolation

  listeners = {
    admin: listen(await open(token)),
    agentA: listen(await open(await loginAs(app, agentA))),
    agentB: listen(await open(await loginAs(app, agentB))),
    teamLead: listen(await open(await loginAs(app, teamLead))),
    noView: listen(await open(await loginAs(app, noView))),
    other: listen(await open(await loginAs(app, other))),
    owner: listen(await open(await loginAs(app, owner))),
  };
  await settle();
});

afterAll(async () => {
  for (const s of sockets) s.close();
  await closeRealtime();
  await new Promise((resolve) => server.close(resolve));
});

describe('live dashboard signals', () => {
  it('announces a new lead only to the people whose scope covers it', async () => {
    await mk({ ownerId: id(agentA) });
    await new Promise((r) => setTimeout(r, 700));
    expect(reasons(listeners.admin.got)).toContain('lead_created');
    expect(reasons(listeners.agentA.got)).toContain('lead_created'); // their own lead
    expect(reasons(listeners.teamLead.got)).toContain('lead_created'); // their team's lead
    expect(listeners.agentB.got).toEqual([]); // someone else's lead
    expect(listeners.noView.got).toEqual([]); // no dashboard permission
    expect(listeners.other.got).toEqual([]); // another company
    expect(listeners.owner.got).toEqual([]);
    const signal = listeners.admin.got[0];
    expect(Object.keys(signal).sort()).toEqual(['at', 'leadId', 'reason']); // a reason and an id, never customer data
    await settle();
  });

  it('announces an unassigned lead only to company-wide people who can assign', async () => {
    await mk();
    await new Promise((r) => setTimeout(r, 700));
    expect(reasons(listeners.admin.got)).toContain('lead_created');
    expect(listeners.agentA.got).toEqual([]);
    expect(listeners.agentB.got).toEqual([]);
    expect(listeners.teamLead.got).toEqual([]);
    await settle();
  });

  it('announces an assignment to the new owner, the previous owner and their team leads', async () => {
    const lead = await mk({ ownerId: id(agentA) });
    await settle();
    const res = await api('post', `/leads/${lead.id}/assign`, token).send({ ownerId: id(agentB) });
    expect(res.status).toBe(200);
    await new Promise((r) => setTimeout(r, 700));
    expect(reasons(listeners.agentB.got)).toContain('lead_assigned'); // new owner
    expect(reasons(listeners.agentA.got)).toContain('lead_assigned'); // previous owner: their numbers dropped
    expect(reasons(listeners.teamLead.got)).toContain('lead_assigned'); // previous owner's team lead
    expect(reasons(listeners.admin.got)).toContain('lead_assigned');
    expect(listeners.noView.got).toEqual([]);
    expect(listeners.other.got).toEqual([]);
    await settle();
  });

  it('announces a completed follow-up to its owner, their team lead and company viewers', async () => {
    const lead = await mk({ ownerId: id(agentA) });
    const fu = await api('post', '/follow-ups', token).send({ leadId: lead.id, ownerId: id(agentA), type: 'call', title: 'Call back', dueAt: new Date(Date.now() + 3_600_000).toISOString() });
    expect(fu.status).toBe(201);
    await settle();
    const done = await api('post', `/follow-ups/${fu.body.data.id}/complete`, token).send({});
    expect(done.status).toBe(200);
    await new Promise((r) => setTimeout(r, 700));
    expect(reasons(listeners.admin.got)).toContain('followup_completed');
    expect(reasons(listeners.agentA.got)).toContain('followup_completed');
    expect(reasons(listeners.teamLead.got)).toContain('followup_completed');
    expect(reasons(listeners.agentB.got)).not.toContain('followup_completed');
    expect(listeners.other.got).toEqual([]);
    await settle();
  });

  it('announces a follow-up that becomes overdue, when the reminder job notices it', async () => {
    const lead = await mk({ ownerId: id(agentA) });
    const fu = await api('post', '/follow-ups', token).send({ leadId: lead.id, ownerId: id(agentA), type: 'call', title: 'Will be late', dueAt: new Date(Date.now() + 3_600_000).toISOString() });
    await settle();
    // Let the due time pass, then run the same job the scheduler runs.
    const { FollowUp } = await import('../src/modules/follow-ups/follow-up.model.js');
    await FollowUp.collection.updateOne({ _id: new (await import('mongoose')).default.Types.ObjectId(fu.body.data.id) }, { $set: { dueAt: new Date(Date.now() - 600_000) } });
    const stats = await runFollowUpJobs();
    expect(stats.overdue).toBeGreaterThanOrEqual(1);
    await new Promise((r) => setTimeout(r, 700));
    expect(reasons(listeners.agentA.got)).toContain('followup_overdue');
    expect(reasons(listeners.admin.got)).toContain('followup_overdue');
    expect(reasons(listeners.agentB.got)).not.toContain('followup_overdue');
    expect(listeners.other.got).toEqual([]);
    await settle();
  });

  it('announces a confirmed booking to the agent who owns it and company viewers', async () => {
    const project = (await api('post', '/projects', token).send({ name: 'Rt Heights', address: { city: 'Pune' } })).body.data;
    const unit = (await api('post', '/properties', token).send({ projectId: project.id, unitNumber: 'RT-1', title: 'Rt Unit', type: 'apartment', priceMinor: 500_000_000 })).body.data;
    const lead = await mk({ ownerId: id(agentA) });
    const booking = await api('post', '/bookings', token).send({ leadId: lead.id, propertyId: unit.id, bookingAmountMinor: 0 });
    expect(booking.status).toBe(201);
    await settle();
    const res = await api('post', `/bookings/${booking.body.data.id}/confirm`, token);
    expect(res.status).toBe(200);
    await new Promise((r) => setTimeout(r, 700));
    expect(reasons(listeners.admin.got)).toContain('booking_confirmed');
    expect(reasons(listeners.agentB.got)).not.toContain('booking_confirmed');
    expect(listeners.noView.got).toEqual([]);
    expect(listeners.other.got).toEqual([]);
    // Booking rows written by the booking module are visible to the dashboard figures straight away.
    expect(await Booking.countDocuments({ companyId: c.company._id, status: 'confirmed' })).toBe(1);
    expect((await Property.findById(unit.id)).status).toBe('booked');
    expect((await Lead.findById(lead.id)).stageCategory).toBe('won');
    await settle();
  });

  it('announces a stage change (a conversion) too, to the same audience', async () => {
    const lead = await mk({ ownerId: id(agentB) });
    await settle();
    const moved = await api('post', `/leads/${lead.id}/stage`, token).send({ stageKey: 'contacted' });
    expect(moved.status).toBe(200);
    await new Promise((r) => setTimeout(r, 700));
    expect(reasons(listeners.agentB.got)).toContain('lead_stage_changed');
    expect(reasons(listeners.admin.got)).toContain('lead_stage_changed');
    expect(listeners.agentA.got).toEqual([]);
    expect(listeners.teamLead.got).toEqual([]);
    await settle();
  });

  it('stays silent when nothing is connected', async () => {
    const { emitDashboardChange, announceLeadChange } = await import('../src/realtime/dashboard-events.js');
    await expect(emitDashboardChange(c.company._id, 'lead_created', { ownerIds: ['x'] })).resolves.toBeUndefined();
    await expect(announceLeadChange(c.company._id, '64b000000000000000000001', 'lead_created')).resolves.toBeUndefined();
  });
});
