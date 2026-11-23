import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { LoginHistory } from '../src/modules/auth/login-history.model.js';
import { AuthSession } from '../src/modules/auth/auth-session.model.js';
import { RefreshToken } from '../src/modules/auth/refresh-token.model.js';
import { describeDevice } from '../src/utils/device.js';
import { bearer, createCompanyAdmin, createLimitedUser } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));
const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0) Chrome/120.0 Safari/537.36';

const sidOf = (accessToken) => JSON.parse(Buffer.from(accessToken.split('.')[1], 'base64url').toString()).sid;
// Both cookies the browser would hold: the refresh cookie and the readable CSRF cookie it echoes in a header.
const cookieOf = (res) => res.headers['set-cookie'].map((c) => c.split(';')[0]);
const csrfFrom = (cookies) => cookies.find((c) => c.startsWith('estate_csrf=')).split('=')[1];

/** Signs in and returns the access token, the refresh cookie and the session id. */
async function signIn(user, ua = CHROME_WIN) {
  const res = await request(app).post('/api/v1/auth/login').set('User-Agent', ua).send({ email: user.email, password: user.password });
  expect(res.status).toBe(200);
  return { token: res.body.data.accessToken, cookie: cookieOf(res), sid: sidOf(res.body.data.accessToken) };
}
const refresh = (cookie) => request(app).post('/api/v1/auth/refresh').set('Cookie', cookie).set('X-CSRF-Token', csrfFrom(cookie));

let a;
let b;
let agent;

beforeAll(async () => {
  a = await createCompanyAdmin('sessA');
  b = await createCompanyAdmin('sessB');
  agent = await createLimitedUser(a.company, ['lead:view'], 'sessagent');
});

