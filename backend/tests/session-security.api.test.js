// Part: secure authentication and session management. Covers the server-enforced idle (30 min) and absolute (8 h) limits,
// the session registry, logout / logout-all, password-change revocation, IDOR, session id regeneration, CSRF, login rate
// limiting, role checks, and a browser that restores its cookies after a restart.
//
// Time is simulated by moving the registry's timestamps (the server clock is the authority), not by waiting.
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { AuthSession } from '../src/modules/auth/auth-session.model.js';
import { RefreshToken } from '../src/modules/auth/refresh-token.model.js';
import { setRefreshCookie } from '../src/modules/auth/refresh-token.service.js';
import { createLoginIdentityLimiter } from '../src/middlewares/rate-limit.middleware.js';
import { User } from '../src/modules/users/user.model.js';
import { bearer, createCompanyAdmin, createLimitedUser } from './helpers/factories.js';

const app = createApp();
const MIN = 60_000;
const HOUR = 60 * MIN;

const post = (path, body) => request(app).post(`/api/v1${path}`).send(body);
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));
const login = (u, password = u.password) => post('/auth/login', { email: u.email, password });
const cookiePairs = (res) => (res.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]);
const csrfOf = (res) => cookiePairs(res).find((c) => c.startsWith('estate_csrf='))?.split('=')[1];
const refreshOf = (res, over = {}) => {
  const r = request(app).post('/api/v1/auth/refresh').set('Cookie', over.cookies ?? cookiePairs(res));
  if (over.csrf !== null) r.set('X-CSRF-Token', over.csrf ?? csrfOf(res));
  if (over.origin) r.set('Origin', over.origin);
  return r;
};
const logoutOf = (res) => request(app).post('/api/v1/auth/logout').set('Cookie', cookiePairs(res)).set('X-CSRF-Token', csrfOf(res));
const sidOf = (res) => jwt.decode(res.body.data.accessToken).sid;
const rowOf = (res) => AuthSession.findOne({ sessionId: sidOf(res) });
const ago = (ms) => new Date(Date.now() - ms);

let admin;
let alice;
let bob;

beforeAll(async () => {
  await AuthSession.init();
  admin = await createCompanyAdmin('sessSec');
  alice = await createLimitedUser(admin.company, ['lead:view', 'notification:view'], 'sessalice');
  bob = await createLimitedUser(admin.company, ['lead:view'], 'sessbob');
});

