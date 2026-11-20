import nodemailer from 'nodemailer';
import request from 'supertest';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { Communication } from '../src/modules/communications/communication.model.js';
import { CONFIRMATION_WINDOW_MS, runRetryPass } from '../src/modules/communications/delivery.service.js';
import { MessageTemplate } from '../src/modules/communications/message-template.model.js';
import { WebhookEvent } from '../src/modules/integrations/webhook-event.model.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';
import { apiFor, jsonResponse, phoneNumbers, postWhatsapp, stubFetch } from './helpers/comms.js';

// A message must never reach the customer twice because a network or provider hiccup hid the answer.
const app = createApp();
const api = apiFor(app);
const SECRET = 'nodup-app-secret';

let seq = 0;
const phone = phoneNumbers();
const nowSeconds = () => String(Math.floor(Date.now() / 1000));
const timeoutError = () => Object.assign(new Error('timed out'), { name: 'TimeoutError' });

let a;
let b;
let tokenA;
let tokenB;
let sourceA;
let waPath;

const makeLead = async (over = {}) =>
  (await api('post', '/leads', tokenA).send({ name: 'No Dup', phone: phone(), email: `nodup${(seq += 1)}@example.com`, sourceId: sourceA, ...over })).body.data;
const connect = async (provider, settings, token = tokenA) => {
  stubFetch(jsonResponse(200, { data: [] }));
  expect((await api('put', `/integrations/${provider}`, token).send(settings)).status).toBe(200);
  const res = await api('post', `/integrations/${provider}/test`, token);
  vi.unstubAllGlobals();
  expect(res.body.data.status).toBe('connected');
  return res.body.data;
};
const liveWhatsapp = () => connect('whatsapp', { mode: 'live', config: { phoneNumberId: '555', businessAccountId: 'W1', dailyLimit: '' }, credentials: { accessToken: 'tok', appSecret: SECRET } });
const liveResend = () => connect('email', { mode: 'live', config: { provider: 'resend', fromEmail: 'sales@acme.test', dailyLimit: '' }, credentials: { apiKey: 're_key' } });
const approvedTemplate = async () => {
  const t = (await api('post', '/communications/templates', tokenA).send({ name: `ND${(seq += 1)}`, channel: 'whatsapp', body: 'Hello {{firstName}}', whatsappTemplateName: 'nd_v1', language: 'en_US' })).body.data;
  await MessageTemplate.updateOne({ _id: t.id }, { $set: { approval: { status: 'approved' } } });
  return t;
};
const send = (leadId, body, token = tokenA) => api('post', `/communications/leads/${leadId}/send`, token).send(body);
const sendWa = async () => {
  const lead = await makeLead();
  const t = await approvedTemplate();
  return { lead, t };
};
const statusHook = (id, status, reference) => {
  return postWhatsapp(app, waPath, SECRET, JSON.parse(JSON.stringify({ entry: [{ changes: [{ field: 'messages', value: { statuses: [{ id, status, timestamp: nowSeconds(), ...(reference ? { biz_opaque_callback_data: reference } : {}) }] } }] }] })));
};
const later = (ms) => new Date(Date.now() + ms);

beforeAll(async () => {
  await Communication.init();
  await MessageTemplate.init();
  await WebhookEvent.init();
  a = await createCompanyAdmin('ndA');
  b = await createCompanyAdmin('ndB');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
  sourceA = (await api('get', '/settings/lookups', tokenA)).body.data.sources[0].id;
});

afterEach(() => vi.unstubAllGlobals());

// Each test looks at the retry pass in isolation: messages another test left waiting must not be picked up here.
beforeEach(() => Communication.updateMany({ status: 'queued' }, { $set: { status: 'failed' }, $unset: { nextRetryAt: 1 } }));

