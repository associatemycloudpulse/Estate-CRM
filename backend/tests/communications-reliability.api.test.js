import { createHmac } from 'node:crypto';
import nodemailer from 'nodemailer';
import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { Communication } from '../src/modules/communications/communication.model.js';
import { DeliveryLog } from '../src/modules/communications/delivery-log.model.js';
import { runRetryPass } from '../src/modules/communications/delivery.service.js';
import { MessageTemplate } from '../src/modules/communications/message-template.model.js';
import { WebhookEvent } from '../src/modules/integrations/webhook-event.model.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';
import { apiFor, jsonResponse, phoneNumbers, postWhatsapp, stubFetch } from './helpers/comms.js';

const app = createApp();
const api = apiFor(app);
const SECRET = 'rel-app-secret';

let seq = 0;
const phone = phoneNumbers();
const nowSeconds = () => String(Math.floor(Date.now() / 1000));

let a;
let b;
let tokenA;
let tokenB;
let sourceA;
let waPath;

const makeLead = async (token, over = {}) =>
  (await api('post', '/leads', token).send({ name: 'Rel Lead', phone: phone(), email: `rel${(seq += 1)}@example.com`, sourceId: sourceA, ...over })).body.data;
const connect = async (token, provider, settings) => {
  stubFetch(jsonResponse(200, { display_phone_number: '+91 90000 11111', verified_name: 'Acme Realty', data: [{ name: 'acme.test', status: 'verified' }] }));
  expect((await api('put', `/integrations/${provider}`, token).send(settings)).status).toBe(200);
  const res = await api('post', `/integrations/${provider}/test`, token);
  expect(res.body.data.status).toBe('connected');
  vi.unstubAllGlobals();
  return res.body.data;
};
const send = (token, leadId, body) => api('post', `/communications/leads/${leadId}/send`, token).send(body);
const liveWhatsapp = (extra = {}) => connect(tokenA, 'whatsapp', { mode: 'live', config: { phoneNumberId: '555', dailyLimit: '', ...extra }, credentials: { accessToken: 'tok', appSecret: SECRET } });
const approvedTemplate = async () => {
  const t = await createApproved();
  await MessageTemplate.updateOne({ _id: t.id }, { $set: { approval: { status: 'approved' } } }); // WhatsApp approved it
  return t;
};
const createApproved = async () =>
  (await api('post', '/communications/templates', tokenA).send({ name: `Rel${(seq += 1)}`, channel: 'whatsapp', body: 'Hello {{firstName}}', whatsappTemplateName: 'hello_v1', language: 'en_US' })).body.data;
const sign = (raw) => `sha256=${createHmac('sha256', SECRET).update(raw).digest('hex')}`;
const hook = (payload, { path = waPath } = {}) => postWhatsapp(app, path, SECRET, payload);
const statusEvent = (id, status, extra = {}) => ({ entry: [{ changes: [{ field: 'messages', value: { statuses: [{ id, status, timestamp: nowSeconds(), ...extra }] } }] }] });

beforeAll(async () => {
  await Communication.init();
  await MessageTemplate.init();
  await WebhookEvent.init();
  await DeliveryLog.init();
  a = await createCompanyAdmin('relA');
  b = await createCompanyAdmin('relB');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
  sourceA = (await api('get', '/settings/lookups', tokenA)).body.data.sources[0].id;
});

afterEach(() => vi.unstubAllGlobals());

describe('honest delivery states', () => {
  it('records simulated messages as simulated: no provider id, no delivered, a log entry saying so', async () => {
    await connect(tokenA, 'whatsapp', { mode: 'simulated' });
    const lead = await makeLead(tokenA);
    const res = await send(tokenA, lead.id, { channel: 'whatsapp', text: 'Hi' });
    expect(res.body.data).toMatchObject({ status: 'simulated', simulated: true });
    const stored = await Communication.findById(res.body.data.id);
    expect(stored.providerMessageId).toBeUndefined();
    expect(await DeliveryLog.findOne({ communicationId: stored._id })).toMatchObject({ event: 'simulated', provider: 'simulated', source: 'send' });
  });

  it('a live send is "sent" (accepted by the provider), never "delivered", until the provider reports it', async () => {
    await liveWhatsapp();
    const lead = await makeLead(tokenA);
    const t = await approvedTemplate();
    stubFetch(jsonResponse(200, { messages: [{ id: 'wamid.REL1' }] }));
    const res = await send(tokenA, lead.id, { channel: 'whatsapp', templateId: t.id });
    expect(res.body.data.status).toBe('sent');
    expect((await Lead.findById(lead.id)).lastContactedAt).toBeTruthy();
    expect(await DeliveryLog.findOne({ providerMessageId: 'wamid.REL1' })).toMatchObject({ event: 'sent', source: 'send', attempt: 1 });
  });
});

