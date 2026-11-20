// Access control checked for EVERY endpoint of the API, not a hand-picked few. The list of routes comes from the live
// Express router (tests/helpers/routeMap.js), so a route added later is covered the moment it exists.
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { PERMISSIONS } from '../src/constants/permissions.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';
import { concretePath, listRoutes } from './helpers/routeMap.js';

const app = createApp();
const routes = listRoutes(app);
const call = (route, token) => {
  const url = `/api/v1${concretePath(route.path)}`;
  const req = request(app)[route.method.toLowerCase()](url);
  return token ? req.set(bearer(token)) : req;
};
const label = (r) => `${r.method} ${r.path}`;

/** Routes anyone may call without signing in. Every other route must refuse an anonymous caller. */
const PUBLIC = [
  'GET /health',
  'GET /health/db',
  'POST /auth/login',
  'POST /auth/refresh',
  'POST /auth/logout',
  'POST /auth/forgot-password',
  'POST /auth/reset-password',
  'POST /auth/verify-email',
  'GET /webhooks/:provider/:key', // provider callbacks: verified by key / signature instead of a login
  'POST /webhooks/:provider/:key',
  'POST /webhooks/website/:slug', // the website enquiry form
  'GET /public/unsubscribe/:token', // opt-out link in campaign emails: a signed token is the proof
  'POST /public/unsubscribe/:token',
];

/** Permissions a caller must hold for a route: all of each "all" guard, one of each "any" guard. */
const needed = (route) => route.permissions.flatMap((g) => (g.mode === 'all' ? g.keys : [g.keys[0]]));
/** What a caller must NOT hold to be refused: every key of an "any" guard, or one key of an "all" guard. */
const withheld = (route) => route.permissions.flatMap((g) => (g.mode === 'all' ? [g.keys[0]] : g.keys));

let company;
let admin;
const tokens = new Map(); // permission set -> access token (users are reused across routes)

async function tokenFor(name, permissions) {
  const key = [...permissions].sort().join(',');
  if (!tokens.has(key)) {
    const user = await createLimitedUser(company, permissions, `matrix${tokens.size}`, { dataScope: 'company' });
    tokens.set(key, await loginAs(app, user));
  }
  return tokens.get(key);
}

beforeAll(async () => {
  const a = await createCompanyAdmin('matrix');
  company = a.company;
  admin = await loginAs(app, a);
});

describe('the route list itself', () => {
  it('finds the whole API, and every permission key used on a route exists in the catalogue', () => {
    expect(routes.length).toBeGreaterThan(150);
    const used = new Set(routes.flatMap((r) => r.permissions.flatMap((g) => g.keys)));
    for (const key of used) expect(PERMISSIONS, `route guard uses unknown permission "${key}"`).toContain(key);
  });

  it('the only routes open to anonymous callers are the expected ones', () => {
    const open = routes.filter((r) => !r.authenticated).map(label).sort();
    expect(open).toEqual([...PUBLIC].sort());
  });
});

describe('401: every protected route refuses a caller with no token or a bad one', () => {
  const protectedRoutes = routes.filter((r) => r.authenticated);

  it.each(protectedRoutes.map((r) => [label(r), r]))('%s', async (_name, route) => {
    expect((await call(route)).status).toBe(401);
    expect((await call(route, 'not.a.real.token')).status).toBe(401);
  });
});

describe('403: a caller holding everything EXCEPT the required permission is refused', () => {
  const guarded = routes.filter((r) => r.permissions.length);

  it.each(guarded.map((r) => [label(r), r]))('%s', async (_name, route) => {
    const without = withheld(route);
    const token = await tokenFor('without', PERMISSIONS.filter((p) => !without.includes(p)));
    const res = await call(route, token);
    expect(res.status, `${label(route)} should need ${without.join(' / ')}`).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it.each(guarded.map((r) => [label(r), r]))('%s: no permissions at all is refused too', async (_name, route) => {
    const token = await tokenFor('none', []);
    expect((await call(route, token)).status).toBe(403);
  });
});

describe('allowed: the exact permission opens the door (the request may still fail validation or 404)', () => {
  const guarded = routes.filter((r) => r.permissions.length);

  it.each(guarded.map((r) => [label(r), r]))('%s', async (_name, route) => {
    const token = await tokenFor('exact', needed(route));
    const res = await call(route, token);
    expect([401, 403], `${label(route)} refused a caller who holds ${needed(route).join(', ')}: ${JSON.stringify(res.body)}`).not.toContain(res.status);
    expect(res.status).toBeLessThan(500);
  });

  it('the Company Admin wildcard passes every permission guard', async () => {
    for (const route of routes.filter((r) => r.permissions.length)) {
      const res = await call(route, admin);
      expect([401, 403], label(route)).not.toContain(res.status);
    }
  });
});
