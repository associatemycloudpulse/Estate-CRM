import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { AuditLog } from '../src/modules/audit-logs/audit-log.model.js';
import { Communication } from '../src/modules/communications/communication.model.js';
import { MessageTemplate } from '../src/modules/communications/message-template.model.js';
import { LeadActivity } from '../src/modules/leads/lead-activity.model.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';
import { apiFor, jsonResponse, phoneNumbers, stubFetch } from './helpers/comms.js';

const app = createApp();
const api = apiFor(app);
const AGENT = ['lead:view', 'lead:create', 'lead:update', 'communication:view', 'communication:send', 'notification:view'];

let seq = 0;
const phone = phoneNumbers();

let a;
let b;
let tokenA;
let tokenB;
let sourceA;

const makeLead = async (token, over = {}) =>
  (await api('post', '/leads', token).send({ name: 'Riya Sharma', phone: phone(), email: `riya${seq}@example.com`, sourceId: sourceA, ...over })).body.data;
const connect = async (provider, settings) => {
  await api('put', `/integrations/${provider}`, tokenA).send(settings);
  const res = await api('post', `/integrations/${provider}/test`, tokenA);
  expect(res.body.data.status).toBe('connected');
};
const send = (token, leadId, body) => api('post', `/communications/leads/${leadId}/send`, token).send(body);
const template = async (over = {}) =>
  (await api('post', '/communications/templates', tokenA).send({ name: `T${(seq += 1)}`, channel: 'whatsapp', body: 'Hi {{firstName}}, this is {{agent}} from {{company}}.', ...over })).body.data;

beforeAll(async () => {
  await Communication.init();
  await MessageTemplate.init();
  a = await createCompanyAdmin('comA');
  b = await createCompanyAdmin('comB');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
  sourceA = (await api('get', '/settings/lookups', tokenA)).body.data.sources[0].id;
});

afterEach(() => vi.unstubAllGlobals());

describe('templates', () => {
  it('creates, lists, edits and deletes templates', async () => {
    const created = await api('post', '/communications/templates', tokenA).send({ name: 'Welcome', channel: 'whatsapp', body: 'Hello {{name}}' });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ name: 'Welcome', channel: 'whatsapp', active: true, language: 'en', subject: null });
    const email = await api('post', '/communications/templates', tokenA).send({ name: 'Brochure', channel: 'email', subject: 'Brochure for {{name}}', body: 'Attached.' });
    expect(email.status).toBe(201);

    expect((await api('get', '/communications/templates', tokenA)).body.data.map((t) => t.name)).toEqual(expect.arrayContaining(['Welcome', 'Brochure']));
    expect((await api('get', '/communications/templates?channel=email', tokenA)).body.data.every((t) => t.channel === 'email')).toBe(true);

    const edited = await api('patch', `/communications/templates/${created.body.data.id}`, tokenA).send({ body: 'Hi {{firstName}}', active: false });
    expect(edited.body.data).toMatchObject({ body: 'Hi {{firstName}}', active: false });
    expect((await api('get', '/communications/templates?active=false', tokenA)).body.data.map((t) => t.name)).toContain('Welcome');
    expect((await api('delete', `/communications/templates/${created.body.data.id}`, tokenA)).status).toBe(200);
    expect((await api('patch', `/communications/templates/${created.body.data.id}`, tokenA).send({ body: 'x' })).status).toBe(404);
  });

  it('rejects unknown placeholders, missing email subjects, duplicates and channel changes', async () => {
    const typo = await api('post', '/communications/templates', tokenA).send({ name: 'Typo', channel: 'whatsapp', body: 'Hi {{nmae}}' });
    expect(typo.status).toBe(422);
    expect(JSON.stringify(typo.body)).toContain('{{nmae}}');
    expect((await api('post', '/communications/templates', tokenA).send({ name: 'NoSubject', channel: 'email', body: 'x' })).status).toBe(422);
    expect((await api('post', '/communications/templates', tokenA).send({ name: 'Brochure', channel: 'email', subject: 's', body: 'x' })).status).toBe(409);
    const t = await template();
    expect((await api('patch', `/communications/templates/${t.id}`, tokenA).send({ channel: 'email' })).status).toBe(422);
    expect((await api('post', '/communications/templates', tokenA).send({ name: 'x', channel: 'whatsapp', body: 'y' })).status).toBe(422); // name too short
  });

  it('keeps companies apart and enforces permissions', async () => {
    const t = await template();
    expect((await api('patch', `/communications/templates/${t.id}`, tokenB).send({ body: 'x' })).status).toBe(404);
    expect((await api('get', '/communications/templates', tokenB)).body.data.find((x) => x.id === t.id)).toBeUndefined();
    const agent = await createLimitedUser(a.company, AGENT, 'comagent');
    const tAgent = await loginAs(app, agent);
    expect((await api('get', '/communications/templates', tAgent)).status).toBe(200);
    expect((await api('post', '/communications/templates', tAgent).send({ name: 'Mine', channel: 'whatsapp', body: 'x' })).status).toBe(403);
    expect((await api('delete', `/communications/templates/${t.id}`, tAgent)).status).toBe(403);
    expect((await request(app).get('/api/v1/communications/templates')).status).toBe(401);
  });
});

