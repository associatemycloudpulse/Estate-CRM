import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { AuditLog } from '../src/modules/audit-logs/audit-log.model.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { LeadAssignment } from '../src/modules/leads/lead-assignment.model.js';
import { Team } from '../src/modules/teams/team.model.js';
import { User } from '../src/modules/users/user.model.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));

const AGENT = ['lead:view', 'lead:create', 'lead:update'];
let seq = 0;
const phone = () => `96${String(10000000 + (seq += 1)).padStart(8, '0')}`;

let c;
let token;
let source;
const mk = async (over = {}) => (await api('post', '/leads', token).send({ name: 'Eng Lead', phone: phone(), sourceId: source, ...over })).body.data;
const id = (u) => u.user._id.toString();
const settings = (assignment) => api('patch', '/settings', token).send({ assignment });
const userDoc = (u) => User.findById(u.user._id);

beforeAll(async () => {
  c = await createCompanyAdmin('agentsP5');
  token = await loginAs(app, c);
  source = (await api('get', '/settings/lookups', token)).body.data.sources[0].id;
});

describe('agent profile fields on users', () => {
  it('creates and edits branch, territories, projects, skills and languages', async () => {
    const role = (await api('get', '/roles', token)).body.data.find((r) => r.key === 'sales_agent');
    const project = (await api('post', '/projects', token).send({ name: 'Profile Proj', address: { city: 'Pune' } })).body.data;
    const created = await api('post', '/users', token).send({
      name: 'Profile Agent',
      email: 'profile.agent@test.local',
      password: 'Passw0rd123',
      roleId: role.id,
      branch: 'Pune HQ',
      territories: ['Baner', ' Wakad ', 'Baner'],
      projectIds: [project.id],
      skills: ['Luxury'],
      languages: ['Hindi', 'English'],
    });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({
      branch: 'Pune HQ',
      territories: ['Baner', 'Wakad'],
      projectIds: [project.id],
      skills: ['Luxury'],
      languages: ['Hindi', 'English'],
    });

    const edited = await api('patch', `/users/${created.body.data.id}`, token).send({ branch: null, languages: ['Marathi'], territories: [] });
    expect(edited.body.data).toMatchObject({ branch: null, languages: ['Marathi'], territories: [] });
    expect((await api('patch', `/users/${created.body.data.id}`, token).send({ projectIds: ['nope'] })).status).toBe(422);
  });
});

