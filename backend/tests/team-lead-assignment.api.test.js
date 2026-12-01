// Leads cannot cross team lines: a leader (or a team-scoped assigner) moves only their team's leads, to their team's
// agents. Open work follows an agent into a new team, and only admins create accounts.
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { FollowUp } from '../src/modules/follow-ups/follow-up.model.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { LeadSource } from '../src/modules/settings/lead-source.model.js';
import { Team } from '../src/modules/teams/team.model.js';
import { User } from '../src/modules/users/user.model.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const AGENT = ['lead:view', 'lead:create', 'lead:update', 'followup:view', 'followup:manage'];
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));
const id = (x) => (x.user ?? x)._id.toString();
const ownerOf = async (lead) => (await Lead.findById(lead._id)).ownerId?.toString() ?? null;
const teamOfLead = async (lead) => (await Lead.findById(lead._id)).teamId?.toString() ?? null;

let a;
let teamA;
let teamB;
let leader; // a plain agent who leads team A: no lead:assign in their role
let mate;
let mate2;
let rival; // agent in team B
let manager; // team-scoped role with lead:assign, member of team A, leads nothing
let source;
const tokens = {};
let n = 0;

const person = (permissions = AGENT, opts = {}) => createLimitedUser(a.company, permissions, `tla${(n += 1)}`, opts);

async function lead(owner, team, extra = {}) {
  n += 1;
  return Lead.create({
    companyId: a.company._id,
    leadCode: `TLA-${n}`,
    name: `Lead ${n}`,
    phone: `98${String(10_000_000 + n)}`,
    phoneNormalized: `98${String(10_000_000 + n)}`,
    sourceId: source._id,
    stageKey: 'new',
    stageCategory: 'open',
    stageEnteredAt: new Date(),
    ownerId: owner?.user._id,
    teamId: team?._id,
    createdBy: a.user._id,
    ...extra,
  });
}

const assign = (token, target, who, extra = {}) => api('post', `/leads/${target._id}/assign`, token).send({ ownerId: id(who), ...extra });

beforeAll(async () => {
  a = await createCompanyAdmin('tla');
  const companyId = a.company._id;
  source = await LeadSource.create({ companyId, key: 'tla_manual', name: 'TLA source', channel: 'manual' });
  teamA = await Team.create({ companyId, name: 'TLA Alpha' });
  teamB = await Team.create({ companyId, name: 'TLA Bravo' });
  leader = await person(AGENT, { teamId: teamA._id });
  await Team.updateOne({ _id: teamA._id }, { $set: { managerId: leader.user._id } });
  mate = await person(AGENT, { teamId: teamA._id });
  mate2 = await person(AGENT, { teamId: teamA._id });
  rival = await person(AGENT, { teamId: teamB._id });
  manager = await person([...AGENT, 'lead:assign', 'lead:reassign'], { teamId: teamA._id, dataScope: 'team' });
  tokens.admin = await loginAs(app, a);
  tokens.leader = await loginAs(app, leader);
  tokens.manager = await loginAs(app, manager);
  tokens.agent = await loginAs(app, mate);
});

describe('what a leader sees', () => {
  it('their team’s leads and queue, and no other team’s', async () => {
    const mine = await lead(mate, teamA);
    const queued = await lead(null, teamA);
    const theirs = await lead(rival, teamB);
    const ids = (await api('get', '/leads?limit=100', tokens.leader)).body.data.map((l) => l.id);
    expect(ids).toEqual(expect.arrayContaining([mine.id, queued.id]));
    expect(ids).not.toContain(theirs.id);
    expect((await api('get', `/leads/${theirs._id}`, tokens.leader)).status).toBe(404);
    // An ordinary teammate still sees only their own.
    expect((await api('get', `/leads/${queued._id}`, tokens.agent)).status).toBe(404);
  });

  it('is offered only their own team and its agents', async () => {
    const res = await api('get', '/leads/assignment-options', tokens.leader);
    expect(res.status).toBe(200);
    expect(res.body.data.teams.map((t) => t.name)).toEqual(['TLA Alpha']);
    const ids = res.body.data.agents.map((u) => u.id);
    expect(ids).toEqual(expect.arrayContaining([id(mate), id(mate2)]));
    expect(ids).not.toContain(id(rival));
    expect((await api('get', '/leads/assignment-options', tokens.agent)).status).toBe(403);
  });
});

