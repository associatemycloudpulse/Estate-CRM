import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { AuditLog } from '../src/modules/audit-logs/audit-log.model.js';
import { Integration } from '../src/modules/integrations/integration.model.js';
import { getConnected } from '../src/modules/integrations/integrations.service.js';
import { decryptJson, encryptJson, safeEqual } from '../src/utils/secrets.js';
import { createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';
import { apiFor, jsonResponse } from './helpers/comms.js';

const app = createApp();
const api = apiFor(app);

let a;
let b;
let tokenA;
let tokenB;

beforeAll(async () => {
  await Integration.init();
  a = await createCompanyAdmin('intA');
  b = await createCompanyAdmin('intB');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
});

afterEach(() => vi.unstubAllGlobals());

const stubFetch = (response) => vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));

describe('secrets helper', () => {
  it('round-trips an object and never stores readable text', () => {
    const stored = encryptJson({ accessToken: 'EAAB-secret-token' });
    expect(stored.startsWith('v1.')).toBe(true);
    expect(stored).not.toContain('EAAB');
    expect(decryptJson(stored)).toEqual({ accessToken: 'EAAB-secret-token' });
  });

  it('returns null for empty, tampered or unknown-format values instead of throwing', () => {
    const stored = encryptJson({ a: 1 });
    const parts = stored.split('.');
    parts[3] = Buffer.from('tampered').toString('base64url');
    expect(decryptJson(parts.join('.'))).toBeNull();
    expect(decryptJson('')).toBeNull();
    expect(decryptJson(undefined)).toBeNull();
    expect(decryptJson('v9.a.b.c')).toBeNull();
    expect(decryptJson('not-encrypted')).toBeNull();
  });

  it('gives different ciphertext each time (random IV) and compares in constant time', () => {
    expect(encryptJson({ a: 1 })).not.toBe(encryptJson({ a: 1 }));
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
    expect(safeEqual(undefined, 'x')).toBe(false);
  });
});

