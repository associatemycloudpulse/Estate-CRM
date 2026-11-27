import bcrypt from 'bcryptjs';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { PERMISSIONS } from '../src/constants/permissions.js';
import { AuditLog } from '../src/modules/audit-logs/audit-log.model.js';
import { Company } from '../src/modules/companies/company.model.js';
import { Notification } from '../src/modules/notifications/notification.model.js';
import { Role } from '../src/modules/roles/role.model.js';
import { effectivePermissions, expandPermissions } from '../src/modules/super-admin/effective-access.js';
import { User } from '../src/modules/users/user.model.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs, TEST_PASSWORD } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));

/* ------------------------------------------------------------------- pure rules */

describe('effectivePermissions', () => {
  const role = ['lead:view', 'lead:update', 'lead:delete', 'payment:view', 'payment:record'];

  it('leaves an unrestricted role exactly as it is, including the wildcard', () => {
    expect(effectivePermissions({ roleKey: 'sales_agent', rolePermissions: role })).toBe(role);
    const star = ['*'];
    expect(effectivePermissions({ roleKey: 'company_admin', rolePermissions: star, restrictions: {}, disabledModules: [] })).toBe(star);
  });

  it('never narrows the Super Admin', () => {
    const star = ['*'];
    const out = effectivePermissions({ roleKey: 'super_admin', rolePermissions: star, restrictions: { readOnly: true, deniedPermissions: ['lead:view'] }, disabledModules: ['leads'] });
    expect(out).toBe(star);
  });

  it('expands a wildcard and removes denied permissions', () => {
    const out = effectivePermissions({ roleKey: 'company_admin', rolePermissions: ['*'], restrictions: { deniedPermissions: ['lead:delete', 'lead:export'] } });
    expect(out).not.toContain('lead:delete');
    expect(out).not.toContain('lead:export');
    expect(out).toContain('lead:update');
    expect(out).toHaveLength(PERMISSIONS.length - 2);
    expect(out).not.toContain('*');
  });

  it('read-only keeps only view permissions', () => {
    const out = effectivePermissions({ roleKey: 'company_admin', rolePermissions: ['*'], restrictions: { readOnly: true } });
    expect(out.length).toBeGreaterThan(5);
    expect(out.every((k) => k.endsWith(':view'))).toBe(true);
  });

  it('removes every permission of a switched-off module, for any role', () => {
    const out = effectivePermissions({ roleKey: 'sales_agent', rolePermissions: role, disabledModules: ['payments'] });
    expect(out).toEqual(['lead:view', 'lead:update', 'lead:delete']);
    const admin = effectivePermissions({ roleKey: 'company_admin', rolePermissions: ['*'], disabledModules: ['payments', 'bookings'] });
    expect(admin.some((k) => k.startsWith('payment:') || k.startsWith('booking:'))).toBe(false);
    expect(admin).toContain('lead:view');
  });

  it('combines module switches, denied permissions and read-only', () => {
    const out = effectivePermissions({ roleKey: 'x', rolePermissions: role, restrictions: { deniedPermissions: ['lead:view'], readOnly: true }, disabledModules: ['payments'] });
    expect(out).toEqual([]); // view of leads denied, payments off, everything else is not a view
  });

  it('understands namespace wildcards and ignores unknown keys', () => {
    expect(expandPermissions(['lead:*', 'made:up'])).toEqual(PERMISSIONS.filter((k) => k.startsWith('lead:')));
    expect(effectivePermissions({ roleKey: 'x', rolePermissions: ['lead:*'], restrictions: { deniedPermissions: ['lead:delete'] } })).not.toContain('lead:delete');
  });
});

/* ------------------------------------------------------------------------- API */

let c;
let superUser;
let superToken;
let adminToken;
let adminUser;
let agent;
let agentToken;
let adminRole;
let seq = 0;
const phone = () => `91${String(50000000 + (seq += 1)).padStart(8, '0')}`;
const id = (u) => (u.user?._id ?? u._id).toString();

async function createSuperAdmin(company, tag) {
  const role = await Role.findOne({ companyId: company._id, key: 'super_admin' });
  if (!role) throw new Error('the company has no Super Admin role');
  const user = await User.create({
    companyId: company._id,
    name: `Super ${tag}`,
    email: `super-${tag}@test.local`,
    passwordHash: await bcrypt.hash(TEST_PASSWORD, 4),
    roleId: role._id,
    status: 'active',
    emailVerifiedAt: new Date(),
  });
  return { user, email: user.email, password: TEST_PASSWORD };
}

