// The Super Admin appears in nobody's lists, the company Admin's included.
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { Role } from '../src/modules/roles/role.model.js';
import { Team } from '../src/modules/teams/team.model.js';
import { User } from '../src/modules/users/user.model.js';
import { TEST_PASSWORD, bearer, createCompanyAdmin, loginAs } from './helpers/factories.js';

const app = createApp();
const get = (path, token) => request(app).get(`/api/v1${path}`).set(bearer(token));

let adminToken;
let superToken;
let superUser;
let superRole;
let team;

beforeAll(async () => {
  const admin = await createCompanyAdmin('hiddenSA');
  const companyId = admin.company._id;
  superRole = await Role.findOne({ companyId, key: 'super_admin' });
  team = await Team.create({ companyId, name: 'Closers' });
  superUser = await User.create({
    companyId,
    name: 'Hidden Owner',
    email: 'hidden.owner@test.local',
    passwordHash: admin.user.passwordHash,
    roleId: superRole._id,
    teamId: team._id,
    status: 'active',
    emailVerifiedAt: new Date(),
  });
  adminToken = await loginAs(app, admin);
  superToken = await loginAs(app, { email: superUser.email, password: TEST_PASSWORD });
});

describe('hidden Super Admin', () => {
  it('is missing from the work lists, even for the Super Admin', async () => {
    for (const token of [adminToken, superToken]) {
      for (const path of ['/agents', '/agents/workload', `/agents/teams/${team.id}`, '/users/options', '/leads/assignment-options', '/follow-ups/assignees']) {
        const res = await get(path, token);
        expect(res.status, path).toBe(200);
        expect(JSON.stringify(res.body), path).not.toContain('Hidden Owner');
      }
    }
  });

  it('is missing from users, teams and roles for the Admin', async () => {
    const users = await get('/users', adminToken);
    expect(users.body.data.map((u) => u.name)).toEqual(['Test Admin']);
    expect(users.body.meta.total).toBe(1);
    expect((await get('/users?search=Hidden%20Owner', adminToken)).body.data).toEqual([]);
    expect((await get(`/users?roleId=${superRole.id}`, adminToken)).body.data).toEqual([]);
    for (const path of [`/users/${superUser.id}`, `/users/${superUser.id}/sessions`, `/users/${superUser.id}/login-history`, `/agents/${superUser.id}`, `/roles/${superRole.id}`]) {
      expect((await get(path, adminToken)).status, path).toBe(404);
    }
    expect((await get(`/teams/${team.id}`, adminToken)).body.data).toMatchObject({ memberCount: 0, members: [] });
    expect((await get('/teams', adminToken)).body.data[0].memberCount).toBe(0);
    expect((await get('/roles', adminToken)).body.data.map((r) => r.key)).not.toContain('super_admin');
  });

  it('stays visible to a Super Admin on the account pages', async () => {
    expect((await get('/users', superToken)).body.data.map((u) => u.name)).toContain('Hidden Owner');
    expect((await get(`/users/${superUser.id}`, superToken)).status).toBe(200);
    expect((await get('/roles', superToken)).body.data.map((r) => r.key)).toContain('super_admin');
  });
});
