import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { Campaign } from '../src/modules/campaigns/campaign.model.js';
import { runCampaignPass } from '../src/modules/campaigns/campaign-runner.service.js';
import { Communication } from '../src/modules/communications/communication.model.js';
import { Conversation } from '../src/modules/communications/conversation.model.js';
import { createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';
import { acceptingFetch, apiFor, jsonResponse, phoneNumbers } from './helpers/comms.js';

const app = createApp();
const api = apiFor(app);

let seq = 0;
const phone = phoneNumbers();

let a;
let b;
let tokenA;
let tokenB;
let sourceA;

const makeLead = async (over = {}) =>
  (await api('post', '/leads', tokenA).send({ name: 'Part Fourteen', phone: phone(), email: `p14${(seq += 1)}@example.com`, sourceId: sourceA, ...over })).body.data;
const email = async (mode) => {
  const live = { mode: 'live', config: { provider: 'resend', fromEmail: 'sales@acme.test' }, credentials: { apiKey: 're_key' } };
  expect((await api('put', '/integrations/email', tokenA).send(mode === 'live' ? live : { mode })).status).toBe(200);
  if (mode === 'live') vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(200, { data: [] })));
  expect((await api('post', '/integrations/email/test', tokenA)).body.data.status).toBe('connected');
  vi.unstubAllGlobals();
};
const upload = (leadId, name, content, token = tokenA) => api('post', `/leads/${leadId}/attachments`, token).attach('file', Buffer.from(content), { filename: name, contentType: 'application/pdf' });

beforeAll(async () => {
  await Communication.init();
  await Conversation.init();
  a = await createCompanyAdmin('p14cA');
  b = await createCompanyAdmin('p14cB');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
  sourceA = (await api('get', '/settings/lookups', tokenA)).body.data.sources[0].id;
});

afterEach(() => vi.unstubAllGlobals());

describe('email templates with HTML', () => {
  it('stores a cleaned design for email only, and checks placeholders inside it', async () => {
    const res = await api('post', '/communications/templates', tokenA).send({
      name: `Design${(seq += 1)}`,
      channel: 'email',
      subject: 'Hello {{firstName}}',
      body: 'Hello {{firstName}}',
      bodyHtml: '<h1 onclick="x()">Hello {{firstName}}</h1><script>alert(1)</script>',
      editor: 'html',
    });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ bodyHtml: '<h1>Hello {{firstName}}</h1>', editor: 'html' });

    const typo = await api('post', '/communications/templates', tokenA).send({ name: `Typo${(seq += 1)}`, channel: 'email', subject: 'S', body: 'ok', bodyHtml: '<p>{{nmae}}</p>' });
    expect(typo.status).toBe(422);

    const whatsapp = await api('post', '/communications/templates', tokenA).send({ name: `Wa${(seq += 1)}`, channel: 'whatsapp', body: 'Hi', bodyHtml: '<p>ignored</p>', editor: 'html' });
    expect(whatsapp.body.data).toMatchObject({ bodyHtml: '', editor: 'text' });

    const edited = await api('patch', `/communications/templates/${res.body.data.id}`, tokenA).send({ bodyHtml: '<p onmouseover="x()">Edited {{name}}</p>' });
    expect(edited.body.data.bodyHtml).toBe('<p>Edited {{name}}</p>');
  });

  it('sends the HTML part with values escaped, next to the text part', async () => {
    await email('live');
    const lead = await makeLead({ name: '<b>Bold</b> & Co' });
    const t = (await api('post', '/communications/templates', tokenA).send({ name: `Send${(seq += 1)}`, channel: 'email', subject: 'Hi {{firstName}}', body: 'Hi {{name}}', bodyHtml: '<p>Hi {{name}}</p>' })).body.data;
    const fetchMock = acceptingFetch();
    const res = await api('post', `/communications/leads/${lead.id}/send`, tokenA).send({ channel: 'email', templateId: t.id });
    expect(res.status).toBe(201);
    expect(res.body.data.hasHtml).toBe(true);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.html).toBe('<p>Hi &lt;b&gt;Bold&lt;/b&gt; &amp; Co</p>');
    expect(body.text).toBe('Hi <b>Bold</b> & Co');
    await email('simulated');
  });
});

describe('email attachments', () => {
  it('sends files from the lead with the email, and refuses them anywhere else', async () => {
    await email('live');
    const lead = await makeLead();
    const other = await makeLead();
    const file = (await upload(lead.id, 'brochure.pdf', '%PDF-1.4 brochure')).body.data;
    const foreign = (await upload(other.id, 'other.pdf', '%PDF-1.4 other')).body.data;
    expect(file.id).toBeTruthy();

    const fetchMock = acceptingFetch();
    const sent = await api('post', `/communications/leads/${lead.id}/send`, tokenA).send({ channel: 'email', subject: 'Brochure', text: 'Attached.', attachmentIds: [file.id] });
    expect(sent.status).toBe(201);
    expect(sent.body.data.attachments).toEqual([{ name: 'brochure.pdf', mime: 'application/pdf', size: 17, stored: true }]);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.attachments).toEqual([{ filename: 'brochure.pdf', content: Buffer.from('%PDF-1.4 brochure').toString('base64') }]);

    const notMine = await api('post', `/communications/leads/${lead.id}/send`, tokenA).send({ channel: 'email', subject: 'S', text: 'T', attachmentIds: [foreign.id] });
    expect(notMine.status).toBe(422);
    expect(notMine.body.details[0].message).toMatch(/does not belong to this lead/);
    await api('put', '/integrations/whatsapp', tokenA).send({ mode: 'simulated' });
    await api('post', '/integrations/whatsapp/test', tokenA);
    // WhatsApp takes one file with a caption, in a normal message; a template message cannot carry one.
    const template = (await api('post', '/communications/templates', tokenA).send({ name: `Wa${(seq += 1)}`, channel: 'whatsapp', body: 'Hi' })).body.data;
    const wa = await api('post', `/communications/leads/${lead.id}/send`, tokenA).send({ channel: 'whatsapp', templateId: template.id, attachmentIds: [file.id] });
    expect(wa.status).toBe(422);
    expect(wa.body.details[0].message).toMatch(/template message cannot carry a file/);
    expect((await api('post', `/communications/leads/${lead.id}/send`, tokenA).send({ channel: 'email', subject: 'S', text: 'T', attachmentIds: ['0'.repeat(24)] })).status).toBe(422);
    expect(await Communication.countDocuments({ leadId: lead.id })).toBe(1); // the refused ones recorded nothing
    await email('simulated');
  });
});