describe('1-2. sign-in and bad credentials', () => {
  it('signs in and creates a registry row with both limits set from the server clock', async () => {
    const before = Date.now();
    const res = await login(alice);
    expect(res.status).toBe(200);
    const row = await rowOf(res);
    expect(row.userId.toString()).toBe(alice.user._id.toString());
    expect(row.lastActivityAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
    const hours = (row.absoluteExpiresAt.getTime() - Date.now()) / HOUR;
    expect(hours).toBeGreaterThan(7.9);
    expect(hours).toBeLessThanOrEqual(8);
    expect(res.body.data.session.idleTimeoutMinutes).toBe(30);
  });

  it('answers a wrong password, an unknown email and an inactive account with the same message', async () => {
    const inactive = await createLimitedUser(admin.company, ['lead:view'], 'sessinactive');
    await User.updateOne({ _id: inactive.user._id }, { $set: { status: 'inactive' } });
    const answers = await Promise.all([
      post('/auth/login', { email: alice.email, password: 'wrong-password-1' }),
      post('/auth/login', { email: 'nobody-here@test.local', password: 'wrong-password-1' }),
      post('/auth/login', { email: inactive.email, password: 'wrong-password-1' }),
    ]);
    for (const r of answers) {
      expect(r.status).toBe(401);
      expect(r.body.code).toBe('INVALID_CREDENTIALS');
      expect(r.body.message).toBe('Invalid email or password');
    }
  });
});

describe('3. inactivity limit (30 minutes)', () => {
  it('rejects a session idle for 31 minutes on every protected API, and it stays ended', async () => {
    const res = await login(alice);
    const token = res.body.data.accessToken;
    expect((await api('get', '/auth/me', token)).status).toBe(200);

    await AuthSession.updateOne({ sessionId: sidOf(res) }, { $set: { lastActivityAt: ago(31 * MIN) } });
    const me = await api('get', '/auth/me', token);
    expect(me.status).toBe(401);
    expect(me.body.code).toBe('SESSION_EXPIRED');
    expect(me.body.details.reason).toBe('idle');
    expect((await api('get', '/leads', token)).status).toBe(401);
    expect((await rowOf(res)).revokedReason).toBe('idle_timeout');

    // neither a heartbeat nor a token refresh can bring it back
    expect((await api('post', '/auth/activity', token)).status).toBe(401);
    const refreshed = await refreshOf(res);
    expect(refreshed.status).toBe(401);
    expect(refreshed.body.code).toBe('SESSION_EXPIRED');
  });

  it('keeps a session idle for 29 minutes, and a heartbeat restarts the 30-minute clock', async () => {
    const res = await login(alice);
    const token = res.body.data.accessToken;
    await AuthSession.updateOne({ sessionId: sidOf(res) }, { $set: { lastActivityAt: ago(29 * MIN) } });
    const beat = await api('post', '/auth/activity', token);
    expect(beat.status).toBe(200);
    expect((await rowOf(res)).lastActivityAt.getTime()).toBeGreaterThan(Date.now() - 5000);
    expect(new Date(beat.body.data.idleExpiresAt).getTime() - Date.now()).toBeGreaterThan(29 * MIN);
    expect((await api('get', '/auth/me', token)).status).toBe(200);
  });

  it('is not extended by background polling or by refreshing the token', async () => {
    const res = await login(alice);
    const token = res.body.data.accessToken;
    const stale = ago(10 * MIN);
    await AuthSession.updateOne({ sessionId: sidOf(res) }, { $set: { lastActivityAt: stale } });

    await api('get', '/auth/me', token);
    await api('get', '/notifications/unread-count', token);
    await request(app).get('/api/v1/health');
    expect((await refreshOf(res)).status).toBe(200);
    expect((await rowOf(res)).lastActivityAt.getTime()).toBe(stale.getTime());
  });
});

describe('4-5. absolute limit (8 hours)', () => {
  it('ends the session at 8 hours even though the person is active, and activity cannot move that end', async () => {
    const res = await login(alice);
    const token = res.body.data.accessToken;
    const fixedEnd = (await rowOf(res)).absoluteExpiresAt.getTime();
    await api('post', '/auth/activity', token);
    expect((await rowOf(res)).absoluteExpiresAt.getTime()).toBe(fixedEnd);

    await AuthSession.updateOne({ sessionId: sidOf(res) }, { $set: { absoluteExpiresAt: ago(1000), lastActivityAt: new Date() } });
    const out = await api('get', '/auth/me', token);
    expect(out.status).toBe(401);
    expect(out.body.details.reason).toBe('absolute');
    expect((await api('get', '/leads', token)).status).toBe(401);
    expect((await refreshOf(res)).status).toBe(401);
    expect((await rowOf(res)).revokedReason).toBe('absolute_timeout');
  });

  it('never lets a token refresh push the session end or its refresh token past the fixed end', async () => {
    const res = await login(alice);
    const fixedEnd = (await rowOf(res)).absoluteExpiresAt.getTime();
    const refreshed = await refreshOf(res);
    expect(refreshed.status).toBe(200);
    const next = await RefreshToken.findOne({ familyId: sidOf(res), revokedAt: null });
    expect(next.expiresAt.getTime()).toBe(fixedEnd);
  });
});

describe('6-7. logout current device and all devices', () => {
  it('logout ends this session at once and clears both cookies', async () => {
    const res = await login(alice);
    const token = res.body.data.accessToken;
    const out = await logoutOf(res);
    expect(out.status).toBe(200);
    expect(out.headers['set-cookie'].join(';')).toMatch(/estate_refresh=;/);
    expect((await api('get', '/auth/me', token)).status).toBe(401);
    expect((await rowOf(res)).revokedReason).toBe('logout');
    expect((await refreshOf(res)).status).toBe(401);
  });

  it('logout-all ends every session of the person, this one included, and nobody else’s', async () => {
    const s1 = await login(alice);
    const s2 = await login(alice);
    const other = await login(bob);
    const out = await api('post', '/auth/sessions/logout-all', s1.body.data.accessToken);
    expect(out.status).toBe(200);
    expect(out.body.data.ended).toBeGreaterThanOrEqual(2);
    expect((await api('get', '/auth/me', s1.body.data.accessToken)).status).toBe(401);
    expect((await api('get', '/auth/me', s2.body.data.accessToken)).status).toBe(401);
    expect((await refreshOf(s2)).status).toBe(401);
    expect((await api('get', '/auth/me', other.body.data.accessToken)).status).toBe(200);
  });

  it('"sign out other devices" keeps only the current session', async () => {
    const keep = await login(alice);
    const drop = await login(alice);
    const out = await api('post', '/auth/sessions/revoke-others', keep.body.data.accessToken);
    expect(out.status).toBe(200);
    expect((await api('get', '/auth/me', keep.body.data.accessToken)).status).toBe(200);
    expect((await api('get', '/auth/me', drop.body.data.accessToken)).status).toBe(401);
  });
});

describe('8. password change and reset end every session', () => {
  it('a password change revokes the registry rows too', async () => {
    const u = await createLimitedUser(admin.company, ['lead:view'], 'sesspw');
    const s1 = await login(u);
    const s2 = await login(u);
    const changed = await api('post', '/auth/change-password', s1.body.data.accessToken).send({ currentPassword: u.password, newPassword: 'Brand-New-Pass-7' });
    expect(changed.status).toBe(200);
    expect((await rowOf(s1)).revokedReason).toBe('password_changed');
    expect((await rowOf(s2)).revokedReason).toBe('password_changed');
    expect((await api('get', '/auth/me', s2.body.data.accessToken)).status).toBe(401);
    expect((await refreshOf(s2)).status).toBe(401);
  });
});

describe('9. one person cannot see or end another person’s sessions (IDOR)', () => {
  it('lists only your own sessions, without any credential material', async () => {
    const a1 = await login(alice);
    await login(bob);
    const list = await api('get', '/auth/sessions', a1.body.data.accessToken);
    expect(list.status).toBe(200);
    const text = JSON.stringify(list.body);
    expect(text).not.toMatch(/tokenHash|estate_refresh|accessToken|userAgent|passwordHash/);
    expect(list.body.data.some((s) => s.current)).toBe(true);
    const ids = list.body.data.map((s) => s.id);
    const bobIds = (await AuthSession.find({ userId: bob.user._id }).lean()).map((r) => r.sessionId);
    expect(ids.some((id) => bobIds.includes(id))).toBe(false);
  });

  it('answers 404 when asked to end someone else’s session, which stays valid', async () => {
    const a1 = await login(alice);
    const b1 = await login(bob);
    const attempt = await api('delete', `/auth/sessions/${sidOf(b1)}`, a1.body.data.accessToken);
    expect(attempt.status).toBe(404);
    expect((await api('get', '/auth/me', b1.body.data.accessToken)).status).toBe(200);
    expect((await api('delete', `/auth/sessions/${sidOf(a1)}`, b1.body.data.accessToken)).status).toBe(404);
    expect((await api('get', '/auth/me', a1.body.data.accessToken)).status).toBe(200);
    expect((await api('delete', `/auth/sessions/${sidOf(a1)}`, a1.body.data.accessToken)).status).toBe(200); // your own works
  });

  it('refuses malformed session ids and needs sign-in', async () => {
    const a1 = await login(alice);
    expect((await api('delete', '/auth/sessions/not-a-uuid', a1.body.data.accessToken)).status).toBe(422);
    expect((await request(app).get('/api/v1/auth/sessions')).status).toBe(401);
    expect((await request(app).post('/api/v1/auth/sessions/logout-all')).status).toBe(401);
    expect((await request(app).post('/api/v1/auth/activity')).status).toBe(401);
  });
});

describe('10. a new session id at every sign-in (no session fixation)', () => {
  it('generates a different session id each time and ignores any id the client brings', async () => {
    const first = await login(alice);
    const second = await login(alice);
    expect(sidOf(first)).not.toBe(sidOf(second));

    const planted = 'estate_refresh=planted-by-attacker';
    const res = await request(app).post('/api/v1/auth/login').set('Cookie', [planted]).send({ email: alice.email, password: alice.password });
    expect(res.status).toBe(200);
    expect(cookiePairs(res).find((c) => c.startsWith('estate_refresh=')).split('=')[1]).not.toContain('planted');
    expect(sidOf(res)).not.toBe(sidOf(first));
  });

  it('ends the session the browser was still holding when someone signs in again on top of it', async () => {
    const old = await login(alice);
    const again = await request(app).post('/api/v1/auth/login').set('Cookie', cookiePairs(old)).send({ email: alice.email, password: alice.password });
    expect(again.status).toBe(200);
    expect(sidOf(again)).not.toBe(sidOf(old));
    expect((await rowOf(old)).revokedReason).toBe('replaced_by_login');
    expect((await api('get', '/auth/me', old.body.data.accessToken)).status).toBe(401);
  });
});

describe('11. CSRF protection on cookie-authenticated requests', () => {
  it('refuses refresh and logout without a matching token or from a foreign origin, and accepts the right one', async () => {
    const res = await login(alice);
    const none = await refreshOf(res, { csrf: null });
    expect(none.status).toBe(403);
    expect(none.body.code).toBe('CSRF_INVALID');
    expect((await refreshOf(res, { csrf: 'wrong-token' })).status).toBe(403);
    expect((await refreshOf(res, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await request(app).post('/api/v1/auth/logout').set('Cookie', cookiePairs(res))).status).toBe(403);
    expect((await rowOf(res)).revokedAt).toBeFalsy(); // the forged requests did nothing

    expect((await refreshOf(res, { origin: env.corsOrigins[0] })).status).toBe(200);
  });

  it('sets the CSRF cookie readable by the page, and the refresh cookie not', async () => {
    const res = await login(alice);
    const raw = res.headers['set-cookie'];
    expect(raw.find((c) => c.startsWith('estate_refresh='))).toMatch(/HttpOnly/i);
    expect(raw.find((c) => c.startsWith('estate_csrf='))).not.toMatch(/HttpOnly/i);
  });

  it('leaves Bearer-authenticated routes alone: they are not exposed to forged cross-site requests', async () => {
    const res = await login(alice);
    expect((await api('post', '/auth/activity', res.body.data.accessToken)).status).toBe(200);
  });
});

describe('12. login rate limiting', () => {
  it('limits attempts per email and address, not for everyone, and says nothing about the account', async () => {
    const mini = express();
    mini.use(express.json());
    mini.post('/login', createLoginIdentityLimiter({ limit: 3, disabled: () => false }), (req, res) => res.status(401).json({ code: 'INVALID_CREDENTIALS' }));
    const attempt = (email) => request(mini).post('/login').send({ email, password: 'x' });

    for (let i = 0; i < 3; i += 1) expect((await attempt('victim@test.local')).status).toBe(401);
    const blocked = await attempt('victim@test.local');
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe('LOGIN_RATE_LIMITED');
    expect(JSON.stringify(blocked.body)).not.toMatch(/exist|account|locked|registered/i);
    // a different email from the same address is counted separately
    expect((await attempt('someone-else@test.local')).status).toBe(401);
  });

  it('wrong passwords never lock the real owner out', async () => {
    const u = await createLimitedUser(admin.company, ['lead:view'], 'sessnolock');
    for (let i = 0; i < 10; i += 1) await login(u, 'wrong-password-1');
    expect((await login(u)).status).toBe(200);
  });
});

describe('13. existing role-based permissions still decide who may manage whose sessions', () => {
  it('a person without user:manage cannot list or end another user’s sessions; an admin can', async () => {
    const a1 = await login(alice);
    const b1 = await login(bob);
    const target = `/users/${bob.user._id}/sessions`;
    expect((await api('get', target, a1.body.data.accessToken)).status).toBe(403);
    expect((await api('post', `${target}/revoke-all`, a1.body.data.accessToken)).status).toBe(403);
    expect((await api('get', '/auth/me', b1.body.data.accessToken)).status).toBe(200);

    const adminToken = (await login(admin)).body.data.accessToken;
    expect((await api('get', target, adminToken)).status).toBe(200);
    expect((await api('post', `${target}/revoke-all`, adminToken)).status).toBe(200);
    expect((await api('get', '/auth/me', b1.body.data.accessToken)).status).toBe(401);
  });
});

describe('14. a browser that restores its cookies after a restart', () => {
  it('gets a refresh cookie that cannot outlive the session, and is refused once the session has ended', async () => {
    const res = await login(alice);
    const maxAge = Number(/Max-Age=(\d+)/i.exec(res.headers['set-cookie'].find((c) => c.startsWith('estate_refresh=')))[1]);
    expect(maxAge).toBeGreaterThan(0);
    expect(maxAge).toBeLessThanOrEqual(8 * 3600);

    // The browser is closed for 40 minutes, then reopened and "continues where it left off" with the same cookies.
    const restored = cookiePairs(res);
    await AuthSession.updateOne({ sessionId: sidOf(res) }, { $set: { lastActivityAt: ago(40 * MIN) } });
    const first = await refreshOf(res, { cookies: restored });
    expect(first.status).toBe(401);
    expect(first.body.code).toBe('SESSION_EXPIRED');
    expect(first.body.details.reason).toBe('idle');
    // and it stays that way: replaying the same cookie again, or after "activity", never revives it
    expect((await refreshOf(res, { cookies: restored })).status).toBe(401);
    expect((await api('get', '/auth/me', res.body.data.accessToken)).status).toBe(401);
  });

  it('refuses a restored cookie after the 8-hour limit too', async () => {
    const res = await login(alice);
    await AuthSession.updateOne({ sessionId: sidOf(res) }, { $set: { absoluteExpiresAt: ago(MIN), lastActivityAt: new Date() } });
    const out = await refreshOf(res);
    expect(out.status).toBe(401);
    expect(out.body.details.reason).toBe('absolute');
  });
});

describe('secure cookie settings', () => {
  it('marks the refresh cookie Secure when COOKIE_SECURE is on (always on in production) and scopes it to the auth path', () => {
    const seen = [];
    const fake = { cookie: (name, value, options) => seen.push({ name, options }) };
    const was = env.cookieSecure;
    env.cookieSecure = true;
    try {
      setRefreshCookie(fake, 'raw', { expiresAt: new Date(Date.now() + HOUR) });
    } finally {
      env.cookieSecure = was;
    }
    expect(seen[0].options).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax', path: '/api/v1/auth' });
  });
});

describe('cross-site cookies (admin and API on different sites)', () => {
  const crossSite = async (fn) => {
    const was = { s: env.cookieSameSite, c: env.cookieSecure };
    env.cookieSameSite = 'none';
    env.cookieSecure = true;
    try {
      return await fn();
    } finally {
      env.cookieSameSite = was.s;
      env.cookieSecure = was.c;
    }
  };

  it('sets the refresh and CSRF cookies SameSite=None; Secure; Partitioned, the refresh one still HttpOnly', async () => {
    const res = await crossSite(() => login(alice));
    const cookies = res.headers['set-cookie'];
    const refresh = cookies.find((c) => c.startsWith('estate_refresh='));
    const csrf = cookies.find((c) => c.startsWith('estate_csrf='));
    for (const c of [refresh, csrf]) {
      expect(c).toMatch(/SameSite=None/i);
      expect(c).toMatch(/;\s*Secure/i);
      expect(c.match(/;\s*Partitioned/gi)).toHaveLength(1);
    }
    expect(refresh).toMatch(/HttpOnly/i);
    expect(refresh).toMatch(/Path=\/api\/v1\/auth/);
  });

  it('clears the cookies with the same attributes on logout, so the partitioned copy is really removed', async () => {
    const res = await crossSite(() => login(alice));
    const out = await crossSite(() => logoutOf(res));
    const cleared = out.headers['set-cookie'];
    expect(cleared.find((c) => c.startsWith('estate_refresh='))).toMatch(/SameSite=None.*Partitioned|Partitioned.*SameSite=None/i);
    expect(cleared.find((c) => c.startsWith('estate_refresh='))).toMatch(/Expires=Thu, 01 Jan 1970/i);
  });

  it('keeps a same-site (Lax) deployment free of the Partitioned attribute', async () => {
    const res = await login(alice);
    expect(res.headers['set-cookie'].join(';')).not.toMatch(/Partitioned/i);
  });

  it('answers a refresh that carries no cookie with 401 and a non-sensitive reason', async () => {
    const out = await request(app).post('/api/v1/auth/refresh');
    expect(out.status).toBe(401);
    expect(out.body.details).toEqual({ reason: 'cookie_missing' });
  });

  it('rotates on every refresh, so ten reloads in a row all restore the session', async () => {
    let res = await login(alice);
    let cookies = cookiePairs(res);
    let csrf = csrfOf(res);
    for (let i = 0; i < 10; i += 1) {
      res = await refreshOf(res, { cookies, csrf });
      expect(res.status).toBe(200);
      expect((await api('get', '/auth/me', res.body.data.accessToken)).status).toBe(200);
      cookies = cookiePairs(res);
      csrf = csrfOf(res);
    }
  });
});

describe('the session registry', () => {
  it('adopts a session that signed in before the registry existed, with its real history', async () => {
    const res = await login(alice);
    const sid = sidOf(res);
    await AuthSession.deleteOne({ sessionId: sid }); // as if the row had never been written
    expect((await api('get', '/auth/me', res.body.data.accessToken)).status).toBe(200);
    expect(await AuthSession.findOne({ sessionId: sid })).toBeTruthy();
  });

  it('does not bring an ended session back through adoption', async () => {
    const res = await login(alice);
    await logoutOf(res);
    await AuthSession.deleteOne({ sessionId: sidOf(res) });
    expect((await api('get', '/auth/me', res.body.data.accessToken)).status).toBe(401);
  });

  it('refuses a token whose session id is unknown', async () => {
    const res = await login(alice);
    const { iat, exp, ...claims } = jwt.decode(res.body.data.accessToken);
    const forged = jwt.sign({ ...claims, sid: 'f2a6c0b4-0000-4000-8000-000000000000' }, env.jwtAccessSecret, { expiresIn: '5m' });
    expect((await api('get', '/auth/me', forged)).status).toBe(401);
  });
});
