import { createHmac } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { Communication } from '../src/modules/communications/communication.model.js';
import { WebhookEvent } from '../src/modules/integrations/webhook-event.model.js';
import { LeadActivity } from '../src/modules/leads/lead-activity.model.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';
import { apiFor, jsonResponse } from './helpers/comms.js';

const app = createApp();
const api = apiFor(app);
const AGENT = ['lead:view', 'lead:create', 'lead:update', 'communication:view', 'communication:send', 'notification:view'];
const SECRET = 'app-secret-123';

let a;
let b;
let tokenA;
let tokenB;
let sourceA;
const paths = {};
let seq = 0;
const num = () => `97${String(20000000 + (seq += 1)).padStart(8, '0')}`;

const sign = (raw, secret = SECRET) => `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`;
/** Sends the exact bytes that were signed, like a provider does. */
const post = (path, payload, { secret = SECRET, header } = {}) => {
  const raw = JSON.stringify(payload);
  const req = request(app).post(path).set('Content-Type', 'application/json');
  const signature = header === undefined ? sign(raw, secret) : header;
  if (signature) req.set('X-Hub-Signature-256', signature);
  return req.send(raw);
};

async function connect(token, provider, settings) {
  await api('put', `/integrations/${provider}`, token).send(settings);
  expect((await api('post', `/integrations/${provider}/test`, token)).body.data.status).toBe('connected');
  return (await api('get', '/integrations', token)).body.data.find((i) => i.provider === provider);
}

beforeAll(async () => {
  await WebhookEvent.init();
  await Communication.init();
  a = await createCompanyAdmin('whA');
  b = await createCompanyAdmin('whB');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
  sourceA = (await api('get', '/settings/lookups', tokenA)).body.data.sources[0].id;
  await api('get', '/settings/lookups', tokenB); // creates company B's default lead sources (WhatsApp, Facebook, ...)

  const wa = await connect(tokenA, 'whatsapp', { mode: 'simulated', credentials: { appSecret: SECRET } });
  paths.whatsapp = wa.webhookPath;
  paths.whatsappToken = wa.verifyToken;
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200))); // the Meta connection test is a live call
  const meta = await connect(tokenA, 'meta_leads', { config: { pageId: 'PAGE1' }, credentials: { pageAccessToken: 'page-token', appSecret: SECRET } });
  paths.meta = meta.webhookPath;
  paths.metaToken = meta.verifyToken;
  vi.unstubAllGlobals();
  paths.google = (await connect(tokenA, 'google_leads', { credentials: { webhookKey: 'google-key-1' } })).webhookPath;
  paths.waB = (await connect(tokenB, 'whatsapp', { mode: 'simulated', credentials: { appSecret: SECRET } })).webhookPath;
});

afterEach(() => vi.unstubAllGlobals());

const nowSeconds = () => String(Math.floor(Date.now() / 1000));
const waEvent = (value) => ({ entry: [{ changes: [{ field: 'messages', value }] }] });
const inbound = (from, text, id = `wamid.in${(seq += 1)}`, name) =>
  waEvent({ contacts: name ? [{ wa_id: from, profile: { name } }] : [], messages: [{ id, from, type: 'text', text: { body: text }, timestamp: nowSeconds() }] });
const makeLead = async (token, over = {}) => (await api('post', '/leads', token).send({ name: 'Webhook Lead', phone: `+${num()}`, sourceId: sourceA, ...over })).body.data;

