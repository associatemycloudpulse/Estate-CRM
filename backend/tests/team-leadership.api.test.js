// Team leadership comes from `Team.managerId` alone: no role, no new permission, and only for that team.
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { Role } from '../src/modules/roles/role.model.js';
import { Team } from '../src/modules/teams/team.model.js';
import { TEAM_OPERATIONS, canOnTeam, ledTeamsOf } from '../src/modules/teams/team-access.js';
import { User } from '../src/modules/users/user.model.js';
import { TEST_PASSWORD, bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const LEADER_OPERATIONS = ['view', 'viewWorkload', 'addMember', 'removeMember', 'assignLeads'];
const ADMIN_ONLY = ['create', 'update', 'delete', 'changeLeader', 'transferMember', 'approveRequest'];

let a;
let b;
let leader;
let agent;
let teamA;
let teamB;
let retired;
let foreign;

/** What `requireAuth` would put on the request for this account. */
const reqFor = (account, extra = {}) => ({
  user: account.user,
  companyId: account.user.companyId,
  roleKey: account.role.key,
  permissions: account.role.permissions,
  access: { restricted: false },
  ...extra,
});

const me = async (account) => (await request(app).get('/api/v1/auth/me').set(bearer(await loginAs(app, account)))).body.data;

beforeAll(async () => {
  a = await createCompanyAdmin('tlA');
  b = await createCompanyAdmin('tlB');
  leader = await createLimitedUser(a.company, ['lead:view'], 'tl-leader');
  agent = await createLimitedUser(a.company, ['lead:view'], 'tl-agent');
  const companyId = a.company._id;
  teamA = await Team.create({ companyId, name: 'Alpha', managerId: leader.user._id });
  teamB = await Team.create({ companyId, name: 'Bravo' });
  retired = await Team.create({ companyId, name: 'Retired', managerId: leader.user._id, status: 'inactive' });
  // Another company's team naming the same person must never count.
  foreign = await Team.create({ companyId: b.company._id, name: 'Foreign', managerId: leader.user._id });
});

describe('session payload', () => {
  it('lists the active teams a person leads, on sign-in and on /auth/me, without changing their role', async () => {
    const login = await request(app).post('/api/v1/auth/login').send({ email: leader.email, password: TEST_PASSWORD });
    const expected = [{ id: teamA._id.toString(), name: 'Alpha' }];
    expect(login.body.data.ledTeams).toEqual(expected);
    const data = await me(leader);
    expect(data.ledTeams).toEqual(expected);
    expect(data.permissions).toEqual(['lead:view']);
    expect(data.user.roleKey).toBe(leader.role.key);
  });

  it('is empty for someone who leads nothing, even when they are a member', async () => {
    await User.updateOne({ _id: agent.user._id }, { $set: { teamId: teamA._id } });
    expect((await me(agent)).ledTeams).toEqual([]);
  });

  it('follows a change of leader on the next request', async () => {
    await Team.updateOne({ _id: teamB._id }, { $set: { managerId: agent.user._id } });
    expect((await me(agent)).ledTeams.map((t) => t.name)).toEqual(['Bravo']);
    await Team.updateOne({ _id: teamB._id }, { $unset: { managerId: 1 } });
    expect((await me(agent)).ledTeams).toEqual([]);
  });
});

describe('canOnTeam', () => {
  it('covers every operation exactly once', () => {
    expect(Object.keys(TEAM_OPERATIONS).sort()).toEqual([...LEADER_OPERATIONS, ...ADMIN_ONLY].sort());
  });

  it('gives a leader the team operations on their own team only', async () => {
    const req = reqFor(leader);
    for (const op of LEADER_OPERATIONS) {
      expect(await canOnTeam(req, op, teamA._id), op).toBe(true);
      for (const other of [teamB, retired, foreign]) expect(await canOnTeam(req, op, other._id), `${op} ${other.name}`).toBe(false);
    }
    for (const op of ADMIN_ONLY) expect(await canOnTeam(req, op, teamA._id), op).toBe(false);
  });

  it('gives an agent nothing', async () => {
    for (const op of [...LEADER_OPERATIONS, ...ADMIN_ONLY]) expect(await canOnTeam(reqFor(agent), op, teamA._id), op).toBe(false);
  });

  it('gives Admin and Super Admin every operation on any team', async () => {
    const superRole = await Role.findOne({ companyId: a.company._id, key: 'super_admin' });
    const superAdmin = { user: { _id: a.user._id, companyId: a.company._id }, role: superRole };
    for (const account of [a, superAdmin]) {
      for (const op of Object.keys(TEAM_OPERATIONS)) expect(await canOnTeam(reqFor(account), op, teamB._id), op).toBe(true);
    }
  });

  it('does not make a custom role holding team:manage a team admin', async () => {
    const other = await createLimitedUser(a.company, ['team:view', 'team:manage', 'lead:assign'], 'tl-manage', { dataScope: 'company' });
    for (const op of Object.keys(TEAM_OPERATIONS)) expect(await canOnTeam(reqFor(other), op, teamA._id), op).toBe(false);
  });

  it('keeps an Admin the Super Admin has restricted restricted, while their own leadership still works', async () => {
    const team = await Team.create({ companyId: a.company._id, name: 'Admin led', managerId: a.user._id });
    const req = reqFor(a, { permissions: ['team:view'], access: { restricted: true, deniedPermissions: ['team:manage'] } });
    expect(await canOnTeam(req, 'view', teamB._id)).toBe(true);
    expect(await canOnTeam(req, 'delete', team._id)).toBe(false);
    expect(await canOnTeam(req, 'addMember', team._id)).toBe(false);
  });

  it('applies the Super Admin controls to leaders', async () => {
    const readOnly = reqFor(leader, { access: { restricted: true, readOnly: true } });
    expect(await canOnTeam(readOnly, 'view', teamA._id)).toBe(true);
    expect(await canOnTeam(readOnly, 'addMember', teamA._id)).toBe(false);
    expect(await canOnTeam(readOnly, 'assignLeads', teamA._id)).toBe(false);

    const switchedOff = reqFor(leader, { access: { restricted: true, disabledModules: ['teams'] } });
    expect(await ledTeamsOf(switchedOff)).toEqual([]);
    expect(await canOnTeam(switchedOff, 'view', teamA._id)).toBe(false);

    const noAssign = reqFor(leader, { access: { restricted: true, deniedPermissions: ['lead:assign'] } });
    expect(await canOnTeam(noAssign, 'assignLeads', teamA._id)).toBe(false);
    expect(await canOnTeam(noAssign, 'addMember', teamA._id)).toBe(true);
  });

  it('refuses unknown operations and a missing team id', async () => {
    expect(await canOnTeam(reqFor(a), 'toString', teamA._id)).toBe(false);
    expect(await canOnTeam(reqFor(a), 'nope', teamA._id)).toBe(false);
    expect(await canOnTeam(reqFor(leader), 'view', undefined)).toBe(false);
  });

  it('reads the led teams once per request', async () => {
    const req = reqFor(leader);
    expect(ledTeamsOf(req)).toBe(ledTeamsOf(req));
    await ledTeamsOf(req);
  });
});
