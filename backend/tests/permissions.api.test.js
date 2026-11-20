import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { DEFAULT_ROLES } from '../src/constants/roles.js';
import { PERMISSIONS, PERMISSION_GROUPS, PERMISSION_SPLITS } from '../src/constants/permissions.js';
import { Role } from '../src/modules/roles/role.model.js';
import { Permission } from '../src/modules/roles/permission.model.js';
import { PERMISSIONS_VERSION } from '../src/constants/permissions.js';
import { backfillPermissions, syncPermissions } from '../src/modules/roles/roles.service.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));
let sourceId;
const lead = (over = {}) => ({ name: 'Perm Lead', phone: `98${Math.floor(10000000 + Math.random() * 89999999)}`, sourceId, ...over });

let a;
let admin;

beforeAll(async () => {
  a = await createCompanyAdmin('perms');
  admin = await loginAs(app, a);
  sourceId = (await api('get', '/settings/lookups', admin)).body.data.sources.find((x) => x.key === 'website').id;
});

describe('permission catalogue', () => {
  it('covers the spec verbs for leads and lists every key in a group', () => {
    for (const k of ['lead:view', 'lead:create', 'lead:update', 'lead:archive', 'lead:delete', 'lead:assign', 'lead:reassign', 'lead:export', 'lead:merge', 'settings:manage']) {
      expect(PERMISSIONS).toContain(k);
    }
    const grouped = PERMISSION_GROUPS.flatMap((g) => g.keys);
    expect([...grouped].sort()).toEqual([...PERMISSIONS].sort());
  });

  it('only hands out permissions that exist', () => {
    for (const role of DEFAULT_ROLES) {
      for (const key of role.permissions) expect(key === '*' || PERMISSIONS.includes(key)).toBe(true);
    }
    for (const s of PERMISSION_SPLITS) for (const key of [...s.from, ...s.add]) expect(PERMISSIONS).toContain(key);
  });
});

describe('archive / delete / merge / reassign are separate permissions', () => {
  it('lead:update alone cannot archive, restore, merge or delete notes (403)', async () => {
    const editor = await createLimitedUser(a.company, ['lead:view', 'lead:create', 'lead:update', 'lead:assign'], 'editor', { dataScope: 'company' });
    const t = await loginAs(app, editor);
    const id = (await api('post', '/leads', admin).send(lead())).body.data.id;
    const other = (await api('post', '/leads', admin).send(lead({ name: 'Other' }))).body.data.id;
    expect((await api('post', `/leads/${id}/archive`, t)).status).toBe(403);
    expect((await api('post', `/leads/${id}/restore`, t)).status).toBe(403);
    expect((await api('post', `/leads/${id}/merge`, t).send({ sourceId: other })).status).toBe(403);
    const note = (await api('post', `/leads/${id}/notes`, t).send({ text: 'hello' })).body.data;
    expect((await api('delete', `/leads/${id}/notes/${note.id}`, t)).status).toBe(403);
    const deleter = await createLimitedUser(a.company, ['lead:view', 'lead:update', 'lead:delete', 'lead:assign'], 'deleter', { dataScope: 'company' });
    const td = await loginAs(app, deleter);
    const mine = (await api('post', `/leads/${id}/notes`, td).send({ text: 'mine' })).body.data;
    expect((await api('delete', `/leads/${id}/notes/${mine.id}`, td)).status).toBe(200);
  });

  it('lead:archive allows archive and restore', async () => {
    const u = await createLimitedUser(a.company, ['lead:view', 'lead:create', 'lead:archive'], 'archiver', { dataScope: 'company' });
    const t = await loginAs(app, u);
    const id = (await api('post', '/leads', t).send(lead())).body.data.id; // own lead: unowned leads are only visible to assigners
    expect((await api('post', `/leads/${id}/archive`, t)).status).toBe(200);
    expect((await api('post', `/leads/${id}/restore`, t)).status).toBe(200);
  });

  it('lead:assign assigns an unowned lead but only lead:reassign may take it from an owner', async () => {
    const assigner = await createLimitedUser(a.company, ['lead:view', 'lead:assign'], 'assigner', { dataScope: 'company' });
    const reassigner = await createLimitedUser(a.company, ['lead:view', 'lead:assign', 'lead:reassign'], 'reassigner', { dataScope: 'company' });
    const o1 = await createLimitedUser(a.company, ['lead:view'], 'own1');
    const o2 = await createLimitedUser(a.company, ['lead:view'], 'own2');
    const ta = await loginAs(app, assigner);
    const tr = await loginAs(app, reassigner);
    const id = (await api('post', '/leads', admin).send(lead())).body.data.id;
    expect((await api('post', `/leads/${id}/assign`, ta).send({ ownerId: o1.user._id.toString() })).status).toBe(200);
    expect((await api('post', `/leads/${id}/assign`, ta).send({ ownerId: o2.user._id.toString() })).status).toBe(403);
    expect((await api('post', `/leads/${id}/assign`, tr).send({ ownerId: o2.user._id.toString() })).status).toBe(200);

    const bulk = await api('post', '/leads/assign', ta).send({ leadIds: [id], ownerId: o1.user._id.toString() });
    expect(bulk.status).toBe(200);
    expect(bulk.body.data.skipped).toEqual([{ id, reason: 'reassign_forbidden' }]);
  });

  it('project and property archive need their own permission', async () => {
    const u = await createLimitedUser(a.company, ['project:view', 'project:manage', 'property:view', 'property:manage'], 'pm-noarchive', { dataScope: 'company' });
    const t = await loginAs(app, u);
    expect((await api('post', '/projects/000000000000000000000001/archive', t)).status).toBe(403);
    expect((await api('post', '/properties/000000000000000000000001/archive', t)).status).toBe(403);
  });
});