describe('handshake and authentication', () => {
  it('answers Meta’s handshake only with the right verify token', async () => {
    const ok = await request(app).get(`${paths.whatsapp}?hub.mode=subscribe&hub.verify_token=${paths.whatsappToken}&hub.challenge=12345`);
    expect(ok.status).toBe(200);
    expect(ok.text).toBe('12345');
    expect((await request(app).get(`${paths.whatsapp}?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1`)).status).toBe(403);
    expect((await request(app).get(`${paths.whatsapp}?hub.mode=subscribe&hub.challenge=1`)).status).toBe(403);
    expect((await request(app).get(`${paths.whatsapp}?hub.mode=unsubscribe&hub.verify_token=${paths.whatsappToken}&hub.challenge=1`)).status).toBe(403);
  });

  it('404s an unknown key and 422s a malformed one or an unknown provider', async () => {
    expect((await request(app).get(`/api/v1/webhooks/whatsapp/${'a'.repeat(36)}?hub.mode=subscribe`)).status).toBe(404);
    expect((await post(`/api/v1/webhooks/whatsapp/${'a'.repeat(36)}`, {})).status).toBe(404);
    expect((await post('/api/v1/webhooks/whatsapp/short', {})).status).toBe(422);
    expect((await post(`/api/v1/webhooks/sms/${'a'.repeat(36)}`, {})).status).toBe(422);
    // A key belongs to one provider: the WhatsApp key does not work on the Meta route.
    expect((await post(paths.whatsapp.replace('whatsapp', 'meta_leads'), {})).status).toBe(404);
  });

  it('rejects a missing, wrong or tampered signature, and accepts the right one', async () => {
    const payload = inbound(num(), 'hello');
    expect((await post(paths.whatsapp, payload, { header: '' })).status).toBe(401);
    expect((await post(paths.whatsapp, payload, { secret: 'other-secret' })).status).toBe(401);
    expect((await post(paths.whatsapp, payload, { header: 'sha256=00' })).status).toBe(401);
    const raw = JSON.stringify(payload);
    const tampered = await request(app).post(paths.whatsapp).set('Content-Type', 'application/json').set('X-Hub-Signature-256', sign(raw)).send(raw.replace('hello', 'hellO'));
    expect(tampered.status).toBe(401);
    expect(await Communication.countDocuments({ companyId: a.company._id, body: /hell/i })).toBe(0);
    expect((await post(paths.whatsapp, payload)).status).toBe(200);
  });

  it('refuses events while the integration is not connected, or has no secret to verify with', async () => {
    const wa = (await api('get', '/integrations', tokenB)).body.data.find((i) => i.provider === 'meta_leads');
    await api('put', '/integrations/meta_leads', tokenB).send({ credentials: { pageAccessToken: 't' } });
    await api('post', '/integrations/meta_leads/test', tokenB);
    // not connected (live mode with a missing app secret fails the test)
    expect((await post(wa.webhookPath, { entry: [] })).status).toBe(403);
    await api('put', '/integrations/whatsapp', tokenB).send({ credentials: { appSecret: null } });
    await api('post', '/integrations/whatsapp/test', tokenB); // simulated, so it connects again but has no secret
    expect((await post(paths.waB, inbound(num(), 'hi'))).status).toBe(401);
    // Put the secret back: later tests use company B's WhatsApp webhook.
    await api('put', '/integrations/whatsapp', tokenB).send({ credentials: { appSecret: SECRET } });
    await api('post', '/integrations/whatsapp/test', tokenB);
  });
});