describe('WhatsApp: no answer from the provider', () => {
  beforeAll(async () => {
    waPath = (await liveWhatsapp()).webhookPath;
  });

  it('puts its own reference in the message, so a later report can be matched to it', async () => {
    const { lead, t } = await sendWa();
    const fetchMock = stubFetch(jsonResponse(200, { messages: [{ id: 'wamid.ND1' }] }));
    const res = await send(lead.id, { channel: 'whatsapp', templateId: t.id });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).biz_opaque_callback_data).toBe(res.body.data.id);
  });

  it.each([
    ['a timeout', () => timeoutError()],
    ['a dropped connection', () => new Error('ECONNRESET')],
    ['a 500 from the provider', () => jsonResponse(500, { error: { message: 'Internal error' } })],
    ['a 502 from a gateway', () => jsonResponse(502, {})],
    ['a 503', () => jsonResponse(503, {})],
    ['a 504', () => jsonResponse(504, {})],
  ])('%s: the message waits for confirmation instead of being sent again at once', async (_name, makeFailure) => {
    const { lead, t } = await sendWa();
    stubFetch(makeFailure());
    const res = await send(lead.id, { channel: 'whatsapp', templateId: t.id });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ status: 'queued', unconfirmed: true, attempts: 1 });
    expect(res.body.data.error).toContain(`Waiting up to ${CONFIRMATION_WINDOW_MS / 60_000} minutes`);
    const wait = new Date(res.body.data.nextRetryAt).getTime() - Date.now();
    expect(wait).toBeGreaterThan(CONFIRMATION_WINDOW_MS - 15_000); // the confirmation window, not the usual 1 minute

    const fetchMock = stubFetch();
    expect((await runRetryPass(later(2 * 60_000))).tried).toBe(0); // far too early to send again
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a report that names the message settles it: it is linked, marked sent, and never sent again', async () => {
    const { lead, t } = await sendWa();
    stubFetch(timeoutError());
    const res = await send(lead.id, { channel: 'whatsapp', templateId: t.id });
    const id = res.body.data.id;
    expect(res.body.data.status).toBe('queued');

    expect((await statusHook('wamid.NDLATE', 'delivered', id)).status).toBe(200);
    const settled = await Communication.findById(id);
    expect(settled).toMatchObject({ status: 'delivered', providerMessageId: 'wamid.NDLATE', unconfirmed: false });
    expect(settled.nextRetryAt).toBeUndefined();
    expect(settled.error).toBeUndefined();

    const fetchMock = stubFetch();
    const pass = await runRetryPass(later(CONFIRMATION_WINDOW_MS + 60_000));
    expect(pass.tried).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled(); // the message is not sent a second time
  });

  it('with no report after the window, it is sent again (once), with the same reference', async () => {
    const { lead, t } = await sendWa();
    const first = stubFetch(timeoutError());
    const res = await send(lead.id, { channel: 'whatsapp', templateId: t.id });
    const firstBody = JSON.parse(first.mock.calls[0][1].body);

    const second = stubFetch(jsonResponse(200, { messages: [{ id: 'wamid.NDAGAIN' }] }));
    const pass = await runRetryPass(later(CONFIRMATION_WINDOW_MS + 60_000));
    expect(pass).toMatchObject({ tried: 1, sent: 1 });
    expect(second).toHaveBeenCalledTimes(1);
    expect(JSON.parse(second.mock.calls[0][1].body).biz_opaque_callback_data).toBe(firstBody.biz_opaque_callback_data);
    expect(await Communication.findById(res.body.data.id)).toMatchObject({ status: 'sent', providerMessageId: 'wamid.NDAGAIN', unconfirmed: false, attempts: 2 });
  });

  it('when every try ended without an answer it fails with a plain warning, and a late report still corrects it', async () => {
    const { lead, t } = await sendWa();
    stubFetch(timeoutError());
    const res = await send(lead.id, { channel: 'whatsapp', templateId: t.id });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(timeoutError()));
    for (let i = 1; i <= 5; i += 1) await runRetryPass(later(i * 30 * 60_000));
    const failed = await Communication.findById(res.body.data.id);
    expect(failed).toMatchObject({ status: 'failed', unconfirmed: true });
    expect(failed.error).toContain('It may have been sent. Check before sending again.');

    await statusHook('wamid.NDVERYLATE', 'sent', res.body.data.id);
    expect(await Communication.findById(res.body.data.id)).toMatchObject({ status: 'sent', providerMessageId: 'wamid.NDVERYLATE', unconfirmed: false });
  });

  it('only matches a message of the same company that is really waiting; anything else is left alone', async () => {
    const { lead, t } = await sendWa();
    const fetchMock = stubFetch(jsonResponse(200, { messages: [{ id: 'wamid.NDOK' }] }));
    const ok = await send(lead.id, { channel: 'whatsapp', templateId: t.id });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await statusHook('wamid.NDSTRANGER', 'delivered', ok.body.data.id); // not unconfirmed: nothing to adopt
    expect(await Communication.findById(ok.body.data.id)).toMatchObject({ status: 'sent', providerMessageId: 'wamid.NDOK' });
    await statusHook('wamid.NDGARBAGE', 'delivered', 'not-an-id'); // a malformed reference is ignored, not an error
    await statusHook('wamid.NDMISSING', 'delivered', 'a'.repeat(24)); // a reference to nothing is ignored
    expect(await Communication.countDocuments({ providerMessageId: 'wamid.NDGARBAGE' })).toBe(0);
  });

  it('a provider that says "slow down" (429) never took the message, so it is retried soon, not held back', async () => {
    const { lead, t } = await sendWa();
    stubFetch(jsonResponse(429, { error: { message: 'Slow down' } }));
    const res = await send(lead.id, { channel: 'whatsapp', templateId: t.id });
    expect(res.body.data).toMatchObject({ status: 'queued', unconfirmed: false });
    expect(new Date(res.body.data.nextRetryAt).getTime() - Date.now()).toBeLessThan(2 * 60_000);
  });

  it('refuses to start a connection that was never made: it is retried soon as well', async () => {
    const { lead, t } = await sendWa();
    const refused = Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
    stubFetch(refused);
    const res = await send(lead.id, { channel: 'whatsapp', templateId: t.id });
    expect(res.body.data).toMatchObject({ status: 'queued', unconfirmed: false });
  });
});

