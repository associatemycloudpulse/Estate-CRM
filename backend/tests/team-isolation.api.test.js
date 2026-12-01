// A team leader reaches their own team and nothing else, whatever ids they put in the request.
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { Role } from '../src/modules/roles/role.model.js';
import { Team } from '../src/modules/teams/team.model.js';
import { User } from '../src/modules/users/user.model.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const AGENT = ['lead:view', 'lead:update'];
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));
const id = (x) => (x.user ?? x)._id.toString();
const teamOf = async (account) => (await User.findById(id(account))).teamId?.toString() ?? null;

let a;
let other;
let teamA;
let teamB;
let leaderA;
let leaderB;
let memberA;
let memberB;
let free;
let n = 0;
const tokens = {};

/** A new account in company A, with its own role. */
const person = (permissions = AGENT, opts = {}) => createLimitedUser(a.company, permissions, `iso${(n += 1)}`, opts);
const add = (team, who, token) => api('post', `/teams/${team._id}/members`, token).send({ userIds: [who].flat().map(id) });
const remove = (team, who, token) => api('delete', `/teams/${team._id}/members/${id(who)}`, token);

beforeAll(async () => {
  a = await createCompanyAdmin('isoA');
  other = await createCompanyAdmin('isoOther');
  const companyId = a.company._id;
  teamA = await Team.create({ companyId, name: 'Iso A' });
  teamB = await Team.create({ companyId, name: 'Iso B' });
  leaderA = await person();
  leaderB = await person();
  memberA = await person(AGENT, { teamId: teamA._id });
  memberB = await person(AGENT, { teamId: teamB._id });
  free = await person();
  await Team.updateOne({ _id: teamA._id }, { $set: { managerId: leaderA.user._id } });
  await Team.updateOne({ _id: teamB._id }, { $set: { managerId: leaderB.user._id } });
  tokens.admin = await loginAs(app, a);
  tokens.leaderA = await loginAs(app, leaderA);
  tokens.agent = await loginAs(app, memberA);
  tokens.otherAdmin = await loginAs(app, other);
});

describe('reading teams', () => {
  it('lists only the led team for a leader, with search unable to widen it', async () => {
    const list = await api('get', '/teams', tokens.leaderA);
    expect(list.status).toBe(200);
    expect(list.body.data.map((t) => t.name)).toEqual(['Iso A']);
    expect(list.body.meta.total).toBe(1);
    expect((await api('get', '/teams?search=Iso%20B', tokens.leaderA)).body.data).toEqual([]);
    expect((await api('get', '/teams', tokens.admin)).body.meta.total).toBe(2);
  });

  it('opens the led team and its workload, and refuses the other one', async () => {
    expect((await api('get', `/teams/${teamA._id}`, tokens.leaderA)).status).toBe(200);
    expect((await api('get', `/agents/teams/${teamA._id}`, tokens.leaderA)).status).toBe(200);
    const detail = await api('get', `/teams/${teamB._id}`, tokens.leaderA);
    expect(detail.status).toBe(403);
    expect(JSON.stringify(detail.body)).not.toContain('Iso B');
    expect((await api('get', `/agents/teams/${teamB._id}`, tokens.leaderA)).status).toBe(404);
    expect((await api('get', `/teams/${teamB._id}/candidates`, tokens.leaderA)).status).toBe(403);
  });

  it('refuses an agent on every team endpoint, including their own team', async () => {
    const t = tokens.agent;
    for (const res of [
      await api('get', '/teams', t),
      await api('get', `/teams/${teamA._id}`, t),
      await api('get', `/agents/teams/${teamA._id}`, t),
      await api('get', `/teams/${teamA._id}/candidates`, t),
      await add(teamA, free, t),
      await remove(teamA, memberA, t),
      await api('post', '/teams', t).send({ name: 'Agent Team' }),
      await api('patch', `/teams/${teamA._id}`, t).send({ name: 'Mine now' }),
      await api('delete', `/teams/${teamA._id}`, t),
    ]) {
      expect(res.status, res.req.path).toBe(403);
    }
    expect((await api('get', '/teams', 'bad.token')).status).toBe(401);
  });

  it('does not let a custom role with team:manage reach other teams', async () => {
    const manage = await person(['team:view', 'team:manage', 'user:manage'], { dataScope: 'company' });
    const token = await loginAs(app, manage);
    expect((await api('get', '/teams', token)).body.data).toEqual([]);
    expect((await api('get', `/teams/${teamB._id}`, token)).status).toBe(403);
    expect((await api('post', '/teams', token).send({ name: 'Custom Team' })).status).toBe(403);
    expect((await api('patch', `/teams/${teamB._id}`, token).send({ managerId: id(manage) })).status).toBe(403);
    expect((await add(teamB, free, token)).status).toBe(403);
    expect((await api('delete', `/teams/${teamB._id}`, token)).status).toBe(403);
  });

  it('keeps companies apart', async () => {
    expect((await api('get', `/teams/${teamA._id}`, tokens.otherAdmin)).status).toBe(404);
    expect((await add(teamA, free, tokens.otherAdmin)).status).toBe(404);
    expect((await api('get', `/teams/${teamA._id}/candidates`, tokens.otherAdmin)).status).toBe(404);
  });
});