beforeAll(async () => {
  c = await createCompanyAdmin('superAdm');
  superUser = await createSuperAdmin(c.company, 'one');
  superToken = await loginAs(app, superUser);
  adminToken = await loginAs(app, c);
  adminUser = c;
  agent = await createLimitedUser(c.company, ['lead:view', 'lead:create', 'dashboard:view'], 'saAgent', { dataScope: 'company' });
  agentToken = await loginAs(app, agent);
  adminRole = await Role.findOne({ companyId: c.company._id, key: 'company_admin' });
});

describe('who may use the Super Admin controls', () => {
  const routes = [
    ['get', '/super-admin/overview'],
    ['get', '/super-admin/modules'],
    ['get', '/super-admin/admins'],
    ['get', '/super-admin/company'],
    ['patch', '/super-admin/company', { name: 'Hijacked' }],
    ['put', '/super-admin/users/000000000000000000000001/restrictions', { readOnly: true }],
    ['delete', '/super-admin/users/000000000000000000000001/restrictions'],
  ];

  it.each(routes)('%s %s: Admin and other roles are refused, anonymous callers get 401', async (method, path, body) => {
    for (const token of [adminToken, agentToken]) {
      const res = await api(method, path, token).send(body);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('SUPER_ADMIN_ONLY');
    }
    expect((await request(app)[method](`/api/v1${path}`).send(body)).status).toBe(401);
  });

  it('lets the Super Admin through', async () => {
    for (const path of ['/super-admin/overview', '/super-admin/modules', '/super-admin/admins', '/super-admin/company']) {
      expect((await api('get', path, superToken)).status).toBe(200);
    }
  });
});

describe('overview and modules', () => {
  it('counts the accounts, seats and restricted people of the company', async () => {
    const { counts, byRole, company } = (await api('get', '/super-admin/overview', superToken)).body.data;
    expect(company).toMatchObject({ name: 'Test Co superAdm', status: 'active', controls: { disabledModules: [], maxUsers: null } });
    expect(counts).toMatchObject({ users: 3, active: 3, admins: 1, superAdmins: 1, restricted: 0, seatsUsed: 3, maxUsers: null, disabledModules: 0 });
    expect(byRole.map((r) => r.key)).toEqual(expect.arrayContaining(['company_admin', 'super_admin']));
  });

  it('lists the modules that can be switched off, the same as the permission groups', async () => {
    const modules = (await api('get', '/super-admin/modules', superToken)).body.data;
    expect(modules.map((m) => m.id)).toEqual(expect.arrayContaining(['leads', 'payments', 'bookings', 'users']));
    expect(modules.find((m) => m.id === 'payments').keys).toEqual(['payment:view', 'payment:record', 'payment:approve']);
  });

  it('lists the accounts of every role but never a Super Admin', async () => {
    const accounts = (await api('get', '/super-admin/admins', superToken)).body.data;
    expect(accounts.map((a) => a.email).sort()).toEqual([c.email, agent.email].sort());
    expect(accounts.find((a) => a.email === c.email)).toMatchObject({ roleKey: 'company_admin', status: 'active', restrictions: { active: false, deniedPermissions: [], readOnly: false } });
  });
});