describe('sessions', () => {
  it('lists my active sessions, marks the current one, and describes the device', async () => {
    const first = await signIn(a, CHROME_WIN);
    const second = await signIn(a, 'Mozilla/5.0 (iPhone; CPU iPhone OS 17) Safari/604.1');
    const list = (await api('get', '/auth/sessions', second.token).set('Cookie', second.cookie)).body.data;
    expect(list.map((s) => s.id)).toEqual(expect.arrayContaining([first.sid, second.sid]));
    expect(list.find((s) => s.id === second.sid).current).toBe(true);
    expect(list.find((s) => s.id === first.sid).current).toBe(false);
    expect(list.find((s) => s.id === first.sid).device).toBe('Chrome on Windows');
    expect(JSON.stringify(list)).not.toMatch(/tokenHash|familyId/);
  });

  it('revoking another session kills its access token and refresh cookie at once, and keeps mine', async () => {
    const mine = await signIn(a);
    const other = await signIn(a);
    expect((await api('get', '/auth/me', other.token)).status).toBe(200);

    const res = await api('delete', `/auth/sessions/${other.sid}`, mine.token).set('Cookie', mine.cookie);
    expect(res.status).toBe(200);
    expect(res.body.data.signedOut).toBe(false);

    expect((await api('get', '/auth/me', other.token)).status).toBe(401); // dead before the token expires
    expect((await refresh(other.cookie)).status).toBe(401);
    expect((await api('get', '/auth/me', mine.token)).status).toBe(200);
    expect((await refresh(mine.cookie)).status).toBe(200);
  });

  it('revoking my own session signs me out', async () => {
    const s = await signIn(a);
    const res = await api('delete', `/auth/sessions/${s.sid}`, s.token).set('Cookie', s.cookie);
    expect(res.body.data.signedOut).toBe(true);
    expect((await api('get', '/auth/me', s.token)).status).toBe(401);
  });

  it('"sign out other devices" keeps only the current session', async () => {
    const keep = await signIn(agent);
    const x = await signIn(agent);
    const y = await signIn(agent);
    const res = await api('post', '/auth/sessions/revoke-others', keep.token).set('Cookie', keep.cookie);
    expect(res.body.data.ended).toBeGreaterThanOrEqual(2);
    expect((await api('get', '/auth/me', x.token)).status).toBe(401);
    expect((await api('get', '/auth/me', y.token)).status).toBe(401);
    expect((await api('get', '/auth/me', keep.token)).status).toBe(200);
  });

  it('refresh keeps the same session id; replaying an old refresh token ends the whole session', async () => {
    const s = await signIn(a);
    const r1 = await refresh(s.cookie);
    expect(r1.status).toBe(200);
    const newCookie = cookieOf(r1);
    expect(sidOf(r1.body.data.accessToken)).toBe(s.sid);
    expect((await api('get', '/auth/me', r1.body.data.accessToken)).status).toBe(200); // alive after rotation

    // Outside the short leeway a replay of the old token is treated as theft and ends the whole session.
    await RefreshToken.updateMany({ familyId: s.sid, revokedReason: 'rotated' }, { $set: { revokedAt: new Date(Date.now() - 60_000) } });
    expect((await refresh(s.cookie)).status).toBe(401);
    expect((await refresh(newCookie)).status).toBe(401); // the whole family is dead
    expect((await api('get', '/auth/me', r1.body.data.accessToken)).status).toBe(401);
  });

  it('a reload that retries the old refresh token moments later keeps the session (the cookie never arrived)', async () => {
    const s = await signIn(a);
    const first = await refresh(s.cookie);
    expect(first.status).toBe(200);
    const retry = await refresh(s.cookie); // the page was reloaded before the first response was stored
    expect(retry.status).toBe(200);
    expect(sidOf(retry.body.data.accessToken)).toBe(s.sid);
    expect((await refresh(cookieOf(retry))).status).toBe(200); // and the new cookie works
    expect((await api('get', '/auth/me', retry.body.data.accessToken)).status).toBe(200);
  });

  it('logout ends the session and its access token', async () => {
    const s = await signIn(a);
    expect((await api('post', '/auth/logout', s.token).set('Cookie', s.cookie).set('X-CSRF-Token', csrfFrom(s.cookie))).status).toBe(200);
    expect((await api('get', '/auth/me', s.token)).status).toBe(401);
  });

  it('rejects a malformed session id and a session that is not mine (404)', async () => {
    const mine = await signIn(a);
    const theirs = await signIn(b);
    expect((await api('delete', '/auth/sessions/not-a-uuid', mine.token)).status).toBe(422);
    expect((await api('delete', `/auth/sessions/${theirs.sid}`, mine.token)).status).toBe(404);
    expect((await api('get', '/auth/me', theirs.token)).status).toBe(200);
    expect((await request(app).get('/api/v1/auth/sessions')).status).toBe(401);
  });

  it('expired sessions are not listed and their access token stops working', async () => {
    const s = await signIn(agent);
    await AuthSession.updateOne({ sessionId: s.sid }, { $set: { absoluteExpiresAt: new Date(Date.now() - 1000) } });
    const probe = await signIn(agent);
    const ids = (await api('get', '/auth/sessions', probe.token)).body.data.map((x) => x.id);
    expect(ids).not.toContain(s.sid);
    expect((await api('get', '/auth/me', s.token)).status).toBe(401);
  });
});