describe('what a leader may change', () => {
  it('cannot create, edit, delete or hand over a team', async () => {
    const t = tokens.leaderA;
    expect((await api('post', '/teams', t).send({ name: 'Leader Team' })).status).toBe(403);
    expect((await api('patch', `/teams/${teamA._id}`, t).send({ managerId: id(free) })).status).toBe(403);
    expect((await api('patch', `/teams/${teamA._id}`, t).send({ name: 'Renamed' })).status).toBe(403);
    expect((await api('delete', `/teams/${teamA._id}`, t)).status).toBe(403);
    expect((await Team.findById(teamA._id)).managerId.toString()).toBe(id(leaderA));
  });

  it('offers only free, eligible agents, searched and paged', async () => {
    const eligible = await person();
    const taken = [leaderA, leaderB, memberA, memberB, a, await person(['project:view']), await person(['*'])];
    const inactive = await person();
    await User.updateOne({ _id: inactive.user._id }, { $set: { status: 'inactive' } });
    const readOnly = await person();
    await User.updateOne({ _id: readOnly.user._id }, { $set: { 'restrictions.readOnly': true } });

    const res = await api('get', `/teams/${teamA._id}/candidates?limit=100`, tokens.leaderA);
    expect(res.status).toBe(200);
    const ids = res.body.data.map((u) => u.id);
    expect(ids).toEqual(expect.arrayContaining([id(free), id(eligible)]));
    for (const excluded of [...taken, inactive, readOnly]) expect(ids).not.toContain(id(excluded));
    expect(Object.keys(res.body.data[0]).sort()).toEqual(['email', 'id', 'name', 'roleName']);

    const found = await api('get', `/teams/${teamA._id}/candidates?search=${encodeURIComponent(eligible.user.name)}&limit=1`, tokens.leaderA);
    expect(found.body.data.length).toBe(1);
    expect((await api('get', `/teams/${teamA._id}/candidates?limit=1000`, tokens.leaderA)).status).toBe(422);
  });

  it('adds a free agent to their own team and removes them again', async () => {
    const agent = await person();
    const added = await add(teamA, agent, tokens.leaderA);
    expect(added.status).toBe(200);
    expect(await teamOf(agent)).toBe(teamA._id.toString());
    expect((await add(teamA, agent, tokens.leaderA)).status).toBe(200); // already there: nothing to do
    expect((await remove(teamA, agent, tokens.leaderA)).status).toBe(200);
    expect(await teamOf(agent)).toBeNull();
  });

  it('cannot add to another team, nor take an agent from one', async () => {
    expect((await add(teamB, free, tokens.leaderA)).status).toBe(403);
    const grab = await add(teamA, memberB, tokens.leaderA);
    expect(grab.status).toBe(403);
    expect(grab.body.code).toBe('TRANSFER_FORBIDDEN');
    expect(await teamOf(memberB)).toBe(teamB._id.toString());
    expect(await teamOf(free)).toBeNull();
  });

  it('refuses the whole batch when one person is not allowed', async () => {
    const good = await person();
    const bad = await person(['project:view']);
    expect((await add(teamA, [good, bad], tokens.leaderA)).status).toBe(403);
    expect((await add(teamA, [good, memberB], tokens.leaderA)).status).toBe(403);
    expect(await teamOf(good)).toBeNull();
  });

  it('cannot add an Admin, a Super Admin, another leader or an inactive account', async () => {
    const superRole = await Role.findOne({ companyId: a.company._id, key: 'super_admin' });
    const boss = await person();
    await User.updateOne({ _id: boss.user._id }, { $set: { roleId: superRole._id } });
    const inactive = await person();
    await User.updateOne({ _id: inactive.user._id }, { $set: { status: 'inactive' } });

    expect((await add(teamA, a, tokens.leaderA)).body.code).toBe('NOT_ELIGIBLE');
    expect((await add(teamA, boss, tokens.leaderA)).status).toBe(422); // hidden: as if there is no such user
    expect((await add(teamA, leaderB, tokens.leaderA)).body.code).toBe('NOT_ELIGIBLE');
    expect((await add(teamA, inactive, tokens.leaderA)).body.code).toBe('NOT_ELIGIBLE');
    expect((await add(teamA, other, tokens.leaderA)).status).toBe(422); // another company
    for (const who of [a, boss, leaderB, inactive]) expect(await teamOf(who)).toBeNull();
  });

  it('cannot remove another team’s agent, the leader or an Admin', async () => {
    expect((await remove(teamB, memberB, tokens.leaderA)).status).toBe(403);
    expect((await remove(teamA, memberB, tokens.leaderA)).status).toBe(404);
    await User.updateOne({ _id: leaderA.user._id }, { $set: { teamId: teamA._id } });
    expect((await remove(teamA, leaderA, tokens.leaderA)).status).toBe(403);
    await User.updateOne({ _id: a.user._id }, { $set: { teamId: teamA._id } });
    expect((await remove(teamA, a, tokens.leaderA)).status).toBe(403);
    expect(await teamOf(memberB)).toBe(teamB._id.toString());
    await User.updateMany({ _id: { $in: [leaderA.user._id, a.user._id] } }, { $unset: { teamId: 1 } });
  });

  it('lets only one of two leaders win the same free agent', async () => {
    const wanted = await person();
    const tokenB = await loginAs(app, leaderB);
    const results = await Promise.all([add(teamA, wanted, tokens.leaderA), add(teamB, wanted, tokenB)]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses[0]).toBe(200);
    expect([403, 409]).toContain(statuses[1]);
    const winner = results[0].status === 200 ? teamA : teamB;
    expect(await teamOf(wanted)).toBe(winner._id.toString());
  });

  it('stops working as soon as they are no longer the leader', async () => {
    const team = await Team.create({ companyId: a.company._id, name: 'Iso Temp', managerId: free.user._id });
    const token = await loginAs(app, free);
    expect((await api('get', `/teams/${team._id}`, token)).status).toBe(200);
    await Team.updateOne({ _id: team._id }, { $set: { managerId: leaderB.user._id } });
    expect((await api('get', `/teams/${team._id}`, token)).status).toBe(403);
  });
});