describe('retry rules', () => {
  const setup = async () => {
    await liveWhatsapp();
    return { lead: await makeLead(tokenA), t: await approvedTemplate() };
  };

  it('a temporary provider failure leaves the message queued with a retry time, and a later pass sends it', async () => {
    const { lead, t } = await setup();
    stubFetch(jsonResponse(429, { error: { message: 'Service unavailable', code: 2 } }));
    const res = await send(tokenA, lead.id, { channel: 'whatsapp', templateId: t.id });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ status: 'queued', attempts: 1, error: 'Service unavailable' });
    expect(res.body.data.nextRetryAt).toBeTruthy();
    expect((await Lead.findById(lead.id)).lastContactedAt).toBeFalsy(); // not contacted yet

    const early = await runRetryPass(new Date()); // before the retry time: nothing to do
    expect(early.tried).toBe(0);

    stubFetch(jsonResponse(200, { messages: [{ id: 'wamid.RETRY1' }] }));
    const later = await runRetryPass(new Date(Date.now() + 2 * 60_000));
    expect(later).toMatchObject({ tried: 1, sent: 1 });
    expect(await Communication.findById(res.body.data.id)).toMatchObject({ status: 'sent', providerMessageId: 'wamid.RETRY1', attempts: 2 });
    const events = (await DeliveryLog.find({ communicationId: res.body.data.id }).sort({ createdAt: 1 })).map((l) => `${l.event}:${l.source}`);
    expect(events).toEqual(['retry_scheduled:send', 'sent:retry']);
  });

  it('gives up after the allowed number of tries and shows the failure', async () => {
    const { lead, t } = await setup();
    stubFetch(jsonResponse(429, { error: { message: 'down' } }));
    const res = await send(tokenA, lead.id, { channel: 'whatsapp', templateId: t.id });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(429, { error: { message: 'still down' } })));
    for (let i = 1; i < env.comms.maxAttempts; i += 1) await runRetryPass(new Date(Date.now() + i * 20 * 60_000));
    const stored = await Communication.findById(res.body.data.id);
    expect(stored).toMatchObject({ status: 'failed', attempts: env.comms.maxAttempts, error: 'still down' });
    expect(stored.nextRetryAt).toBeUndefined();
    expect(await DeliveryLog.countDocuments({ communicationId: stored._id, event: 'failed' })).toBe(1);
  });

  it('does not retry a refusal at all', async () => {
    const { lead, t } = await setup();
    stubFetch(jsonResponse(400, { error: { message: 'Bad number' } }));
    const res = await send(tokenA, lead.id, { channel: 'whatsapp', templateId: t.id });
    expect(res.status).toBe(502);
    const stored = await Communication.findById(res.body.details.communicationId);
    expect(stored).toMatchObject({ status: 'failed', unconfirmed: false });
    expect(stored.nextRetryAt).toBeUndefined();
  });

  it('checks consent again before a retry', async () => {
    const { lead, t } = await setup();
    stubFetch(jsonResponse(429, { error: { message: 'Slow down' } }));
    const res = await send(tokenA, lead.id, { channel: 'whatsapp', templateId: t.id });
    expect(res.body.data.status).toBe('queued');
    await Lead.updateOne({ _id: lead.id }, { $set: { 'consent.whatsapp.status': 'withdrawn' } });
    const fetchMock = stubFetch();
    await runRetryPass(new Date(Date.now() + 2 * 60_000));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await Communication.findById(res.body.data.id)).toMatchObject({ status: 'failed', errorCode: 'CONSENT_WITHDRAWN' });
  });
});