describe('backfillPermissions', () => {
  it('gives roles that held the broader permission the finer ones, once, and leaves others alone', async () => {
    const old = await Role.create({ companyId: a.company._id, name: 'Legacy', key: 'legacy', permissionsVersion: 0, permissions: ['lead:view', 'lead:update', 'lead:assign', 'project:manage'] });
    const viewer = await Role.create({ companyId: a.company._id, name: 'Viewer only', key: 'viewer_only', permissionsVersion: 0, permissions: ['lead:view'] });
    await backfillPermissions();
    const after = await Role.findById(old._id);
    expect(after.permissions).toEqual(expect.arrayContaining(['lead:archive', 'lead:delete', 'lead:reassign', 'lead:merge', 'project:archive']));
    expect((await Role.findById(viewer._id)).permissions).toEqual(['lead:view']);
    expect(await backfillPermissions()).toBe(0);
  });
});

describe('Permission collection (mirror of the catalogue)', () => {
  it('holds exactly the catalogue, grouped, and a second run changes nothing', async () => {
    await Permission.deleteMany({});
    const first = await syncPermissions();
    expect(first).toEqual({ added: PERMISSIONS.length, removed: 0 });
    const rows = await Permission.find().lean();
    expect(rows.map((r) => r.key).sort()).toEqual([...PERMISSIONS].sort());
    const archive = rows.find((r) => r.key === 'lead:archive');
    expect(archive).toMatchObject({ resource: 'lead', action: 'archive', group: 'leads', groupLabel: 'Leads' });
    expect(await syncPermissions()).toEqual({ added: 0, removed: 0 });
  });

  it('drops a key that left the catalogue and repairs a changed group', async () => {
    await syncPermissions();
    await Permission.create({ key: 'old:thing', resource: 'old', action: 'thing', group: 'old', groupLabel: 'Old' });
    await Permission.updateOne({ key: 'lead:view' }, { $set: { group: 'wrong' } });
    expect(await syncPermissions()).toEqual({ added: 0, removed: 1 });
    expect(await Permission.exists({ key: 'old:thing' })).toBeNull();
    expect((await Permission.findOne({ key: 'lead:view' })).group).toBe('leads');
  });

  it('does not touch roles', async () => {
    const before = await Role.countDocuments();
    await syncPermissions();
    expect(await Role.countDocuments()).toBe(before);
  });
});

