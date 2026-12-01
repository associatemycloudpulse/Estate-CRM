// New-team requests (leader asks, Admin decides) and the notice a leader gets when a lead reaches their team.
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { AuditLog } from '../src/modules/audit-logs/audit-log.model.js';
import { Notification } from '../src/modules/notifications/notification.model.js';
import { LeadSource } from '../src/modules/settings/lead-source.model.js';
import { TeamRequest } from '../src/modules/teams/team-request.model.js';
import { Team } from '../src/modules/teams/team.model.js';
import { User } from '../src/modules/users/user.model.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const AGENT = ['lead:view', 'lead:create', 'lead:update'];
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));
const id = (x) => (x.user ?? x)._id.toString();

let a;
let other;
let leader;
let leader2;
let agent;
let teamA;
const tokens = {};
let n = 0;

const person = (permissions = AGENT, opts = {}) => createLimitedUser(a.company, permissions, `trq${(n += 1)}`, opts);
const ask = (token, body) => api('post', '/teams/requests', token).send(body);
const decide = (token, requestId, verdict, body = {}) => api('post', `/teams/requests/${requestId}/${verdict}`, token).send(body);
const noticesFor = (account) => Notification.find({ userId: account.user._id }).sort({ createdAt: 1 }).lean();

beforeAll(async () => {
  await TeamRequest.init(); // the unique index must exist before duplicates are tried
  await Team.init();
  a = await createCompanyAdmin('trqA');
  other = await createCompanyAdmin('trqOther');
  const companyId = a.company._id;
  leader = await person();
  leader2 = await person();
  teamA = await Team.create({ companyId, name: 'TRQ Alpha', managerId: leader.user._id });
  await Team.create({ companyId, name: 'TRQ Bravo', managerId: leader2.user._id });
  agent = await person(AGENT, { teamId: teamA._id });
  tokens.admin = await loginAs(app, a);
  tokens.otherAdmin = await loginAs(app, other);
  tokens.leader = await loginAs(app, leader);
  tokens.leader2 = await loginAs(app, leader2);
  tokens.agent = await loginAs(app, agent);
});

describe('asking for a team', () => {
  it('stores a pending request, ignoring protected fields, and creates no team', async () => {
    const res = await ask(tokens.leader, {
      name: 'TRQ New', description: 'East side', status: 'approved', requestedBy: id(agent), managerId: id(agent), companyId: other.company._id.toString(),
    });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ name: 'TRQ New', status: 'pending', teamId: null, requestedBy: { id: id(leader) } });
    const stored = await TeamRequest.findById(res.body.data.id);
    expect(stored.companyId.toString()).toBe(a.company._id.toString());
    expect(await Team.exists({ name: 'TRQ New' })).toBeNull();
    expect(await AuditLog.countDocuments({ action: 'team.request_created', entityId: res.body.data.id })).toBe(1);
    expect((await noticesFor(a)).map((x) => x.title)).toContain('New team request: TRQ New');
  });

  it('refuses agents, bad input and duplicate names', async () => {
    expect((await ask(tokens.agent, { name: 'Agent Team' })).status).toBe(403);
    expect((await api('get', '/teams/requests', tokens.agent)).status).toBe(403);
    expect((await ask(tokens.leader, { name: 'x' })).status).toBe(422);
    expect((await ask(tokens.leader, { name: { $ne: null } })).status).toBe(422);
    expect((await ask(tokens.leader, { name: 'TRQ Alpha' })).status).toBe(409);
    expect((await ask(tokens.leader2, { name: 'TRQ New' })).status).toBe(409);
  });

  it('limits how many can wait at once', async () => {
    const busy = await person();
    await Team.create({ companyId: a.company._id, name: 'TRQ Busy', managerId: busy.user._id });
    const token = await loginAs(app, busy);
    for (let i = 1; i <= 5; i += 1) expect((await ask(token, { name: `TRQ Busy ${i}` })).status).toBe(201);
    expect((await ask(token, { name: 'TRQ Busy 6' })).body.code).toBe('TOO_MANY_REQUESTS');
  });

  it('shows a leader only their own requests, and an Admin all of them', async () => {
    await ask(tokens.leader2, { name: 'TRQ Second' });
    const mine = await api('get', '/teams/requests', tokens.leader);
    expect(mine.body.data.map((r) => r.name)).toEqual(['TRQ New']);
    const all = await api('get', '/teams/requests?status=pending&limit=100', tokens.admin);
    expect(all.body.data.map((r) => r.name)).toEqual(expect.arrayContaining(['TRQ New', 'TRQ Second']));
    expect((await api('get', '/teams/requests', tokens.otherAdmin)).body.data).toEqual([]);
  });
});