describe('restricting an Admin', () => {
  it('rejects bad requests with field errors', async () => {
    const put = (body) => api('put', `/super-admin/users/${id(adminUser)}/restrictions`, superToken).send(body);
    expect((await put({})).status).toBe(422);
    expect((await put({ deniedPermissions: [] })).status).toBe(422);
    expect((await put({ deniedPermissions: ['lead:fly'] })).status).toBe(422);
    expect((await put({ deniedPermissions: 'lead:delete' })).status).toBe(422);
    expect((await put({ readOnly: true, reason: 'x'.repeat(301) })).status).toBe(422);
  });

  it('cannot restrict a Super Admin, yourself, or someone from another company', async () => {
    const other = await createCompanyAdmin('superAdmOther');
    const body = { readOnly: true };
    expect((await api('put', `/super-admin/users/${id(superUser)}/restrictions`, superToken).send(body)).status).toBe(403);
    const second = await createSuperAdmin(c.company, 'two');
    const res = await api('put', `/super-admin/users/${id(second)}/restrictions`, superToken).send(body);
    expect(res.body.code).toBe('SUPER_ADMIN_PROTECTED');
    expect((await api('put', `/super-admin/users/${id(other)}/restrictions`, superToken).send(body)).status).toBe(404);
    expect((await api('put', '/super-admin/users/000000000000000000000001/restrictions', superToken).send(body)).status).toBe(404);
    await User.deleteOne({ _id: second.user._id });
  });

  it('takes effect on the very next request, with the same token, and says why', async () => {
    const before = await api('get', '/auth/me', adminToken);
    expect(before.body.data.permissions).toEqual(['*']);
    expect(before.body.data.access).toMatchObject({ restricted: false });
    expect((await api('get', '/leads/export', adminToken)).status).toBe(200);

    const res = await api('put', `/super-admin/users/${id(adminUser)}/restrictions`, superToken).send({
      deniedPermissions: ['lead:export', 'lead:delete', 'payment:approve'],
      reason: 'Under review',
    });
    expect(res.status).toBe(200);
    expect(res.body.data.restrictions).toMatchObject({ active: true, deniedPermissions: ['lead:export', 'lead:delete', 'payment:approve'], reason: 'Under review', readOnly: false });

    const me = (await api('get', '/auth/me', adminToken)).body.data;
    expect(me.permissions).not.toContain('*');
    expect(me.permissions).not.toContain('lead:export');
    expect(me.permissions).toContain('lead:update');
    expect(me.permissions).toHaveLength(PERMISSIONS.length - 3);
    expect(me.access).toMatchObject({ restricted: true, readOnly: false, reason: 'Under review', deniedPermissions: ['lead:export', 'lead:delete', 'payment:approve'] });
    // The server enforces it, not just the screen.
    const denied = await api('get', '/leads/export', adminToken);
    expect(denied.status).toBe(403);
    expect(denied.body.code).toBe('FORBIDDEN');
    expect((await api('get', '/leads', adminToken)).status).toBe(200); // everything else still works
  });

  it('keeps the restriction through a fresh sign-in, and shows it to the Super Admin', async () => {
    const fresh = await request(app).post('/api/v1/auth/login').send({ email: c.email, password: TEST_PASSWORD });
    expect(fresh.body.data.permissions).not.toContain('lead:export');
    expect(fresh.body.data.access.restricted).toBe(true);
    const admins = (await api('get', '/super-admin/admins', superToken)).body.data;
    expect(admins.find((a) => a.email === c.email).restrictions).toMatchObject({ active: true, reason: 'Under review' });
    expect((await api('get', '/super-admin/overview', superToken)).body.data.counts.restricted).toBe(1);
  });

  it('stops a restricted Admin from creating an unrestricted Admin to get around it', async () => {
    const res = await api('post', '/users', adminToken).send({ name: 'Backdoor', email: 'backdoor@test.local', password: 'Passw0rd123', roleId: adminRole._id.toString() });
    expect(res.status).toBe(403);
    expect(await User.countDocuments({ email: 'backdoor@test.local' })).toBe(0);
  });

  it('cannot be undone by the restricted Admin: only the Super Admin touches Admin permissions and restrictions', async () => {
    expect((await api('delete', `/super-admin/users/${id(adminUser)}/restrictions`, adminToken)).status).toBe(403);
    expect((await api('patch', `/roles/${adminRole._id}`, adminToken).send({ permissions: ['lead:view'] })).status).toBe(403);
  });

  it('records the action in the audit trail and tells the person', async () => {
    const entry = await AuditLog.findOne({ companyId: c.company._id, action: 'superadmin.restrict' });
    expect(entry).toMatchObject({ entityId: id(adminUser), actorName: `Super one`, summary: expect.stringContaining('3 permission(s) denied') });
    expect(entry.meta.reason).toBe('Under review');
    expect(await Notification.countDocuments({ userId: adminUser.user._id, type: 'access_changed' })).toBe(1);
    const recent = (await api('get', '/super-admin/overview', superToken)).body.data.recentActions;
    expect(recent[0]).toMatchObject({ action: 'superadmin.restrict', actorName: 'Super one' });
  });

  it('read-only mode leaves only viewing', async () => {
    const res = await api('put', `/super-admin/users/${id(adminUser)}/restrictions`, superToken).send({ readOnly: true });
    expect(res.body.data.restrictions).toMatchObject({ readOnly: true, deniedPermissions: [] }); // replaces the earlier restriction
    const me = (await api('get', '/auth/me', adminToken)).body.data;
    expect(me.permissions.every((k) => k.endsWith(':view'))).toBe(true);
    expect((await api('get', '/leads', adminToken)).status).toBe(200);
    expect((await api('post', '/leads', adminToken).send({ name: 'Nope', phone: phone(), sourceId: '000000000000000000000001' })).status).toBe(403);
    expect((await api('post', '/teams', adminToken).send({ name: 'Nope Team' })).status).toBe(403);
    expect(me.access).toMatchObject({ restricted: true, readOnly: true });
  });

  it('lifting restores full access at once, and is recorded', async () => {
    const res = await api('delete', `/super-admin/users/${id(adminUser)}/restrictions`, superToken);
    expect(res.status).toBe(200);
    expect(res.body.data.restrictions).toMatchObject({ active: false, deniedPermissions: [], readOnly: false });
    const me = (await api('get', '/auth/me', adminToken)).body.data;
    expect(me.permissions).toEqual(['*']);
    expect(me.access.restricted).toBe(false);
    expect((await api('get', '/leads/export', adminToken)).status).toBe(200);
    expect(await AuditLog.countDocuments({ companyId: c.company._id, action: 'superadmin.lift' })).toBe(1);
    expect(await Notification.countDocuments({ userId: adminUser.user._id, type: 'access_changed' })).toBe(3);
    // Lifting again changes nothing and writes nothing.
    await api('delete', `/super-admin/users/${id(adminUser)}/restrictions`, superToken);
    expect(await AuditLog.countDocuments({ companyId: c.company._id, action: 'superadmin.lift' })).toBe(1);
  });

  it('says how much each account can really do, from its role and any restriction', async () => {
    const find = async (name) => (await api('get', '/super-admin/admins', superToken)).body.data.find((u) => u.name === name);
    expect((await find('User saAgent')).effective).toEqual({ allowed: 3, total: PERMISSIONS.length, dataScope: 'company' });
    await api('put', `/super-admin/users/${id(agent)}/restrictions`, superToken).send({ deniedPermissions: ['lead:create'] });
    expect((await find('User saAgent')).effective.allowed).toBe(2);
    await api('delete', `/super-admin/users/${id(agent)}/restrictions`, superToken);
  });

  it('can also restrict a non-Admin, and the list shows it', async () => {
    await api('put', `/super-admin/users/${id(agent)}/restrictions`, superToken).send({ deniedPermissions: ['lead:create'] });
    expect((await api('post', '/leads', agentToken).send({ name: 'No', phone: phone(), sourceId: '000000000000000000000001' })).status).toBe(403);
    const list = (await api('get', '/super-admin/admins', superToken)).body.data;
    expect(list.find((u) => u.name === 'User saAgent').restrictions.active).toBe(true);
    await api('delete', `/super-admin/users/${id(agent)}/restrictions`, superToken);
    const after = (await api('get', '/super-admin/admins', superToken)).body.data;
    expect(after.find((u) => u.name === 'User saAgent').restrictions.active).toBe(false);
  });
});