describe('WhatsApp delivery statuses', () => {
  const make = (status = 'sent') => Communication.create({ companyId: a.company._id, leadId: a.user._id, channel: 'whatsapp', direction: 'out', body: 'Hi', status, providerMessageId: `wamid.out${(seq += 1)}` });
  const report = (id, status, extra = {}) => post(paths.whatsapp, waEvent({ statuses: [{ id, status, timestamp: nowSeconds(), ...extra }] }));

  it('moves a message forward: sent → delivered → read', async () => {
    const m = await make();
    await report(m.providerMessageId, 'delivered');
    expect((await Communication.findById(m._id)).status).toBe('delivered');
    await report(m.providerMessageId, 'read');
    expect((await Communication.findById(m._id)).status).toBe('read');
  });

  it('never moves backwards when reports arrive out of order', async () => {
    const m = await make('read');
    await report(m.providerMessageId, 'sent');
    await report(m.providerMessageId, 'delivered');
    expect((await Communication.findById(m._id)).status).toBe('read');
  });

  it('records a failure with its reason, but not after the message was delivered', async () => {
    const m = await make();
    await report(m.providerMessageId, 'failed', { errors: [{ title: 'Message undeliverable' }] });
    expect(await Communication.findById(m._id)).toMatchObject({ status: 'failed', error: 'Message undeliverable' });
    const delivered = await make('delivered');
    await report(delivered.providerMessageId, 'failed', { errors: [{ title: 'late' }] });
    expect((await Communication.findById(delivered._id)).status).toBe('delivered');
  });

  it('ignores unknown message ids, unknown statuses and other companies’ messages', async () => {
    expect((await report('wamid.unknown', 'delivered')).status).toBe(200);
    const m = await make();
    expect((await report(m.providerMessageId, 'weird')).status).toBe(200);
    expect((await Communication.findById(m._id)).status).toBe('sent');
    await post(paths.waB, waEvent({ statuses: [{ id: m.providerMessageId, status: 'read' }] }));
    expect((await Communication.findById(m._id)).status).toBe('sent'); // company B's webhook cannot touch company A's message
  });
});