describe('agent list, workload, profile, availability and history', () => {
  let one;
  let two;
  let team;
  beforeAll(async () => {
    team = await Team.create({ companyId: c.company._id, name: 'Agents Team', managerId: c.user._id });
    one = await createLimitedUser(c.company, AGENT, 'agA', { teamId: team._id });
    two = await createLimitedUser(c.company, AGENT, 'agB', { teamId: team._id });
    await api('post', `/leads/assign`, token).send({ leadIds: [(await mk()).id, (await mk()).id, (await mk({ priority: 'hot' })).id], ownerId: id(one) });
  });

  it('lists agents with open leads, capacity and availability, and filters them', async () => {
    const res = await api('get', `/agents?teamId=${team._id}`, token);
    expect(res.status).toBe(200);
    const a = res.body.data.find((x) => x.name === 'User agA');
    expect(a.workload).toMatchObject({ openLeads: 3, hotLeads: 1, totalLeads: 3, capacity: null, canTakeLeads: true });
    expect(a.teamName).toBe('Agents Team');
    await api('patch', `/agents/${id(two)}/availability`, token).send({ available: false });
    const free = await api('get', `/agents?teamId=${team._id}&available=true`, token);
    expect(free.body.data.map((x) => x.name)).toEqual(['User agA']);
    const search = await api('get', '/agents?search=agB', token);
    expect(search.body.data).toHaveLength(1);
    await api('patch', `/agents/${id(two)}/availability`, token).send({ available: true });
  });

  it('shows the workload overview with totals for active agents only', async () => {
    await User.updateOne({ _id: two.user._id }, { status: 'inactive' });
    const res = await api('get', '/agents/workload', token);
    expect(res.status).toBe(200);
    expect(res.body.data.agents.some((x) => x.name === 'User agB')).toBe(false);
    expect(res.body.data.totals.openLeads).toBeGreaterThanOrEqual(3);
    await User.updateOne({ _id: two.user._id }, { status: 'active' });
  });

  it('sets capacity and reports utilisation and a blocked reason when full', async () => {
    const res = await api('patch', `/agents/${id(one)}/availability`, token).send({ maxOpenLeads: 3 });
    expect(res.status).toBe(200);
    expect(res.body.data.workload).toMatchObject({ capacity: 3, utilization: 100, canTakeLeads: false, blockedReason: 'at_capacity' });
    expect(await AuditLog.countDocuments({ action: 'agent.availability', entityId: one.user._id })).toBeGreaterThan(0);
    expect((await api('patch', `/agents/${id(one)}/availability`, token).send({ maxOpenLeads: -2 })).status).toBe(422);
    expect((await api('patch', `/agents/${id(one)}/availability`, token).send({})).status).toBe(422);
    await api('patch', `/agents/${id(one)}/availability`, token).send({ maxOpenLeads: null });
  });

  it('returns a profile with performance and the assignment history of the agent', async () => {
    const profile = await api('get', `/agents/${id(one)}?days=30`, token);
    expect(profile.status).toBe(200);
    expect(profile.body.data).toMatchObject({ name: 'User agA', teamLeaderName: 'Test Admin' });
    expect(profile.body.data.performance).toMatchObject({ days: 30, assigned: 3, leads: 3, won: 0, conversionRate: 0 });

    const history = await api('get', `/agents/${id(one)}/assignments`, token);
    expect(history.body.data).toHaveLength(3);
    expect(history.body.data[0]).toMatchObject({ direction: 'received', kind: 'bulk', to: 'User agA' });
    expect(history.body.meta.total).toBe(3);
    expect((await api('get', '/agents/64b000000000000000000009', token)).status).toBe(404);
    expect((await api('get', `/agents/${id(one)}?days=0`, token)).status).toBe(422);
  });

  it('shows team workload and performance, with member rows', async () => {
    const res = await api('get', `/agents/teams/${team._id}`, token);
    expect(res.status).toBe(200);
    expect(res.body.data.team).toMatchObject({ name: 'Agents Team', managerName: 'Test Admin' });
    expect(res.body.data.workload).toMatchObject({ members: 2, openLeads: 3, hotLeads: 1 });
    expect(res.body.data.members.map((m) => m.name)).toEqual(['User agA', 'User agB']);
    expect(res.body.data.performance.assigned).toBe(3);
    expect((await api('get', '/agents/teams/64b000000000000000000009', token)).status).toBe(404);
  });
});