describe('assigning', () => {
  it('lets a leader assign and reassign inside the team', async () => {
    const queued = await lead(null, teamA);
    expect((await assign(tokens.leader, queued, mate)).status).toBe(200);
    expect((await assign(tokens.leader, queued, mate2)).status).toBe(200);
    expect(await ownerOf(queued)).toBe(id(mate2));
    expect(await teamOfLead(queued)).toBe(teamA._id.toString());
  });

  it('refuses a target outside the team, whatever the request says', async () => {
    const mine = await lead(mate, teamA);
    for (const token of [tokens.leader, tokens.manager]) {
      const res = await assign(token, mine, rival, { teamId: teamA._id.toString() });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('OUTSIDE_TEAM');
    }
    expect(await ownerOf(mine)).toBe(id(mate));
    const loose = await person();
    expect((await assign(tokens.leader, mine, loose)).status).toBe(403);
  });

  it('refuses a team member who cannot work on leads', async () => {
    const clerk = await person(['project:view'], { teamId: teamA._id });
    const res = await assign(tokens.leader, await lead(null, teamA), clerk);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('NOT_ELIGIBLE');
  });

  it('cannot take another team’s lead', async () => {
    const theirs = await lead(rival, teamB);
    expect((await assign(tokens.leader, theirs, mate)).status).toBe(404);
    expect((await assign(tokens.manager, theirs, mate)).status).toBe(404);
    expect(await ownerOf(theirs)).toBe(id(rival));
  });

  it('does not let a company-wide leader move another team’s lead into theirs', async () => {
    const wide = await person([...AGENT, 'lead:assign', 'lead:reassign'], { dataScope: 'company' });
    const team = await Team.create({ companyId: a.company._id, name: 'TLA Wide', managerId: wide.user._id });
    const own = await person(AGENT, { teamId: team._id });
    const theirs = await lead(rival, teamB);
    const res = await assign(await loginAs(app, wide), theirs, own);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('OUTSIDE_TEAM');
    expect(await ownerOf(theirs)).toBe(id(rival));
  });

  it('refuses bulk assignment outside the team and skips leads that are not the team’s', async () => {
    const mine = await lead(null, teamA);
    const theirs = await lead(rival, teamB);
    const body = { leadIds: [mine.id, theirs.id] };
    expect((await api('post', '/leads/assign', tokens.leader).send({ ...body, ownerId: id(rival) })).status).toBe(403);
    const res = await api('post', '/leads/assign', tokens.leader).send({ ...body, ownerId: id(mate) });
    expect(res.body.data).toMatchObject({ assigned: 1, skipped: [{ id: theirs.id, reason: 'not_found' }] });
    expect(await ownerOf(theirs)).toBe(id(rival));
  });

  it('refuses an ordinary agent', async () => {
    const mine = await lead(mate, teamA);
    expect((await assign(tokens.agent, mine, mate2)).status).toBe(403);
    expect((await api('post', '/leads/assign', tokens.agent).send({ leadIds: [mine.id], ownerId: id(mate2) })).status).toBe(403);
  });

  it('leaves an Admin unrestricted', async () => {
    const mine = await lead(mate, teamA);
    expect((await assign(tokens.admin, mine, rival)).status).toBe(200);
    expect(await teamOfLead(mine)).toBe(teamB._id.toString());
  });

  it('applies the same limit when creating a lead', async () => {
    const make = (extra) =>
      api('post', '/leads', tokens.leader).send({ name: 'New Person', phone: `97${String(20_000_000 + (n += 1))}`, sourceId: source.id, ...extra });
    expect((await make({ ownerId: id(rival) })).status).toBe(403);
    expect((await make({ teamId: teamB._id.toString() })).status).toBe(403);
    const given = await make({ ownerId: id(mate) });
    expect(given.status).toBe(201);
    expect(given.body.data.ownerId).toBe(id(mate));
    const queued = await make({ teamId: teamA._id.toString() });
    expect(queued.status).toBe(201);
    expect(queued.body.data).toMatchObject({ ownerId: null, teamId: teamA._id.toString() });
  });

  it('keeps follow-ups inside the team too', async () => {
    const mine = await lead(mate, teamA);
    const body = { leadId: mine.id, type: 'call', dueAt: new Date(Date.now() + 86_400_000).toISOString() };
    expect((await api('post', '/follow-ups', tokens.manager).send({ ...body, ownerId: id(rival) })).status).toBe(422);
    expect((await api('post', '/follow-ups', tokens.manager).send({ ...body, ownerId: id(mate2) })).status).toBe(201);
  });
});