describe('Email through Resend: safe to retry because of the idempotency key', () => {
  beforeAll(() => liveResend());

  it('sends the message id as the Idempotency-Key', async () => {
    const lead = await makeLead();
    const fetchMock = stubFetch(jsonResponse(200, { id: 'em_nd1' }));
    const res = await send(lead.id, { channel: 'email', subject: 'Hi', text: 'Body' });
    expect(fetchMock.mock.calls[0][1].headers['Idempotency-Key']).toBe(res.body.data.id);
  });

  it.each([
    ['a timeout', () => timeoutError()],
    ['a dropped connection', () => new Error('ECONNRESET')],
    ['a 500', () => jsonResponse(500, { name: 'application_error', message: 'oops' })],
    ['a 409 for a request still being processed', () => jsonResponse(409, { name: 'concurrent_idempotent_requests', message: 'busy' })],
  ])('%s: retried soon with the SAME key (Resend sends it only once)', async (_name, makeFailure) => {
    const lead = await makeLead();
    const first = stubFetch(makeFailure());
    const res = await send(lead.id, { channel: 'email', subject: 'Hi', text: 'Body' });
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('queued');
    expect(new Date(res.body.data.nextRetryAt).getTime() - Date.now()).toBeLessThan(2 * 60_000);
    const key = first.mock.calls[0][1].headers['Idempotency-Key'];

    const second = stubFetch(jsonResponse(200, { id: `em_${key}` }));
    expect((await runRetryPass(later(2 * 60_000))).sent).toBe(1);
    expect(second.mock.calls[0][1].headers['Idempotency-Key']).toBe(key);
    expect(await Communication.findById(res.body.data.id)).toMatchObject({ status: 'sent', providerMessageId: `em_${key}` });
  });

  it('a refusal (422) is final and not retried', async () => {
    const lead = await makeLead();
    stubFetch(jsonResponse(422, { name: 'validation_error', message: 'Invalid `to` field' }));
    const res = await send(lead.id, { channel: 'email', subject: 'Hi', text: 'Body' });
    expect(res.status).toBe(502);
    expect(await Communication.findById(res.body.details.communicationId)).toMatchObject({ status: 'failed', unconfirmed: false });
  });
});

