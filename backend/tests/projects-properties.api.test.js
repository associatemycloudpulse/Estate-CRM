import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { AuditLog } from '../src/modules/audit-logs/audit-log.model.js';
import { Property } from '../src/modules/properties/property.model.js';
import { slugify } from '../src/utils/slug.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));
const VIEW = ['project:view', 'property:view'];

let a;
let b;
let tokenA;
let tokenB;

const project = (over = {}) => ({ name: 'Green Valley', address: { city: 'Gurugram' }, ...over });
const unit = (projectId, over = {}) => ({
  projectId, unitNumber: 'A-101', title: 'Green Valley A-101', type: 'apartment', bedrooms: 3, priceMinor: 750_000_000, ...over,
});
let n = 0;
const makeProject = async (token, over) => (await api('post', '/projects', token).send(project({ name: `Proj ${(n += 1)}`, ...over }))).body.data;
const makeUnit = async (token, projectId, over) => (await api('post', '/properties', token).send(unit(projectId, { unitNumber: `U-${(n += 1)}`, title: `Unit ${n}`, ...over }))).body.data;

beforeAll(async () => {
  a = await createCompanyAdmin('invA');
  b = await createCompanyAdmin('invB');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
});

describe('slug helper', () => {
  it('makes URL-safe slugs', () => {
    expect(slugify('  Green Valley — Phase 2! ')).toBe('green-valley-phase-2');
    expect(slugify('Café Élan')).toBe('cafe-elan');
    expect(slugify('')).toBe('item');
  });
});