describe('sending (simulated mode)', () => {
  it('refuses to send until the channel is connected', async () => {
    const lead = await makeLead(tokenA);
    const res = await send(tokenA, lead.id, { channel: 'whatsapp', text: 'Hello' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('NOT_CONNECTED');
  });

  it('sends a template with placeholders filled, and records history, timeline, last-contacted and audit', async () => {
    await connect('whatsapp', { mode: 'simulated' });
    const lead = await makeLead(tokenA);
    const t = await template();
    const res = await send(tokenA, lead.id, { channel: 'whatsapp', templateId: t.id });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ channel: 'whatsapp', direction: 'out', status: 'simulated', simulated: true, sentByName: 'Test Admin', body: 'Hi Riya, this is Test Admin from Test Co comA.', templateId: t.id });

    const stored = await Communication.findById(res.body.data.id);
    expect(stored.providerMessageId).toBeUndefined(); // nothing was sent, so there is no provider id and no fake delivery
    expect(stored).toMatchObject({ provider: 'simulated', attempts: 1 });
    expect((await Lead.findById(lead.id)).lastContactedAt).toBeFalsy(); // the customer was not contacted
    expect(await LeadActivity.countDocuments({ leadId: lead.id, type: 'message' })).toBe(1);
    expect(await AuditLog.countDocuments({ companyId: a.company._id, action: 'communication.send', entityId: lead.id })).toBe(1);

    const history = await api('get', `/communications?leadId=${lead.id}`, tokenA);
    expect(history.body.data).toHaveLength(1);
    expect(history.body.meta.total).toBe(1);
  });

  it('sends free text unchanged (placeholders are not expanded in typed text)', async () => {
    const lead = await makeLead(tokenA);
    const res = await send(tokenA, lead.id, { channel: 'whatsapp', text: 'Call me {{name}}' });
    expect(res.body.data.body).toBe('Call me {{name}}');
  });

  it('sends email with a subject and rejects missing subject or address', async () => {
    await connect('email', { mode: 'simulated' });
    const lead = await makeLead(tokenA);
    const ok = await send(tokenA, lead.id, { channel: 'email', subject: 'Brochure', text: 'See attached.' });
    expect(ok.body.data).toMatchObject({ channel: 'email', subject: 'Brochure', status: 'simulated' });
    expect((await send(tokenA, lead.id, { channel: 'email', text: 'No subject' })).status).toBe(422);
    const noEmail = await makeLead(tokenA, { email: undefined });
    expect((await send(tokenA, noEmail.id, { channel: 'email', subject: 's', text: 'x' })).status).toBe(422);
    const emailTemplate = await template({ channel: 'email', subject: 'Hello {{firstName}}', body: 'Body {{name}}' });
    const viaTemplate = await send(tokenA, lead.id, { channel: 'email', templateId: emailTemplate.id });
    expect(viaTemplate.body.data).toMatchObject({ subject: 'Hello Riya', body: 'Body Riya Sharma' });
  });

  it('validates the request shape', async () => {
    const lead = await makeLead(tokenA);
    const t = await template();
    expect((await send(tokenA, lead.id, { channel: 'whatsapp' })).status).toBe(422); // neither
    expect((await send(tokenA, lead.id, { channel: 'whatsapp', text: 'x', templateId: t.id })).status).toBe(422); // both
    expect((await send(tokenA, lead.id, { channel: 'sms', text: 'x' })).status).toBe(422);
    expect((await send(tokenA, lead.id, { channel: 'whatsapp', text: '   ' })).status).toBe(422);
    expect((await send(tokenA, 'nope', { channel: 'whatsapp', text: 'x' })).status).toBe(422);
  });

  it('refuses inactive, wrong-channel and unknown templates', async () => {
    const lead = await makeLead(tokenA);
    const off = await template();
    await api('patch', `/communications/templates/${off.id}`, tokenA).send({ active: false });
    expect((await send(tokenA, lead.id, { channel: 'whatsapp', templateId: off.id })).status).toBe(422);
    const mail = await template({ channel: 'email', subject: 's', body: 'x' });
    expect((await send(tokenA, lead.id, { channel: 'whatsapp', templateId: mail.id })).status).toBe(422);
    expect((await send(tokenA, lead.id, { channel: 'whatsapp', templateId: 'a'.repeat(24) })).status).toBe(404);
  });

  it('respects consent withdrawal and archived leads', async () => {
    const lead = await makeLead(tokenA);
    await Lead.updateOne({ _id: lead.id }, { $set: { 'consent.whatsapp.status': 'withdrawn' } });
    const res = await send(tokenA, lead.id, { channel: 'whatsapp', text: 'Hi' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('CONSENT_WITHDRAWN');
    expect((await send(tokenA, lead.id, { channel: 'email', subject: 's', text: 'Hi' })).status).toBe(201); // only WhatsApp was withdrawn

    const archived = await makeLead(tokenA);
    await api('post', `/leads/${archived.id}/archive`, tokenA);
    expect((await send(tokenA, archived.id, { channel: 'whatsapp', text: 'Hi' })).body.code).toBe('ARCHIVED');
  });

  it('applies lead visibility and permissions', async () => {
    const owner = await createLimitedUser(a.company, AGENT, 'comowner');
    const other = await createLimitedUser(a.company, AGENT, 'comother');
    const tOwner = await loginAs(app, owner);
    const tOther = await loginAs(app, other);
    const mine = await makeLead(tOwner);
    expect((await send(tOwner, mine.id, { channel: 'whatsapp', text: 'Hi' })).status).toBe(201);
    expect((await send(tOther, mine.id, { channel: 'whatsapp', text: 'Hi' })).status).toBe(404); // not their lead
    expect((await api('get', `/communications?leadId=${mine.id}`, tOther)).status).toBe(404);
    expect((await send(tokenB, mine.id, { channel: 'whatsapp', text: 'Hi' })).status).toBe(404); // other company

    const viewer = await createLimitedUser(a.company, ['lead:view', 'communication:view'], 'comviewer', { dataScope: 'company' });
    const tViewer = await loginAs(app, viewer);
    expect((await api('get', `/communications?leadId=${mine.id}`, tViewer)).status).toBe(200);
    expect((await send(tViewer, mine.id, { channel: 'whatsapp', text: 'Hi' })).status).toBe(403);
    const none = await createLimitedUser(a.company, ['lead:view'], 'comnone', { dataScope: 'company' });
    expect((await api('get', `/communications?leadId=${mine.id}`, await loginAs(app, none))).status).toBe(403);
  });
});

describe('sending (live mode)', () => {
  it('WhatsApp free text needs a customer message in the last 24 hours', async () => {
    stubFetch(jsonResponse(200));
    await connect('whatsapp', { mode: 'live', config: { phoneNumberId: '555' }, credentials: { accessToken: 'tok', appSecret: 'sec' } });
    const lead = await makeLead(tokenA);

    const fetchMock = stubFetch();
    const closed = await send(tokenA, lead.id, { channel: 'whatsapp', text: 'Hi there' });
    expect(closed.status).toBe(409);
    expect(closed.body.code).toBe('WINDOW_CLOSED');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await Communication.countDocuments({ leadId: lead.id })).toBe(0); // nothing recorded for a refused send

    await Communication.create({ companyId: a.company._id, leadId: lead.id, channel: 'whatsapp', direction: 'in', body: 'Is it available?', status: 'received' });
    const fetchOpen = stubFetch(jsonResponse(200, { messages: [{ id: 'wamid.ABC' }] }));
    const open = await send(tokenA, lead.id, { channel: 'whatsapp', text: 'Yes, it is.' });
    expect(open.status).toBe(201);
    const [url, options] = fetchOpen.mock.calls[0];
    expect(url).toContain('/555/messages');
    expect(options.headers.Authorization).toBe('Bearer tok');
    const sent = JSON.parse(options.body);
    expect(sent).toMatchObject({ messaging_product: 'whatsapp', type: 'text', text: { body: 'Yes, it is.' } });
    expect(sent.to).toMatch(/^91\d{10}$/); // digits only, no "+"
    expect((await Communication.findById(open.body.data.id)).providerMessageId).toBe('wamid.ABC');
  });

  it('an old customer message (over 24 hours) does not reopen the window', async () => {
    const lead = await makeLead(tokenA);
    const old = await Communication.create({ companyId: a.company._id, leadId: lead.id, channel: 'whatsapp', direction: 'in', body: 'Hi', status: 'received' });
    await Communication.collection.updateOne({ _id: old._id }, { $set: { createdAt: new Date(Date.now() - 25 * 3_600_000) } });
    expect((await send(tokenA, lead.id, { channel: 'whatsapp', text: 'Hello again' })).body.code).toBe('WINDOW_CLOSED');
  });

  it('an approved template can start a conversation, with ordered parameters', async () => {
    const lead = await makeLead(tokenA);
    const t = await template({ body: 'Hello {{firstName}}, {{agent}} here.', whatsappTemplateName: 'welcome_v1', language: 'en_US' });
    await MessageTemplate.updateOne({ _id: t.id }, { $set: { approval: { status: 'approved' } } }); // WhatsApp approved it
    const fetchMock = stubFetch(jsonResponse(200, { messages: [{ id: 'wamid.TPL' }] }));
    const res = await send(tokenA, lead.id, { channel: 'whatsapp', templateId: t.id });
    expect(res.status).toBe(201);
    const payload = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(payload.type).toBe('template');
    expect(payload.template).toEqual({
      name: 'welcome_v1',
      language: { code: 'en_US' },
      components: [{ type: 'body', parameters: [{ type: 'text', text: 'Riya' }, { type: 'text', text: 'Test Admin' }] }],
    });
  });

  it('a provider failure returns 502, stores the failed attempt and does not touch last-contacted', async () => {
    const lead = await makeLead(tokenA);
    await Communication.create({ companyId: a.company._id, leadId: lead.id, channel: 'whatsapp', direction: 'in', body: 'Hi', status: 'received' });
    stubFetch(jsonResponse(400, { error: { message: 'Recipient phone number not in allowed list' } }));
    const res = await send(tokenA, lead.id, { channel: 'whatsapp', text: 'Hello' });
    expect(res.status).toBe(502);
    expect(res.body.code).toBe('SEND_FAILED');
    expect(res.body.message).toContain('Recipient phone number not in allowed list');
    const failed = await Communication.findById(res.body.details.communicationId);
    expect(failed).toMatchObject({ status: 'failed', error: 'Recipient phone number not in allowed list' });
    expect((await Lead.findById(lead.id)).lastContactedAt).toBeFalsy();
    expect(await LeadActivity.countDocuments({ leadId: lead.id, type: 'message' })).toBe(0);
    expect(await AuditLog.countDocuments({ entityId: lead.id, action: 'communication.failed' })).toBe(1);
  });

  it('reports network failures and a missing message id', async () => {
    const lead = await makeLead(tokenA);
    await Communication.create({ companyId: a.company._id, leadId: lead.id, channel: 'whatsapp', direction: 'in', body: 'Hi', status: 'received' });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNRESET')));
    const dropped = await send(tokenA, lead.id, { channel: 'whatsapp', text: 'Hello' }); // the connection dropped: it may have been sent, so it waits for WhatsApp to confirm
    expect(dropped.status).toBe(201);
    expect(dropped.body.data).toMatchObject({ status: 'queued', unconfirmed: true });
    expect(dropped.body.data.error).toContain('Could not reach the provider (ECONNRESET)');
    stubFetch(jsonResponse(200, {}));
    expect((await send(tokenA, lead.id, { channel: 'whatsapp', text: 'Hello' })).body.message).toContain('returned no message id');
  });

  it('email goes through the email provider with from, to, subject and text', async () => {
    stubFetch(jsonResponse(200));
    await connect('email', { mode: 'live', config: { fromEmail: 'sales@acme.test', fromName: 'Acme Realty' }, credentials: { apiKey: 're_key' } });
    const lead = await makeLead(tokenA, { email: 'buyer@example.com' });
    const fetchMock = stubFetch(jsonResponse(200, { id: 'email_123' }));
    const res = await send(tokenA, lead.id, { channel: 'email', subject: 'Your brochure', text: 'Attached.' });
    expect(res.status).toBe(201);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.resend.com/emails');
    expect(options.headers.Authorization).toBe('Bearer re_key');
    expect(JSON.parse(options.body)).toEqual({ from: 'Acme Realty <sales@acme.test>', to: ['buyer@example.com'], subject: 'Your brochure', text: 'Attached.' });
    expect((await Communication.findById(res.body.data.id)).providerMessageId).toBe('email_123');
  });
});

describe('history and inbox', () => {
  // The live-mode tests above leave WhatsApp in live mode; these tests need plain simulated sends.
  beforeAll(() => connect('whatsapp', { mode: 'simulated' }));

  it('lists history newest first with pagination', async () => {
    const lead = await makeLead(tokenA);
    for (let i = 1; i <= 3; i += 1) await send(tokenA, lead.id, { channel: 'whatsapp', text: `Message ${i}` });
    const page = await api('get', `/communications?leadId=${lead.id}&limit=2`, tokenA);
    expect(page.body.data.map((m) => m.body)).toEqual(['Message 3', 'Message 2']);
    expect(page.body.meta).toMatchObject({ total: 3, totalPages: 2, hasNext: true });
    expect((await api('get', '/communications', tokenA)).status).toBe(422); // leadId is required
  });

  it('inbox shows each conversation once with its unread count, and opening it marks messages read', async () => {
    const lead = await makeLead(tokenA, { name: 'Inbox Person' });
    await send(tokenA, lead.id, { channel: 'whatsapp', text: 'Hello Inbox Person' });
    await Communication.create({ companyId: a.company._id, leadId: lead.id, channel: 'whatsapp', direction: 'in', body: 'First reply', status: 'received' });
    await Communication.create({ companyId: a.company._id, leadId: lead.id, channel: 'whatsapp', direction: 'in', body: 'Second reply', status: 'received' });

    let row = (await api('get', '/communications/inbox', tokenA)).body.data.find((r) => r.leadId === lead.id);
    expect(row).toMatchObject({ leadName: 'Inbox Person', unread: 2, last: { body: 'Second reply', direction: 'in' } });
    expect((await api('get', '/communications/inbox', tokenA)).body.data.filter((r) => r.leadId === lead.id)).toHaveLength(1);

    expect((await api('post', `/communications/leads/${lead.id}/read`, tokenA)).body.data.marked).toBe(2);
    row = (await api('get', '/communications/inbox', tokenA)).body.data.find((r) => r.leadId === lead.id);
    expect(row.unread).toBe(0);
    expect((await api('post', `/communications/leads/${lead.id}/read`, tokenA)).body.data.marked).toBe(0); // nothing left to mark
    const read = (await api('get', `/communications?leadId=${lead.id}`, tokenA)).body.data;
    expect(read.every((m) => m.read)).toBe(true);
  });

  it('inbox only shows conversations of leads the user can see', async () => {
    const owner = await createLimitedUser(a.company, AGENT, 'inboxowner');
    const stranger = await createLimitedUser(a.company, AGENT, 'inboxstranger');
    const tOwner = await loginAs(app, owner);
    const lead = await makeLead(tOwner, { name: 'Private Lead' });
    await send(tOwner, lead.id, { channel: 'whatsapp', text: 'Hi' });
    expect((await api('get', '/communications/inbox', tOwner)).body.data.some((r) => r.leadId === lead.id)).toBe(true);
    expect((await api('get', '/communications/inbox', await loginAs(app, stranger))).body.data.some((r) => r.leadId === lead.id)).toBe(false);
    expect((await api('get', '/communications/inbox', tokenB)).body.data).toEqual([]);
    expect((await api('post', `/communications/leads/${lead.id}/read`, await loginAs(app, stranger))).status).toBe(404);
  });
});