describe('the administrator owns the roles', () => {
  const rolesOf = async (token) => (await api('get', '/roles', token)).body.data;

  it('can change the permissions and data scope of Sales Manager and Property Manager, and it takes effect at once', async () => {
    const roles = await rolesOf(admin);
    const manager = roles.find((r) => r.key === 'sales_manager');
    const property = roles.find((r) => r.key === 'property_manager');
    expect([manager.isSystem, property.isSystem]).toEqual([true, true]);

    const user = await createLimitedUser(a.company, ['lead:view'], 'rolechange');
    await Role.updateOne({ _id: user.role._id }, { $set: { permissions: manager.permissions, dataScope: 'company' } });
    const token = await loginAs(app, user);
    expect((await api('get', '/follow-ups/counts', token)).status).toBe(200);

    const trimmed = manager.permissions.filter((p) => p !== 'followup:view');
    const res = await api('patch', `/roles/${manager.id}`, admin).send({ permissions: trimmed, dataScope: 'own' });
    expect(res.status).toBe(200);
    expect(res.body.data.permissions).not.toContain('followup:view');
    expect(res.body.data.dataScope).toBe('own');
    expect((await Role.findById(manager.id)).permissions).not.toContain('followup:view');

    const addProperty = await api('patch', `/roles/${property.id}`, admin).send({ permissions: [...property.permissions, 'lead:view', 'lead:export'] });
    expect(addProperty.body.data.permissions).toEqual(expect.arrayContaining(['lead:view', 'lead:export']));
  });

  it('cannot rename or delete a system role, and the Company Admin role stays locked', async () => {
    const roles = await rolesOf(admin);
    const manager = roles.find((r) => r.key === 'sales_manager');
    const companyAdmin = roles.find((r) => r.key === 'company_admin');
    expect((await api('patch', `/roles/${manager.id}`, admin).send({ name: 'Renamed' })).status).toBe(403);
    expect((await api('delete', `/roles/${manager.id}`, admin)).status).toBe(403);
    expect((await api('patch', `/roles/${companyAdmin.id}`, admin).send({ permissions: ['lead:view'] })).status).toBe(403);
  });

  it('a permission the administrator removed stays removed after a restart (backfill runs once per role)', async () => {
    const manager = (await rolesOf(admin)).find((r) => r.key === 'sales_manager');
    const legacyHolder = await Role.create({
      companyId: a.company._id, name: 'Restart check', key: 'restart_check', permissionsVersion: 0,
      permissions: ['lead:view', 'lead:update', 'lead:assign', 'project:manage'],
    });
    await backfillPermissions(); // the one-time upgrade pass
    const upgraded = await Role.findById(legacyHolder._id);
    expect(upgraded.permissionsVersion).toBe(PERMISSIONS_VERSION);
    expect(upgraded.permissions).toEqual(expect.arrayContaining(['lead:archive', 'project:archive']));

    // the administrator takes lead:archive away again
    const res = await api('patch', `/roles/${legacyHolder._id}`, admin).send({ permissions: upgraded.permissions.filter((p) => p !== 'lead:archive') });
    expect(res.status).toBe(200);
    await backfillPermissions(); // a server restart
    await backfillPermissions();
    const after = await Role.findById(legacyHolder._id);
    expect(after.permissions).not.toContain('lead:archive');
    expect(manager).toBeTruthy();
  });

  it('new roles and newly created system roles start at the current version, so they are never second-guessed', async () => {
    const created = await api('post', '/roles', admin).send({ name: 'Brand new role', permissions: ['lead:view', 'lead:update'], dataScope: 'own' });
    expect(created.status).toBe(201);
    expect((await Role.findById(created.body.data.id)).permissionsVersion).toBe(PERMISSIONS_VERSION);
    await backfillPermissions();
    expect((await Role.findById(created.body.data.id)).permissions.sort()).toEqual(['lead:update', 'lead:view']); // lead:archive NOT added
  });

  it('only someone with role:manage can change a role, and nobody can hand out a permission they do not hold', async () => {
    const manager = (await rolesOf(admin)).find((r) => r.key === 'sales_manager');
    const viewer = await createLimitedUser(a.company, ['role:view'], 'roleviewer', { dataScope: 'company' });
    expect((await api('patch', `/roles/${manager.id}`, await loginAs(app, viewer)).send({ permissions: ['lead:view'] })).status).toBe(403);
    const limited = await createLimitedUser(a.company, ['role:manage', 'role:view', 'lead:view'], 'rolelimited', { dataScope: 'company' });
    const res = await api('patch', `/roles/${manager.id}`, await loginAs(app, limited)).send({ permissions: ['lead:view', 'user:manage'] });
    expect(res.status).toBe(403); // user:manage is not theirs to give
  });
});