describe('projects', () => {
  it('creates a project with a unique slug, defaults and an audit entry', async () => {
    const res = await api('post', '/projects', tokenA).send(project({ developerName: 'Acme Builders', amenities: ['Pool', 'Gym'], rera: { number: 'RERA-1' } }));
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      name: 'Green Valley', slug: 'green-valley', lifecycleStatus: 'upcoming', isPublished: false,
      developerName: 'Acme Builders', amenities: ['Pool', 'Gym'], address: { city: 'Gurugram' },
      stats: { total: 0, available: 0, reserved: 0, booked: 0, sold: 0, unavailable: 0 },
    });
    expect((await api('post', '/projects', tokenA).send(project())).body.data.slug).toBe('green-valley-2');
    expect(await AuditLog.countDocuments({ entityId: res.body.data.id, action: 'project.create' })).toBe(1);
  });

  it('validates input', async () => {
    const res = await api('post', '/projects', tokenA).send({ name: 'x', address: {}, lifecycleStatus: 'dreaming' });
    expect(res.status).toBe(422);
    expect(res.body.details.map((d) => d.path)).toEqual(expect.arrayContaining(['name', 'address.city', 'lifecycleStatus']));
  });

  it('updates a project and keeps the slug stable', async () => {
    const p = await makeProject(tokenA);
    const res = await api('patch', `/projects/${p.id}`, tokenA).send({
      name: 'Renamed Tower', lifecycleStatus: 'under_construction', isPublished: true, address: { locality: 'Sector 56' },
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ name: 'Renamed Tower', slug: p.slug, lifecycleStatus: 'under_construction', isPublished: true });
    expect(res.body.data.address).toMatchObject({ city: 'Gurugram', locality: 'Sector 56' });
    expect((await api('patch', `/projects/${p.id}`, tokenA).send({})).status).toBe(422);
    const audit = await AuditLog.findOne({ entityId: p.id, action: 'project.update' });
    expect(audit.changes.before.name).toBe(p.name);
  });

  it('lists with search, filters and pagination, and reports unit stats', async () => {
    const c = await createCompanyAdmin('invList');
    const t = await loginAs(app, c);
    const alpha = await makeProject(t, { name: 'Alpha Heights', address: { city: 'Noida' }, lifecycleStatus: 'ready_to_move' });
    await makeProject(t, { name: 'Beta Towers', address: { city: 'Pune' } });
    await makeProject(t, { name: 'Gamma Park', address: { city: 'Noida' } });
    await makeUnit(t, alpha.id);
    const held = await makeUnit(t, alpha.id);
    await Property.updateOne({ _id: held.id }, { $set: { status: 'unavailable' } });

    const page = await api('get', '/projects?limit=2&sort=name', t);
    expect(page.body.data.map((p) => p.name)).toEqual(['Alpha Heights', 'Beta Towers']);
    expect(page.body.meta).toMatchObject({ total: 3, totalPages: 2, hasNext: true });
    expect(page.body.data[0].stats).toMatchObject({ total: 2, available: 1, unavailable: 1 });
    expect((await api('get', '/projects?city=noida', t)).body.meta.total).toBe(2);
    expect((await api('get', '/projects?lifecycleStatus=ready_to_move', t)).body.data[0].name).toBe('Alpha Heights');
    expect((await api('get', '/projects?search=beta', t)).body.data).toHaveLength(1);
    expect((await api('get', '/projects?isPublished=true', t)).body.meta.total).toBe(0);
    expect((await api('get', '/projects?lifecycleStatus=nope', t)).status).toBe(422);
    expect((await api('get', '/projects/options', t)).body.data.map((o) => o.name)).toEqual(['Alpha Heights', 'Beta Towers', 'Gamma Park']);
  });

  it('archives and restores, but refuses while a unit is booked', async () => {
    const p = await makeProject(tokenA);
    const u = await makeUnit(tokenA, p.id);
    await Property.updateOne({ _id: u.id }, { $set: { status: 'booked', activeBookingId: a.user._id } });
    const blocked = await api('post', `/projects/${p.id}/archive`, tokenA);
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('PROJECT_HAS_BOOKINGS');

    await Property.updateOne({ _id: u.id }, { $set: { status: 'available' }, $unset: { activeBookingId: 1 } });
    const archived = await api('post', `/projects/${p.id}/archive`, tokenA);
    expect(archived.body.data.archivedAt).toBeTruthy();
    expect((await api('get', `/projects?search=${encodeURIComponent(p.name)}`, tokenA)).body.data).toEqual([]);
    expect((await api('get', `/projects?search=${encodeURIComponent(p.name)}&archived=only`, tokenA)).body.meta.total).toBe(1);
    expect((await api('patch', `/projects/${p.id}`, tokenA).send({ name: 'Nope Nope' })).status).toBe(409);
    expect((await api('post', `/projects/${p.id}/restore`, tokenA)).body.data.archivedAt).toBeNull();
  });

  it('enforces permissions and company isolation', async () => {
    const viewer = await createLimitedUser(a.company, VIEW, 'projview', { dataScope: 'company' });
    const tv = await loginAs(app, viewer);
    expect((await api('get', '/projects', tv)).status).toBe(200);
    expect((await api('post', '/projects', tv).send(project())).status).toBe(403);
    const none = await createLimitedUser(a.company, ['lead:view'], 'projnone');
    expect((await api('get', '/projects', await loginAs(app, none))).status).toBe(403);
    expect((await request(app).get('/api/v1/projects')).status).toBe(401);

    const p = await makeProject(tokenA);
    expect((await api('get', `/projects/${p.id}`, tokenB)).status).toBe(404);
    expect((await api('patch', `/projects/${p.id}`, tokenB).send({ name: 'Hijack' })).status).toBe(404);
    expect((await api('get', '/projects?search=Proj', tokenB)).body.data).toEqual([]);
  });
});