describe('integration settings', () => {
  it('lists all four providers with webhook details and no secrets', async () => {
    const res = await api('get', '/integrations', tokenA);
    expect(res.status).toBe(200);
    expect(res.body.data.map((i) => i.provider)).toEqual(['whatsapp', 'email', 'meta_leads', 'google_leads']);
    const wa = res.body.data[0];
    expect(wa).toMatchObject({ status: 'disconnected', mode: 'simulated', missing: [] });
    expect(wa.webhookPath).toMatch(/^\/api\/v1\/webhooks\/whatsapp\/[a-f0-9]{36}$/);
    expect(wa.verifyToken).toMatch(/^[a-f0-9]{36}$/);
    expect(wa.credentials.accessToken).toEqual({ label: 'Access token', set: false, source: null });
    const email = res.body.data[1];
    expect(email.webhookPath).toMatch(/^\/api\/v1\/webhooks\/email\/[a-f0-9]{36}$/); // Resend reports bounces here
    expect(email.verifyToken).toBeNull();
    expect(res.body.data[3].mode).toBe('live'); // lead-capture providers have no simulated mode
  });

  it('is stable across calls and separate per company', async () => {
    const one = (await api('get', '/integrations', tokenA)).body.data[0];
    const two = (await api('get', '/integrations', tokenA)).body.data[0];
    expect(two.webhookPath).toBe(one.webhookPath);
    const other = (await api('get', '/integrations', tokenB)).body.data[0];
    expect(other.webhookPath).not.toBe(one.webhookPath);
  });

  it('requires integration:manage and a login', async () => {
    const agent = await createLimitedUser(a.company, ['lead:view', 'communication:send'], 'intagent');
    expect((await api('get', '/integrations', await loginAs(app, agent))).status).toBe(403);
    expect((await api('put', '/integrations/whatsapp', await loginAs(app, agent)).send({ mode: 'live' })).status).toBe(403);
    expect((await request(app).get('/api/v1/integrations')).status).toBe(401);
  });

  it('saves settings and credentials, reports only that they are set, and stores them encrypted', async () => {
    const secretValue = 'EAAB-very-secret-token';
    const res = await api('put', '/integrations/whatsapp', tokenA).send({
      mode: 'live',
      config: { phoneNumberId: '1234567890', businessAccountId: '999' },
      credentials: { accessToken: secretValue, appSecret: 'app-secret-xyz' },
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ mode: 'live', status: 'disconnected', missing: [] });
    expect(res.body.data.config).toEqual({ phoneNumberId: '1234567890', businessAccountId: '999', dailyLimit: '', campaignRate: '' });
    expect(res.body.data.credentials.accessToken.set).toBe(true);
    expect(JSON.stringify(res.body)).not.toContain(secretValue);
    expect(JSON.stringify((await api('get', '/integrations', tokenA)).body)).not.toContain(secretValue);

    const row = await Integration.findOne({ companyId: a.company._id, provider: 'whatsapp' }).lean();
    expect(JSON.stringify(row)).not.toContain(secretValue);
    expect(decryptJson(row.credentialsEnc)).toEqual({ accessToken: secretValue, appSecret: 'app-secret-xyz' });
  });

  it('keeps a saved credential when the field is left blank, and clears it with null', async () => {
    const cleared = await api('put', '/integrations/whatsapp', tokenA).send({ credentials: { accessToken: '', appSecret: null } });
    expect(cleared.status).toBe(422); // a live connection cannot lose a required credential
    await api('put', '/integrations/whatsapp', tokenA).send({ credentials: { accessToken: '' } }); // blank keeps what is saved
    const row = await Integration.findOne({ companyId: a.company._id, provider: 'whatsapp' });
    expect(decryptJson(row.credentialsEnc)).toMatchObject({ accessToken: 'EAAB-very-secret-token' });
    const view = (await api('get', '/integrations', tokenA)).body.data[0];
    expect(view.credentials.appSecret.set).toBe(true);
    expect(view.missing).toEqual([]);
  });

  it('rejects unknown settings, unknown credentials, bad modes and unknown providers', async () => {
    expect((await api('put', '/integrations/whatsapp', tokenA).send({ config: { hack: 'x' } })).status).toBe(422);
    expect((await api('put', '/integrations/whatsapp', tokenA).send({ credentials: { apiKey: 'x' } })).status).toBe(422);
    expect((await api('put', '/integrations/google_leads', tokenA).send({ mode: 'simulated' })).status).toBe(422);
    expect((await api('put', '/integrations/whatsapp', tokenA).send({ mode: 'bogus' })).status).toBe(422);
    expect((await api('put', '/integrations/sms', tokenA).send({})).status).toBe(422);
    expect((await api('post', '/integrations/sms/test', tokenA)).status).toBe(422);
  });

  it('simulated mode connects without any credentials', async () => {
    await api('put', '/integrations/email', tokenA).send({ mode: 'simulated' });
    const res = await api('post', '/integrations/email/test', tokenA);
    expect(res.body.data).toMatchObject({ status: 'connected', lastError: null });
    expect(res.body.data.connectedAt).toBeTruthy();
    expect((await getConnected(a.company._id, 'email')).mode).toBe('simulated');
  });

  it('live mode cannot be saved with required fields empty', async () => {
    const res = await api('put', '/integrations/email', tokenA).send({ mode: 'live' });
    expect(res.status).toBe(422);
    expect(res.body.details.map((d) => d.path)).toEqual(['config.fromEmail', 'credentials.apiKey']);
    expect(res.body.details[0].message).toBe('From email is required');
  });

  it('live test succeeds with the provider’s answer and sends the token as a bearer header', async () => {
    stubFetch(jsonResponse(200));
    const res = await api('post', '/integrations/whatsapp/test', tokenA);
    expect(res.body.data).toMatchObject({ status: 'connected', lastError: null });
    const [url, options] = fetch.mock.calls[0];
    expect(url).toContain('/1234567890?fields=display_phone_number');
    expect(options.headers.Authorization).toBe('Bearer EAAB-very-secret-token');
  });

  it('live test failure records a short reason and never echoes the token', async () => {
    stubFetch(jsonResponse(401, { error: { message: 'Invalid OAuth access token' } }));
    const res = await api('post', '/integrations/whatsapp/test', tokenA);
    expect(res.body.data.status).toBe('error');
    expect(res.body.data.lastError).toBe('Connection failed (401: Invalid OAuth access token)');
    expect(res.body.data.lastError).not.toContain('EAAB');
    expect(await getConnected(a.company._id, 'whatsapp')).toBeNull();
  });

  it('reports a timeout and a network failure clearly', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(Object.assign(new Error('timed out'), { name: 'TimeoutError' })));
    expect((await api('post', '/integrations/whatsapp/test', tokenA)).body.data.lastError).toBe('Connection failed (The provider did not answer in time)');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('getaddrinfo ENOTFOUND')));
    expect((await api('post', '/integrations/whatsapp/test', tokenA)).body.data.lastError).toBe('Connection failed (getaddrinfo ENOTFOUND)');
  });

  it('any change after a successful test puts the integration back to disconnected', async () => {
    stubFetch(jsonResponse(200));
    await api('post', '/integrations/whatsapp/test', tokenA);
    expect((await getConnected(a.company._id, 'whatsapp')).secrets.accessToken).toBe('EAAB-very-secret-token');
    const res = await api('put', '/integrations/whatsapp', tokenA).send({ config: { businessAccountId: '1000' } });
    expect(res.body.data.status).toBe('disconnected');
    expect(await getConnected(a.company._id, 'whatsapp')).toBeNull();
    // Saving the same values again is not a change.
    stubFetch(jsonResponse(200));
    await api('post', '/integrations/whatsapp/test', tokenA);
    expect((await api('put', '/integrations/whatsapp', tokenA).send({ config: { businessAccountId: '1000' }, credentials: { accessToken: '' } })).body.data.status).toBe('connected');
  });

  it('meta and google checks use their own calls', async () => {
    await api('put', '/integrations/meta_leads', tokenA).send({ config: { pageId: 'p1' }, credentials: { pageAccessToken: 'page-token', appSecret: 'meta-secret' } });
    stubFetch(jsonResponse(200));
    expect((await api('post', '/integrations/meta_leads/test', tokenA)).body.data.status).toBe('connected');
    expect(fetch.mock.calls[0][0]).toContain('/me?access_token=page-token');

    expect((await api('post', '/integrations/google_leads/test', tokenA)).body.data.lastError).toBe('Missing: webhookKey');
    await api('put', '/integrations/google_leads', tokenA).send({ credentials: { webhookKey: 'g-key' } });
    expect((await api('post', '/integrations/google_leads/test', tokenA)).body.data.status).toBe('connected');
  });

  it('disconnect forgets credentials but keeps settings', async () => {
    const res = await api('post', '/integrations/meta_leads/disconnect', tokenA);
    expect(res.body.data.status).toBe('disconnected');
    expect(res.body.data.credentials.pageAccessToken.set).toBe(false);
    expect(res.body.data.config.pageId).toBe('p1');
  });

  it('isolates companies and keeps secrets out of the audit log', async () => {
    const other = (await api('get', '/integrations', tokenB)).body.data[0];
    expect(other.credentials.accessToken.set).toBe(false);
    expect(other.config.phoneNumberId).toBe('');
    const audits = await AuditLog.find({ companyId: a.company._id, action: /^integration\./ }).lean();
    expect(audits.length).toBeGreaterThan(5);
    const text = JSON.stringify(audits);
    for (const secret of ['EAAB-very-secret-token', 'app-secret-xyz', 'page-token', 'meta-secret', 'g-key']) expect(text).not.toContain(secret);
    expect(audits.find((x) => x.action === 'integration.update').meta.changed).toBeDefined();
  });
});
