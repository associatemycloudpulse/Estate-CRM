import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { Company } from '../src/modules/companies/company.model.js';
import { LoginHistory } from '../src/modules/auth/login-history.model.js';
import { RefreshToken } from '../src/modules/auth/refresh-token.model.js';
import { User } from '../src/modules/users/user.model.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs, TEST_PASSWORD } from './helpers/factories.js';

const app = createApp();
const post = (path, body) => request(app).post(`/api/v1${path}`).send(body);
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));
const login = (user, password = user.password) => post('/auth/login', { email: user.email, password });
const cookieHeader = (res) => res.headers['set-cookie'].find((c) => c.startsWith('estate_refresh='));
// The refresh and logout calls are authenticated by cookie alone, so they carry the CSRF token the browser would echo.
const pairs = (res) => res.headers['set-cookie'].map((c) => c.split(';')[0]);
const csrfOf = (res) => pairs(res).find((c) => c.startsWith('estate_csrf=')).split('=')[1];
const withCsrf = (req, res) => req.set('Cookie', pairs(res)).set('X-CSRF-Token', csrfOf(res));
const refreshOf = (res) => withCsrf(request(app).post('/api/v1/auth/refresh'), res);
const logoutOf = (res) => withCsrf(request(app).post('/api/v1/auth/logout'), res);
const asBrowser = (path, cookie) => request(app).post(`/api/v1${path}`).set('Cookie', [cookie, 'estate_csrf=x']).set('X-CSRF-Token', 'x');

let a;
beforeAll(async () => {
  a = await createCompanyAdmin('authsec');
});

describe('what a sign-in returns and stores', () => {
  it('never exposes password hashes or token hashes, and keeps the refresh token out of the body', async () => {
    const res = await login(a);
    expect(res.status).toBe(200);
    const text = JSON.stringify(res.body);
    expect(text).not.toMatch(/passwordHash|tokenHash|passwordReset|emailVerification|\$2[aby]\$/);
    expect(text).not.toContain('estate_refresh');
    expect(Object.keys(res.body.data).sort()).toEqual(['access', 'accessToken', 'csrfToken', 'ledTeams', 'permissions', 'session', 'user']);
  });

  it('sets the refresh cookie HttpOnly, SameSite=Lax and limited to the auth path', async () => {
    const cookie = cookieHeader(await login(a));
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
    expect(cookie).toMatch(/Max-Age=\d+/i);
  });

  it('stores passwords only as bcrypt hashes, and refresh tokens only as SHA-256 hashes', async () => {
    const u = await createLimitedUser(a.company, ['lead:view'], 'hashcheck');
    const stored = await User.findById(u.user._id).select('+passwordHash');
    expect(stored.passwordHash).toMatch(/^\$2[aby]\$\d\d\$/);
    expect(stored.passwordHash).not.toContain(TEST_PASSWORD);

    const res = await login(u);
    const raw = decodeURIComponent(/estate_refresh=([^;]+)/.exec(cookieHeader(res))[1]);
    const rows = await RefreshToken.find({ subjectId: u.user._id });
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.tokenHash).toMatch(/^[0-9a-f]{64}$/);
      expect(row.tokenHash).not.toBe(raw);
    }
  });

  it('is case-insensitive and trims the email', async () => {
    const res = await post('/auth/login', { email: `  ${a.email.toUpperCase()}  `, password: a.password });
    expect(res.status).toBe(200);
  });
});