describe('Email through SMTP: no idempotency, so a person decides', () => {
  const smtpFailing = (error) => vi.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail: vi.fn().mockRejectedValue(error), verify: vi.fn().mockResolvedValue(true) });
  const connectSmtp = async () => {
    const spy = vi.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail: vi.fn(), verify: vi.fn().mockResolvedValue(true) });
    await connect('email', { mode: 'live', config: { provider: 'smtp', fromEmail: 'sales@acme.test', smtpHost: 'smtp.acme.test', dailyLimit: '' } });
    spy.mockRestore();
  };

  it('a connection that dropped while sending fails with a warning, with no automatic retry', async () => {
    await connectSmtp();
    const lead = await makeLead();
    const spy = smtpFailing(Object.assign(new Error('Connection timeout'), { code: 'ETIMEDOUT' }));
    try {
      const res = await send(lead.id, { channel: 'email', subject: 'Hi', text: 'Body' });
      expect(res.status).toBe(502);
      expect(res.body.message).toContain('It may have been sent. Check before sending again.');
      const stored = await Communication.findById(res.body.details.communicationId);
      expect(stored).toMatchObject({ status: 'failed', unconfirmed: true });
      expect(stored.nextRetryAt).toBeUndefined();
    } finally {
      spy.mockRestore();
    }
  });

  it('a connection that could not even be opened, or a temporary 4xx, is retried', async () => {
    await connectSmtp();
    const lead = await makeLead();
    for (const error of [Object.assign(new Error('connect'), { code: 'ECONNECTION' }), Object.assign(new Error('Try later'), { responseCode: 451, response: '451 Try later' })]) {
      const spy = smtpFailing(error);
      try {
        const res = await send(lead.id, { channel: 'email', subject: 'Hi', text: 'Body' });
        expect(res.body.data).toMatchObject({ status: 'queued', unconfirmed: false });
      } finally {
        spy.mockRestore();
      }
    }
  });
});