describe('deciding', () => {
  const pendingId = async (name) => (await TeamRequest.findOne({ name, status: 'pending' }))._id.toString();

  it('is refused to leaders, agents, custom team:manage roles and other companies', async () => {
    const requestId = await pendingId('TRQ New');
    const custom = await person(['team:manage', 'team:view'], { dataScope: 'company' });
    for (const token of [tokens.leader, tokens.leader2, tokens.agent, await loginAs(app, custom)]) {
      for (const verdict of ['approve', 'reject']) expect((await decide(token, requestId, verdict)).status).toBe(403);
    }
    expect((await decide(tokens.otherAdmin, requestId, 'approve')).status).toBe(404);
    expect((await TeamRequest.findById(requestId)).status).toBe('pending');
  });

  it('creates exactly one team, led by the requester, even when approved twice at once', async () => {
    const requestId = await pendingId('TRQ New');
    const results = await Promise.all([decide(tokens.admin, requestId, 'approve'), decide(tokens.admin, requestId, 'approve')]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const teams = await Team.find({ companyId: a.company._id, name: 'TRQ New' });
    expect(teams).toHaveLength(1);
    expect(teams[0].managerId.toString()).toBe(id(leader));
    expect((await TeamRequest.findById(requestId)).teamId.toString()).toBe(teams[0]._id.toString());
    expect((await decide(tokens.admin, requestId, 'approve')).status).toBe(409);
    expect((await decide(tokens.admin, requestId, 'reject')).status).toBe(409);
    expect(await AuditLog.countDocuments({ action: 'team.request_approved', entityId: requestId })).toBe(1);
    expect((await noticesFor(leader)).map((x) => x.title)).toContain('Your team request was approved: TRQ New');
    const me = await api('get', '/auth/me', tokens.leader);
    expect(me.body.data.ledTeams.map((t) => t.name)).toEqual(['TRQ Alpha', 'TRQ New']);
  });

  it('creates nothing when rejected', async () => {
    const requestId = await pendingId('TRQ Second');
    const res = await decide(tokens.admin, requestId, 'reject', { note: 'Not now' });
    expect(res.body.data).toMatchObject({ status: 'rejected', decisionNote: 'Not now', teamId: null });
    expect(await Team.exists({ name: 'TRQ Second' })).toBeNull();
    expect((await decide(tokens.admin, requestId, 'approve')).status).toBe(409);
  });

  it('puts the request back when the name was taken meanwhile', async () => {
    const created = (await ask(tokens.leader2, { name: 'TRQ Clash' })).body.data;
    await Team.create({ companyId: a.company._id, name: 'TRQ Clash' });
    expect((await decide(tokens.admin, created.id, 'approve')).body.code).toBe('DUPLICATE');
    const after = await TeamRequest.findById(created.id);
    expect(after.status).toBe('pending');
    expect(after.decidedBy).toBeUndefined();
  });

  it('can finish an approval that stopped before the team existed', async () => {
    const created = (await ask(tokens.leader2, { name: 'TRQ Half' })).body.data;
    await TeamRequest.updateOne({ _id: created.id }, { $set: { status: 'approved', decidedBy: a.user._id } });
    expect((await decide(tokens.admin, created.id, 'approve')).status).toBe(200);
    expect(await Team.countDocuments({ name: 'TRQ Half' })).toBe(1);
  });

  it('refuses the requester’s own approval and an inactive requester', async () => {
    const own = await TeamRequest.create({ companyId: a.company._id, name: 'TRQ Own', requestedBy: a.user._id });
    expect((await decide(tokens.admin, own.id, 'approve')).body.code).toBe('SELF_APPROVAL');
    const gone = await person();
    const stale = await TeamRequest.create({ companyId: a.company._id, name: 'TRQ Gone', requestedBy: gone.user._id });
    await User.updateOne({ _id: gone.user._id }, { $set: { status: 'inactive' } });
    expect((await decide(tokens.admin, stale.id, 'approve')).body.code).toBe('REQUESTER_INACTIVE');
    expect(await Team.exists({ name: { $in: ['TRQ Own', 'TRQ Gone'] } })).toBeNull();
  });
});

describe('the leader hears about leads reaching their team', () => {
  let source;
  const make = (token, extra) =>
    api('post', '/leads', token).send({ name: 'Walk In', phone: `96${String(30_000_000 + (n += 1))}`, sourceId: source.id, ...extra });
  const leadNotices = async () => (await noticesFor(leader)).filter((x) => x.type === 'lead_assigned');

  beforeAll(async () => {
    source = await LeadSource.create({ companyId: a.company._id, key: 'trq_manual', name: 'TRQ source', channel: 'manual' });
  });

  it('when it is queued for the team, and can then assign it', async () => {
    const before = (await leadNotices()).length;
    const lead = (await make(tokens.admin, { teamId: teamA._id.toString() })).body.data;
    const after = await leadNotices();
    expect(after).toHaveLength(before + 1);
    expect(after.at(-1)).toMatchObject({ title: 'Lead waiting for an agent: Walk In', link: { kind: 'lead', id: lead.id } });
    expect((await api('post', `/leads/${lead.id}/assign`, tokens.leader).send({ ownerId: id(agent) })).status).toBe(200);
    expect(await leadNotices()).toHaveLength(before + 1); // their own action
  });

  it('when someone else gives it to one of their agents, or moves it into the team', async () => {
    const before = (await leadNotices()).length;
    await make(tokens.admin, { ownerId: id(agent) });
    expect(await leadNotices()).toHaveLength(before + 1);

    const outsider = await person();
    const lead = (await make(tokens.admin, { ownerId: id(outsider) })).body.data;
    expect(await leadNotices()).toHaveLength(before + 1); // not their team
    await api('post', `/leads/${lead.id}/assign`, tokens.admin).send({ ownerId: id(agent) });
    expect((await leadNotices()).at(-1).title).toBe('New lead in TRQ Alpha: Walk In');
    expect(await leadNotices()).toHaveLength(before + 2);
  });

  it('only once when the lead is their own', async () => {
    const before = (await leadNotices()).length;
    await make(tokens.admin, { ownerId: id(leader), teamId: undefined });
    expect((await leadNotices()).length - before).toBeLessThanOrEqual(1);
  });
});
