// Users vs Agents, audit trail, visit/booking limits, concurrency, indexes and the data alignment script.
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { AuditLog } from '../src/modules/audit-logs/audit-log.model.js';
import { FollowUp } from '../src/modules/follow-ups/follow-up.model.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { Notification } from '../src/modules/notifications/notification.model.js';
import { LeadSource } from '../src/modules/settings/lead-source.model.js';
import { assertMayGiveWork } from '../src/modules/teams/team-access.js';
import { applyChanges, findMisplacedWork, findNeedsReview } from '../src/modules/teams/team-migration.js';
import { Team } from '../src/modules/teams/team.model.js';
import { User } from '../src/modules/users/user.model.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const AGENT = ['lead:view', 'lead:update'];
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));
const id = (x) => (x.user ?? x)._id.toString();

let a;
let teamA;
let teamB;
let leader;
let agent;
let rival;
let clerk;
let source;
const tokens = {};
let n = 0;

const person = (permissions = AGENT, opts = {}) => createLimitedUser(a.company, permissions, `tph${(n += 1)}`, opts);

const lead = (owner, team, extra = {}) => {
  n += 1;
  return Lead.create({
    companyId: a.company._id,
    leadCode: `TPH-${n}`,
    name: `Lead ${n}`,
    phone: `95${String(40_000_000 + n)}`,
    phoneNormalized: `95${String(40_000_000 + n)}`,
    sourceId: source._id,
    stageKey: 'new',
    stageCategory: 'open',
    stageEnteredAt: new Date(),
    ownerId: owner?.user._id,
    teamId: team?._id,
    createdBy: a.user._id,
    ...extra,
  });
};

beforeAll(async () => {
  a = await createCompanyAdmin('tph');
  const companyId = a.company._id;
  await Promise.all([Team.init(), User.init(), Lead.init()]);
  source = await LeadSource.create({ companyId, key: 'tph_manual', name: 'TPH source', channel: 'manual' });
  teamA = await Team.create({ companyId, name: 'TPH Alpha' });
  teamB = await Team.create({ companyId, name: 'TPH Bravo' });
  leader = await person(AGENT, { teamId: teamA._id });
  await Team.updateOne({ _id: teamA._id }, { $set: { managerId: leader.user._id } });
  agent = await person(AGENT, { teamId: teamA._id });
  rival = await person(AGENT, { teamId: teamB._id });
  clerk = await person(['project:view']);
  tokens.admin = await loginAs(app, a);
});

describe('Users and Agents are different lists', () => {
  it('lists every account under Users, with role, permissions and creation date', async () => {
    const res = await api('get', '/users?limit=100', tokens.admin);
    const ids = res.body.data.map((u) => u.id);
    expect(ids).toEqual(expect.arrayContaining([id(a), id(agent), id(clerk)]));
    const admin = res.body.data.find((u) => u.id === id(a));
    expect(admin.permissionSummary.all).toBe(true);
    expect(res.body.data.find((u) => u.id === id(agent)).permissionSummary).toEqual({ all: false, count: 2 });
    expect(admin.createdAt).toBeTruthy();
  });

  it('lists only people who work on leads under Agents, including a leader, with their manager', async () => {
    const res = await api('get', '/agents?limit=100', tokens.admin);
    const ids = res.body.data.map((u) => u.id);
    expect(ids).toEqual(expect.arrayContaining([id(leader), id(agent), id(rival)]));
    expect(ids).not.toContain(id(a));
    expect(ids).not.toContain(id(clerk));
    expect(new Set(ids).size).toBe(ids.length);
    expect(res.body.meta.total).toBe(ids.length);
    expect(res.body.data.find((u) => u.id === id(agent))).toMatchObject({ teamLeaderName: leader.user.name, managesTeams: [] });
    expect(res.body.data.find((u) => u.id === id(leader)).managesTeams).toEqual(['TPH Alpha']);
    const workload = await api('get', '/agents/workload', tokens.admin);
    expect(workload.body.data.agents.map((u) => u.id)).not.toContain(id(a));
  });

  it('still opens the profile of a person who is not an agent', async () => {
    expect((await api('get', `/agents/${id(a)}`, tokens.admin)).status).toBe(200);
  });
});

describe('audit trail', () => {
  const entries = (action, entityId) => AuditLog.find({ action, entityId: String(entityId) }).lean();

  it('records a transfer with both teams, and a change of manager', async () => {
    const mover = await person(AGENT, { teamId: teamA._id });
    await api('post', `/teams/${teamB._id}/members`, tokens.admin).send({ userIds: [id(mover)] });
    const [transfer] = await entries('team.member_transferred', id(mover));
    expect(transfer.changes).toMatchObject({ before: { teamId: teamA.id }, after: { teamId: teamB.id } });
    expect(transfer.actorId.toString()).toBe(id(a));

    await api('patch', `/users/${id(mover)}`, tokens.admin).send({ teamId: null });
    expect(await entries('team.member_left', id(mover))).toHaveLength(1);

    const spare = await Team.create({ companyId: a.company._id, name: 'TPH Spare' });
    await api('patch', `/teams/${spare._id}`, tokens.admin).send({ managerId: id(rival) });
    const [change] = await entries('team.manager_changed', spare._id);
    expect(change.changes.after).toEqual({ managerId: id(rival) });
    expect((await Notification.find({ userId: rival.user._id, type: 'access_changed' })).length).toBeGreaterThan(0);
  });

  it('records a refused change, but not a refused read', async () => {
    const token = await loginAs(app, leader);
    await api('get', `/teams/${teamB._id}`, token);
    expect(await entries('security.team_access_denied', teamB._id)).toHaveLength(0);
    await api('delete', `/teams/${teamB._id}`, token);
    const [denied] = await entries('security.team_access_denied', teamB._id);
    expect(denied.meta).toMatchObject({ operation: 'delete', method: 'DELETE' });
  });

  it('cannot be changed or deleted', async () => {
    await expect(AuditLog.deleteMany({})).rejects.toThrow(/immutable/);
    await expect(AuditLog.updateMany({}, { summary: 'x' })).rejects.toThrow(/immutable/);
  });
});

