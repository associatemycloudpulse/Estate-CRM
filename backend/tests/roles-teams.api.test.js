import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { AuditLog } from '../src/modules/audit-logs/audit-log.model.js';
import { Role } from '../src/modules/roles/role.model.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));

let a;
let b;
let tokenA;
let tokenB;

beforeAll(async () => {
  a = await createCompanyAdmin('rtA');
  b = await createCompanyAdmin('rtB');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
});

describe('roles API', () => {
  it('lists the default system roles with user counts and exposes the permission catalogue', async () => {
    const res = await api('get', '/roles', tokenA);
    expect(res.status).toBe(200);
    const keys = res.body.data.map((r) => r.key);
    expect(keys).toEqual(expect.arrayContaining(['company_admin', 'sales_manager', 'sales_agent', 'telecaller', 'property_manager']));
    expect(res.body.data.find((r) => r.key === 'company_admin').userCount).toBe(1);

    const cat = await api('get', '/roles/permissions', tokenA);
    expect(cat.body.data.groups.some((g) => g.keys.includes('lead:view'))).toBe(true);
  });

  it('creates, updates and deletes a custom role with audit entries', async () => {
    const created = await api('post', '/roles', tokenA).send({ name: 'Lead Viewer', permissions: ['lead:view', 'dashboard:view'], dataScope: 'team' });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ isSystem: false, dataScope: 'team' });
    const id = created.body.data.id;

    const updated = await api('patch', `/roles/${id}`, tokenA).send({ permissions: ['lead:view'] });
    expect(updated.status).toBe(200);
    expect(updated.body.data.permissions).toEqual(['lead:view']);

    expect((await api('delete', `/roles/${id}`, tokenA)).status).toBe(200);
    const actions = (await AuditLog.find({ entityId: id }).sort({ createdAt: 1 })).map((e) => e.action);
    expect(actions).toEqual(['role.create', 'role.update', 'role.delete']);
  });

  it('rejects unknown permissions, wildcards and duplicate names', async () => {
    const unknown = await api('post', '/roles', tokenA).send({ name: 'Bad One', permissions: ['hack:all'] });
    expect(unknown.status).toBe(422);
    const star = await api('post', '/roles', tokenA).send({ name: 'Star Role', permissions: ['*'] });
    expect(star.status).toBe(422);
    await api('post', '/roles', tokenA).send({ name: 'Dupe Role', permissions: [] });
    expect((await api('post', '/roles', tokenA).send({ name: 'Dupe Role', permissions: [] })).status).toBe(409);
  });

  it('locks the Company Admin role and system roles', async () => {
    const roles = (await api('get', '/roles', tokenA)).body.data;
    const admin = roles.find((r) => r.key === 'company_admin');
    const agent = roles.find((r) => r.key === 'sales_agent');
    expect((await api('patch', `/roles/${admin.id}`, tokenA).send({ permissions: ['lead:view'] })).status).toBe(403);
    expect((await api('delete', `/roles/${agent.id}`, tokenA)).status).toBe(403);
    expect((await api('patch', `/roles/${agent.id}`, tokenA).send({ name: 'Renamed' })).status).toBe(403);
    expect((await api('patch', `/roles/${agent.id}`, tokenA).send({ permissions: [...agent.permissions, 'lead:export'] })).status).toBe(200);
  });

  it('refuses to delete a role that is still assigned', async () => {
    const role = (await api('post', '/roles', tokenA).send({ name: 'In Use Role', permissions: [] })).body.data;
    await api('post', '/users', tokenA).send({
      name: 'Holder', email: 'holder@rt.local', password: 'Passw0rd!', roleId: role.id,
    });
    const del = await api('delete', `/roles/${role.id}`, tokenA);
    expect(del.status).toBe(409);
    expect(del.body.code).toBe('ROLE_IN_USE');
  });

  it('is company-scoped and enforces role:manage + no escalation', async () => {
    const role = (await api('post', '/roles', tokenA).send({ name: 'Scoped Role', permissions: [] })).body.data;
    expect((await api('get', `/roles/${role.id}`, tokenB)).status).toBe(404);
    expect((await api('delete', `/roles/${role.id}`, tokenB)).status).toBe(404);

    const mgr = await createLimitedUser(a.company, ['role:manage', 'lead:view'], 'rolemgr');
    const token = await loginAs(app, mgr);
    const esc = await api('post', '/roles', token).send({ name: 'Sneaky', permissions: ['lead:view', 'user:manage'] });
    expect(esc.status).toBe(403);
    expect(esc.body.code).toBe('PRIVILEGE_ESCALATION');
    expect((await api('post', '/roles', token).send({ name: 'Fine Role', permissions: ['lead:view'] })).status).toBe(201);

    const viewer = await createLimitedUser(a.company, ['role:view'], 'roleview');
    const vt = await loginAs(app, viewer);
    expect((await api('get', '/roles', vt)).status).toBe(200);
    expect((await api('post', '/roles', vt).send({ name: 'Nope Role', permissions: [] })).status).toBe(403);
  });

  it('role permission changes apply to the user on their next request', async () => {
    const role = (await api('post', '/roles', tokenA).send({ name: 'Live Role', permissions: ['user:view'] })).body.data;
    const user = await api('post', '/users', tokenA).send({
      name: 'Live User', email: 'live@rt.local', password: 'Passw0rd!', roleId: role.id,
    });
    const token = await loginAs(app, { email: user.body.data.email, password: 'Passw0rd!' });
    expect((await api('get', '/users', token)).status).toBe(200);
    await api('patch', `/roles/${role.id}`, tokenA).send({ permissions: [] });
    expect((await api('get', '/users', token)).status).toBe(403);
    expect(await Role.countDocuments({ companyId: a.company._id })).toBeGreaterThan(5);
  });
});

