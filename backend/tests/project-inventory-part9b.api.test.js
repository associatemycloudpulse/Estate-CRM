// Part 09 (continued): property fields, the price permission, price history, status events and the confirm-time re-check.
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { Booking } from '../src/modules/bookings/booking.model.js';
import { Property } from '../src/modules/properties/property.model.js';
import { PropertyPriceHistory } from '../src/modules/properties/property-history.model.js';
import { Role } from '../src/modules/roles/role.model.js';
import { backfillPermissions } from '../src/modules/roles/roles.service.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));

let a;
let b;
let tokenA;
let tokenB;
let proj;
let n = 0;
let seqLead = 0;

const makeUnit = async (token, projectId, over = {}) =>
  (await api('post', '/properties', token).send({
    projectId, unitNumber: `H-${(n += 1)}`, title: `P9 History Unit ${n}`, type: 'apartment', bedrooms: 2, priceMinor: 500_000_000, ...over,
  })).body.data;

const makeLead = async (token = tokenA) => {
  const sources = (await api('get', '/settings/lookups', token)).body.data.sources;
  const phone = `91${String(70000000 + (seqLead += 1)).padStart(8, '0')}`;
  return (await api('post', '/leads', token).send({ name: 'P9 Buyer', phone, sourceId: sources[0].id })).body.data;
};
const reserve = async (unitId) => {
  const lead = await makeLead();
  return api('post', '/bookings', tokenA).send({ leadId: lead.id, propertyId: unitId, bookingAmountMinor: 50_000_000 });
};

beforeAll(async () => {
  a = await createCompanyAdmin('p9bA');
  b = await createCompanyAdmin('p9bB');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
  proj = (await api('post', '/projects', tokenA).send({ name: 'History Heights', address: { city: 'Pune' } })).body.data;
});

describe('property description and filters', () => {
  it('keeps a description and filters the inventory by configuration and facing', async () => {
    const u = await makeUnit(tokenA, proj.id, { description: 'Corner unit, park facing', configuration: '3 BHK', facing: 'east' });
    expect(u.description).toBe('Corner unit, park facing');
    await makeUnit(tokenA, proj.id, { configuration: '2 BHK', facing: 'west' });

    const byConfig = await api('get', `/properties?projectId=${proj.id}&configuration=3 bhk`, tokenA);
    expect(byConfig.body.data.map((x) => x.id)).toEqual([u.id]);
    // The search box finds a configuration with or without the space, and symbols are plain text.
    for (const typed of ['3bhk', '3 BHK', '3bh']) {
      const found = await api('get', `/properties?projectId=${proj.id}&search=${typed}`, tokenA);
      expect(found.body.data.map((x) => x.id)).toEqual([u.id]);
    }
    expect((await api('get', `/properties?projectId=${proj.id}&search=.*`, tokenA)).body.data).toEqual([]);
    const byFacing = await api('get', `/properties?projectId=${proj.id}&facing=west`, tokenA);
    expect(byFacing.body.data.length).toBeGreaterThan(0);
    expect(byFacing.body.data.every((x) => x.facing === 'west')).toBe(true);

    const edited = await api('patch', `/properties/${u.id}`, tokenA).send({ description: 'Updated text' });
    expect(edited.body.data.description).toBe('Updated text');
  });
});