describe('admins', () => {
  it('can move an agent between teams', async () => {
    const agent = await person(AGENT, { teamId: teamA._id });
    expect((await add(teamB, agent, tokens.admin)).status).toBe(200);
    expect(await teamOf(agent)).toBe(teamB._id.toString());
  });

  it('cannot make a Super Admin the leader without being one', async () => {
    const superRole = await Role.findOne({ companyId: a.company._id, key: 'super_admin' });
    const boss = await person();
    await User.updateOne({ _id: boss.user._id }, { $set: { roleId: superRole._id } });
    expect((await api('patch', `/teams/${teamB._id}`, tokens.admin).send({ managerId: id(boss) })).status).toBe(422);
  });
});

describe('the account screens are not a way around transfers', () => {
  it('refuses a non-admin changing team through /users', async () => {
    const manage = await person(['user:view', 'user:manage', 'team:manage', ...AGENT], { dataScope: 'company' });
    const token = await loginAs(app, manage);
    const target = await person(['lead:view'], { teamId: teamA._id });

    for (const teamId of [teamB._id.toString(), null]) {
      const res = await api('patch', `/users/${id(target)}`, token).send({ teamId });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('TRANSFER_FORBIDDEN');
    }
    // Sending the current team back unchanged is an ordinary edit.
    const same = await api('patch', `/users/${id(target)}`, token).send({ teamId: teamA._id.toString(), name: 'Renamed Target' });
    expect(same.status).toBe(200);

    const created = await api('post', '/users', token).send({
      name: 'Sneaky', email: 'sneaky@iso.local', password: 'Passw0rd!', roleId: target.role._id.toString(), teamId: teamB._id.toString(),
    });
    expect(created.status).toBe(403);
    expect(await User.countDocuments({ email: 'sneaky@iso.local' })).toBe(0);
    expect(await teamOf(target)).toBe(teamA._id.toString());
  });

  it('still lets an Admin change it', async () => {
    const target = await person();
    expect((await api('patch', `/users/${id(target)}`, tokens.admin).send({ teamId: teamB._id.toString() })).status).toBe(200);
  });
});