describe('teams API', () => {
  it('creates a team with a manager and lists member counts', async () => {
    const created = await api('post', '/teams', tokenA).send({ name: 'North Sales', description: 'Delhi NCR', managerId: a.user._id.toString() });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ name: 'North Sales', managerName: 'Test Admin', memberCount: 0 });

    const list = await api('get', '/teams?search=North', tokenA);
    expect(list.body.meta.total).toBe(1);
    expect(list.body.data[0].memberCount).toBe(0);
  });

  it('validates input and rejects duplicate names', async () => {
    expect((await api('post', '/teams', tokenA).send({ name: 'x' })).status).toBe(422);
    await api('post', '/teams', tokenA).send({ name: 'Dup Team' });
    const dup = await api('post', '/teams', tokenA).send({ name: 'Dup Team' });
    expect(dup.status).toBe(409);
    const badMgr = await api('post', '/teams', tokenA).send({ name: 'Mgr Team', managerId: b.user._id.toString() });
    expect(badMgr.status).toBe(422); // manager from another company
  });

  it('adds and removes members; a user belongs to one team at a time', async () => {
    const t1 = (await api('post', '/teams', tokenA).send({ name: 'Team One' })).body.data;
    const t2 = (await api('post', '/teams', tokenA).send({ name: 'Team Two' })).body.data;
    const u = (await api('post', '/users', tokenA).send({
      name: 'Member', email: 'member@rt.local', password: 'Passw0rd!',
      roleId: (await Role.findOne({ companyId: a.company._id, key: 'sales_agent' }))._id.toString(),
    })).body.data;

    const add = await api('post', `/teams/${t1.id}/members`, tokenA).send({ userIds: [u.id] });
    expect(add.status).toBe(200);
    expect(add.body.data.members.map((m) => m.id)).toEqual([u.id]);

    const move = await api('post', `/teams/${t2.id}/members`, tokenA).send({ userIds: [u.id] });
    expect(move.body.data.memberCount).toBe(1);
    expect((await api('get', `/teams/${t1.id}`, tokenA)).body.data.memberCount).toBe(0);
    expect((await api('get', `/users/${u.id}`, tokenA)).body.data.teamName).toBe('Team Two');

    const del = await api('delete', `/teams/${t2.id}`, tokenA);
    expect(del.status).toBe(409);
    expect((await api('delete', `/teams/${t2.id}/members/${u.id}`, tokenA)).status).toBe(200);
    expect((await api('delete', `/teams/${t2.id}`, tokenA)).status).toBe(200);
    expect((await api('get', `/teams/${t2.id}`, tokenA)).status).toBe(404);
  });

  it('cannot add users from another company, and is company-scoped', async () => {
    const team = (await api('post', '/teams', tokenA).send({ name: 'Scoped Team' })).body.data;
    const cross = await api('post', `/teams/${team.id}/members`, tokenA).send({ userIds: [b.user._id.toString()] });
    expect(cross.status).toBe(422);
    expect((await api('get', `/teams/${team.id}`, tokenB)).status).toBe(404);
    expect((await api('patch', `/teams/${team.id}`, tokenB).send({ name: 'Hijack' })).status).toBe(404);
  });

  it('enforces team permissions', async () => {
    const viewer = await createLimitedUser(a.company, ['team:view'], 'teamview');
    const token = await loginAs(app, viewer);
    expect((await api('get', '/teams', token)).status).toBe(200);
    expect((await api('post', '/teams', token).send({ name: 'Nope Team' })).status).toBe(403);
    const none = await createLimitedUser(a.company, ['lead:view'], 'noteam');
    expect((await api('get', '/teams', await loginAs(app, none))).status).toBe(403);
  });
});