describe('usage limits', () => {
  it('refuses live sends over the daily limit, counts only what the provider took, and reports usage', async () => {
    await liveWhatsapp();
    const before = (await api('get', '/integrations/usage', tokenA)).body.data.find((u) => u.channel === 'whatsapp').usedToday;
    await liveWhatsapp({ dailyLimit: String(before + 2) });
    const t = await approvedTemplate();
    const ok = [];
    for (let i = 0; i < 2; i += 1) {
      const lead = await makeLead(tokenA);
      stubFetch(jsonResponse(200, { messages: [{ id: `wamid.LIM${(seq += 1)}` }] }));
      ok.push((await send(tokenA, lead.id, { channel: 'whatsapp', templateId: t.id })).status);
    }
    expect(ok).toEqual([201, 201]);
    const over = await send(tokenA, (await makeLead(tokenA)).id, { channel: 'whatsapp', templateId: t.id });
    expect(over.status).toBe(429);
    expect(over.body.code).toBe('LIMIT_REACHED');

    const usage = (await api('get', '/integrations/usage', tokenA)).body.data.find((u) => u.channel === 'whatsapp');
    expect(usage).toMatchObject({ limit: before + 2, usedToday: before + 2, mode: 'live' });
    expect(usage.remainingToday).toBe(0);
  });

  it('rejects a daily limit that is not a whole number', async () => {
    const res = await api('put', '/integrations/whatsapp', tokenA).send({ config: { dailyLimit: 'lots' } });
    expect(res.status).toBe(422);
  });
});

describe('credentials from the environment', () => {
  it('wins over saved values, is reported as such, cannot be edited, and is what the provider call uses', async () => {
    await liveWhatsapp();
    env.providers.whatsappAccessToken = 'env-token';
    try {
      const list = (await api('get', '/integrations', tokenA)).body.data.find((i) => i.provider === 'whatsapp');
      expect(list.credentials.accessToken).toMatchObject({ set: true, source: 'environment' });
      expect(JSON.stringify(list)).not.toContain('env-token');
      const edit = await api('put', '/integrations/whatsapp', tokenA).send({ credentials: { accessToken: 'typed-in' } });
      expect(edit.status).toBe(422);
      expect(edit.body.details[0].message).toContain('managed by the server environment');

      stubFetch(jsonResponse(200, {}));
      expect((await api('post', '/integrations/whatsapp/test', tokenA)).body.data.status).toBe('connected');
      const lead = await makeLead(tokenA);
      const t = await approvedTemplate();
      const fetchMock = stubFetch(jsonResponse(200, { messages: [{ id: 'wamid.ENV1' }] }));
      await send(tokenA, lead.id, { channel: 'whatsapp', templateId: t.id });
      expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer env-token');
    } finally {
      env.providers.whatsappAccessToken = '';
    }
  });
});