describe('who can see which agents', () => {
  it('limits own scope to themselves and team scope to their team, and needs user:view', async () => {
    const team = await Team.create({ companyId: c.company._id, name: 'Scope Team' });
    const other = await Team.create({ companyId: c.company._id, name: 'Other Scope Team' });
    const lead = await createLimitedUser(c.company, ['user:view', 'team:view', 'lead:view', 'lead:update'], 'scopeLead', { dataScope: 'team', teamId: team._id });
    const mate = await createLimitedUser(c.company, AGENT, 'scopeMate', { teamId: team._id });
    const stranger = await createLimitedUser(c.company, AGENT, 'scopeStranger', { teamId: other._id });
    const solo = await createLimitedUser(c.company, ['user:view', 'lead:view', 'lead:update'], 'scopeSolo', { dataScope: 'own' });

    const teamToken = await loginAs(app, lead);
    const names = (await api('get', '/agents', teamToken)).body.data.map((a) => a.name);
    expect(names).toEqual(expect.arrayContaining(['User scopeLead', 'User scopeMate']));
    expect(names).not.toContain('User scopeStranger');
    expect((await api('get', `/agents/${id(mate)}`, teamToken)).status).toBe(200);
    expect((await api('get', `/agents/${id(stranger)}`, teamToken)).status).toBe(404);
    expect((await api('get', `/agents/teams/${team._id}`, teamToken)).status).toBe(200);
    expect((await api('get', `/agents/teams/${other._id}`, teamToken)).status).toBe(404);

    const soloToken = await loginAs(app, solo);
    expect((await api('get', '/agents', soloToken)).body.data.map((a) => a.name)).toEqual(['User scopeSolo']);
    expect((await api('get', `/agents/${id(mate)}`, soloToken)).status).toBe(404);
  });

  it('refuses callers without the permission', async () => {
    const nobody = await createLimitedUser(c.company, ['lead:view'], 'agNobody', { dataScope: 'company' });
    const t = await loginAs(app, nobody);
    for (const path of ['/agents', `/agents/${c.user._id}`, `/agents/${c.user._id}/assignments`, '/agents/workload']) {
      expect((await api('get', path, t)).status).toBe(403);
    }
    expect((await api('patch', `/agents/${c.user._id}/availability`, t).send({ available: false })).status).toBe(403);
    expect((await api('get', `/agents/teams/${(await Team.create({ companyId: c.company._id, name: 'Perm Team' }))._id}`, t)).status).toBe(403);
    expect((await request(app).get('/api/v1/agents')).status).toBe(401);
  });

  it('keeps agents of another company invisible', async () => {
    const other = await createCompanyAdmin('agentsP5other');
    const t = await loginAs(app, other);
    const res = await api('get', `/agents/${c.user._id}`, t);
    expect(res.status).toBe(404);
    expect((await api('get', '/agents', t)).body.data.every((a) => a.name !== 'Test Admin' || a.id !== c.user._id.toString())).toBe(true);
  });
});

describe('manual assignment respects availability', () => {
  let agent;
  beforeAll(async () => {
    agent = await createLimitedUser(c.company, AGENT, 'manAvail');
  });

  it('asks for confirmation before assigning to an unavailable agent, then allows it', async () => {
    await User.updateOne({ _id: agent.user._id }, { 'assignment.available': false });
    const lead = await mk();
    const refused = await api('post', `/leads/${lead.id}/assign`, token).send({ ownerId: id(agent) });
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('AGENT_UNAVAILABLE');
    expect(refused.body.details).toMatchObject({ reason: 'unavailable' });
    expect((await Lead.findById(lead.id)).ownerId).toBeFalsy();

    const confirmed = await api('post', `/leads/${lead.id}/assign`, token).send({ ownerId: id(agent), allowUnavailable: true });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.data.ownerName).toBe('User manAvail');
    await User.updateOne({ _id: agent.user._id }, { 'assignment.available': true });
  });

  it('applies the same check at capacity and in bulk, skipping leads that no longer fit', async () => {
    const open = await Lead.countDocuments({ ownerId: agent.user._id, stageCategory: 'open', archivedAt: null });
    await User.updateOne({ _id: agent.user._id }, { 'assignment.maxOpenLeads': open });
    const lead = await mk();
    const full = await api('post', `/leads/${lead.id}/assign`, token).send({ ownerId: id(agent) });
    expect(full.body).toMatchObject({ code: 'AGENT_UNAVAILABLE', details: { reason: 'at_capacity' } });

    await User.updateOne({ _id: agent.user._id }, { 'assignment.maxOpenLeads': open + 2 });
    const ids = [(await mk()).id, (await mk()).id, (await mk()).id];
    const bulk = await api('post', '/leads/assign', token).send({ leadIds: ids, ownerId: id(agent) });
    expect(bulk.status).toBe(200);
    expect(bulk.body.data.assigned).toBe(2);
    expect(bulk.body.data.skipped).toEqual([expect.objectContaining({ reason: 'at_capacity' })]);

    const forced = await api('post', '/leads/assign', token).send({ leadIds: [lead.id], ownerId: id(agent), allowUnavailable: true });
    expect(forced.body.data.assigned).toBe(1);

    await User.updateOne({ _id: agent.user._id }, { 'assignment.available': false });
    const blocked = await api('post', '/leads/assign', token).send({ leadIds: [(await mk()).id], ownerId: id(agent) });
    expect(blocked.status).toBe(409);
    await User.updateOne({ _id: agent.user._id }, { 'assignment.available': true, 'assignment.maxOpenLeads': null });
  });

  it('records previous owner, new owner, who assigned and why on a reassignment', async () => {
    const other = await createLimitedUser(c.company, AGENT, 'manAvail2');
    const lead = await mk({ ownerId: id(agent) });
    await api('post', `/leads/${lead.id}/assign`, token).send({ ownerId: id(other), reason: 'Agent on leave' });
    const row = await LeadAssignment.findOne({ leadId: lead.id }).sort({ createdAt: -1 });
    expect(row.fromUserId.toString()).toBe(id(agent));
    expect(row.toUserId.toString()).toBe(id(other));
    expect(row.assignedById.toString()).toBe(c.user._id.toString());
    expect(row.reason).toBe('Agent on leave');
    expect(row.createdAt).toBeInstanceOf(Date);
    // Each lead has exactly one primary owner.
    expect((await Lead.findById(lead.id)).ownerId.toString()).toBe(id(other));
  });
});

