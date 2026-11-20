import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_ROLES } from '../src/constants/roles.js';
import { createApp } from '../src/app.js';
import { AuditLog } from '../src/modules/audit-logs/audit-log.model.js';
import { RefreshToken } from '../src/modules/auth/refresh-token.model.js';
import { Role } from '../src/modules/roles/role.model.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));

let a; // company A admin
let b; // company B admin
let tokenA;
let tokenB;
let agentRole;

beforeAll(async () => {
  a = await createCompanyAdmin('usersA');
  b = await createCompanyAdmin('usersB');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
  agentRole = await Role.findOne({ companyId: a.company._id, key: 'sales_agent' });
});

const newUser = (over = {}) => ({
  name: 'Riya Sharma',
  email: `riya${Math.random().toString(36).slice(2, 8)}@test.local`,
  password: 'Passw0rd!',
  roleId: agentRole._id.toString(),
  ...over,
});

describe('users API', () => {
  it('requires authentication', async () => {
    expect((await request(app).get('/api/v1/users')).status).toBe(401);
  });

  it('creates a user, hashes the password, and can log in', async () => {
    const body = newUser({ phone: '+91 98765 43210' });
    const res = await api('post', '/users', tokenA).send(body);
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ name: 'Riya Sharma', roleKey: 'sales_agent', status: 'active' });
    expect(res.body.data.passwordHash).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain('Passw0rd');
    await expect(loginAs(app, { email: body.email, password: body.password })).resolves.toBeTruthy();
  });

  it('validates input (422) and rejects duplicates (409)', async () => {
    const bad = await api('post', '/users', tokenA).send({ name: 'x', email: 'nope', password: 'short', roleId: 'zzz' });
    expect(bad.status).toBe(422);
    const paths = bad.body.details.map((d) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['name', 'email', 'password', 'roleId']));

    const body = newUser();
    expect((await api('post', '/users', tokenA).send(body)).status).toBe(201);
    const dup = await api('post', '/users', tokenA).send(body);
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('DUPLICATE');
  });

  it('lists with server-side pagination, search and filters', async () => {
    for (let i = 0; i < 3; i += 1) {
      await api('post', '/users', tokenA).send(newUser({ name: `Pager Person ${i}` }));
    }
    const page = await api('get', '/users?limit=2&page=1&search=Pager&sort=name', tokenA);
    expect(page.status).toBe(200);
    expect(page.body.data).toHaveLength(2);
    expect(page.body.meta).toMatchObject({ page: 1, limit: 2, total: 3, totalPages: 2, hasNext: true });

    const byRole = await api('get', `/users?roleId=${agentRole._id}&search=Pager`, tokenA);
    expect(byRole.body.meta.total).toBe(3);
    const none = await api('get', '/users?search=zzz-nobody', tokenA);
    expect(none.body.data).toEqual([]);
  });

  it('is company-scoped: company B cannot see or touch company A users', async () => {
    const created = await api('post', '/users', tokenA).send(newUser({ name: 'Scoped Person' }));
    const id = created.body.data.id;

    const list = await api('get', '/users?search=Scoped', tokenB);
    expect(list.body.data).toEqual([]);
    expect((await api('get', `/users/${id}`, tokenB)).status).toBe(404);
    expect((await api('patch', `/users/${id}`, tokenB).send({ name: 'Hacked' })).status).toBe(404);
    expect((await api('post', `/users/${id}/status`, tokenB).send({ status: 'inactive' })).status).toBe(404);

    // B also cannot assign A's role to a new user.
    const cross = await api('post', '/users', tokenB).send(newUser({ roleId: agentRole._id.toString() }));
    expect(cross.status).toBe(422);
  });

  it('updates a user and records an audit entry with a diff', async () => {
    const created = await api('post', '/users', tokenA).send(newUser({ name: 'Before Name' }));
    const res = await api('patch', `/users/${created.body.data.id}`, tokenA).send({ name: 'After Name' });
    expect(res.status).toBe(200);
    expect(res.body.data.name).toBe('After Name');

    const entry = await AuditLog.findOne({ entityId: created.body.data.id, action: 'user.update' });
    expect(entry.changes.before.name).toBe('Before Name');
    expect(entry.changes.after.name).toBe('After Name');
    expect(entry.actorId.toString()).toBe(a.user._id.toString());
  });

  it('deactivation blocks access immediately and revokes refresh sessions', async () => {
    const body = newUser();
    const created = await api('post', '/users', tokenA).send(body);
    const token = await loginAs(app, { email: body.email, password: body.password });
    expect((await api('get', '/auth/me', token)).status).toBe(200);
    expect(await RefreshToken.countDocuments({ subjectId: created.body.data.id, revokedAt: null })).toBe(1);

    const off = await api('post', `/users/${created.body.data.id}/status`, tokenA).send({ status: 'inactive' });
    expect(off.status).toBe(200);
    expect(off.body.data.status).toBe('inactive');
    expect((await api('get', '/auth/me', token)).status).toBe(401);
    expect(await RefreshToken.countDocuments({ subjectId: created.body.data.id, revokedAt: null })).toBe(0);

    const login = await request(app).post('/api/v1/auth/login').send({ email: body.email, password: body.password });
    expect(login.status).toBe(403);

    await api('post', `/users/${created.body.data.id}/status`, tokenA).send({ status: 'active' });
    await expect(loginAs(app, { email: body.email, password: body.password })).resolves.toBeTruthy();
  });

  it('admin password reset changes the password and kills sessions', async () => {
    const body = newUser();
    const created = await api('post', '/users', tokenA).send(body);
    const old = await loginAs(app, { email: body.email, password: body.password });
    await new Promise((r) => setTimeout(r, 1100)); // passwordChangedAt is second-granular vs token iat
    const res = await api('post', `/users/${created.body.data.id}/reset-password`, tokenA).send({ password: 'NewPassw0rd!' });
    expect(res.status).toBe(200);
    expect((await api('get', '/auth/me', old)).status).toBe(401);
    await expect(loginAs(app, { email: body.email, password: 'NewPassw0rd!' })).resolves.toBeTruthy();
  });

  it('protects against self-lockout and removing the last admin', async () => {
    const self = await api('post', `/users/${a.user._id}/status`, tokenA).send({ status: 'inactive' });
    expect(self.status).toBe(403);
    expect(self.body.code).toBe('SELF_ACTION');
    const selfRole = await api('patch', `/users/${a.user._id}`, tokenA).send({ roleId: agentRole._id.toString() });
    expect(selfRole.status).toBe(403);

  });

  it('never lets the last active Company Admin be deactivated or demoted by someone else', async () => {
    const c = await createCompanyAdmin('usersC'); // exactly one admin
    // A holder of '*' (a non-wildcard manager is now refused outright, see privilege-escalation.api.test.js).
    const mgr = await createLimitedUser(c.company, ['*'], 'cmgr');
    const token = await loginAs(app, mgr);
    const cAgent = await Role.findOne({ companyId: c.company._id, key: 'sales_agent' });

    const off = await api('post', `/users/${c.user._id}/status`, token).send({ status: 'inactive' });
    expect(off.status).toBe(409);
    expect(off.body.code).toBe('LAST_ADMIN');
    const demote = await api('patch', `/users/${c.user._id}`, token).send({ roleId: cAgent._id.toString() });
    expect(demote.status).toBe(409);
    expect(demote.body.code).toBe('LAST_ADMIN');

    // With a second admin in place the first can be demoted.
    const adminToken = await loginAs(app, c);
    const second = await api('post', '/users', adminToken).send(newUser({ roleId: c.role._id.toString() }));
    expect(second.status).toBe(201);
    const ok = await api('patch', `/users/${c.user._id}`, token).send({ roleId: cAgent._id.toString() });
    expect(ok.status).toBe(200);
  });
});

describe('RBAC and privilege escalation', () => {
  it('returns 403 for users without the permission', async () => {
    const viewer = await createLimitedUser(a.company, ['user:view'], 'viewer');
    const token = await loginAs(app, viewer);
    expect((await api('get', '/users', token)).status).toBe(200);
    const create = await api('post', '/users', token).send(newUser());
    expect(create.status).toBe(403);
    expect(create.body.code).toBe('FORBIDDEN');
    expect((await api('get', '/roles', token)).status).toBe(403);
  });

  it('blocks assigning a role with more permissions than the actor holds', async () => {
    const mgr = await createLimitedUser(a.company, ['user:manage', 'role:view'], 'umanager');
    const token = await loginAs(app, mgr);
    const adminRoleAssign = await api('post', '/users', token).send(newUser({ roleId: a.role._id.toString() }));
    expect(adminRoleAssign.status).toBe(403);
    expect(adminRoleAssign.body.code).toBe('PRIVILEGE_ESCALATION');
  });
});