describe('WhatsApp inbound messages', () => {
  it('attaches a reply to the existing lead, marks it unread, logs it and tells the owner', async () => {
    const agent = await createLimitedUser(a.company, AGENT, 'whagent');
    const tAgent = await loginAs(app, agent);
    const phone = num();
    const lead = await makeLead(tAgent, { name: 'Existing Buyer', phone: `+${phone}` });
    const res = await post(paths.whatsapp, inbound(phone, 'Is the 3BHK still available?', 'wamid.reply1', 'Existing Buyer'));
    expect(res.status).toBe(200);

    const stored = await Communication.findOne({ providerMessageId: 'wamid.reply1' });
    expect(stored).toMatchObject({ direction: 'in', status: 'received', body: 'Is the 3BHK still available?', channel: 'whatsapp' });
    expect(stored.leadId.toString()).toBe(lead.id);
    expect(stored.readAt).toBeFalsy();
    expect(await LeadActivity.countDocuments({ leadId: lead.id, type: 'message' })).toBe(1);
    expect(await Lead.countDocuments({ companyId: a.company._id, phoneNormalized: `+${phone}` })).toBe(1); // no duplicate lead

    const notes = (await api('get', '/notifications', tAgent)).body.data;
    expect(notes.find((n) => n.type === 'message_received')).toMatchObject({ title: 'New WhatsApp message from Existing Buyer', link: { kind: 'lead', id: lead.id } });
    const inbox = (await api('get', '/communications/inbox', tAgent)).body.data.find((r) => r.leadId === lead.id);
    expect(inbox.unread).toBe(1);
  });

  it('creates a lead for an unknown number, named from the WhatsApp profile', async () => {
    const phone = num();
    await post(paths.whatsapp, inbound(phone, 'Interested in villas', 'wamid.new1', 'Walk In Customer'));
    const lead = await Lead.findOne({ companyId: a.company._id, phoneNormalized: `+${phone}` });
    expect(lead).toMatchObject({ name: 'Walk In Customer', createdVia: 'whatsapp', stageKey: 'new' });
    expect(lead.requirement.notes).toBe('Interested in villas');
    const comm = await Communication.findOne({ providerMessageId: 'wamid.new1' });
    expect(comm.leadId.toString()).toBe(lead._id.toString());
    expect(await LeadActivity.countDocuments({ leadId: lead._id, type: 'created' })).toBe(1);
  });

  it('uses the phone number as the name when WhatsApp gives none', async () => {
    const phone = num();
    await post(paths.whatsapp, inbound(phone, 'hello', 'wamid.noname'));
    expect((await Lead.findOne({ phoneNormalized: `+${phone}` })).name).toBe(`+${phone}`);
  });

  it('processes a re-delivered event only once', async () => {
    const phone = num();
    const payload = inbound(phone, 'Same message', 'wamid.dup1');
    await post(paths.whatsapp, payload);
    await post(paths.whatsapp, payload);
    await post(paths.whatsapp, payload);
    expect(await Communication.countDocuments({ providerMessageId: 'wamid.dup1' })).toBe(1);
    expect(await Lead.countDocuments({ phoneNormalized: `+${phone}` })).toBe(1);
  });

  it('gives the event back when processing fails, so the provider’s retry succeeds', async () => {
    const phone = num();
    const payload = inbound(phone, 'Retry me', 'wamid.retry1');
    const spy = vi.spyOn(Communication, 'create').mockRejectedValueOnce(new Error('db down'));
    expect((await post(paths.whatsapp, payload)).status).toBe(500);
    spy.mockRestore();
    expect(await Communication.countDocuments({ providerMessageId: 'wamid.retry1' })).toBe(0);
    expect((await post(paths.whatsapp, payload)).status).toBe(200);
    expect(await Communication.countDocuments({ providerMessageId: 'wamid.retry1' })).toBe(1);
  });

  it('honours STOP by withdrawing WhatsApp consent, which blocks later sends', async () => {
    const phone = num();
    const lead = await makeLead(tokenA, { phone: `+${phone}` });
    await post(paths.whatsapp, inbound(phone, '  stop ', 'wamid.stop1'));
    expect((await Lead.findById(lead.id)).consent.whatsapp.status).toBe('withdrawn');
    const send = await api('post', `/communications/leads/${lead.id}/send`, tokenA).send({ channel: 'whatsapp', text: 'Hello' });
    expect(send.body.code).toBe('CONSENT_WITHDRAWN');
    await post(paths.whatsapp, inbound(phone, 'please stop calling me', 'wamid.notstop'));
    expect((await Lead.findById(lead.id)).consent.whatsapp.status).toBe('withdrawn'); // only the exact opt-out word counts, and it was already withdrawn
  });

  it('keeps media messages as a placeholder and an archived lead still receives its history', async () => {
    const phone = num();
    const lead = await makeLead(tokenA, { phone: `+${phone}` });
    await api('post', `/leads/${lead.id}/archive`, tokenA);
    const payload = waEvent({ messages: [{ id: 'wamid.img1', from: phone, type: 'image', image: { id: 'x' } }] });
    await post(paths.whatsapp, payload);
    const comm = await Communication.findOne({ providerMessageId: 'wamid.img1' });
    expect(comm.body).toBe('[image message]');
    expect(comm.leadId.toString()).toBe(lead.id);
    expect(await Lead.countDocuments({ phoneNormalized: `+${phone}` })).toBe(1);
  });

  it('files messages under the company that owns the webhook URL', async () => {
    const phone = num();
    await post(paths.waB, inbound(phone, 'For company B', 'wamid.b1'));
    expect(await Lead.countDocuments({ companyId: b.company._id, phoneNormalized: `+${phone}` })).toBe(1);
    expect(await Lead.countDocuments({ companyId: a.company._id, phoneNormalized: `+${phone}` })).toBe(0);
  });
});

