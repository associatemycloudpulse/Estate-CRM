import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { Communication } from '../src/modules/communications/communication.model.js';
import { DeliveryLog } from '../src/modules/communications/delivery-log.model.js';
import { MessageTemplate } from '../src/modules/communications/message-template.model.js';
import { WebhookEvent } from '../src/modules/integrations/webhook-event.model.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { notify } from '../src/modules/notifications/notifications.service.js';
import { createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';
import { apiFor, jsonResponse, phoneNumbers, postSvix, postWhatsapp, stubFetch, svixSecret } from './helpers/comms.js';

const app = createApp();
const api = apiFor(app);
const WA_SECRET = 'p13b-app-secret';
const SVIX_SECRET = svixSecret('p13b-svix-signing-key');

let seq = 0;
const phone = phoneNumbers();

let a;
let b;
let tokenA;
let tokenB;
let sourceA;
let emailPath;
let waPath;

const makeLead = async (token, over = {}) =>
  (await api('post', '/leads', token).send({ name: 'P13b Lead', phone: phone(), email: `p13b${(seq += 1)}@example.com`, sourceId: sourceA, ...over })).body.data;
const connect = async (token, provider, settings) => {
  stubFetch(jsonResponse(200, { data: [] }));
  expect((await api('put', `/integrations/${provider}`, token).send(settings)).status).toBe(200);
  const res = await api('post', `/integrations/${provider}/test`, token);
  vi.unstubAllGlobals();
  expect(res.body.data.status).toBe('connected');
  return res.body.data;
};
const send = (token, leadId, body) => api('post', `/communications/leads/${leadId}/send`, token).send(body);
const makeTemplate = async (over = {}) =>
  (await api('post', '/communications/templates', tokenA).send({ name: `P13b${(seq += 1)}`, channel: 'whatsapp', body: 'Hello {{firstName}}', whatsappTemplateName: 'promo_v1', language: 'en_US', ...over })).body.data;
const liveWhatsapp = (extra = {}) =>
  connect(tokenA, 'whatsapp', { mode: 'live', config: { phoneNumberId: '555', businessAccountId: 'WABA1', dailyLimit: '', ...extra }, credentials: { accessToken: 'tok', appSecret: WA_SECRET } });

/** A Svix-signed call, as Resend makes it. */
const svixPost = (payload, options = {}) => postSvix(app, options.path ?? emailPath, options.secret ?? SVIX_SECRET, payload, options);
const emailEvent = (type, emailId, data = {}) => ({ type, created_at: new Date().toISOString(), data: { email_id: emailId, ...data } });

beforeAll(async () => {
  await Communication.init();
  await MessageTemplate.init();
  await WebhookEvent.init();
  await DeliveryLog.init();
  a = await createCompanyAdmin('p13A');
  b = await createCompanyAdmin('p13B');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
  sourceA = (await api('get', '/settings/lookups', tokenA)).body.data.sources[0].id;
});

afterEach(() => vi.unstubAllGlobals());

describe('template approval status', () => {
  it('starts as unverified for a template that names a WhatsApp template, and is absent otherwise', async () => {
    const named = await makeTemplate();
    expect(named.approval).toEqual({ status: 'unverified', reason: null, checkedAt: null });
    const plain = await makeTemplate({ whatsappTemplateName: undefined });
    expect(plain.approval).toBeNull();
    const mail = (await api('post', '/communications/templates', tokenA).send({ name: `M${(seq += 1)}`, channel: 'email', subject: 'S', body: 'B' })).body.data;
    expect(mail.approval).toBeNull();
  });

  it('blocks a live send of a template that is not approved, with the reason, and sends once it is', async () => {
    await liveWhatsapp();
    const lead = await makeLead(tokenA);
    const t = await makeTemplate();
    const cases = [
      [undefined, /not been checked with WhatsApp yet/],
      ['pending', /not approved this template yet/],
      ['paused', /paused/],
    ];
    for (const [status, text] of cases) {
      await MessageTemplate.updateOne({ _id: t.id }, { $set: { approval: status ? { status } : undefined } });
      const fetchMock = stubFetch();
      const res = await send(tokenA, lead.id, { channel: 'whatsapp', templateId: t.id });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('TEMPLATE_NOT_APPROVED');
      expect(res.body.message).toMatch(text);
      expect(fetchMock).not.toHaveBeenCalled(); // nothing reached Meta, and nothing was recorded
    }
    await MessageTemplate.updateOne({ _id: t.id }, { $set: { approval: { status: 'rejected', reason: 'INVALID_FORMAT' } } });
    expect((await send(tokenA, lead.id, { channel: 'whatsapp', templateId: t.id })).body.message).toContain('rejected this template (INVALID_FORMAT)');
    expect(await Communication.countDocuments({ leadId: lead.id })).toBe(0);

    await MessageTemplate.updateOne({ _id: t.id }, { $set: { approval: { status: 'approved' } } });
    stubFetch(jsonResponse(200, { messages: [{ id: 'wamid.P13B1' }] }));
    expect((await send(tokenA, lead.id, { channel: 'whatsapp', templateId: t.id })).status).toBe(201);
  });

  it('does not hold back templates in simulated mode (nothing is sent)', async () => {
    await connect(tokenA, 'whatsapp', { mode: 'simulated' });
    const lead = await makeLead(tokenA);
    const t = await makeTemplate();
    expect((await send(tokenA, lead.id, { channel: 'whatsapp', templateId: t.id })).body.data.status).toBe('simulated');
  });

  it('asks WhatsApp for the status, saves it, and explains what is missing when it cannot', async () => {
    const t = await makeTemplate();
    await connect(tokenA, 'whatsapp', { mode: 'simulated' });
    const simulated = await api('post', `/communications/templates/${t.id}/check-status`, tokenA);
    expect(simulated.status).toBe(409);
    expect(simulated.body.code).toBe('SIMULATED');

    await liveWhatsapp({ businessAccountId: '' });
    expect((await api('post', `/communications/templates/${t.id}/check-status`, tokenA)).status).toBe(422);

    await liveWhatsapp();
    const fetchMock = stubFetch(jsonResponse(200, { data: [{ name: 'promo_v1', language: 'en_US', status: 'APPROVED' }] }));
    const ok = await api('post', `/communications/templates/${t.id}/check-status`, tokenA);
    expect(ok.status).toBe(200);
    expect(ok.body.data.approval).toMatchObject({ status: 'approved' });
    expect(ok.body.data.approval.checkedAt).toBeTruthy();
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toContain('/WABA1/message_templates?name=promo_v1');
    expect(options.headers.Authorization).toBe('Bearer tok');

    stubFetch(jsonResponse(200, { data: [{ name: 'promo_v1', language: 'en_US', status: 'REJECTED', rejected_reason: 'INCORRECT_CATEGORY' }] }));
    expect((await api('post', `/communications/templates/${t.id}/check-status`, tokenA)).body.data.approval).toMatchObject({ status: 'rejected', reason: 'INCORRECT_CATEGORY' });

    stubFetch(jsonResponse(200, { data: [{ name: 'promo_v1', language: 'hi', status: 'APPROVED' }] })); // wrong language only
    const missing = await api('post', `/communications/templates/${t.id}/check-status`, tokenA);
    expect(missing.status).toBe(502);
    expect(missing.body.message).toContain('no template named "promo_v1" in language "en_US"');

    stubFetch(jsonResponse(400, { error: { message: 'Invalid OAuth access token' } }));
    expect((await api('post', `/communications/templates/${t.id}/check-status`, tokenA)).body.message).toBe('Invalid OAuth access token');

    const plain = await makeTemplate({ whatsappTemplateName: undefined });
    expect((await api('post', `/communications/templates/${plain.id}/check-status`, tokenA)).status).toBe(422);
  });

  it('is only for template managers, and only for the own company', async () => {
    const t = await makeTemplate();
    const agent = await createLimitedUser(a.company, ['lead:view', 'communication:view', 'notification:view'], 'p13agent');
    expect((await api('post', `/communications/templates/${t.id}/check-status`, await loginAs(app, agent))).status).toBe(403);
    expect((await api('post', `/communications/templates/${t.id}/check-status`, tokenB)).status).toBe(404);
  });

  it('goes back to unverified when the WhatsApp template name or language changes, not for other edits', async () => {
    const t = await makeTemplate();
    await MessageTemplate.updateOne({ _id: t.id }, { $set: { approval: { status: 'approved' } } });
    expect((await api('patch', `/communications/templates/${t.id}`, tokenA).send({ body: 'Hello again {{firstName}}' })).body.data.approval.status).toBe('approved');
    expect((await api('patch', `/communications/templates/${t.id}`, tokenA).send({ language: 'hi' })).body.data.approval.status).toBe('unverified');
    await MessageTemplate.updateOne({ _id: t.id }, { $set: { approval: { status: 'approved' } } });
    expect((await api('patch', `/communications/templates/${t.id}`, tokenA).send({ whatsappTemplateName: 'other_v2' })).body.data.approval.status).toBe('unverified');
  });

  it('is updated when Meta reports an approval, rejection or pause through the webhook', async () => {
    const wa = await liveWhatsapp();
    waPath = wa.webhookPath;
    const t = await makeTemplate({ whatsappTemplateName: 'event_v1' });
    const call = (value) => postWhatsapp(app, waPath, WA_SECRET, { entry: [{ changes: [{ field: 'message_template_status_update', value }] }] });
    expect((await call({ event: 'APPROVED', message_template_name: 'event_v1', message_template_language: 'en_US' })).status).toBe(200);
    expect((await MessageTemplate.findById(t.id)).approval).toMatchObject({ status: 'approved' });
    await call({ event: 'REJECTED', message_template_name: 'event_v1', message_template_language: 'en_US', reason: 'ABUSIVE_CONTENT' });
    expect((await MessageTemplate.findById(t.id)).approval).toMatchObject({ status: 'rejected', reason: 'ABUSIVE_CONTENT' });
    await call({ event: 'PAUSED', message_template_name: 'event_v1', message_template_language: 'en_US' });
    expect((await MessageTemplate.findById(t.id)).approval.status).toBe('paused');
    await call({ event: 'APPROVED', message_template_name: 'event_v1', message_template_language: 'hi' }); // another language: not this template
    expect((await MessageTemplate.findById(t.id)).approval.status).toBe('paused');
  });
});

describe('email delivery reports (bounces and complaints)', () => {
  const setupEmail = async () => {
    const email = await connect(tokenA, 'email', { mode: 'live', config: { provider: 'resend', fromEmail: 'sales@acme.test' }, credentials: { apiKey: 're_key', webhookSecret: SVIX_SECRET } });
    emailPath = email.webhookPath;
    return email;
  };
  const sentEmail = async (providerMessageId) => {
    const lead = await makeLead(tokenA);
    const comm = await Communication.create({ companyId: a.company._id, leadId: lead.id, channel: 'email', direction: 'out', subject: 'Hi', body: 'Hello', status: 'sent', providerMessageId, sentBy: a.user._id });
    return { lead, comm };
  };

  it('gives the email provider a webhook address (Resend), but none for SMTP, which reports nothing back', async () => {
    const email = await setupEmail();
    expect(email.webhookPath).toMatch(/^\/api\/v1\/webhooks\/email\/[a-f0-9]{36}$/);
    expect(email.credentials.webhookSecret).toMatchObject({ set: true, source: 'stored' });
    expect(JSON.stringify(email)).not.toContain(SVIX_SECRET);
    const smtp = await api('put', '/integrations/email', tokenA).send({ config: { provider: 'smtp', smtpHost: 'smtp.acme.test' } });
    expect(smtp.body.data.webhookPath).toBeNull();
    await api('put', '/integrations/email', tokenA).send({ config: { provider: 'resend' } });
  });

  it('marks an email delivered only when Resend says so', async () => {
    await setupEmail();
    const { comm } = await sentEmail('em_deliver1');
    expect((await svixPost(emailEvent('email.delivered', 'em_deliver1'))).body).toEqual({ ok: true });
    expect((await Communication.findById(comm._id)).status).toBe('delivered');
    expect(await DeliveryLog.findOne({ providerMessageId: 'em_deliver1' })).toMatchObject({ event: 'delivered', provider: 'resend', source: 'webhook' });
    await svixPost(emailEvent('email.opened', 'em_deliver1')); // events we do not track change nothing
    expect((await Communication.findById(comm._id)).status).toBe('delivered');
  });

  it('records a bounce on the message, in the delivery log, and tells the person who sent it', async () => {
    await setupEmail();
    const { lead, comm } = await sentEmail('em_bounce1');
    await svixPost(emailEvent('email.bounced', 'em_bounce1', { bounce: { type: 'Permanent', message: 'Mailbox does not exist' } }));
    expect(await Communication.findById(comm._id)).toMatchObject({ status: 'bounced', error: 'Permanent: Mailbox does not exist' });
    expect(await DeliveryLog.findOne({ providerMessageId: 'em_bounce1' })).toMatchObject({ event: 'bounced', error: 'Permanent: Mailbox does not exist', leadId: expect.anything() });
    const note = (await api('get', '/notifications', tokenA)).body.data.find((n) => n.type === 'message_failed' && n.title.includes('bounced'));
    expect(note).toMatchObject({ title: 'Email to P13b Lead bounced', body: 'Permanent: Mailbox does not exist', link: { kind: 'lead', id: lead.id } });

    const logs = (await api('get', '/integrations/logs/delivery?failuresOnly=true', tokenA)).body.data;
    expect(logs.some((l) => l.event === 'bounced' && l.providerMessageId === 'em_bounce1')).toBe(true);
    const thread = (await api('get', `/communications?leadId=${lead.id}`, tokenA)).body.data[0];
    expect(thread).toMatchObject({ status: 'bounced' });
  });

  it('a spam complaint withdraws email consent, so no further email can be sent', async () => {
    await setupEmail();
    const { lead } = await sentEmail('em_spam1');
    await svixPost(emailEvent('email.complained', 'em_spam1'));
    expect((await Lead.findById(lead.id)).consent.email.status).toBe('withdrawn');
    const blocked = await send(tokenA, lead.id, { channel: 'email', subject: 'Again', text: 'Hi' });
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('CONSENT_WITHDRAWN');
    const note = (await api('get', '/notifications', tokenA)).body.data.find((n) => n.title.includes('marked your email as spam'));
    expect(note).toBeTruthy();
  });

  it('refuses a bad signature, a wrong secret, an old timestamp and an unsigned call, and shows them as rejected', async () => {
    await setupEmail();
    const payload = emailEvent('email.delivered', 'em_x');
    expect((await svixPost(payload, { signature: 'v1,AAAA' })).status).toBe(401);
    expect((await svixPost(payload, { secret: `whsec_${Buffer.from('other-key').toString('base64')}` })).status).toBe(401);
    const old = await svixPost(payload, { timestamp: Math.floor(Date.now() / 1000) - 3600 });
    expect(old.status).toBe(401);
    expect(old.body.message).toContain('Stale or invalid timestamp');
    expect((await request(app).post(emailPath).set('Content-Type', 'application/json').send(JSON.stringify(payload))).status).toBe(401);

    const rejected = (await api('get', '/integrations/logs/webhooks?provider=email&result=rejected', tokenA)).body.data;
    expect(rejected.length).toBeGreaterThanOrEqual(4);
  });

  it('ignores the same delivery id a second time (Resend retries) and counts it', async () => {
    await setupEmail();
    const { comm } = await sentEmail('em_dup1');
    const id = 'msg_fixed_dup';
    expect((await svixPost(emailEvent('email.bounced', 'em_dup1', { bounce: { message: 'x' } }), { id })).body).toEqual({ ok: true });
    const again = await svixPost(emailEvent('email.bounced', 'em_dup1', { bounce: { message: 'x' } }), { id });
    expect(again.body).toEqual({ ok: true, duplicate: true });
    expect(await DeliveryLog.countDocuments({ providerMessageId: 'em_dup1', event: 'bounced' })).toBe(1);
    expect(await WebhookEvent.findOne({ provider: 'email', eventId: new RegExp(`${id}$`) })).toMatchObject({ result: 'processed', duplicates: 1 });
    expect((await Communication.findById(comm._id)).status).toBe('bounced');
  });

  it('refuses everything when no signing secret is saved, and when the integration is not connected', async () => {
    const lone = await createCompanyAdmin('p13C');
    const tokenC = await loginAs(app, lone);
    await api('get', '/settings/lookups', tokenC);
    const email = await connect(tokenC, 'email', { mode: 'live', config: { provider: 'resend', fromEmail: 'a@b.co' }, credentials: { apiKey: 'k' } });
    const noSecret = await svixPost(emailEvent('email.delivered', 'em_y'), { path: email.webhookPath });
    expect(noSecret.status).toBe(401);
    expect(noSecret.body.message).toContain('no webhook signing secret');
    await api('post', '/integrations/email/disconnect', tokenC);
    expect((await svixPost(emailEvent('email.delivered', 'em_y'), { path: email.webhookPath })).status).toBe(403);
  });

  it('only changes messages of the company whose webhook address was called', async () => {
    await setupEmail();
    const other = await connect(tokenB, 'email', { mode: 'live', config: { provider: 'resend', fromEmail: 'b@b.co' }, credentials: { apiKey: 'k', webhookSecret: SVIX_SECRET } });
    const { comm } = await sentEmail('em_iso1');
    await svixPost(emailEvent('email.bounced', 'em_iso1', { bounce: { message: 'x' } }), { path: other.webhookPath });
    expect((await Communication.findById(comm._id)).status).toBe('sent');
  });
});

describe('notification preferences', () => {
  it('lists every group, all on by default, with the locked one marked', async () => {
    const prefs = (await api('get', '/notifications/preferences', tokenA)).body.data;
    expect(prefs.map((p) => p.key)).toEqual(['lead_assignment', 'follow_up_due', 'follow_up_overdue', 'site_visits', 'bookings', 'payment_overdue', 'incoming_messages', 'message_problems', 'campaigns', 'automation', 'account']);
    expect(prefs.every((p) => p.enabled)).toBe(true);
    expect(prefs.find((p) => p.key === 'account').locked).toBe(true);
    expect(prefs.find((p) => p.key === 'incoming_messages').label).toBe('Incoming messages (WhatsApp and email)');
  });

  it('stops notifications of a switched-off group, keeps the others, and switches back on', async () => {
    const user = await createLimitedUser(a.company, ['notification:view'], 'prefuser');
    const token = await loginAs(app, user);
    const push = (type, title) => notify({ companyId: a.company._id, userId: user.user._id, type, title });
    const titles = async () => (await api('get', '/notifications', token)).body.data.map((n) => n.title);

    const off = await api('put', '/notifications/preferences', token).send({ groups: { payment_overdue: false, incoming_messages: false } });
    expect(off.body.data.filter((p) => !p.enabled).map((p) => p.key).sort()).toEqual(['incoming_messages', 'payment_overdue']);
    const kept = await push('payment_overdue', 'Payment overdue: off');
    expect(kept).toEqual({ suppressed: true }); // not null: callers read null as "could not be saved"
    await push('message_received', 'WhatsApp: off');
    await push('lead_assigned', 'Lead: on');
    await push('system', 'System: always');
    expect((await titles()).sort()).toEqual(['Lead: on', 'System: always']);

    const back = await api('put', '/notifications/preferences', token).send({ groups: { payment_overdue: true } });
    expect(back.body.data.find((p) => p.key === 'payment_overdue').enabled).toBe(true);
    expect(back.body.data.find((p) => p.key === 'incoming_messages').enabled).toBe(false); // untouched
    await push('payment_overdue', 'Payment overdue: on again');
    expect(await titles()).toContain('Payment overdue: on again');
  });

  it('is personal: one person switching a group off does not affect a colleague', async () => {
    const one = await createLimitedUser(a.company, ['notification:view'], 'prefone');
    const two = await createLimitedUser(a.company, ['notification:view'], 'preftwo');
    await api('put', '/notifications/preferences', await loginAs(app, one)).send({ groups: { bookings: false } });
    expect(await notify({ companyId: a.company._id, userId: two.user._id, type: 'booking_event', title: 'Booking for two' })).toHaveProperty('_id');
    expect((await api('get', '/notifications/preferences', await loginAs(app, two))).body.data.every((p) => p.enabled)).toBe(true);
  });

  it('refuses unknown groups, switching off the locked group, and empty or malformed bodies', async () => {
    const unknown = await api('put', '/notifications/preferences', tokenA).send({ groups: { nope: false } });
    expect(unknown.status).toBe(422);
    const locked = await api('put', '/notifications/preferences', tokenA).send({ groups: { account: false } });
    expect(locked.status).toBe(422);
    expect(locked.body.details[0].message).toContain('cannot be switched off');
    expect((await api('put', '/notifications/preferences', tokenA).send({ groups: {} })).status).toBe(422);
    expect((await api('put', '/notifications/preferences', tokenA).send({ groups: { bookings: 'no' } })).status).toBe(422);
    expect((await api('get', '/notifications/preferences', tokenA)).body.data.every((p) => p.enabled)).toBe(true); // nothing was saved
  });

  it('needs a login and the notification permission', async () => {
    expect((await request(app).get('/api/v1/notifications/preferences')).status).toBe(401);
    const none = await createLimitedUser(a.company, ['lead:view'], 'prefnone');
    expect((await api('get', '/notifications/preferences', await loginAs(app, none))).status).toBe(403);
  });
});