describe('moving a conversation to the right lead', () => {
  const message = (lead, over = {}) => Communication.create({ companyId: a.company._id, leadId: lead.id, channel: 'whatsapp', direction: 'in', body: 'Hello', status: 'received', ...over });

  it('moves every message, reopens the conversation, records it on both leads, and keeps the other lead', async () => {
    const stranger = await makeLead({ name: 'WhatsApp Stranger' });
    const real = await makeLead({ name: 'Real Customer' });
    await message(stranger, { body: 'First' });
    await message(stranger, { body: 'Second' });
    await message(real, { body: 'Earlier chat' });
    await api('patch', `/communications/leads/${stranger.id}/status`, tokenA).send({ status: 'resolved' });

    const res = await api('post', `/communications/leads/${stranger.id}/relink`, tokenA).send({ targetLeadId: real.id });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ moved: 2, fromLeadId: stranger.id, toLeadId: real.id });
    expect(await Communication.countDocuments({ leadId: stranger.id })).toBe(0);
    expect((await Communication.find({ leadId: real.id })).map((m) => m.body).sort()).toEqual(['Earlier chat', 'First', 'Second']);
    expect(await Conversation.countDocuments({ leadId: stranger.id })).toBe(0);
    expect((await api('get', `/leads/${stranger.id}`, tokenA)).status).toBe(200); // the emptied lead is not deleted
    const timeline = (await api('get', `/leads/${real.id}/activities`, tokenA)).body.data.map((x) => x.summary);
    expect(timeline.some((s) => /2 message\(s\) moved from/.test(s))).toBe(true);
    const inbox = (await api('get', '/communications/inbox?q=Real Customer', tokenA)).body.data;
    expect(inbox).toHaveLength(1);
    expect(inbox[0]).toMatchObject({ status: 'open', leadId: real.id });
  });

  it('refuses the same lead, another company’s lead, an archived lead, and a user who cannot update leads', async () => {
    const one = await makeLead();
    const two = await makeLead();
    await message(one);
    expect((await api('post', `/communications/leads/${one.id}/relink`, tokenA).send({ targetLeadId: one.id })).status).toBe(422);
    const foreign = (await api('post', '/leads', tokenB).send({ name: 'Foreign', phone: phone(), sourceId: (await api('get', '/settings/lookups', tokenB)).body.data.sources[0].id })).body.data;
    expect((await api('post', `/communications/leads/${one.id}/relink`, tokenA).send({ targetLeadId: foreign.id })).status).toBe(404);
    const noUpdate = await createLimitedUser(a.company, ['communication:view', 'communication:send', 'lead:view'], 'p14nolead', { dataScope: 'company' });
    expect((await api('post', `/communications/leads/${one.id}/relink`, await loginAs(app, noUpdate)).send({ targetLeadId: two.id })).status).toBe(403);
    await api('post', `/leads/${two.id}/archive`, tokenA);
    const archived = await api('post', `/communications/leads/${one.id}/relink`, tokenA).send({ targetLeadId: two.id });
    expect(archived.status).toBe(409);
    expect(await Communication.countDocuments({ leadId: one.id })).toBe(1);
  });

  it('does not move a campaign message onto a lead that already received that campaign', async () => {
    const city = `Relink${(seq += 1)}`;
    const first = await makeLead({ location: { city } });
    const second = await makeLead({ location: { city } });
    await email('simulated');
    const campaign = (await api('post', '/campaigns', tokenA).send({ name: `Relink ${seq}`, channel: 'email', subject: 'Hi', bodyText: 'Hello', audience: { cities: [city] } })).body.data;
    await Campaign.updateMany({ status: { $in: ['running', 'scheduled', 'paused'] } }, { $set: { status: 'cancelled' } });
    expect((await api('post', `/campaigns/${campaign.id}/start`, tokenA)).status).toBe(200);
    await runCampaignPass({ budget: 100 });
    expect(await Communication.countDocuments({ campaignId: campaign.id })).toBe(2);

    const res = await api('post', `/communications/leads/${first.id}/relink`, tokenA).send({ targetLeadId: second.id });
    expect(res.status).toBe(200);
    expect(res.body.data.moved).toBe(0); // the campaign message stays with its lead; the database allows one per lead
    expect(await Communication.countDocuments({ campaignId: campaign.id, leadId: first.id })).toBe(1);
  });
});