describe('Meta Lead Ads', () => {
  const event = (leadgenId, value = {}) => ({ entry: [{ changes: [{ field: 'leadgen', value: { leadgen_id: leadgenId, page_id: 'PAGE1', form_id: 'F1', ...value } }] }] });
  const graphLead = (over = {}) => ({
    field_data: [
      { name: 'full_name', values: ['Meta Buyer'] },
      { name: 'phone_number', values: [`+${num()}`] },
      { name: 'email', values: ['Meta.Buyer@Example.com'] },
      { name: 'city', values: ['Pune'] },
    ],
    form_id: 'F1',
    ad_id: 'AD9',
    adset_id: 'AS3',
    platform: 'fb',
    ...over,
  });
  const stubGraph = (...bodies) => {
    const fn = vi.fn();
    for (const body of bodies) fn.mockResolvedValueOnce(jsonResponse(200, body));
    vi.stubGlobal('fetch', fn);
    return fn;
  };

  it('completes the subscription handshake', async () => {
    const res = await request(app).get(`${paths.meta}?hub.mode=subscribe&hub.verify_token=${paths.metaToken}&hub.challenge=abc`);
    expect(res.text).toBe('abc');
  });

  it('fetches the lead from Meta and creates it with attribution', async () => {
    const fetchMock = stubGraph(graphLead());
    const res = await post(paths.meta, event('LG1'));
    expect(res.status).toBe(200);
    expect(fetchMock.mock.calls[0][0]).toContain('/LG1?fields=field_data');
    expect(fetchMock.mock.calls[0][0]).toContain('access_token=page-token');
    const lead = await Lead.findOne({ companyId: a.company._id, 'attribution.externalLeadId': 'LG1' }).populate('sourceId');
    expect(lead).toMatchObject({ name: 'Meta Buyer', email: 'meta.buyer@example.com', createdVia: 'webhook' });
    expect(lead.sourceId.key).toBe('meta_ads');
    expect(lead.sourcePlatform).toBe('facebook');
    expect(lead.attribution).toMatchObject({ utmSource: 'facebook', utmMedium: 'paid_social', formId: 'F1', adId: 'AD9', adSetId: 'AS3' });
    expect(lead.requirement.notes).toBe('city: Pune');
  });

  it('uses the Instagram source for Instagram forms', async () => {
    stubGraph(graphLead({ platform: 'ig' }));
    await post(paths.meta, event('LG2'));
    const lead = await Lead.findOne({ 'attribution.externalLeadId': 'LG2' }).populate('sourceId');
    expect(lead.sourceId.key).toBe('meta_ads');
    expect(lead.sourcePlatform).toBe('instagram');
  });

  it('processes a re-delivered lead event once, without a second Graph call', async () => {
    const fetchMock = stubGraph(graphLead());
    await post(paths.meta, event('LG3'));
    await post(paths.meta, event('LG3'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await Lead.countDocuments({ 'attribution.externalLeadId': 'LG3' })).toBe(1);
  });

  it('adds to the existing lead when the same person fills another form', async () => {
    const phone = `+${num()}`;
    stubGraph(graphLead({ field_data: [{ name: 'full_name', values: ['Repeat'] }, { name: 'phone_number', values: [phone] }] }), graphLead({ field_data: [{ name: 'full_name', values: ['Repeat'] }, { name: 'phone_number', values: [phone] }] }));
    await post(paths.meta, event('LG4'));
    await post(paths.meta, event('LG5'));
    const leads = await Lead.find({ companyId: a.company._id, phoneNormalized: phone });
    expect(leads).toHaveLength(1);
    expect(await LeadActivity.countDocuments({ leadId: leads[0]._id, summary: /Enquired again via Meta Ads/ })).toBe(1);
  });

  it('retries cleanly when Meta cannot be reached or refuses the lookup', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse(500)).mockRejectedValueOnce(new Error('ECONNRESET')));
    expect((await post(paths.meta, event('LG6'))).status).toBe(500);
    expect((await post(paths.meta, event('LG6'))).status).toBe(500);
    expect(await WebhookEvent.findOne({ provider: 'meta_leads', eventId: { $regex: ':LG6$' } })).toMatchObject({ result: 'failed', attempts: 2 }); // claim released each time, and the failure stays visible
    stubGraph(graphLead());
    expect((await post(paths.meta, event('LG6'))).status).toBe(200);
    expect(await Lead.countDocuments({ 'attribution.externalLeadId': 'LG6' })).toBe(1);
  });

  it('skips other pages, other fields and leads without a usable phone', async () => {
    const fetchMock = stubGraph(graphLead({ field_data: [{ name: 'full_name', values: ['No Phone'] }, { name: 'phone_number', values: ['abc'] }] }));
    await post(paths.meta, event('LG7', { page_id: 'OTHER' }));
    await post(paths.meta, { entry: [{ changes: [{ field: 'feed', value: { leadgen_id: 'LG8' } }] }] });
    await post(paths.meta, { entry: [{ changes: [{ field: 'leadgen', value: {} }] }] });
    expect(fetchMock).not.toHaveBeenCalled();
    expect((await post(paths.meta, event('LG9'))).status).toBe(200);
    expect(await Lead.countDocuments({ 'attribution.externalLeadId': 'LG9' })).toBe(0);
  });

  it('needs a valid signature', async () => {
    expect((await post(paths.meta, event('LG10'), { secret: 'nope' })).status).toBe(401);
  });
});

