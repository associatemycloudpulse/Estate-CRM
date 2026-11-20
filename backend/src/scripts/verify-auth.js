/**
 * Boots an in-memory MongoDB, seeds admin, starts the API, and proves login/me/refresh/logout.
 * Use when local MongoDB is not installed: `npm run verify:auth`
 */
import bcrypt from 'bcryptjs';
import { createApp } from '../app.js';
import { env } from '../config/env.js';
import { ADMIN_PERMISSIONS } from '../constants/permissions.js';
import { SYSTEM_ROLES } from '../constants/roles.js';
import { connectMemoryDb, disconnectDb } from '../db/index.js';
import { Company } from '../modules/companies/company.model.js';
import { Role } from '../modules/roles/role.model.js';
import { User } from '../modules/users/user.model.js';

async function seed() {
  const company = await Company.create({
    name: env.seed.companyName,
    slug: env.seed.companySlug,
    status: 'active',
    contact: { email: env.seed.adminEmail },
  });
  const role = await Role.create({
    companyId: company._id,
    name: 'Admin',
    key: SYSTEM_ROLES.COMPANY_ADMIN,
    isSystem: true,
    permissions: ADMIN_PERMISSIONS,
    dataScope: 'company',
  });
  await User.create({
    companyId: company._id,
    name: env.seed.adminName,
    email: env.seed.adminEmail.toLowerCase(),
    passwordHash: await bcrypt.hash(env.seed.adminPassword, 12),
    roleId: role._id,
    status: 'active',
    emailVerifiedAt: new Date(),
  });
}

async function request(baseUrl, path, { method = 'GET', body, cookie, token } = {}) {
  const headers = { Accept: 'application/json' };
  if (body) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  if (cookie) {
    headers.Cookie = cookie;
    // Like the admin app: cookie-authenticated calls echo the readable CSRF cookie in a header.
    const csrf = /estate_csrf=([^;]+)/.exec(cookie)?.[1];
    if (csrf) headers['X-CSRF-Token'] = csrf;
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const setCookie = response.headers.getSetCookie?.() || [];
  const text = await response.text();
  const json = text ? JSON.parse(text) : null;
  return { response, json, setCookie };
}

/** Both cookies a browser would send back: the refresh cookie and the CSRF cookie. */
function refreshCookieFrom(setCookie) {
  const pairs = setCookie.filter((c) => c.startsWith('estate_refresh=') || c.startsWith('estate_csrf=')).map((c) => c.split(';')[0]);
  if (!pairs.some((p) => p.startsWith('estate_refresh='))) return null;
  return pairs.join('; ');
}

async function main() {
  await connectMemoryDb();
  await seed();

  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api/v1`;

  try {
    const health = await request(baseUrl, '/health');
    if (!health.response.ok) throw new Error('health failed');

    const login = await request(baseUrl, '/auth/login', {
      method: 'POST',
      body: { email: env.seed.adminEmail, password: env.seed.adminPassword },
    });
    if (!login.response.ok) throw new Error(`login failed: ${JSON.stringify(login.json)}`);
    const accessToken = login.json?.data?.accessToken;
    if (!accessToken) throw new Error('login missing accessToken');
    const cookie = refreshCookieFrom(login.setCookie);
    if (!cookie) throw new Error('login missing refresh cookie');

    const me = await request(baseUrl, '/auth/me', { token: accessToken });
    if (!me.response.ok) throw new Error(`me failed: ${JSON.stringify(me.json)}`);
    if (me.json?.data?.user?.email !== env.seed.adminEmail.toLowerCase()) {
      throw new Error('me returned unexpected user');
    }

    const refreshed = await request(baseUrl, '/auth/refresh', { method: 'POST', cookie });
    if (!refreshed.response.ok) throw new Error(`refresh failed: ${JSON.stringify(refreshed.json)}`);
    if (!refreshed.json?.data?.accessToken) throw new Error('refresh missing accessToken');

    const logout = await request(baseUrl, '/auth/logout', {
      method: 'POST',
      cookie: refreshCookieFrom(refreshed.setCookie) || cookie,
      token: refreshed.json.data.accessToken,
    });
    if (!logout.response.ok) throw new Error(`logout failed: ${JSON.stringify(logout.json)}`);

    console.info('verify:auth OK — login, me, refresh, logout');
    console.info(`Seed credentials: ${env.seed.adminEmail} / ${env.seed.adminPassword}`);
  } finally {
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    await disconnectDb();
  }
}

main().catch(async (error) => {
  console.error('verify:auth FAILED', error);
  await disconnectDb().catch(() => {});
  process.exit(1);
});