describe('price permission and PropertyPriceHistory', () => {
  it('records the first price and every change, newest first', async () => {
    const u = await makeUnit(tokenA, proj.id, { priceMinor: 600_000_000 });
    await api('post', `/properties/${u.id}/price`, tokenA).send({ priceMinor: 650_000_000, reason: 'Launch offer ended' });
    await api('post', `/properties/${u.id}/price`, tokenA).send({ priceMinor: 700_000_000 });

    const res = await api('get', `/properties/${u.id}/price-history`, tokenA);
    expect(res.status).toBe(200);
    expect(res.body.data.map((r) => [r.kind, r.fromPriceMinor, r.toPriceMinor])).toEqual([
      ['change', 650_000_000, 700_000_000],
      ['change', 600_000_000, 650_000_000],
      ['initial', null, 600_000_000],
    ]);
    expect(res.body.data[1]).toMatchObject({ reason: 'Launch offer ended', changedByName: 'Test Admin' });
    expect((await api('get', `/properties/${u.id}/price-history`, tokenB)).status).toBe(404);
  });

  it('copies the price list of a unit made before the collection existed, once, in order', async () => {
    const u = await makeUnit(tokenA, proj.id, { priceMinor: 400_000_000 });
    // Make it look like an old unit: only the embedded list, nothing in the collection.
    await PropertyPriceHistory.deleteMany({ propertyId: u.id });
    await Property.updateOne({ _id: u.id }, { $set: { priceHistory: [
      { priceMinor: 300_000_000, changedAt: new Date('2026-01-01'), reason: 'Initial price' },
      { priceMinor: 350_000_000, changedAt: new Date('2026-02-01'), reason: 'Revised' },
      { priceMinor: 400_000_000, changedAt: new Date('2026-03-01') },
    ] } });
    const first = await api('get', `/properties/${u.id}/price-history`, tokenA);
    expect(first.body.data.map((r) => [r.kind, r.fromPriceMinor, r.toPriceMinor])).toEqual([
      ['change', 350_000_000, 400_000_000],
      ['change', 300_000_000, 350_000_000],
      ['initial', null, 300_000_000],
    ]);
    await api('get', `/properties/${u.id}/price-history`, tokenA);
    expect(await PropertyPriceHistory.countDocuments({ propertyId: u.id })).toBe(3); // not copied twice
    await api('post', `/properties/${u.id}/price`, tokenA).send({ priceMinor: 450_000_000 });
    expect((await api('get', `/properties/${u.id}/price-history`, tokenA)).body.data).toHaveLength(4);
  });

  it('lets only people with property:price change a price, and keeps editing separate', async () => {
    const u = await makeUnit(tokenA, proj.id);
    const manager = await createLimitedUser(a.company, ['property:view', 'property:manage'], 'p9nopr', { dataScope: 'company' });
    const tManager = await loginAs(app, manager);
    expect((await api('post', `/properties/${u.id}/price`, tManager).send({ priceMinor: 100_000_000 })).status).toBe(403);
    expect((await api('patch', `/properties/${u.id}`, tManager).send({ title: 'Renamed by manager' })).status).toBe(200);

    const pricer = await createLimitedUser(a.company, ['property:view', 'property:price'], 'p9pricer', { dataScope: 'company' });
    const tPricer = await loginAs(app, pricer);
    expect((await api('post', `/properties/${u.id}/price`, tPricer).send({ priceMinor: 520_000_000 })).status).toBe(200);
    expect((await api('patch', `/properties/${u.id}`, tPricer).send({ title: 'Nope' })).status).toBe(403);
  });

  it('gives older roles that could manage properties the price permission once, and never again after an admin removes it', async () => {
    const old = await Role.create({ companyId: a.company._id, name: 'Old inventory', key: 'old_inv', permissionsVersion: 1, permissions: ['property:manage'] });
    await backfillPermissions();
    expect((await Role.findById(old._id)).permissions).toEqual(expect.arrayContaining(['property:manage', 'property:price']));

    const removed = await Role.create({ companyId: a.company._id, name: 'No price', key: 'no_price', permissionsVersion: 2, permissions: ['property:manage'] });
    await backfillPermissions();
    expect((await Role.findById(removed._id)).permissions).toEqual(['property:manage']);
  });

  it('never reprices a unit that a booking has just reserved', async () => {
    const u = await makeUnit(tokenA, proj.id);
    expect((await reserve(u.id)).status).toBe(201);
    const res = await api('post', `/properties/${u.id}/price`, tokenA).send({ priceMinor: 990_000_000 });
    expect(res.status).toBe(409);
    expect((await api('get', `/properties/${u.id}/price-history`, tokenA)).body.data).toHaveLength(1);
  });
});

describe('status events linked to bookings', () => {
  it('writes an event for every availability change, linked to the booking behind it', async () => {
    const u = await makeUnit(tokenA, proj.id);
    await api('post', `/properties/${u.id}/status`, tokenA).send({ status: 'unavailable', reason: 'Under maintenance' });
    await api('post', `/properties/${u.id}/status`, tokenA).send({ status: 'available' });
    const booked = await reserve(u.id);
    expect(booked.status).toBe(201);
    const bookingId = booked.body.data.id;
    expect((await api('post', `/bookings/${bookingId}/confirm`, tokenA)).status).toBe(200);

    const res = await api('get', `/properties/${u.id}/status-history`, tokenA);
    expect(res.body.data.map((e) => e.kind).reverse()).toEqual(['created', 'manual', 'manual', 'reserved', 'booked']);
    expect(res.body.data.find((e) => e.kind === 'reserved')).toMatchObject({
      fromStatus: 'available', toStatus: 'reserved', bookingId, bookingCode: booked.body.data.bookingCode,
    });
    expect(res.body.data.find((e) => e.kind === 'booked')).toMatchObject({ fromStatus: 'reserved', toStatus: 'booked', bookingId });
    expect(res.body.data.find((e) => e.reason === 'Under maintenance')).toMatchObject({ kind: 'manual', toStatus: 'unavailable', actorName: 'Test Admin' });
  });

  it('writes a released event when a reservation is cancelled', async () => {
    const u = await makeUnit(tokenA, proj.id);
    const booked = await reserve(u.id);
    const cancelled = await api('post', `/bookings/${booked.body.data.id}/cancel`, tokenA).send({ reason: 'Changed plans' });
    expect(cancelled.status).toBe(200);
    const events = (await api('get', `/properties/${u.id}/status-history`, tokenA)).body.data;
    expect(events[0]).toMatchObject({ kind: 'released', fromStatus: 'reserved', toStatus: 'available', reason: 'Changed plans', bookingCode: booked.body.data.bookingCode });
  });
});

describe('availability is checked again at confirmation', () => {
  it('refuses to confirm a booking whose unit is no longer held for it, and changes nothing', async () => {
    const u = await makeUnit(tokenA, proj.id);
    const booked = await reserve(u.id);
    const bookingId = booked.body.data.id;
    await Property.updateOne({ _id: u.id }, { $set: { archivedAt: new Date() } }); // taken off the books behind the booking's back

    const res = await api('post', `/bookings/${bookingId}/confirm`, tokenA);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('PROPERTY_NOT_HELD');
    expect((await Booking.findById(bookingId)).status).toBe('reserved');
    expect((await Property.findById(u.id)).status).toBe('reserved');
  });
});