describe('Google Ads lead forms', () => {
  const body = (over = {}) => ({
    google_key: 'google-key-1',
    lead_id: `GL${(seq += 1)}`,
    campaign_id: 777,
    form_id: 55,
    gcl_id: 'x',
    user_column_data: [
      { column_id: 'FIRST_NAME', string_value: 'Gita' },
      { column_id: 'LAST_NAME', string_value: 'Rao' },
      { column_id: 'PHONE_NUMBER', string_value: `+${num()}` },
      { column_id: 'EMAIL', string_value: 'gita@example.com' },
      { column_id: 'CITY', string_value: 'Chennai' },
    ],
    ...over,
  });
  const send = (payload) => request(app).post(paths.google).send(payload);

  it('creates a lead with campaign attribution', async () => {
    const payload = body();
    expect((await send(payload)).status).toBe(200);
    const lead = await Lead.findOne({ companyId: a.company._id, 'attribution.externalLeadId': payload.lead_id }).populate('sourceId');
    expect(lead).toMatchObject({ name: 'Gita Rao', email: 'gita@example.com' });
    expect(lead.sourceId.key).toBe('google_ads');
    expect(lead.attribution).toMatchObject({ utmSource: 'google', utmMedium: 'cpc', utmCampaign: '777', formId: '55' });
    expect(lead.requirement.notes).toBe('City: Chennai');
  });

  it('rejects a wrong or missing key', async () => {
    expect((await send(body({ google_key: 'wrong' }))).status).toBe(401);
    expect((await send({ ...body(), google_key: undefined })).status).toBe(401);
  });

  it('acknowledges Google’s test button without creating a lead', async () => {
    const payload = body({ is_test: true });
    expect((await send(payload)).status).toBe(200);
    expect(await Lead.countDocuments({ 'attribution.externalLeadId': payload.lead_id })).toBe(0);
  });

  it('ignores a duplicate lead id and a lead with no phone', async () => {
    const payload = body();
    await send(payload);
    await send(payload);
    expect(await Lead.countDocuments({ 'attribution.externalLeadId': payload.lead_id })).toBe(1);
    const noPhone = body({ user_column_data: [{ column_id: 'FULL_NAME', string_value: 'No Phone' }] });
    expect((await send(noPhone)).status).toBe(200);
    expect(await Lead.countDocuments({ 'attribution.externalLeadId': noPhone.lead_id })).toBe(0);
  });

  it('does not create leads for a company whose source is switched off', async () => {
    const sources = (await api('get', '/settings/lookups', tokenA)).body.data.sources;
    const google = sources.find((s) => s.key === 'google_ads');
    await api('patch', `/settings/lead-sources/${google.id}`, tokenA).send({ active: false });
    const payload = body();
    expect((await send(payload)).status).toBe(200);
    expect(await Lead.countDocuments({ 'attribution.externalLeadId': payload.lead_id })).toBe(0);
    await api('patch', `/settings/lead-sources/${google.id}`, tokenA).send({ active: true });
  });
});