describe('email through SMTP', () => {
  it('sends through the company SMTP server, with reply-to, and keeps the message id', async () => {
    const sendMail = vi.fn().mockResolvedValue({ messageId: '<abc@mail.test>' });
    const verify = vi.fn().mockResolvedValue(true);
    const spy = vi.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail, verify });
    try {
      const status = await connect(tokenA, 'email', {
        mode: 'live',
        config: { provider: 'smtp', fromEmail: 'sales@acme.test', fromName: 'Acme', replyTo: 'help@acme.test', smtpHost: 'smtp.acme.test', smtpPort: '2525', smtpUser: 'u' },
        credentials: { smtpPass: 'smtp-secret' },
      });
      expect(status.sender).toMatchObject({ method: 'smtp', fromEmail: 'sales@acme.test', replyTo: 'help@acme.test' });
      expect(JSON.stringify(status)).not.toContain('smtp-secret');
      expect(spy.mock.calls[0][0]).toMatchObject({ host: 'smtp.acme.test', port: 2525, auth: { user: 'u', pass: 'smtp-secret' } });

      const lead = await makeLead(tokenA, { email: 'buyer@example.com' });
      const res = await send(tokenA, lead.id, { channel: 'email', subject: 'Hello', text: 'Body' });
      expect(res.body.data.status).toBe('sent');
      expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ from: 'Acme <sales@acme.test>', to: 'buyer@example.com', replyTo: 'help@acme.test' }));
      expect(await Communication.findById(res.body.data.id)).toMatchObject({ providerMessageId: '<abc@mail.test>', provider: 'smtp' });
    } finally {
      spy.mockRestore();
    }
  });

  it('a temporary SMTP error (4xx) is retried, a permanent one (5xx) is not', async () => {
    const sendMail = vi.fn().mockRejectedValueOnce(Object.assign(new Error('Try later'), { responseCode: 451, response: '451 Try later' })).mockRejectedValueOnce(Object.assign(new Error('No such user'), { responseCode: 550, response: '550 No such user' }));
    const spy = vi.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail, verify: vi.fn().mockResolvedValue(true) });
    try {
      const lead = await makeLead(tokenA, { email: 'x@example.com' });
      expect((await send(tokenA, lead.id, { channel: 'email', subject: 'S', text: 'T' })).body.data.status).toBe('queued');
      expect((await send(tokenA, lead.id, { channel: 'email', subject: 'S', text: 'T' })).status).toBe(502);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('test messages', () => {
  it('need a connected provider, and tell the truth in simulated mode', async () => {
    const fresh = await createCompanyAdmin('relC');
    const tokenC = await loginAs(app, fresh);
    expect((await api('post', '/integrations/whatsapp/send-test', tokenC).send({ to: '+919876543210' })).status).toBe(409);
    await connect(tokenC, 'whatsapp', { mode: 'simulated' });
    const res = await api('post', '/integrations/whatsapp/send-test', tokenC).send({ to: '+919876543210' });
    expect(res.body.data).toMatchObject({ status: 'simulated', delivered: false });
    expect(res.body.data.message).toContain('nothing was sent');
    expect((await api('post', '/integrations/google_leads/send-test', tokenC).send({ to: 'x@y.co' })).status).toBe(422);
  });

  it('send a real one through the provider and log it, without claiming delivery', async () => {
    await liveWhatsapp();
    const fetchMock = stubFetch(jsonResponse(200, { messages: [{ id: 'wamid.TEST1' }] }));
    const res = await api('post', '/integrations/whatsapp/send-test', tokenA).send({ to: '+919876543210' });
    expect(res.body.data).toMatchObject({ status: 'sent', delivered: false, providerMessageId: 'wamid.TEST1' });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toMatchObject({ to: '919876543210', type: 'template', template: { name: 'hello_world', language: { code: 'en_US' } } });
    expect(await DeliveryLog.findOne({ providerMessageId: 'wamid.TEST1' })).toMatchObject({ event: 'sent', source: 'test' });

    stubFetch(jsonResponse(400, { error: { message: 'Not in allowed list' } }));
    const failed = await api('post', '/integrations/whatsapp/send-test', tokenA).send({ to: '+919876543210' });
    expect(failed.status).toBe(502);
    expect(failed.body.message).toContain('Not in allowed list');
    expect((await api('post', '/integrations/whatsapp/send-test', tokenA).send({ to: 'abc' })).status).toBe(422);
  });
});

describe('webhook replay, duplicates and visibility', () => {
  beforeAll(async () => {
    const wa = await liveWhatsapp();
    waPath = wa.webhookPath;
  });

  it('records each delivery report once, saves it to the delivery log, and ignores an exact replay', async () => {
    const m = await Communication.create({ companyId: a.company._id, leadId: a.user._id, channel: 'whatsapp', direction: 'out', body: 'Hi', status: 'sent', providerMessageId: 'wamid.DUP1' });
    const payload = statusEvent('wamid.DUP1', 'delivered');
    expect((await hook(payload)).body).toEqual({ ok: true });
    const replay = await hook(payload);
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual({ ok: true, duplicate: true });
    expect((await Communication.findById(m._id)).status).toBe('delivered');
    expect(await DeliveryLog.countDocuments({ providerMessageId: 'wamid.DUP1', event: 'delivered', source: 'webhook' })).toBe(1);

    // Same report re-sent with different bytes (new timestamp): caught by the per-status claim.
    await hook(statusEvent('wamid.DUP1', 'delivered', { timestamp: String(Number(nowSeconds()) - 5) }));
    expect(await DeliveryLog.countDocuments({ providerMessageId: 'wamid.DUP1', event: 'delivered' })).toBe(1);
    expect(await WebhookEvent.findOne({ eventId: { $regex: ':wamid.DUP1:delivered$' } })).toMatchObject({ result: 'processed', duplicates: 1 });
  });

  it('logs the provider failure reason against the message', async () => {
    const m = await Communication.create({ companyId: a.company._id, leadId: a.user._id, channel: 'whatsapp', direction: 'out', body: 'Hi', status: 'sent', providerMessageId: 'wamid.FAIL1' });
    await hook(statusEvent('wamid.FAIL1', 'failed', { errors: [{ code: 131026, title: 'Message undeliverable' }] }));
    expect(await Communication.findById(m._id)).toMatchObject({ status: 'failed', error: 'Message undeliverable', errorCode: '131026' });
    expect(await DeliveryLog.findOne({ providerMessageId: 'wamid.FAIL1' })).toMatchObject({ event: 'failed', errorCode: '131026', source: 'webhook' });
  });

  it('keeps the report of a message it does not know (such as a test message) in the log', async () => {
    await hook(statusEvent('wamid.TEST-ONLY', 'delivered'));
    expect(await DeliveryLog.findOne({ providerMessageId: 'wamid.TEST-ONLY' })).toMatchObject({ event: 'delivered', communicationId: undefined });
  });

  it('refuses stale and future-dated events, and records them as rejected', async () => {
    const m = await Communication.create({ companyId: a.company._id, leadId: a.user._id, channel: 'whatsapp', direction: 'out', body: 'Hi', status: 'sent', providerMessageId: 'wamid.OLD1' });
    const eightDaysAgo = String(Math.floor(Date.now() / 1000) - 8 * 24 * 3600);
    await hook(statusEvent('wamid.OLD1', 'read', { timestamp: eightDaysAgo }));
    await hook(statusEvent('wamid.OLD1', 'read', { timestamp: String(Math.floor(Date.now() / 1000) + 3600) }));
    expect((await Communication.findById(m._id)).status).toBe('sent');
    expect(await WebhookEvent.countDocuments({ companyId: a.company._id, result: 'rejected', kind: 'status' })).toBeGreaterThanOrEqual(2);
  });

  it('records a bad signature as rejected and shows it, with health, on the integration', async () => {
    const raw = JSON.stringify(statusEvent('wamid.X', 'sent'));
    const bad = await request(app).post(waPath).set('Content-Type', 'application/json').set('X-Hub-Signature-256', 'sha256=00').send(raw);
    expect(bad.status).toBe(401);

    const list = (await api('get', '/integrations', tokenA)).body.data.find((i) => i.provider === 'whatsapp');
    expect(list.webhook).toMatchObject({ rejected24h: expect.any(Number), processed24h: expect.any(Number), failed24h: 0 });
    expect(list.webhook.rejected24h).toBeGreaterThanOrEqual(3);
    expect(list.webhook.lastEventAt).toBeTruthy();

    const events = (await api('get', '/integrations/logs/webhooks?result=rejected', tokenA)).body;
    expect(events.data.length).toBeGreaterThan(0);
    expect(events.data.every((e) => e.result === 'rejected' && e.provider === 'whatsapp')).toBe(true);
    expect(events.data.some((e) => e.error.includes('Invalid signature'))).toBe(true);
  });
});

describe('failure logs access', () => {
  it('lists failures only for the own company, and only for people who manage integrations', async () => {
    const failures = (await api('get', '/integrations/logs/delivery?failuresOnly=true', tokenA)).body;
    expect(failures.data.length).toBeGreaterThan(0);
    expect(failures.data.every((l) => ['failed', 'retry_scheduled'].includes(l.event))).toBe(true);
    expect(failures.data.find((l) => l.error === 'Bad number')).toBeTruthy();

    expect((await api('get', '/integrations/logs/delivery?failuresOnly=true', tokenB)).body.data).toHaveLength(0);
    expect((await api('get', '/integrations/logs/delivery?channel=sms', tokenA)).status).toBe(422);

    const agent = await createLimitedUser(a.company, ['lead:view', 'communication:view'], 'relagent');
    const tAgent = await loginAs(app, agent);
    for (const path of ['/integrations/logs/delivery', '/integrations/logs/webhooks', '/integrations/usage']) {
      expect((await api('get', path, tAgent)).status).toBe(403);
    }
    expect((await request(app).get('/api/v1/integrations/usage')).status).toBe(401);
  });
});