describe('concurrent assignment', () => {
  it('lets only one of two simultaneous assignments of the same lead win', async () => {
    const x = await createLimitedUser(c.company, AGENT, 'raceX');
    const y = await createLimitedUser(c.company, AGENT, 'raceY');
    const lead = await mk();
    const [r1, r2] = await Promise.all([
      api('post', `/leads/${lead.id}/assign`, token).send({ ownerId: id(x) }),
      api('post', `/leads/${lead.id}/assign`, token).send({ ownerId: id(y) }),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    const loser = r1.status === 409 ? r1 : r2;
    expect(loser.body.code).toBe('ASSIGNMENT_CONFLICT');
    expect(await LeadAssignment.countDocuments({ leadId: lead.id })).toBe(1);
    const owner = (await Lead.findById(lead.id)).ownerId.toString();
    expect([id(x), id(y)]).toContain(owner);
  });

  it('gives simultaneously created leads to different agents in automatic mode', async () => {
    const auto = await createCompanyAdmin('agentsP5auto');
    const t = await loginAs(app, auto);
    const src = (await api('get', '/settings/lookups', t)).body.data.sources[0].id;
    await createLimitedUser(auto.company, AGENT, 'rrA');
    await createLimitedUser(auto.company, AGENT, 'rrB');
    await api('patch', '/settings', t).send({ assignment: { mode: 'automatic' } });
    const created = await Promise.all(
      [1, 2].map(() => api('post', '/leads', t).send({ name: 'Parallel', phone: phone(), sourceId: src })),
    );
    const owners = created.map((r) => r.body.data.ownerName);
    expect(new Set(owners).size).toBe(2);
  });
});

describe('automatic assignment rules', () => {
  let pune;
  let delhi;
  let anywhere;
  let inactive;
  let team;
  let projectA;
  let projectB;
  let specialist;

  beforeAll(async () => {
    team = await Team.create({ companyId: c.company._id, name: 'Rule Team' });
    pune = await createLimitedUser(c.company, AGENT, 'rulePune', { teamId: team._id });
    delhi = await createLimitedUser(c.company, AGENT, 'ruleDelhi');
    anywhere = await createLimitedUser(c.company, AGENT, 'ruleAny');
    inactive = await createLimitedUser(c.company, AGENT, 'ruleInactive');
    specialist = await createLimitedUser(c.company, AGENT, 'ruleSpecialist');
    projectA = (await api('post', '/projects', token).send({ name: 'Rule Project A', address: { city: 'Pune' } })).body.data;
    projectB = (await api('post', '/projects', token).send({ name: 'Rule Project B', address: { city: 'Delhi' } })).body.data;
    await User.updateOne({ _id: pune.user._id }, { 'profile.territories': ['Pune'] });
    await User.updateOne({ _id: delhi.user._id }, { 'profile.territories': ['Delhi'] });
    await User.updateOne({ _id: specialist.user._id }, { 'profile.projectIds': [projectA.id], 'profile.territories': ['Pune'] });
    await User.updateOne({ _id: inactive.user._id }, { status: 'inactive' });
    // Only the rule agents take part from here on: park every other agent.
    await User.updateMany(
      { companyId: c.company._id, _id: { $nin: [pune, delhi, anywhere, specialist].map((u) => u.user._id) }, 'assignment.available': { $ne: false } },
      { 'assignment.available': false },
    );
    await settings({ mode: 'automatic' });
  });

  const ownerOf = async (over) => (await mk(over)).ownerName;

  it('never gives automatic leads to inactive agents', async () => {
    const owners = new Set();
    for (let i = 0; i < 8; i += 1) owners.add(await ownerOf());
    expect(owners.has('User ruleInactive')).toBe(false);
    expect(owners.size).toBeGreaterThan(1);
  });

  it('rotates evenly between eligible agents', async () => {
    await User.updateMany({ _id: { $in: [pune, delhi, anywhere, specialist].map((u) => u.user._id) } }, { $unset: { 'assignment.lastAssignedAt': 1 } });
    const counts = {};
    for (let i = 0; i < 8; i += 1) {
      const n = await ownerOf();
      counts[n] = (counts[n] ?? 0) + 1;
    }
    expect(Object.values(counts)).toEqual([2, 2, 2, 2]);
  });

  it('sends leads by territory when the rule is on, keeping agents without territories eligible', async () => {
    await settings({ rules: { matchTerritory: true } });
    const owners = new Set();
    for (let i = 0; i < 6; i += 1) owners.add(await ownerOf({ location: { city: 'Delhi' } }));
    expect(owners.has('User ruleDelhi')).toBe(true);
    expect(owners.has('User rulePune')).toBe(false);
    expect(owners.has('User ruleSpecialist')).toBe(false);
    expect(owners.has('User ruleAny')).toBe(true); // no territory set = covers everywhere
    expect((await api('get', '/settings', token)).body.data.assignment.rules).toMatchObject({ matchTerritory: true, matchTeam: false });
  });

  it('prefers the specialists of the project a lead is interested in', async () => {
    await settings({ rules: { matchTerritory: false, matchProject: true } });
    for (let i = 0; i < 3; i += 1) expect(await ownerOf({ interestedProjectIds: [projectA.id] })).toBe('User ruleSpecialist');
    // Nobody specialises in project B, so only agents with no project restriction qualify.
    const owners = new Set();
    for (let i = 0; i < 6; i += 1) owners.add(await ownerOf({ interestedProjectIds: [projectB.id] }));
    expect(owners.has('User ruleSpecialist')).toBe(false);
    expect(owners.size).toBeGreaterThan(0);
    expect((await api('post', '/leads', token).send({ name: 'Bad Proj', phone: phone(), sourceId: source, interestedProjectIds: ['64b000000000000000000009'] })).status).toBe(422);
  });

  it('keeps a lead that already has a team inside that team when the team rule is on', async () => {
    await settings({ rules: { matchProject: false, matchTeam: true } });
    for (let i = 0; i < 3; i += 1) expect(await ownerOf({ teamId: team._id.toString() })).toBe('User rulePune');
    await settings({ rules: { matchTeam: false } });
  });

  it('skips unavailable and at-capacity agents and falls back to the unassigned queue', async () => {
    await User.updateMany({ _id: { $in: [pune, delhi, specialist].map((u) => u.user._id) } }, { 'assignment.available': false });
    const open = await Lead.countDocuments({ ownerId: anywhere.user._id, stageCategory: 'open', archivedAt: null });
    await User.updateOne({ _id: anywhere.user._id }, { 'assignment.maxOpenLeads': open });
    const lead = await mk();
    expect(lead.ownerId).toBeNull();
    expect(await LeadAssignment.countDocuments({ leadId: lead.id })).toBe(0);
    const queue = await api('get', '/leads?unassigned=true', token);
    expect(queue.body.data.some((l) => l.id === lead.id)).toBe(true);
  });

  it('validates the rules payload and is limited to settings managers', async () => {
    expect((await settings({ rules: { matchTeam: 'yes' } })).status).toBe(422);
    const viewer = await createLimitedUser(c.company, ['lead:view'], 'ruleViewer', { dataScope: 'company' });
    const t = await loginAs(app, viewer);
    expect((await api('patch', '/settings', t).send({ assignment: { rules: { matchTeam: true } } })).status).toBe(403);
  });
});

describe('deactivating an agent releases their leads', () => {
  it('keeps the leads by default and reports how many are open', async () => {
    const agent = await createLimitedUser(c.company, AGENT, 'dropKeep');
    await mk({ ownerId: id(agent) });
    const res = await api('post', `/users/${id(agent)}/status`, token).send({ status: 'inactive' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'inactive', openLeads: 1, released: null });
  });

  it('returns the leads to the unassigned queue and records a release in the history', async () => {
    const agent = await createLimitedUser(c.company, AGENT, 'dropFree');
    const leads = [await mk({ ownerId: id(agent) }), await mk({ ownerId: id(agent) })];
    const res = await api('post', `/users/${id(agent)}/status`, token).send({ status: 'inactive', leads: 'unassign' });
    expect(res.body.data).toMatchObject({ openLeads: 0, released: { moved: 2, failed: 0, remaining: 0 } });
    for (const lead of leads) {
      const doc = await Lead.findById(lead.id);
      expect(doc.ownerId).toBeFalsy();
      const row = await LeadAssignment.findOne({ leadId: lead.id, kind: 'release' });
      expect(row.fromUserId.toString()).toBe(id(agent));
      expect(row.toUserId).toBeUndefined();
    }
  });

  it('moves the leads to a chosen active agent, notifies them and keeps the history', async () => {
    const from = await createLimitedUser(c.company, AGENT, 'dropFrom');
    const to = await createLimitedUser(c.company, AGENT, 'dropTo');
    const lead = await mk({ ownerId: id(from) });
    const res = await api('post', `/users/${id(from)}/status`, token).send({ status: 'inactive', leads: 'reassign', reassignToId: id(to) });
    expect(res.status).toBe(200);
    expect((await Lead.findById(lead.id)).ownerId.toString()).toBe(id(to));
    const row = await LeadAssignment.findOne({ leadId: lead.id, kind: 'transfer' });
    expect(row).toMatchObject({ reason: 'User dropFrom was deactivated' });
    expect(row.fromUserId.toString()).toBe(id(from));
    const { Notification } = await import('../src/modules/notifications/notification.model.js');
    expect(await Notification.countDocuments({ userId: to.user._id, type: 'lead_assigned' })).toBe(1);
  });

  it('needs a target for reassign and refuses an inactive or same target', async () => {
    const from = await createLimitedUser(c.company, AGENT, 'dropBad');
    const gone = await createLimitedUser(c.company, AGENT, 'dropGone');
    await User.updateOne({ _id: gone.user._id }, { status: 'inactive' });
    await mk({ ownerId: id(from) });
    expect((await api('post', `/users/${id(from)}/status`, token).send({ status: 'inactive', leads: 'reassign' })).status).toBe(422);
    expect((await api('post', `/users/${id(from)}/status`, token).send({ status: 'inactive', leads: 'reassign', reassignToId: id(gone) })).status).toBe(422);
    expect((await api('post', `/users/${id(from)}/status`, token).send({ status: 'inactive', leads: 'reassign', reassignToId: id(from) })).status).toBe(422);
  });
});