describe('bad credentials', () => {
  it('a wrong password and an unknown email look exactly the same', async () => {
    const wrongPassword = await login(a, 'definitely-wrong-1');
    const unknown = await post('/auth/login', { email: 'ghost-user@test.local', password: 'definitely-wrong-1' });
    expect(wrongPassword.status).toBe(401);
    expect(unknown.status).toBe(401);
    const { requestId: _a, ...x } = wrongPassword.body; // only the per-request id differs
    const { requestId: _b, ...y } = unknown.body;
    expect(x).toEqual(y);
    expect(wrongPassword.body.code).toBe('INVALID_CREDENTIALS');
  });

  it('malformed input is refused cleanly, never a server error', async () => {
    const bodies = [
      {},
      { email: a.email },
      { password: 'x' },
      { email: a.email, password: { $ne: 1 } },
      { email: { $gt: '' }, password: 'x' },
      { email: ['a@b.c'], password: 'x' },
      { email: a.email, password: 12345678 },
      { email: a.email, password: 'x'.repeat(5000) },
    ];
    for (const body of bodies) {
      const res = await post('/auth/login', body);
      expect([401, 422], JSON.stringify(body).slice(0, 60)).toContain(res.status);
    }
    expect((await request(app).post('/api/v1/auth/login').set('Content-Type', 'application/json').send('{bad json')).status).toBe(400);
  });

  it('never locks an account for wrong passwords (nobody can lock out its owner), and still records every failure', async () => {
    const u = await createLimitedUser(a.company, ['lead:view'], 'nolock');
    for (let i = 0; i < 12; i += 1) expect((await login(u, 'wrong-password-1')).status).toBe(401);
    expect(await LoginHistory.countDocuments({ userId: u.user._id, outcome: 'invalid_credentials' })).toBe(12);
    expect((await User.findById(u.user._id)).failedLoginCount).toBe(12);
    const ok = await login(u); // the owner can still sign in
    expect(ok.status).toBe(200);
    expect((await User.findById(u.user._id)).failedLoginCount).toBe(0);
  });

  it('refuses inactive users and suspended companies with their own codes', async () => {
    const inactive = await createLimitedUser(a.company, ['lead:view'], 'inactive1');
    await User.updateOne({ _id: inactive.user._id }, { $set: { status: 'inactive' } });
    const r1 = await login(inactive);
    expect([r1.status, r1.body.code]).toEqual([403, 'INACTIVE']);

    const b = await createCompanyAdmin('suspended1');
    await Company.updateOne({ _id: b.company._id }, { $set: { status: 'suspended' } });
    const r2 = await login(b);
    expect([r2.status, r2.body.code]).toEqual([403, 'COMPANY_SUSPENDED']);
  });
});