describe('sending a failed message again by hand', () => {
  const failedWhatsapp = async () => {
    await liveWhatsapp();
    const { lead, t } = await sendWa();
    stubFetch(jsonResponse(400, { error: { message: 'Bad number' } }));
    const res = await send(lead.id, { channel: 'whatsapp', templateId: t.id });
    return { lead, t, id: res.body.details.communicationId };
  };
  const resend = (id, token = tokenA) => api('post', `/communications/${id}/resend`, token);

  it('sends it on the same record (no extra message in the thread) and counts the resend', async () => {
    const { lead, id } = await failedWhatsapp();
    stubFetch(jsonResponse(200, { messages: [{ id: 'wamid.NDRE1' }] }));
    const res = await resend(id);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id, status: 'sent', attempts: 1, error: null, unconfirmed: false });
    expect(await Communication.findById(id)).toMatchObject({ providerMessageId: 'wamid.NDRE1', resends: 1 });
    expect(await Communication.countDocuments({ leadId: lead.id, direction: 'out' })).toBe(1);
    expect((await Lead.findById(lead.id)).lastContactedAt).toBeTruthy();
  });

  it('pressing Resend twice at once sends once', async () => {
    const { id } = await failedWhatsapp();
    const fetchMock = stubFetch(jsonResponse(200, { messages: [{ id: 'wamid.NDRE2' }] }));
    const [one, two] = await Promise.all([resend(id), resend(id)]);
    expect([one.status, two.status].sort()).toEqual([200, 409]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('a resent email uses a NEW idempotency key (it is a deliberate new send), a retry keeps the old one', async () => {
    await liveResend();
    const lead = await makeLead();
    const first = stubFetch(jsonResponse(422, { name: 'validation_error', message: 'bad' }));
    const res = await send(lead.id, { channel: 'email', subject: 'Hi', text: 'Body' });
    const id = res.body.details.communicationId;
    const oldKey = first.mock.calls[0][1].headers['Idempotency-Key'];
    const second = stubFetch(jsonResponse(200, { id: 'em_nd_re' }));
    expect((await resend(id)).status).toBe(200);
    const newKey = second.mock.calls[0][1].headers['Idempotency-Key'];
    expect(newKey).toBe(`${id}-r1`);
    expect(newKey).not.toBe(oldKey);
  });

  it('allows a "may have been sent" message too, and still repeats every check of a new send', async () => {
    await liveWhatsapp();
    const { lead, t } = await sendWa();
    const unsure = Object.assign(new Error('Connection timeout'), { name: 'TimeoutError' });
    stubFetch(unsure);
    const res = await send(lead.id, { channel: 'whatsapp', templateId: t.id });
    await Communication.updateOne({ _id: res.body.data.id }, { $set: { status: 'failed', unconfirmed: true }, $unset: { nextRetryAt: 1 } });

    await Lead.updateOne({ _id: lead.id }, { $set: { 'consent.whatsapp.status': 'withdrawn' } });
    const blocked = await resend(res.body.data.id);
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('CONSENT_WITHDRAWN');
    await Lead.updateOne({ _id: lead.id }, { $set: { 'consent.whatsapp.status': 'granted' } });

    await MessageTemplate.updateOne({ _id: t.id }, { $set: { approval: { status: 'paused' } } });
    expect((await resend(res.body.data.id)).body.code).toBe('TEMPLATE_NOT_APPROVED');
    await MessageTemplate.updateOne({ _id: t.id }, { $set: { approval: { status: 'approved' } } });

    stubFetch(jsonResponse(200, { messages: [{ id: 'wamid.NDRE3' }] }));
    expect((await resend(res.body.data.id)).body.data).toMatchObject({ status: 'sent', unconfirmed: false });
  });

  it('refuses a message that did not fail, one that does not exist, other companies, and people who cannot send', async () => {
    await liveWhatsapp();
    const { lead, t } = await sendWa();
    stubFetch(jsonResponse(200, { messages: [{ id: 'wamid.NDOKAY' }] }));
    const ok = await send(lead.id, { channel: 'whatsapp', templateId: t.id });
    expect((await resend(ok.body.data.id)).body.code).toBe('NOT_FAILED');
    expect((await resend('a'.repeat(24))).status).toBe(404);
    expect((await resend(ok.body.data.id, tokenB)).status).toBe(404);
    const viewer = await createLimitedUser(a.company, ['lead:view', 'communication:view'], 'ndviewer');
    expect((await resend(ok.body.data.id, await loginAs(app, viewer))).status).toBe(403);
    expect((await request(app).post(`/api/v1/communications/${ok.body.data.id}/resend`)).status).toBe(401);
  });

  it('a resend that fails again reports the failure and keeps the message failed', async () => {
    const { id } = await failedWhatsapp();
    stubFetch(jsonResponse(400, { error: { message: 'Still a bad number' } }));
    const res = await resend(id);
    expect(res.status).toBe(502);
    expect(res.body.message).toContain('Still a bad number');
    expect(await Communication.findById(id)).toMatchObject({ status: 'failed', resends: 1 });
  });
});