describe('open work follows the agent', () => {
  it('moves open leads and pending follow-ups when a leader adds them, and leaves finished work', async () => {
    const joiner = await person();
    const open = await lead(joiner, null);
    const won = await lead(joiner, teamB, { stageKey: 'won', stageCategory: 'won' });
    const base = { companyId: a.company._id, leadId: open._id, ownerId: joiner.user._id, type: 'call', title: 'Call', dueAt: new Date(), createdBy: a.user._id };
    const pending = await FollowUp.create({ ...base, status: 'pending' });
    const done = await FollowUp.create({ ...base, status: 'completed', title: 'Done' });

    expect((await api('post', `/teams/${teamA._id}/members`, tokens.leader).send({ userIds: [id(joiner)] })).status).toBe(200);
    expect(await teamOfLead(open)).toBe(teamA._id.toString());
    expect(await teamOfLead(won)).toBe(teamB._id.toString());
    expect((await FollowUp.findById(pending._id)).teamId.toString()).toBe(teamA._id.toString());
    expect((await FollowUp.findById(done._id)).teamId).toBeUndefined();

    // Removal keeps the work with the team, so the leader can hand it to someone else.
    expect((await api('delete', `/teams/${teamA._id}/members/${id(joiner)}`, tokens.leader)).status).toBe(200);
    expect(await teamOfLead(open)).toBe(teamA._id.toString());
    expect((await assign(tokens.leader, open, mate)).status).toBe(200);
  });

  it('moves them on an Admin transfer, through either screen', async () => {
    const mover = await person(AGENT, { teamId: teamA._id });
    const open = await lead(mover, teamA);
    await api('post', `/teams/${teamB._id}/members`, tokens.admin).send({ userIds: [id(mover)] });
    expect(await teamOfLead(open)).toBe(teamB._id.toString());
    await api('patch', `/users/${id(mover)}`, tokens.admin).send({ teamId: teamA._id.toString() });
    expect(await teamOfLead(open)).toBe(teamA._id.toString());
    expect((await User.findById(mover.user._id)).teamId.toString()).toBe(teamA._id.toString());
  });
});

describe('account creation', () => {
  it('is refused to any role but Admin and Super Admin, even with user:manage', async () => {
    const hr = await person(['user:view', 'user:manage', ...AGENT], { dataScope: 'company' });
    const body = { name: 'New Hire', email: 'hire@tla.local', password: 'Passw0rd!', roleId: mate.role._id.toString() };
    const res = await api('post', '/users', await loginAs(app, hr)).send(body);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('ADMIN_ONLY');
    expect(await User.countDocuments({ email: body.email })).toBe(0);
    expect((await api('post', '/users', tokens.admin).send(body)).status).toBe(201);
  });
});
