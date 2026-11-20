import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, afterEach } from 'vitest';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.schema.js';
import { AuditLog } from '../src/modules/audit-logs/audit-log.model.js';
import { RefreshToken } from '../src/modules/auth/refresh-token.model.js';
import { RESEND_COOLDOWN_MS } from '../src/modules/auth/account-recovery.service.js';
import { outbox, sendMail, setTestTransport } from '../src/modules/mail/mailer.service.js';
import { Role } from '../src/modules/roles/role.model.js';
import { User } from '../src/modules/users/user.model.js';
import { idle } from '../src/utils/background.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));
const post = (path, body) => request(app).post(`/api/v1${path}`).send(body);

const tokenIn = (mail) => decodeURIComponent(/token=([^\s"&<]+)/.exec(mail.text)[1]);
const mailsTo = (email) => outbox.filter((m) => m.to === email);

let a;
let b;
let adminToken;
let agentRole;

beforeAll(async () => {
  a = await createCompanyAdmin('recA');
  b = await createCompanyAdmin('recB');
  adminToken = await loginAs(app, a);
  agentRole = await Role.findOne({ companyId: a.company._id, key: 'sales_agent' });
});

beforeEach(async () => {
  await idle();
  outbox.length = 0;
});

/** Asks for a reset email and returns the token that was mailed. */
async function requestReset(user) {
  expect((await post('/auth/forgot-password', { email: user.email })).status).toBe(200);
  await idle();
  const mail = mailsTo(user.email).at(-1);
  expect(mail).toBeTruthy();
  return tokenIn(mail);
}

/** Lets the one-minute cooldown pass without waiting. */
const skipCooldown = (userId) => User.updateOne({ _id: userId }, { $unset: { 'passwordReset.requestedAt': 1, 'emailVerification.requestedAt': 1 } });

describe('forgot password', () => {
  it('emails a reset link to a real account and says nothing different for an unknown address', async () => {
    const u = await createLimitedUser(a.company, ['lead:view'], 'forgot1');
    const known = await post('/auth/forgot-password', { email: u.email });
    const unknown = await post('/auth/forgot-password', { email: 'nobody-at-all@test.local' });
    await idle();

    expect(known.status).toBe(200);
    expect(unknown.status).toBe(200);
    expect(unknown.body).toEqual(known.body); // same answer: no way to tell whether an account exists
    expect(JSON.stringify(known.body)).not.toMatch(/token|emailDelivery|not_configured/);

    expect(mailsTo(u.email)).toHaveLength(1);
    expect(mailsTo('nobody-at-all@test.local')).toHaveLength(0);
    const mail = mailsTo(u.email)[0];
    expect(mail.subject).toMatch(/reset/i);
    expect(mail.text).toMatch(/\/reset-password\?token=/);
    expect(mail.html).toMatch(/Choose a new password/);
  });

  it('stores only a hash of the token', async () => {
    const u = await createLimitedUser(a.company, ['lead:view'], 'forgot2');
    const raw = await requestReset(u);
    const stored = await User.findById(u.user._id).select('+passwordReset.tokenHash +passwordReset.expiresAt');
    expect(stored.passwordReset.tokenHash).not.toBe(raw);
    expect(stored.passwordReset.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored.passwordReset.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('sends one email a minute, not one per click', async () => {
    const u = await createLimitedUser(a.company, ['lead:view'], 'forgot3');
    await post('/auth/forgot-password', { email: u.email });
    await post('/auth/forgot-password', { email: u.email });
    await idle();
    expect(mailsTo(u.email)).toHaveLength(1);
    await skipCooldown(u.user._id);
    await post('/auth/forgot-password', { email: u.email });
    await idle();
    expect(mailsTo(u.email)).toHaveLength(2);
    expect(RESEND_COOLDOWN_MS).toBe(60_000);
  });

  it('does not email a deactivated user', async () => {
    const u = await createLimitedUser(a.company, ['lead:view'], 'forgot4');
    await api('post', `/users/${u.user._id}/status`, adminToken).send({ status: 'inactive' });
    expect((await post('/auth/forgot-password', { email: u.email })).status).toBe(200);
    await idle();
    expect(mailsTo(u.email)).toHaveLength(0);
  });

  it('validates the email and still answers when mail delivery fails', async () => {
    expect((await post('/auth/forgot-password', { email: 'not-an-email' })).status).toBe(422);
    expect((await post('/auth/forgot-password', {})).status).toBe(422);

    const u = await createLimitedUser(a.company, ['lead:view'], 'forgot5');
    setTestTransport({ sendMail: async () => { throw new Error('SMTP down'); } });
    try {
      const res = await post('/auth/forgot-password', { email: u.email });
      expect(res.status).toBe(200);
      await idle();
    } finally {
      setTestTransport(null);
    }
  });
});

describe('reset password', () => {
  it('sets the new password, ends every session, clears a lockout and tells the owner', async () => {
    const u = await createLimitedUser(a.company, ['lead:view'], 'reset1');
    const oldToken = await loginAs(app, u);
    await User.updateOne({ _id: u.user._id }, { $set: { failedLoginCount: 8, lockedUntil: new Date(Date.now() + 600_000) } });
    const raw = await requestReset(u);

    const res = await post('/auth/reset-password', { token: raw, password: 'Brand-New-1' });
    expect(res.status).toBe(200);

    expect((await api('get', '/auth/me', oldToken)).status).toBe(401); // existing session is gone
    expect((await post('/auth/login', { email: u.email, password: u.password })).status).toBe(401); // old password no longer works
    const login = await post('/auth/login', { email: u.email, password: 'Brand-New-1' });
    expect(login.status).toBe(200); // not locked any more
    expect(await RefreshToken.countDocuments({ subjectId: u.user._id, revokedReason: 'password_reset' })).toBeGreaterThan(0);

    await idle();
    expect(mailsTo(u.email).at(-1).subject).toMatch(/password was changed/i);
    const audit = await AuditLog.findOne({ companyId: a.company._id, action: 'auth.password_reset', entityId: String(u.user._id) });
    expect(audit).toBeTruthy();
  });

  it('works only once', async () => {
    const u = await createLimitedUser(a.company, ['lead:view'], 'reset2');
    const raw = await requestReset(u);
    expect((await post('/auth/reset-password', { token: raw, password: 'Brand-New-1' })).status).toBe(200);
    const again = await post('/auth/reset-password', { token: raw, password: 'Another-Pass-2' });
    expect(again.status).toBe(400);
    expect(again.body.code).toBe('INVALID_TOKEN');
    expect((await post('/auth/login', { email: u.email, password: 'Brand-New-1' })).status).toBe(200);
  });

  it('two requests with the same token: exactly one wins', async () => {
    const u = await createLimitedUser(a.company, ['lead:view'], 'reset3');
    const raw = await requestReset(u);
    const [r1, r2] = await Promise.all([
      post('/auth/reset-password', { token: raw, password: 'First-Pass-1' }),
      post('/auth/reset-password', { token: raw, password: 'Second-Pass-2' }),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 400]);
  });

  it('rejects an expired, a wrong, and a weak-password request', async () => {
    const u = await createLimitedUser(a.company, ['lead:view'], 'reset4');
    const raw = await requestReset(u);

    expect((await post('/auth/reset-password', { token: 'x'.repeat(48), password: 'Brand-New-1' })).status).toBe(400);
    for (const weak of ['short1', 'longbutnonumber', '12345678']) {
      const res = await post('/auth/reset-password', { token: raw, password: weak });
      expect(res.status).toBe(422); // the token is not used up by a rejected password
    }
    await User.updateOne({ _id: u.user._id }, { $set: { 'passwordReset.expiresAt': new Date(Date.now() - 1000) } });
    const expired = await post('/auth/reset-password', { token: raw, password: 'Brand-New-1' });
    expect(expired.status).toBe(400);
    expect(expired.body.code).toBe('INVALID_TOKEN');
    expect((await post('/auth/login', { email: u.email, password: u.password })).status).toBe(200); // unchanged
  });

  it('a user deactivated after asking cannot use the link', async () => {
    const u = await createLimitedUser(a.company, ['lead:view'], 'reset5');
    const raw = await requestReset(u);
    await api('post', `/users/${u.user._id}/status`, adminToken).send({ status: 'inactive' });
    expect((await post('/auth/reset-password', { token: raw, password: 'Brand-New-1' })).status).toBe(400);
  });

  it('proves the inbox: an unverified user becomes verified', async () => {
    const u = await createLimitedUser(a.company, ['lead:view'], 'reset6');
    await User.updateOne({ _id: u.user._id }, { $unset: { emailVerifiedAt: 1 } });
    const raw = await requestReset(u);
    await post('/auth/reset-password', { token: raw, password: 'Brand-New-1' });
    expect((await User.findById(u.user._id)).emailVerifiedAt).toBeTruthy();
  });
});

describe('email verification', () => {
  const newUser = (over = {}) => ({
    name: 'Verify Me',
    email: `verify${Math.random().toString(36).slice(2, 8)}@test.local`,
    password: 'Passw0rd!',
    roleId: agentRole._id.toString(),
    ...over,
  });

  it('a new user starts unverified, gets a link, can sign in, and verifies from the link', async () => {
    const body = newUser();
    const created = await api('post', '/users', adminToken).send(body);
    expect(created.status).toBe(201);
    expect(created.body.data.emailVerifiedAt).toBeNull();
    await idle();

    const mail = mailsTo(body.email)[0];
    expect(mail.subject).toMatch(/confirm your email/i);
    const raw = tokenIn(mail);

    const login = await post('/auth/login', { email: body.email, password: body.password });
    expect(login.status).toBe(200); // verification does not lock anyone out
    expect(login.body.data.user.emailVerifiedAt).toBeFalsy();

    expect((await post('/auth/verify-email', { token: raw })).status).toBe(200);
    expect((await User.findOne({ email: body.email })).emailVerifiedAt).toBeTruthy();
    const me = await api('get', '/auth/me', login.body.data.accessToken);
    expect(me.body.data.user.emailVerifiedAt).toBeTruthy();
  });

  it('opening the link twice is harmless; a made-up or malformed token is rejected', async () => {
    const body = newUser();
    await api('post', '/users', adminToken).send(body);
    await idle();
    const raw = tokenIn(mailsTo(body.email)[0]);
    expect((await post('/auth/verify-email', { token: raw })).status).toBe(200);
    expect((await post('/auth/verify-email', { token: raw })).status).toBe(200);
    expect((await post('/auth/verify-email', { token: 'y'.repeat(48) })).status).toBe(400);
    expect((await post('/auth/verify-email', { token: '' })).status).toBe(422);
    expect((await post('/auth/verify-email', {})).status).toBe(422);
  });

  it('an expired link is rejected and leaves the user unverified', async () => {
    const body = newUser();
    await api('post', '/users', adminToken).send(body);
    await idle();
    const raw = tokenIn(mailsTo(body.email)[0]);
    await User.updateOne({ email: body.email }, { $set: { 'emailVerification.expiresAt': new Date(Date.now() - 1000) } });
    const res = await post('/auth/verify-email', { token: raw });
    expect(res.status).toBe(400);
    expect((await User.findOne({ email: body.email })).emailVerifiedAt).toBeFalsy();
  });

  it('creating a user still works when the verification email cannot be sent', async () => {
    setTestTransport({ sendMail: async () => { throw new Error('SMTP down'); } });
    try {
      const res = await api('post', '/users', adminToken).send(newUser());
      expect(res.status).toBe(201);
      await idle();
    } finally {
      setTestTransport(null);
    }
  });

  it('"resend" works for the signed-in user, once a minute, and not when already verified', async () => {
    const body = newUser();
    await api('post', '/users', adminToken).send(body);
    await idle();
    const token = (await post('/auth/login', { email: body.email, password: body.password })).body.data.accessToken;

    await skipCooldown((await User.findOne({ email: body.email }))._id);
    outbox.length = 0;
    const first = await api('post', '/auth/resend-verification', token);
    expect(first.status).toBe(200);
    expect(first.body.data).toMatchObject({ sent: true });
    expect(mailsTo(body.email)).toHaveLength(1);

    const second = await api('post', '/auth/resend-verification', token);
    expect(second.status).toBe(429);
    expect(second.body.code).toBe('TOO_SOON');

    await post('/auth/verify-email', { token: tokenIn(mailsTo(body.email)[0]) });
    const done = await api('post', '/auth/resend-verification', token);
    expect(done.status).toBe(409);
    expect(done.body.code).toBe('ALREADY_VERIFIED');
    expect((await api('post', '/auth/resend-verification', 'bad').send()).status).toBe(401);
  });

  it('reports a failed send as 502 to the person who asked', async () => {
    const body = newUser();
    await api('post', '/users', adminToken).send(body);
    await idle();
    const token = (await post('/auth/login', { email: body.email, password: body.password })).body.data.accessToken;
    await skipCooldown((await User.findOne({ email: body.email }))._id);
    setTestTransport({ sendMail: async () => { throw new Error('SMTP down'); } });
    try {
      const res = await api('post', '/auth/resend-verification', token);
      expect(res.status).toBe(502);
      expect(res.body.code).toBe('MAIL_FAILED');
      expect(JSON.stringify(res.body)).not.toMatch(/SMTP down/);
    } finally {
      setTestTransport(null);
    }
  });

  it('an admin can send one to a user, needs user:manage, and cannot cross companies', async () => {
    const body = newUser();
    const id = (await api('post', '/users', adminToken).send(body)).body.data.id;
    await idle();
    await skipCooldown(id);
    outbox.length = 0;

    expect((await api('post', `/users/${id}/send-verification`, adminToken)).status).toBe(200);
    expect(mailsTo(body.email)).toHaveLength(1);

    const viewer = await createLimitedUser(a.company, ['user:view'], 'recviewer');
    expect((await api('post', `/users/${id}/send-verification`, await loginAs(app, viewer))).status).toBe(403);
    const adminB = await loginAs(app, b);
    expect((await api('post', `/users/${id}/send-verification`, adminB)).status).toBe(404);
  });
});

describe('mailer and configuration', () => {
  it('keeps messages in the outbox under test and never needs a network', async () => {
    const res = await sendMail({ to: 'x@test.local', subject: 'Hi', text: 'hello' });
    expect(res.delivery).toBe('test');
    expect(outbox.at(-1)).toMatchObject({ to: 'x@test.local', subject: 'Hi' });
  });

  it('escapes names in the HTML part', async () => {
    const u = await createLimitedUser(a.company, ['lead:view'], 'xss');
    await User.updateOne({ _id: u.user._id }, { $set: { name: '<img src=x onerror=alert(1)>' } });
    await requestReset(u);
    const mail = mailsTo(u.email).at(-1);
    expect(mail.html).not.toMatch(/<img/);
    expect(mail.html).toMatch(/&lt;img/);
  });

  it('reads SMTP settings and APP_URL from the environment, and rejects a bad APP_URL', () => {
    const ok = parseEnv({ SMTP_HOST: 'smtp.example.com', SMTP_PORT: '465', SMTP_SECURE: 'true', APP_URL: 'https://crm.example.com/' });
    expect(ok).toMatchObject({ SMTP_HOST: 'smtp.example.com', SMTP_PORT: 465, SMTP_SECURE: true, APP_URL: 'https://crm.example.com' });
    expect(parseEnv({}).APP_URL).toBe('http://localhost:5173');
    expect(() => parseEnv({ APP_URL: 'crm.example.com' })).toThrow(/APP_URL/);
  });
});

afterEach(() => setTestTransport(null));