describe('company controls', () => {
  it('shows the company profile and controls', async () => {
    const company = (await api('get', '/super-admin/company', superToken)).body.data;
    expect(company).toMatchObject({ name: 'Test Co superAdm', status: 'active', controls: { disabledModules: [], maxUsers: null } });
  });

  it('updates the profile, validating it', async () => {
    const res = await api('patch', '/super-admin/company', superToken).send({ name: 'Renamed Estates', legalName: 'Renamed Estates Pvt Ltd', contact: { email: 'Hello@Renamed.test', phone: '+91 98111 00001', website: null } });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ name: 'Renamed Estates', legalName: 'Renamed Estates Pvt Ltd', contact: { email: 'hello@renamed.test', phone: '+91 98111 00001' } });
    expect((await api('patch', '/super-admin/company', superToken).send({})).status).toBe(422);
    expect((await api('patch', '/super-admin/company', superToken).send({ name: 'X' })).status).toBe(422);
    expect((await api('patch', '/super-admin/company', superToken).send({ contact: { email: 'nope' } })).status).toBe(422);
    expect((await api('patch', '/super-admin/company', superToken).send({ controls: { disabledModules: ['nonsense'] } })).status).toBe(422);
    expect((await api('patch', '/super-admin/company', superToken).send({ controls: { maxUsers: 0 } })).status).toBe(422);
    expect(await AuditLog.countDocuments({ companyId: c.company._id, action: 'superadmin.company_update' })).toBe(1);
  });

  it('switching a module off removes it for Admin and every role, but never for the Super Admin', async () => {
    expect((await api('get', '/payments', adminToken)).status).toBe(200);
    const res = await api('patch', '/super-admin/company', superToken).send({ controls: { disabledModules: ['payments', 'bookings'] } });
    expect(res.body.data.controls.disabledModules).toEqual(['payments', 'bookings']);

    expect((await api('get', '/payments', adminToken)).status).toBe(403);
    expect((await api('get', '/bookings', adminToken)).status).toBe(403);
    const me = (await api('get', '/auth/me', adminToken)).body.data;
    expect(me.permissions.some((k) => k.startsWith('payment:') || k.startsWith('booking:'))).toBe(false);
    expect(me.access).toMatchObject({ restricted: true, disabledModules: ['payments', 'bookings'] });
    expect((await api('get', '/leads', adminToken)).status).toBe(200);

    expect((await api('get', '/payments', superToken)).status).toBe(200);
    expect((await api('get', '/auth/me', superToken)).body.data.permissions).toEqual(['*']);

    await api('patch', '/super-admin/company', superToken).send({ controls: { disabledModules: [] } });
    expect((await api('get', '/payments', adminToken)).status).toBe(200);
  });

  it('caps staff accounts: new and re-activated accounts are refused at the limit', async () => {
    const seats = await User.countDocuments({ companyId: c.company._id, status: { $in: ['active', 'invited'] } });
    expect((await api('patch', '/super-admin/company', superToken).send({ controls: { maxUsers: seats } })).status).toBe(200);
    const role = await Role.findOne({ companyId: c.company._id, key: 'sales_agent' });
    const create = () => api('post', '/users', superToken).send({ name: 'One Too Many', email: `many${(seq += 1)}@test.local`, password: 'Passw0rd123', roleId: role._id.toString() });
    const refused = await create();
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('USER_LIMIT');
    expect(refused.body.details).toMatchObject({ maxUsers: seats, used: seats });

    // An inactive account does not use a seat, so it can be created, but not switched on again past the limit.
    const spare = await api('post', '/users', superToken).send({ name: 'Spare', email: 'spare@test.local', password: 'Passw0rd123', roleId: role._id.toString(), status: 'inactive' });
    expect(spare.status).toBe(201);
    const activate = await api('post', `/users/${spare.body.data.id}/status`, superToken).send({ status: 'active' });
    expect(activate.status).toBe(409);
    expect(activate.body.code).toBe('USER_LIMIT');

    // Raising or removing the limit lets accounts in again.
    await api('patch', '/super-admin/company', superToken).send({ controls: { maxUsers: seats + 1 } });
    expect((await api('post', `/users/${spare.body.data.id}/status`, superToken).send({ status: 'active' })).status).toBe(200);
    expect((await create()).status).toBe(409);
    await api('patch', '/super-admin/company', superToken).send({ controls: { maxUsers: null } });
    expect((await create()).status).toBe(201);
    expect((await api('get', '/super-admin/overview', superToken)).body.data.counts.maxUsers).toBeNull();
  });

  it('a company suspended while people are signed in loses access straight away', async () => {
    const other = await createCompanyAdmin('superAdmSuspended');
    const token = await loginAs(app, other);
    expect((await api('get', '/leads', token)).status).toBe(200);
    await Company.updateOne({ _id: other.company._id }, { status: 'suspended' });
    const res = await api('get', '/leads', token);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('COMPANY_SUSPENDED');
  });
});