describe('sign-in history', () => {
  it('records successes and failures with outcome and device, and shows only my own', async () => {
    const u = await createLimitedUser(a.company, ['lead:view'], 'histuser');
    const firefox = 'Mozilla/5.0 (X11; Linux x86_64) Firefox/121.0';
    await request(app).post('/api/v1/auth/login').set('User-Agent', firefox).send({ email: u.email, password: 'wrong-password' });
    const ok = await signIn(u, firefox);
    const rows = (await api('get', '/auth/login-history', ok.token)).body.data;
    expect(rows.map((r) => r.outcome)).toEqual(['ok', 'invalid_credentials']);
    expect(rows[0]).toMatchObject({ success: true, device: 'Firefox on Linux' });
    expect(rows[1]).toMatchObject({ success: false });
    expect(JSON.stringify(rows)).not.toMatch(/password|userAgent/i);
    expect((await api('get', '/auth/login-history?limit=1', ok.token)).body.data).toHaveLength(1);
    expect((await api('get', '/auth/login-history?limit=0', ok.token)).status).toBe(422);
  });

  it('records inactive attempts for the user, and unknown emails without a user', async () => {
    const u = await createLimitedUser(a.company, ['lead:view'], 'histinactive');
    const admin = await signIn(a);
    await api('post', `/users/${u.user._id}/status`, admin.token).send({ status: 'inactive' });
    const res = await request(app).post('/api/v1/auth/login').send({ email: u.email, password: u.password });
    expect(res.status).toBe(403);
    const hist = (await api('get', `/users/${u.user._id}/login-history`, admin.token)).body.data;
    expect(hist[0]).toMatchObject({ outcome: 'inactive', success: false });

    await request(app).post('/api/v1/auth/login').send({ email: 'nobody-here@test.local', password: 'x' });
    const ghost = await LoginHistory.findOne({ email: 'nobody-here@test.local' });
    expect(ghost).toMatchObject({ outcome: 'invalid_credentials', success: false });
    expect(ghost.userId).toBeUndefined();
  });

  it('describes devices', () => {
    expect(describeDevice('Mozilla/5.0 (Windows NT 10.0) Edg/120')).toBe('Edge on Windows');
    expect(describeDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X) Safari/605')).toBe('Safari on macOS');
    expect(describeDevice('')).toBe('Unknown device');
  });
});

describe('admin: sessions and history of another user', () => {
  it('lists, revokes one device, and revokes all; the user is cut off immediately', async () => {
    const u = await createLimitedUser(a.company, ['lead:view'], 'adminTarget');
    const s1 = await signIn(u);
    const s2 = await signIn(u);
    const admin = await signIn(a);

    const list = (await api('get', `/users/${u.user._id}/sessions`, admin.token)).body.data;
    expect(list.map((s) => s.id)).toEqual(expect.arrayContaining([s1.sid, s2.sid]));

    expect((await api('delete', `/users/${u.user._id}/sessions/${s1.sid}`, admin.token)).status).toBe(200);
    expect((await api('get', '/auth/me', s1.token)).status).toBe(401);
    expect((await api('get', '/auth/me', s2.token)).status).toBe(200);
    expect((await api('delete', `/users/${u.user._id}/sessions/${s1.sid}`, admin.token)).status).toBe(404); // already ended

    const all = await api('post', `/users/${u.user._id}/sessions/revoke-all`, admin.token);
    expect(all.body.data.ended).toBe(1);
    expect((await api('get', '/auth/me', s2.token)).status).toBe(401);
  });

  it('needs user:manage, and cannot cross companies', async () => {
    const viewer = await createLimitedUser(a.company, ['user:view'], 'viewer2');
    const v = await signIn(viewer);
    const t = await signIn(agent);
    expect((await api('get', `/users/${agent.user._id}/sessions`, v.token)).status).toBe(403);
    expect((await api('get', `/users/${agent.user._id}/login-history`, v.token)).status).toBe(403);
    expect((await api('post', `/users/${agent.user._id}/sessions/revoke-all`, v.token)).status).toBe(403);

    const adminB = await signIn(b);
    expect((await api('get', `/users/${agent.user._id}/sessions`, adminB.token)).status).toBe(404);
    expect((await api('post', `/users/${agent.user._id}/sessions/revoke-all`, adminB.token)).status).toBe(404);
    expect((await api('get', '/auth/me', t.token)).status).toBe(200);
  });

  it('deactivating a user ends their live session', async () => {
    const u = await createLimitedUser(a.company, ['lead:view'], 'deact2');
    const s = await signIn(u);
    const admin = await signIn(a);
    await api('post', `/users/${u.user._id}/status`, admin.token).send({ status: 'inactive' });
    expect((await api('get', '/auth/me', s.token)).status).toBe(401);
  });
});