describe('properties', () => {
  let p;
  beforeAll(async () => {
    p = await makeProject(tokenA, { name: 'Prop Home' });
  });

  it('creates a unit with an initial price history entry and a slug', async () => {
    const res = await api('post', '/properties', tokenA).send(unit(p.id, { unitNumber: 'B-202', title: 'Prop Home B-202', facing: 'north_east', area: { carpetSqFt: 1200 } }));
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      projectName: 'Prop Home', unitNumber: 'B-202', status: 'available', priceMinor: 750_000_000,
      facing: 'north_east', slug: 'prop-home-b-202', address: { city: 'Gurugram' },
    });
    expect(res.body.data.area.carpetSqFt).toBe(1200);
    expect(res.body.data.priceHistory).toHaveLength(1);
    expect(res.body.data.priceHistory[0]).toMatchObject({ priceMinor: 750_000_000, reason: 'Initial price', changedByName: 'Test Admin' });
  });

  it('keeps a written-in name for the type "other", and drops it when the type changes', async () => {
    const created = await api('post', '/properties', tokenA).send({ title: 'Skyline duplex', type: 'other', typeOther: '  Penthouse ', priceMinor: 90_000_000, listingPurpose: 'sale' });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ type: 'other', typeOther: 'Penthouse' }); // trimmed
    const searched = await api('get', '/properties?search=Penthouse', tokenA);
    expect(searched.body.data.map((x) => x.id)).toContain(created.body.data.id);

    const renamed = await api('patch', `/properties/${created.body.data.id}`, tokenA).send({ typeOther: 'Duplex penthouse' });
    expect(renamed.body.data.typeOther).toBe('Duplex penthouse');
    const retyped = await api('patch', `/properties/${created.body.data.id}`, tokenA).send({ type: 'apartment' });
    expect(retyped.body.data).toMatchObject({ type: 'apartment', typeOther: null });

    const plain = await api('post', '/properties', tokenA).send({ title: 'Plain flat', type: 'apartment', typeOther: 'ignored', priceMinor: 40_000_000, listingPurpose: 'sale' });
    expect(plain.body.data.typeOther).toBeNull(); // a name only means something while the type is other
    expect((await api('post', '/properties', tokenA).send({ title: 'Too long', type: 'other', typeOther: 'x'.repeat(61), priceMinor: 1_000_000, listingPurpose: 'sale' })).status).toBe(422);
  });

  it('creates standalone listings without a project', async () => {
    const res = await api('post', '/properties', tokenA).send({ title: 'Plot near highway', type: 'plot', priceMinor: 50_000_000, listingPurpose: 'sale' });
    expect(res.status).toBe(201);
    expect(res.body.data.projectId).toBeNull();
    expect((await api('get', '/properties?standalone=true', tokenA)).body.data.every((x) => x.projectId === null)).toBe(true);
  });

  it('validates: unit number in a project, positive integer price, floors, unknown project', async () => {
    const noUnit = await api('post', '/properties', tokenA).send({ projectId: p.id, title: 'No Unit', type: 'apartment', priceMinor: 100 });
    expect(noUnit.status).toBe(422);
    expect(noUnit.body.details.map((d) => d.path)).toContain('unitNumber');
    const bad = await api('post', '/properties', tokenA).send({ title: 'x', type: 'castle', priceMinor: 0 });
    expect(bad.status).toBe(422);
    expect(bad.body.details.map((d) => d.path)).toEqual(expect.arrayContaining(['title', 'type', 'priceMinor']));
    expect((await api('post', '/properties', tokenA).send({ title: 'Frac Price', type: 'plot', priceMinor: 100.5 })).status).toBe(422);
    expect((await api('post', '/properties', tokenA).send(unit(p.id, { unitNumber: 'F-1', title: 'High Floor', floor: 9, totalFloors: 5 }))).status).toBe(422);
    expect((await api('post', '/properties', tokenA).send(unit('a'.repeat(24), { unitNumber: 'X-1', title: 'Ghost Proj' }))).status).toBe(422);
    expect((await api('post', '/properties', tokenA).send(unit((await makeProject(tokenB)).id, { unitNumber: 'X-2', title: 'Foreign Proj' }))).status).toBe(422);
  });

  it('rejects a duplicate unit number inside a project but allows it elsewhere', async () => {
    const first = await api('post', '/properties', tokenA).send(unit(p.id, { unitNumber: 'D-1', title: 'Dup One' }));
    expect(first.status).toBe(201);
    const dup = await api('post', '/properties', tokenA).send(unit(p.id, { unitNumber: 'D-1', title: 'Dup Two' }));
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('DUPLICATE_UNIT');
    const other = await makeProject(tokenA);
    expect((await api('post', '/properties', tokenA).send(unit(other.id, { unitNumber: 'D-1', title: 'Other Proj D-1' }))).status).toBe(201);
  });

  it('lists with filters, price range and sorting; summarises inventory', async () => {
    const c = await createCompanyAdmin('invProps');
    const t = await loginAs(app, c);
    const proj = await makeProject(t, { name: 'Filter Park' });
    await makeUnit(t, proj.id, { title: 'Cheap 1BHK', bedrooms: 1, priceMinor: 100_000_000 });
    await makeUnit(t, proj.id, { title: 'Mid 2BHK', bedrooms: 2, priceMinor: 200_000_000 });
    const v = await makeUnit(t, proj.id, { title: 'Villa Big', type: 'villa', bedrooms: 4, priceMinor: 900_000_000 });
    await Property.updateOne({ _id: v.id }, { $set: { status: 'unavailable' } });

    expect((await api('get', '/properties?sort=priceMinor', t)).body.data.map((x) => x.title)).toEqual(['Cheap 1BHK', 'Mid 2BHK', 'Villa Big']);
    expect((await api('get', '/properties?minPrice=150000000&maxPrice=500000000', t)).body.data.map((x) => x.title)).toEqual(['Mid 2BHK']);
    expect((await api('get', '/properties?type=villa', t)).body.meta.total).toBe(1);
    expect((await api('get', '/properties?status=available', t)).body.meta.total).toBe(2);
    expect((await api('get', '/properties?bedrooms=2', t)).body.data[0].title).toBe('Mid 2BHK');
    expect((await api('get', `/properties?projectId=${proj.id}&limit=2&page=2`, t)).body.data).toHaveLength(1);
    expect((await api('get', '/properties?search=cheap', t)).body.meta.total).toBe(1);
    expect((await api('get', '/properties?status=sold', t)).body.meta.total).toBe(0);
    expect((await api('get', '/properties?status=bogus', t)).status).toBe(422);
    expect((await api('get', '/properties?minPrice=abc', t)).status).toBe(422);

    const summary = (await api('get', '/properties/summary', t)).body.data;
    expect(summary.total).toBe(3);
    expect(summary.byStatus.available).toEqual({ count: 2, valueMinor: 300_000_000 });
    expect(summary.byStatus.unavailable.count).toBe(1);
    expect(summary.byStatus.booked.count).toBe(0);
    expect((await api('get', `/properties/summary?projectId=${proj.id}`, t)).body.data.total).toBe(3);
    expect((await api('get', '/properties/summary?projectId=garbage', t)).status).toBe(200);
    const avail = (await api('get', '/properties/available?search=Mid', t)).body.data;
    expect(avail.map((x) => x.title)).toEqual(['Mid 2BHK']);
  });

  it('edits details but keeps price and status on their own endpoints', async () => {
    const u = await makeUnit(tokenA, p.id);
    const res = await api('patch', `/properties/${u.id}`, tokenA).send({ title: 'Edited Title', bedrooms: 4, amenities: ['Lift'], isPublished: true, priceMinor: 1, status: 'sold' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ title: 'Edited Title', bedrooms: 4, amenities: ['Lift'], isPublished: true });
    expect(res.body.data.priceMinor).toBe(750_000_000); // ignored
    expect(res.body.data.status).toBe('available'); // ignored
    expect((await api('patch', `/properties/${u.id}`, tokenA).send({})).status).toBe(422);
  });

  it('changes price with an append-only history and a named audit action', async () => {
    const u = await makeUnit(tokenA, p.id);
    const res = await api('post', `/properties/${u.id}/price`, tokenA).send({ priceMinor: 800_000_000, reason: 'Festival offer' });
    expect(res.status).toBe(200);
    expect(res.body.data.priceMinor).toBe(800_000_000);
    expect(res.body.data.priceHistory.map((h) => h.priceMinor)).toEqual([800_000_000, 750_000_000]);
    expect(res.body.data.priceHistory[0].reason).toBe('Festival offer');
    const audit = await AuditLog.findOne({ entityId: u.id, action: 'property.price_change' });
    expect(audit.changes.before.priceMinor).toBe(750_000_000);
    expect(audit.changes.after.priceMinor).toBe(800_000_000);

    expect((await api('post', `/properties/${u.id}/price`, tokenA).send({ priceMinor: 800_000_000 })).status).toBe(422); // unchanged
    expect((await api('post', `/properties/${u.id}/price`, tokenA).send({ priceMinor: -5 })).status).toBe(422);
  });

  it('only allows manual available <-> unavailable, and never on a held unit', async () => {
    const u = await makeUnit(tokenA, p.id);
    const off = await api('post', `/properties/${u.id}/status`, tokenA).send({ status: 'unavailable', reason: 'Maintenance' });
    expect(off.body.data.status).toBe('unavailable');
    expect((await api('post', `/properties/${u.id}/status`, tokenA).send({ status: 'available' })).body.data.status).toBe('available');
    expect((await api('post', `/properties/${u.id}/status`, tokenA).send({ status: 'booked' })).status).toBe(422);
    expect((await api('post', `/properties/${u.id}/status`, tokenA).send({ status: 'sold' })).status).toBe(422);
    expect(await AuditLog.countDocuments({ entityId: u.id, action: 'property.status_change' })).toBe(2);

    await Property.updateOne({ _id: u.id }, { $set: { status: 'reserved', activeBookingId: a.user._id } });
    for (const call of [
      api('post', `/properties/${u.id}/status`, tokenA).send({ status: 'unavailable' }),
      api('post', `/properties/${u.id}/price`, tokenA).send({ priceMinor: 1_000 }),
      api('patch', `/properties/${u.id}`, tokenA).send({ unitNumber: 'Z-9' }),
      api('post', `/properties/${u.id}/archive`, tokenA),
    ]) {
      const res = await call;
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('PROPERTY_HELD');
    }
  });

  it('refuses to save a held status without a booking link (model guard)', async () => {
    const u = await makeUnit(tokenA, p.id);
    await expect(Property.updateOne({ _id: u.id }, { $set: { status: 'booked' } }).then(() => Property.findById(u.id).then((d) => d.save()))).rejects.toThrow(/needs an active booking/);
  });

  it('archives and restores a unit; archived units free their unit number', async () => {
    const u = await makeUnit(tokenA, p.id, { unitNumber: 'ARC-1' });
    await api('post', `/properties/${u.id}/archive`, tokenA);
    expect((await api('get', '/properties?search=ARC-1', tokenA)).body.data).toEqual([]);
    expect((await api('post', '/properties', tokenA).send(unit(p.id, { unitNumber: 'ARC-1', title: 'Reused number' }))).status).toBe(201);
    expect((await api('post', `/properties/${u.id}/restore`, tokenA)).status).toBe(409); // number taken again
  });

  it('enforces permissions and company isolation', async () => {
    const viewer = await createLimitedUser(a.company, VIEW, 'propview', { dataScope: 'company' });
    const tv = await loginAs(app, viewer);
    const u = await makeUnit(tokenA, p.id);
    expect((await api('get', `/properties/${u.id}`, tv)).status).toBe(200);
    expect((await api('post', '/properties', tv).send(unit(p.id, { unitNumber: 'V-1', title: 'Viewer made' }))).status).toBe(403);
    expect((await api('post', `/properties/${u.id}/price`, tv).send({ priceMinor: 5 })).status).toBe(403);

    expect((await api('get', `/properties/${u.id}`, tokenB)).status).toBe(404);
    expect((await api('post', `/properties/${u.id}/price`, tokenB).send({ priceMinor: 5 })).status).toBe(404);
    expect((await api('get', '/properties?search=Unit', tokenB)).body.data).toEqual([]);

    const booker = await createLimitedUser(a.company, ['booking:create'], 'propbooker');
    expect((await api('get', '/properties/available', await loginAs(app, booker))).status).toBe(200); // picker access
    expect((await api('get', '/properties', await loginAs(app, booker))).status).toBe(403);
  });
});