/* ----------------------- rules that already protect the Super Admin (roles and users) */

describe('Super Admin protection in roles and users', () => {
  it('lists Super Admin and Admin first, and flags which roles can be edited', async () => {
    const roles = (await api('get', '/roles', superToken)).body.data;
    expect(roles.slice(0, 2).map((r) => r.key)).toEqual(['super_admin', 'company_admin']);
    expect(roles.find((r) => r.key === 'super_admin')).toMatchObject({ editable: false });
    expect(roles.find((r) => r.key === 'company_admin')).toMatchObject({ editable: true }); // for the Super Admin
    const asAdmin = (await api('get', '/roles', adminToken)).body.data;
    expect(asAdmin.find((r) => r.key === 'company_admin')).toMatchObject({ editable: false }); // not for Admin
  });

  it('nobody can edit the Super Admin role, and only the Super Admin can edit Admin', async () => {
    const superRole = await Role.findOne({ companyId: c.company._id, key: 'super_admin' });
    const forSuper = await api('patch', `/roles/${superRole._id}`, superToken).send({ dataScope: 'own' });
    expect(forSuper.status).toBe(403);
    expect(forSuper.body.code).toBe('ROLE_LOCKED');
    expect((await api('patch', `/roles/${adminRole._id}`, adminToken).send({ dataScope: 'own' })).body.code).toBe('ROLE_LOCKED');
    const edited = await api('patch', `/roles/${adminRole._id}`, superToken).send({ permissions: PERMISSIONS.filter((k) => k !== 'lead:delete') });
    expect(edited.status).toBe(200);
    // Narrowing the Admin role narrows every Admin at once.
    expect((await api('get', '/auth/me', adminToken)).body.data.permissions).not.toContain('lead:delete');
    await api('patch', `/roles/${adminRole._id}`, superToken).send({ permissions: PERMISSIONS });
  });

  it('Admin cannot manage a Super Admin account or hand out the Super Admin role', async () => {
    const target = await createSuperAdmin(c.company, 'protected');
    const superRole = await Role.findOne({ companyId: c.company._id, key: 'super_admin' });
    for (const [method, path, body] of [
      ['patch', `/users/${id(target)}`, { name: 'Renamed' }],
      ['post', `/users/${id(target)}/status`, { status: 'inactive' }],
      ['post', `/users/${id(target)}/reset-password`, { password: 'Passw0rd123' }],
    ]) {
      const res = await api(method, path, adminToken).send(body);
      expect(res.status, `${method} ${path}`).toBe(403);
      expect(res.body.code).toBe('SUPER_ADMIN_PROTECTED');
    }
    const create = await api('post', '/users', adminToken).send({ name: 'Sneaky', email: 'sneaky@test.local', password: 'Passw0rd123', roleId: superRole._id.toString() });
    expect(create.status).toBe(403);
    expect(create.body.code).toBe('SUPER_ADMIN_PROTECTED');
    // Another Super Admin may manage them.
    expect((await api('patch', `/users/${id(target)}`, superToken).send({ name: 'Renamed By Super' })).status).toBe(200);
    await User.deleteOne({ _id: target.user._id });
  });

  it('keeps at least one active Admin, and nobody switches off their own account', async () => {
    const self = await api('post', `/users/${id(superUser)}/status`, superToken).send({ status: 'inactive' });
    expect(self.status).toBe(403);
    expect(self.body.code).toBe('SELF_ACTION');
    const onlyAdmin = await api('post', `/users/${id(adminUser)}/status`, superToken).send({ status: 'inactive' });
    expect(onlyAdmin.status).toBe(409);
    expect(onlyAdmin.body.code).toBe('LAST_ADMIN');
  });
});