describe('bulk assignment into a team', () => {
  it('sends the leader one summary, not one notice per lead', async () => {
    const leads = await Promise.all([lead(null, null), lead(null, null), lead(null, null)]);
    const before = await Notification.countDocuments({ userId: leader.user._id });
    const res = await api('post', '/leads/assign', tokens.admin).send({ leadIds: leads.map((l) => l.id), ownerId: id(agent) });
    expect(res.body.data.assigned).toBe(3);
    const fresh = await Notification.find({ userId: leader.user._id }).sort({ createdAt: -1 }).lean();
    expect(fresh.length - before).toBe(1);
    expect(fresh[0].title).toBe('3 new leads in TPH Alpha');
  });
});

describe('site visits and bookings stay inside the team', () => {
  const limited = () => ({ user: leader.user, roleKey: 'custom', dataScope: 'own', permissions: ['lead:assign'], managedTeamIds: [teamA._id], ledTeamIds: [teamA._id] });
  const member = (account) => ({ _id: account.user._id, teamId: account.user.teamId });

  it('lets a team-limited person choose their team, the lead’s own agent or themselves, and nobody else', () => {
    expect(() => assertMayGiveWork(limited(), member(agent))).not.toThrow();
    expect(() => assertMayGiveWork(limited(), member(leader))).not.toThrow();
    expect(() => assertMayGiveWork(limited(), member(rival), { ownerId: rival.user._id })).not.toThrow();
    expect(() => assertMayGiveWork(limited(), member(rival))).toThrow(/your team/);
    expect(() => assertMayGiveWork({ ...limited(), roleKey: 'company_admin' }, member(rival))).not.toThrow();
  });
});

describe('concurrency', () => {
  it('leaves an agent in exactly one team after two simultaneous transfers', async () => {
    const mover = await person();
    const results = await Promise.all(
      [teamA, teamB].map((team) => api('post', `/teams/${team._id}/members`, tokens.admin).send({ userIds: [id(mover)] })),
    );
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect([teamA.id, teamB.id]).toContain((await User.findById(mover.user._id)).teamId.toString());
  });
});

describe('indexes match the queries', () => {
  const stages = (plan) => JSON.stringify(plan.queryPlanner.winningPlan);

  it.each([
    ['teams a person leads', () => Team.find({ companyId: a.company._id, managerId: leader.user._id, status: 'active' })],
    ['members of a team', () => User.find({ companyId: a.company._id, teamId: teamA._id })],
    ['a team’s leads', () => Lead.find({ companyId: a.company._id, teamId: teamA._id }).sort({ createdAt: -1 })],
    ['a member’s open leads', () => Lead.find({ companyId: a.company._id, ownerId: agent.user._id, stageCategory: 'open' })],
  ])('uses an index for %s', async (_name, query) => {
    const plan = await query().explain('queryPlanner');
    expect(stages(plan)).toContain('IXSCAN');
    expect(stages(plan)).not.toContain('COLLSCAN');
  });
});

describe('aligning old data', () => {
  it('reports first, moves only open work of members, repeats safely and can be rolled back', async () => {
    const old = await person(AGENT, { teamId: teamB._id });
    const stale = await lead(old, teamA);
    const bare = await lead(old, null);
    const won = await lead(old, null, { stageKey: 'won', stageCategory: 'won' });
    const loose = await lead(await person(), null);
    const task = await FollowUp.create({ companyId: a.company._id, leadId: bare._id, ownerId: old.user._id, type: 'call', title: 'Call', dueAt: new Date(), status: 'pending', createdBy: a.user._id });
    const teamOf = async (doc) => (await doc.constructor.findById(doc._id)).teamId?.toString() ?? null;

    const changes = (await findMisplacedWork()).filter((c) => [stale.id, bare.id, won.id, loose.id, task.id].includes(c.id));
    expect(changes.map((c) => c.id).sort()).toEqual([stale.id, bare.id, task.id].sort());
    expect(await teamOf(stale)).toBe(teamA.id); // the report wrote nothing

    expect(await applyChanges(changes)).toBe(3);
    expect(await teamOf(stale)).toBe(teamB.id);
    expect(await teamOf(won)).toBeNull();
    expect(await applyChanges(changes)).toBe(0);
    expect((await findMisplacedWork()).filter((c) => c.id === stale.id)).toEqual([]);

    expect(await applyChanges(changes, { reverse: true })).toBe(3);
    expect(await teamOf(stale)).toBe(teamA.id);
    expect(await teamOf(bare)).toBeNull();
  });

  it('lists teams that need a person to choose a manager', async () => {
    const review = await findNeedsReview();
    expect(review.teamsWithoutActiveManager.map((t) => t.name)).toContain('TPH Bravo');
    expect(review.teamsWithoutActiveManager.map((t) => t.name)).not.toContain('TPH Alpha');
  });
});