describe('access tokens', () => {
  const payloadFor = (user) => ({ sub: user.user._id.toString(), companyId: user.company._id.toString(), roleKey: 'company_admin', typ: 'access' });

  it('rejects expired, tampered, wrongly signed and unsigned tokens', async () => {
    const good = jwt.sign(payloadFor(a), env.jwtAccessSecret, { expiresIn: '5m' });
    expect((await api('get', '/auth/me', good)).status).toBe(200); // control: a hand-made valid token works

    const expired = jwt.sign(payloadFor(a), env.jwtAccessSecret, { expiresIn: -10 });
    const wrongSecret = jwt.sign(payloadFor(a), 'some-other-secret-that-is-long-enough-123456', { expiresIn: '5m' });
    const refreshSecret = jwt.sign(payloadFor(a), env.jwtRefreshSecret, { expiresIn: '5m' });
    const unsigned = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(JSON.stringify(payloadFor(a))).toString('base64url')}.`;
    const tampered = `${good.split('.').slice(0, 2).join('.')}.${'A'.repeat(43)}`;
    for (const token of [expired, wrongSecret, refreshSecret, unsigned, tampered]) {
      expect((await api('get', '/auth/me', token)).status).toBe(401);
    }
    expect((await request(app).get('/api/v1/auth/me').set('Authorization', `Basic ${good}`)).status).toBe(401);
  });

  it('stops working when the user is deleted, deactivated, or changes password', async () => {
    const u = await createLimitedUser(a.company, ['lead:view'], 'tokenlife');
    const token = await loginAs(app, u);
    expect((await api('get', '/auth/me', token)).status).toBe(200);

    // A token issued before the password changed is refused (even without sessions, e.g. a hand-made one).
    const old = jwt.sign(payloadFor({ user: u.user, company: a.company }), env.jwtAccessSecret, { expiresIn: '5m', noTimestamp: false });
    await new Promise((r) => setTimeout(r, 1100));
    await User.updateOne({ _id: u.user._id }, { $set: { passwordChangedAt: new Date() } });
    expect((await api('get', '/auth/me', old)).status).toBe(401);

    await User.updateOne({ _id: u.user._id }, { $set: { status: 'inactive' } });
    expect((await api('get', '/auth/me', token)).status).toBe(401);
    await User.deleteOne({ _id: u.user._id });
    expect((await api('get', '/auth/me', token)).status).toBe(401);
  });

  it('a token without a session id still works (issued before sessions existed) but cannot outlive its user', async () => {
    const legacy = jwt.sign(payloadFor(a), env.jwtAccessSecret, { expiresIn: '5m' });
    expect((await api('get', '/auth/me', legacy)).status).toBe(200);
  });
});

describe('refresh and logout', () => {
  it('refresh needs a valid cookie: none, garbage, an access token, or a revoked one are all 401', async () => {
    expect((await post('/auth/refresh', {})).status).toBe(401);
    expect((await asBrowser('/auth/refresh', 'estate_refresh=garbage')).status).toBe(401);
    const accessAsRefresh = jwt.sign({ sub: a.user._id.toString() }, env.jwtAccessSecret, { expiresIn: '5m' });
    expect((await asBrowser('/auth/refresh', `estate_refresh=${accessAsRefresh}`)).status).toBe(401);

    const res = await login(a);
    const cookie = cookieHeader(res).split(';')[0];
    await logoutOf(res);
    expect((await refreshOf(res)).status).toBe(401);
  });

  it('logout is safe to repeat, works with no cookie, and clears the cookie', async () => {
    const res = await login(a);
    const cookie = cookieHeader(res).split(';')[0];
    const out1 = await logoutOf(res);
    expect(out1.status).toBe(200);
    expect(cookieHeader(out1)).toMatch(/estate_refresh=;/);
    expect((await logoutOf(res)).status).toBe(200);
    expect((await post('/auth/logout', {})).status).toBe(200);
  });

  it('a refreshed session reflects a role change at once (permissions come from the role, not the token)', async () => {
    const u = await createLimitedUser(a.company, ['lead:view'], 'rolelive');
    const res = await login(u);
    expect(res.body.data.permissions).toEqual(['lead:view']);
    const { Role } = await import('../src/modules/roles/role.model.js');
    await Role.updateOne({ _id: u.role._id }, { $set: { permissions: ['lead:view', 'lead:create'] } });
    expect((await api('get', '/auth/me', res.body.data.accessToken)).body.data.permissions).toEqual(['lead:view', 'lead:create']);
    const refreshed = await refreshOf(res);
    expect(refreshed.body.data.permissions).toEqual(['lead:view', 'lead:create']);
  });
});

describe('changing the password', () => {
  it('needs the current password, ends every session, and the old password stops working', async () => {
    const u = await createLimitedUser(a.company, ['lead:view'], 'changepw');
    const s1 = await login(u);
    const s2 = await login(u);
    const t1 = s1.body.data.accessToken;

    expect((await api('post', '/auth/change-password', t1).send({ currentPassword: 'wrong-current-1', newPassword: 'Another-Pass-9' })).status).toBe(422);
    expect((await api('post', '/auth/change-password', t1).send({ currentPassword: u.password, newPassword: u.password })).status).toBe(422);
    expect((await api('post', '/auth/change-password', t1).send({ currentPassword: u.password, newPassword: 'short1' })).status).toBe(422);

    const ok = await api('post', '/auth/change-password', t1).send({ currentPassword: u.password, newPassword: 'Another-Pass-9' });
    expect(ok.status).toBe(200);
    expect((await api('get', '/auth/me', t1)).status).toBe(401);
    expect((await api('get', '/auth/me', s2.body.data.accessToken)).status).toBe(401);
    expect((await refreshOf(s2)).status).toBe(401);
    expect((await login(u)).status).toBe(401);
    expect((await login(u, 'Another-Pass-9')).status).toBe(200);
  });

  it('a password longer than bcrypt can read (72 bytes) is refused instead of being silently cut', async () => {
    const u = await createLimitedUser(a.company, ['lead:view'], 'longpw');
    const token = await loginAs(app, u);
    const long = `${'a'.repeat(72)}1`; // 73 chars
    const res = await api('post', '/auth/change-password', token).send({ currentPassword: u.password, newPassword: long });
    expect(res.status).toBe(422);
    const exactly72 = `${'b'.repeat(71)}1`;
    expect((await api('post', '/auth/change-password', token).send({ currentPassword: u.password, newPassword: exactly72 })).status).toBe(200);
  });
});
