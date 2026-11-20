// Part 09: project and inventory requirements added on top of the original modules.
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));

let a;
let b;
let tokenA;
let tokenB;
let n = 0;

const makeProject = async (token, over = {}) =>
  (await api('post', '/projects', token).send({ name: `P9 Project ${(n += 1)}`, address: { city: 'Pune' }, ...over })).body.data;
const makeUnit = async (token, projectId, over = {}) =>
  (await api('post', '/properties', token).send({
    projectId, unitNumber: `U-${(n += 1)}`, title: `P9 Unit ${n}`, type: 'apartment', bedrooms: 2, priceMinor: 500_000_000, ...over,
  })).body.data;

beforeAll(async () => {
  a = await createCompanyAdmin('p9A');
  b = await createCompanyAdmin('p9B');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
});

describe('step 1: project type, manager, coordinates and price range', () => {
  it('stores type, manager and map pin, and returns them with the manager name', async () => {
    const res = await api('post', '/projects', tokenA).send({
      name: 'Pinned Towers', address: { city: 'Pune' }, projectType: 'mixed_use', managerId: a.user._id.toString(), coordinates: { lat: 18.5204, lng: 73.8567 },
    });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ projectType: 'mixed_use', managerId: a.user._id.toString(), managerName: 'Test Admin', coordinates: { lat: 18.5204, lng: 73.8567 } });
  });

  it('defaults the type to residential and has no manager or pin when none is given', async () => {
    const p = await makeProject(tokenA);
    expect(p).toMatchObject({ projectType: 'residential', managerId: null, managerName: null, coordinates: null });
  });

  it('rejects a bad type, impossible coordinates and a manager from another company', async () => {
    expect((await api('post', '/projects', tokenA).send({ name: 'Bad Type', address: { city: 'X1' }, projectType: 'castle' })).status).toBe(422);
    expect((await api('post', '/projects', tokenA).send({ name: 'Bad Pin', address: { city: 'X1' }, coordinates: { lat: 120, lng: 10 } })).status).toBe(422);
    expect((await api('post', '/projects', tokenA).send({ name: 'Half Pin', address: { city: 'X1' }, coordinates: { lat: 10 } })).status).toBe(422);
    const foreign = await api('post', '/projects', tokenA).send({ name: 'Foreign Manager', address: { city: 'X1' }, managerId: b.user._id.toString() });
    expect(foreign.status).toBe(422);
  });

  it('updates and clears the manager and pin', async () => {
    const p = await makeProject(tokenA, { managerId: a.user._id.toString(), coordinates: { lat: 1, lng: 2 } });
    const cleared = await api('patch', `/projects/${p.id}`, tokenA).send({ managerId: null, coordinates: null, projectType: 'commercial' });
    expect(cleared.status).toBe(200);
    expect(cleared.body.data).toMatchObject({ managerId: null, coordinates: null, projectType: 'commercial' });
  });

  it('shows the price range of a project from its units and filters the list by type and manager', async () => {
    const p = await makeProject(tokenA, { name: 'Range Heights', projectType: 'commercial', managerId: a.user._id.toString() });
    await makeUnit(tokenA, p.id, { priceMinor: 400_000_000 });
    await makeUnit(tokenA, p.id, { priceMinor: 900_000_000 });
    const one = await api('get', `/projects/${p.id}`, tokenA);
    expect(one.body.data.stats).toMatchObject({ total: 2, minPriceMinor: 400_000_000, maxPriceMinor: 900_000_000 });

    const list = await api('get', `/projects?projectType=commercial&managerId=${a.user._id}`, tokenA);
    expect(list.body.data.map((x) => x.name)).toContain('Range Heights');
    expect(list.body.data.every((x) => x.projectType === 'commercial')).toBe(true);
    const empty = await api('get', '/projects?projectType=plotted', tokenA);
    expect(empty.body.data.some((x) => x.name === 'Range Heights')).toBe(false);
  });

  it('does not leak projects across companies and respects permissions', async () => {
    const viewer = await createLimitedUser(a.company, ['project:view'], 'p9viewer', { dataScope: 'company' });
    const tViewer = await loginAs(app, viewer);
    const p = await makeProject(tokenA);
    expect((await api('get', `/projects/${p.id}`, tViewer)).status).toBe(200);
    expect((await api('patch', `/projects/${p.id}`, tViewer).send({ projectType: 'plotted' })).status).toBe(403);
    expect((await api('get', `/projects/${p.id}`, tokenB)).status).toBe(404);
  });
});