describe('Super Admin lead entry (emergency switch)', () => {
  const setSwitch = (on) => api('patch', '/super-admin/company', superToken).send({ controls: { superAdminLeadEntry: on } });

  it('refuses manual lead creation and import for the Super Admin by default, but not for Admin', async () => {
    const create = await api('post', '/leads', superToken).send({});
    expect(create.status).toBe(403);
    expect(create.body.code).toBe('SUPER_ADMIN_LEAD_ENTRY_OFF');
    const imp = await api('post', '/leads/import', superToken).send({});
    expect(imp.body.code).toBe('SUPER_ADMIN_LEAD_ENTRY_OFF');
    expect((await api('post', '/leads', adminToken).send({})).body.code).not.toBe('SUPER_ADMIN_LEAD_ENTRY_OFF');
  });

  it('keeps every system-level lead view available to the Super Admin', async () => {
    for (const path of ['/leads', '/audit-logs']) expect((await api('get', path, superToken)).status).toBe(200);
  });

  it('lets the Super Admin enter leads once the switch is on, and tells the browser', async () => {
    expect((await setSwitch(true)).body.data.controls.superAdminLeadEntry).toBe(true);
    const create = await api('post', '/leads', superToken).send({});
    expect(create.body.code).not.toBe('SUPER_ADMIN_LEAD_ENTRY_OFF');
    expect((await setSwitch(false)).body.data.controls.superAdminLeadEntry).toBe(false);
    expect((await api('post', '/leads', superToken).send({})).body.code).toBe('SUPER_ADMIN_LEAD_ENTRY_OFF');
  });

  it('only the Super Admin can flip the switch', async () => {
    const res = await api('patch', '/super-admin/company', adminToken).send({ controls: { superAdminLeadEntry: true } });
    expect(res.body.code).toBe('SUPER_ADMIN_ONLY');
  });
});
