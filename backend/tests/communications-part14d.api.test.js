import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { Campaign } from '../src/modules/campaigns/campaign.model.js';
import { runCampaignPass } from '../src/modules/campaigns/campaign-runner.service.js';
import { clearDomainCache } from '../src/modules/campaigns/sending-check.service.js';
import { Communication } from '../src/modules/communications/communication.model.js';
import { MessageTemplate } from '../src/modules/communications/message-template.model.js';
import { UnmatchedMessage } from '../src/modules/communications/unmatched.model.js';
import { stripQuotedReply } from '../src/modules/integrations/webhooks.service.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { Notification } from '../src/modules/notifications/notification.model.js';
import { createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';
import { apiFor, bytesResponse, jsonResponse, phoneNumbers, postSvix, postWhatsapp, svixSecret } from './helpers/comms.js';

const app = createApp();
const api = apiFor(app);
const WA_SECRET = 'p14d-app-secret';
const SVIX_SECRET = svixSecret('p14d-svix-signing-key');

let seq = 0;
const phone = phoneNumbers();

let a;
let b;
let tokenA;
let tokenB;
let sourceA;
let waPath;
let emailPath;

const makeLead = async (over = {}) =>
  (await api('post', '/leads', tokenA).send({ name: 'P14d Lead', phone: phone(), email: `p14d${(seq += 1)}@example.com`, sourceId: sourceA, ...over })).body.data;

async function connect(provider, settings) {
  vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(200, { data: [] })));
  expect((await api('put', `/integrations/${provider}`, tokenA).send(settings)).status).toBe(200);
  const res = await api('post', `/integrations/${provider}/test`, tokenA);
  vi.unstubAllGlobals();
  expect(res.body.data.status).toBe('connected');
  return res.body.data;
}
const liveEmail = (extra = {}) => connect('email', { mode: 'live', config: { provider: 'resend', fromEmail: 'sales@acme.test', ...extra }, credentials: { apiKey: 're_key', webhookSecret: SVIX_SECRET } });
const liveWhatsapp = (extra = {}) => connect('whatsapp', { mode: 'live', config: { phoneNumberId: '555', businessAccountId: 'WABA1', ...extra }, credentials: { accessToken: 'tok', appSecret: WA_SECRET } });

const waPost = (payload) => postWhatsapp(app, waPath, WA_SECRET, payload);
const waMessage = (message) => ({ entry: [{ changes: [{ field: 'messages', value: { messages: [{ timestamp: String(Math.floor(Date.now() / 1000)), ...message }], contacts: [{ wa_id: message.from, profile: { name: 'Sender' } }] } }] }] });

const svixPost = (payload, id) => postSvix(app, emailPath, SVIX_SECRET, payload, { id });
const received = (over = {}) => ({ type: 'email.received', created_at: new Date().toISOString(), data: { email_id: `in_${(seq += 1)}`, from: 'Customer <customer@example.com>', to: ['sales@acme.test'], subject: 'Re: Your offer', ...over } });
/** Resend's "retrieve received email" answer, served for the webhook that follows. */
const stubReceived = (full, files = {}) => {
  const fn = vi.fn(async (url) => {
    if (/\/emails\/receiving\/[^/]+\/attachments\//.test(String(url))) return jsonResponse(200, { download_url: 'https://files.test/a' });
    if (/\/emails\/receiving\//.test(String(url))) return jsonResponse(200, full);
    if (String(url).startsWith('https://files.test/')) return bytesResponse(files.content ?? 'file-bytes');
    return jsonResponse(404, {});
  });
  vi.stubGlobal('fetch', fn);
  return fn;
};

beforeAll(async () => {
  await Communication.init();
  await UnmatchedMessage.init();
  await MessageTemplate.init();
  a = await createCompanyAdmin('p14dA');
  b = await createCompanyAdmin('p14dB');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
  sourceA = (await api('get', '/settings/lookups', tokenA)).body.data.sources[0].id;
  waPath = (await liveWhatsapp()).webhookPath;
  emailPath = (await liveEmail()).webhookPath;
});

beforeEach(async () => {
  clearDomainCache();
  await Campaign.updateMany({ status: { $in: ['running', 'scheduled', 'paused'] } }, { $set: { status: 'cancelled' } });
});
afterEach(() => vi.unstubAllGlobals());

describe('reading a customer’s reply', () => {
  it('cuts the quoted earlier message, keeping only what is new', () => {
    expect(stripQuotedReply('Yes, Saturday works.\n\nOn Mon, 17 Nov 2026 at 10:00, Sales <sales@acme.test> wrote:\n> Can you visit?\n> Let us know')).toBe('Yes, Saturday works.');
    expect(stripQuotedReply('Sounds good\n\n-----Original Message-----\nFrom: x')).toBe('Sounds good');
    expect(stripQuotedReply('Fine\r\n> old\r\n> older')).toBe('Fine');
    expect(stripQuotedReply('> only a quote')).toBe('> only a quote'); // never returns nothing
  });
});

describe('inbound email', () => {
  it('records a reply from a known lead as a received message, reopens the conversation and notifies the owner', async () => {
    const lead = await makeLead({ email: `known${(seq += 1)}@example.com` });
    await api('post', `/leads/${lead.id}/assign`, tokenA).send({ ownerId: String(a.user._id) });
    await api('patch', `/communications/leads/${lead.id}/status`, tokenA).send({ status: 'resolved' });
    const event = received({ from: `"Known Person" <${lead.email.toUpperCase()}>` });
    stubReceived({ from: `Known Person <${lead.email}>`, subject: 'Re: Your offer', text: 'Yes, Saturday works.\n\nOn Mon, 17 Nov 2026 at 10:00, Sales wrote:\n> Can you visit?', headers: [{ name: 'Message-ID', value: '<1@x>' }] });

    const res = await svixPost(event);
    expect(res.status).toBe(200);
    const msg = await Communication.findOne({ providerMessageId: event.data.email_id });
    expect(msg).toMatchObject({ channel: 'email', direction: 'in', status: 'received', subject: 'Re: Your offer', body: 'Yes, Saturday works.' });
    expect(String(msg.leadId)).toBe(lead.id);
    expect(msg.readAt).toBeFalsy();
    expect((await api('get', `/communications/inbox?q=${lead.leadCode}`, tokenA)).body.data[0]).toMatchObject({ status: 'open', unread: 1 });
    const note = await Notification.findOne({ userId: a.user._id, title: /New email from/ });
    expect(note).toBeTruthy();
    expect(note.link).toMatchObject({ kind: 'lead', id: lead.id });
  });

  it('shows it in the thread and the inbox like any other message, and a reply can be sent from the same place', async () => {
    const lead = await makeLead();
    stubReceived({ from: lead.email, subject: 'Question', text: 'What is the price?' });
    await svixPost(received({ from: lead.email, subject: 'Question' }));
    const thread = (await api('get', `/communications?leadId=${lead.id}`, tokenA)).body.data;
    expect(thread[0]).toMatchObject({ direction: 'in', channel: 'email', subject: 'Question', body: 'What is the price?' });
  });

  it('ignores the same email delivered twice, and a body it could not fetch still records the message', async () => {
    const lead = await makeLead();
    const event = received({ from: lead.email, text: 'From the webhook itself' });
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(500, {})));
    await svixPost(event);
    await svixPost(event, 'msg_another_delivery');
    const all = await Communication.find({ providerMessageId: event.data.email_id });
    expect(all).toHaveLength(1);
    expect(all[0].body).toBe('From the webhook itself');
  });

  it('keeps an out-of-office reply without reopening the conversation or notifying anyone', async () => {
    const lead = await makeLead();
    await api('post', `/leads/${lead.id}/assign`, tokenA).send({ ownerId: String(a.user._id) });
    await Notification.deleteMany({ userId: a.user._id });
    await api('patch', `/communications/leads/${lead.id}/status`, tokenA).send({ status: 'resolved' });
    stubReceived({ from: lead.email, subject: 'Automatic reply: Your offer', text: 'I am away until Monday.', headers: { 'Auto-Submitted': 'auto-replied' } });
    await svixPost(received({ from: lead.email, subject: 'Automatic reply: Your offer' }));
    const msg = await Communication.findOne({ leadId: lead.id, direction: 'in' });
    expect(msg.readAt).toBeTruthy(); // it does not count as unread
    expect((await api('get', '/communications/inbox?q=P14d', tokenA)).body.data.find((r) => r.leadId === lead.id).status).toBe('resolved');
    expect(await Notification.countDocuments({ userId: a.user._id, type: 'message_received' })).toBe(0);
  });

  it('a reply of "unsubscribe" or "stop" withdraws email consent', async () => {
    const lead = await makeLead();
    stubReceived({ from: lead.email, subject: 'Re: offer', text: '  Unsubscribe \n\n> quoted' });
    await svixPost(received({ from: lead.email }));
    expect((await Lead.findById(lead.id)).consent.email).toMatchObject({ status: 'withdrawn', source: 'email_reply' });
    expect((await api('post', `/communications/leads/${lead.id}/send`, tokenA).send({ channel: 'email', subject: 'Hi', text: 'Hi' })).body.code).toBe('CONSENT_WITHDRAWN');
  });

  it('keeps a received file, shows it in the thread, and serves it safely', async () => {
    const lead = await makeLead();
    const event = received({ from: lead.email });
    const fetchMock = stubReceived(
      { from: lead.email, subject: 'Documents', text: 'See attached', attachments: [{ id: 'att1', filename: 'id-proof.pdf', content_type: 'application/pdf', size: 9 }, { id: 'att2', filename: 'page.html', content_type: 'text/html', size: 9 }] },
      { content: 'file-data' },
    );
    await svixPost(event);
    expect(fetchMock).toHaveBeenCalled();
    const msg = (await api('get', `/communications?leadId=${lead.id}`, tokenA)).body.data[0];
    expect(msg.attachments).toEqual([
      { name: 'id-proof.pdf', mime: 'application/pdf', size: 9, stored: true },
      { name: 'page.html', mime: 'text/html', size: 9, stored: true },
    ]);
    const pdf = await api('get', `/communications/${msg.id}/attachments/0`, tokenA);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toMatch(/application\/pdf/);
    expect(pdf.headers['content-disposition']).toMatch(/attachment/);
    expect(pdf.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.from(pdf.body).toString() || pdf.text).toBeTruthy();
    const html = await api('get', `/communications/${msg.id}/attachments/1`, tokenA);
    expect(html.headers['content-type']).toMatch(/application\/octet-stream/); // a received HTML file is never shown by the browser
    expect((await api('get', `/communications/${msg.id}/attachments/5`, tokenA)).status).toBe(404);
    expect((await api('get', `/communications/${msg.id}/attachments/0`, tokenB)).status).toBe(404); // another company
    const noAccess = await createLimitedUser(a.company, ['communication:view'], 'p14dnolead', { dataScope: 'own' });
    expect((await api('get', `/communications/${msg.id}/attachments/0`, await loginAs(app, noAccess))).status).toBe(404); // a lead they cannot see
  });

  it('lists a file it could not fetch by name only, and never loses the message', async () => {
    const lead = await makeLead();
    vi.stubGlobal('fetch', vi.fn(async (url) => (/attachments/.test(String(url)) ? jsonResponse(500, {}) : jsonResponse(200, { from: lead.email, subject: 'Docs', text: 'Hi', attachments: [{ id: 'x', filename: 'big.pdf', content_type: 'application/pdf', size: 2048 }] }))));
    await svixPost(received({ from: lead.email }));
    const msg = (await api('get', `/communications?leadId=${lead.id}`, tokenA)).body.data[0];
    expect(msg.attachments).toEqual([{ name: 'big.pdf', mime: 'application/pdf', size: 2048, stored: false }]);
    expect((await api('get', `/communications/${msg.id}/attachments/0`, tokenA)).status).toBe(404);
  });
});

describe('email from someone who is not a lead', () => {
  it('waits in the unmatched list and tells the people who assign leads; linking records it on the lead', async () => {
    const stranger = `stranger${(seq += 1)}@example.com`;
    stubReceived({ from: `New Person <${stranger}>`, subject: 'Interested in a flat', text: 'Please call me.' });
    const event = received({ from: `New Person <${stranger}>`, subject: 'Interested in a flat' });
    await svixPost(event);
    expect(await Communication.countDocuments({ providerMessageId: event.data.email_id })).toBe(0);

    const list = (await api('get', '/communications/unmatched', tokenA)).body.data;
    const row = list.find((r) => r.fromAddress === stranger);
    expect(row).toMatchObject({ fromName: 'New Person', subject: 'Interested in a flat', body: 'Please call me.' });
    expect(await Notification.countDocuments({ userId: a.user._id, title: /Email from New Person \(not a lead yet\)/ })).toBe(1);

    const lead = await makeLead({ email: undefined });
    const linked = await api('post', `/communications/unmatched/${row.id}/link`, tokenA).send({ leadId: lead.id });
    expect(linked.status).toBe(200);
    expect((await api('get', `/communications?leadId=${lead.id}`, tokenA)).body.data[0]).toMatchObject({ direction: 'in', body: 'Please call me.' });
    expect((await Lead.findById(lead.id)).email).toBe(stranger); // the next email from this address matches by itself
    expect((await api('get', '/communications/unmatched', tokenA)).body.data.some((r) => r.id === row.id)).toBe(false);
    expect((await api('post', `/communications/unmatched/${row.id}/link`, tokenA).send({ leadId: lead.id })).status).toBe(404); // already handled

    stubReceived({ from: stranger, subject: 'Again', text: 'Second mail' });
    await svixPost(received({ from: stranger }));
    expect(await Communication.countDocuments({ leadId: lead.id, direction: 'in' })).toBe(2);
  });

  it('can be dismissed, is private to its company, and needs lead:assign', async () => {
    stubReceived({ from: 'spam@example.net', subject: 'Buy now', text: 'Spam' });
    await svixPost(received({ from: 'spam@example.net' }));
    const row = (await api('get', '/communications/unmatched', tokenA)).body.data.find((r) => r.fromAddress === 'spam@example.net');
    expect((await api('get', '/communications/unmatched', tokenB)).body.data.some((r) => r.id === row.id)).toBe(false);
    expect((await api('post', `/communications/unmatched/${row.id}/dismiss`, tokenB)).status).toBe(404);
    const agent = await createLimitedUser(a.company, ['communication:view', 'communication:send'], 'p14dagent', { dataScope: 'own' });
    expect((await api('get', '/communications/unmatched', await loginAs(app, agent))).status).toBe(403);
    expect((await api('post', `/communications/unmatched/${row.id}/dismiss`, tokenA)).body.data).toEqual({ dismissed: true });
    expect((await api('get', '/communications/unmatched', tokenA)).body.data.some((r) => r.id === row.id)).toBe(false);
  });
});

describe('WhatsApp files', () => {
  const graph = (handlers) =>
    vi.fn(async (url, init) => {
      for (const [pattern, fn] of handlers) if (pattern.test(String(url))) return fn(url, init);
      return jsonResponse(404, {});
    });

  it('keeps a photo or document a customer sends, and serves it', async () => {
    const number = phone();
    const lead = await makeLead({ phone: `+${number}` });
    vi.stubGlobal('fetch', graph([[/graph\.facebook\.com\/v21\.0\/media-1$/, () => jsonResponse(200, { url: 'https://lookaside.test/m1', mime_type: 'image/jpeg', file_size: 5 })], [/lookaside\.test/, () => bytesResponse('JPEGS')]]));
    await waPost(waMessage({ id: 'wamid.p14d.img', from: number, type: 'image', image: { id: 'media-1', caption: 'My ID card' } }));
    const msg = (await api('get', `/communications?leadId=${lead.id}`, tokenA)).body.data[0];
    expect(msg).toMatchObject({ direction: 'in', channel: 'whatsapp', body: 'My ID card' });
    expect(msg.attachments).toEqual([{ name: 'image.jpg', mime: 'image/jpeg', size: 5, stored: true }]);
    const file = await api('get', `/communications/${msg.id}/attachments/0`, tokenA);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toMatch(/image\/jpeg/);
  });

  it('keeps the message when the file cannot be downloaded or is too large', async () => {
    const number = phone();
    const lead = await makeLead({ phone: `+${number}` });
    vi.stubGlobal('fetch', graph([[/media-2$/, () => jsonResponse(200, { url: 'https://lookaside.test/m2', mime_type: 'application/pdf', file_size: 50_000_000 })]]));
    await waPost(waMessage({ id: 'wamid.p14d.big', from: number, type: 'document', document: { id: 'media-2', filename: 'plan.pdf' } }));
    vi.stubGlobal('fetch', graph([[/media-3$/, () => jsonResponse(500, {})]]));
    await waPost(waMessage({ id: 'wamid.p14d.err', from: number, type: 'audio', audio: { id: 'media-3' } }));
    const messages = (await api('get', `/communications?leadId=${lead.id}`, tokenA)).body.data;
    expect(messages).toHaveLength(2);
    expect(messages.every((m) => m.direction === 'in' && !m.attachments.length)).toBe(true);
    expect(messages.map((m) => m.body).sort()).toEqual(['[audio message]', '[document message]']);
  });

  it('sends a file with a caption inside the 24-hour window, one file per message', async () => {
    const number = phone();
    const lead = await makeLead({ phone: `+${number}` });
    const up = (await api('post', `/leads/${lead.id}/attachments`, tokenA).attach('file', Buffer.from('%PDF-1.4 plan'), { filename: 'plan.pdf', contentType: 'application/pdf' })).body.data;
    const up2 = (await api('post', `/leads/${lead.id}/attachments`, tokenA).attach('file', Buffer.from('%PDF-1.4 two'), { filename: 'two.pdf', contentType: 'application/pdf' })).body.data;
    await Communication.create({ companyId: a.company._id, leadId: lead.id, channel: 'whatsapp', direction: 'in', body: 'Hello', status: 'received' }); // the customer wrote just now

    const fetchMock = graph([
      [/\/555\/media$/, () => jsonResponse(200, { id: 'MEDIA1' })],
      [/\/555\/messages$/, () => jsonResponse(200, { messages: [{ id: 'wamid.out.file' }] })],
    ]);
    vi.stubGlobal('fetch', fetchMock);
    const sent = await api('post', `/communications/leads/${lead.id}/send`, tokenA).send({ channel: 'whatsapp', text: 'Here is the floor plan', attachmentIds: [up.id] });
    expect(sent.status).toBe(201);
    expect(sent.body.data).toMatchObject({ status: 'sent', attachments: [{ name: 'plan.pdf', mime: 'application/pdf', stored: true }] });
    const upload = fetchMock.mock.calls.find(([url]) => /media$/.test(String(url)));
    expect(upload[1].body).toBeInstanceOf(FormData);
    expect(upload[1].body.get('messaging_product')).toBe('whatsapp');
    expect(upload[1].body.get('type')).toBe('application/pdf');
    const message = JSON.parse(fetchMock.mock.calls.find(([url]) => /messages$/.test(String(url)))[1].body);
    expect(message).toMatchObject({ type: 'document', document: { id: 'MEDIA1', caption: 'Here is the floor plan', filename: 'plan.pdf' } });

    const many = await api('post', `/communications/leads/${lead.id}/send`, tokenA).send({ channel: 'whatsapp', text: 'Two', attachmentIds: [up.id, up2.id] });
    expect(many.status).toBe(422);
    expect(many.body.details[0].message).toMatch(/one file per message/);
  });

  it('refuses a file with a template, without a caption, of an unsupported type, or an oversized image — recording nothing', async () => {
    const lead = await makeLead();
    const pdf = (await api('post', `/leads/${lead.id}/attachments`, tokenA).attach('file', Buffer.from('%PDF-1.4'), { filename: 'a.pdf', contentType: 'application/pdf' })).body.data;
    const webp = (await api('post', `/leads/${lead.id}/attachments`, tokenA).attach('file', Buffer.from('RIFFxxxxWEBP'), { filename: 'a.webp', contentType: 'image/webp' })).body.data;
    const template = (await api('post', '/communications/templates', tokenA).send({ name: `T${(seq += 1)}`, channel: 'whatsapp', body: 'Hi {{firstName}}' })).body.data;
    const send = (body) => api('post', `/communications/leads/${lead.id}/send`, tokenA).send({ channel: 'whatsapp', ...body });

    expect((await send({ templateId: template.id, attachmentIds: [pdf.id] })).body.details[0].message).toMatch(/template message cannot carry a file/);
    expect((await send({ text: 'x'.repeat(1100), attachmentIds: [pdf.id] })).body.details[0].message).toMatch(/1024/);
    expect((await send({ text: 'Look', attachmentIds: [webp.id] })).body.details[0].message).toMatch(/JPG and PNG images/);
    expect((await send({ text: 'Look', attachmentIds: ['0'.repeat(24)] })).status).toBe(422);
    expect(await Communication.countDocuments({ leadId: lead.id })).toBe(0);
  });

  it('retries an upload that failed, because nothing had been sent yet', async () => {
    const number = phone();
    const lead = await makeLead({ phone: `+${number}` });
    const up = (await api('post', `/leads/${lead.id}/attachments`, tokenA).attach('file', Buffer.from('%PDF-1.4 x'), { filename: 'x.pdf', contentType: 'application/pdf' })).body.data;
    await Communication.create({ companyId: a.company._id, leadId: lead.id, channel: 'whatsapp', direction: 'in', body: 'Hello', status: 'received' });
    vi.stubGlobal('fetch', graph([[/\/555\/media$/, () => jsonResponse(503, { error: { message: 'Temporarily unavailable', code: 2 } })]]));
    const res = await api('post', `/communications/leads/${lead.id}/send`, tokenA).send({ channel: 'whatsapp', text: 'File', attachmentIds: [up.id] });
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('queued'); // waiting for an automatic retry; never reported as sent
    expect(res.body.data.attachments).toHaveLength(1);
  });
});

describe('provider limits and checks for campaigns', () => {
  const makeCampaign = async (over = {}) =>
    (await api('post', '/campaigns', tokenA).send({ name: `Lim ${(seq += 1)}`, channel: 'email', subject: 'Hi', bodyText: 'Hello', audience: { cities: [city] }, ...over })).body.data;
  let city = 'LimitCity';
  const inCity = (over = {}) => makeLead({ location: { city }, ...over });
  const domains = (data) => vi.fn(async (url) => (String(url).endsWith('/domains') ? jsonResponse(200, { data }) : jsonResponse(200, { id: `re_${(seq += 1)}` })));

  it('uses the channel’s own campaign speed, and refuses a bad value', async () => {
    expect((await api('put', '/integrations/email', tokenA).send({ mode: 'simulated', config: { campaignRate: '0' } })).status).toBe(422);
    expect((await api('put', '/integrations/email', tokenA).send({ mode: 'simulated', config: { campaignRate: 'fast' } })).status).toBe(422);
    await connect('email', { mode: 'simulated', config: { campaignRate: '2' } });
    city = `Rate${(seq += 1)}`;
    for (let i = 0; i < 5; i += 1) await inCity();
    const c = await makeCampaign();
    await api('post', `/campaigns/${c.id}/start`, tokenA);
    await runCampaignPass(); // no override: the channel's own speed (2 a minute) applies
    expect(await Communication.countDocuments({ campaignId: c.id })).toBe(2);
    await runCampaignPass({ intervalMs: 120_000 }); // twice the interval, twice the share
    expect(await Communication.countDocuments({ campaignId: c.id })).toBe(6 > 5 ? 5 : 6);
    expect((await api('get', '/campaigns/capacity?channel=email', tokenA)).body.data).toMatchObject({ channel: 'email', mode: 'simulated', ratePerMinute: 2, dailyLimit: null, domain: null });
    await connect('email', { mode: 'simulated', config: { campaignRate: '' } });
    await liveEmail(); // back to live for the next tests
  });

  it('refuses to start a live email campaign from a domain Resend has not verified, and says why', async () => {
    city = `Dom${(seq += 1)}`;
    await inCity();
    const c = await makeCampaign();
    vi.stubGlobal('fetch', domains([{ name: 'acme.test', status: 'pending' }]));
    const pending = await api('post', `/campaigns/${c.id}/start`, tokenA);
    expect(pending.status).toBe(409);
    expect(pending.body.message).toMatch(/domain acme\.test is "pending" in Resend, not verified. Verify it in Resend/);
    clearDomainCache();
    vi.stubGlobal('fetch', domains([{ name: 'other.test', status: 'verified' }]));
    expect((await api('post', `/campaigns/${c.id}/start`, tokenA)).body.message).toMatch(/domain acme\.test is not added to your Resend account/);
    expect((await api('get', `/campaigns/${c.id}`, tokenA)).body.data.status).toBe('draft');
    clearDomainCache();
    vi.stubGlobal('fetch', domains([{ name: 'acme.test', status: 'verified' }]));
    expect((await api('get', '/campaigns/capacity?channel=email', tokenA)).body.data).toMatchObject({ mode: 'live', dailyLimit: 1000, remainingToday: 1000, domain: { checked: true, status: 'verified', message: null } });
    expect((await api('post', `/campaigns/${c.id}/start`, tokenA)).status).toBe(200);
  });

  it('does not block when the key cannot read domains, but says it could not check', async () => {
    city = `Key${(seq += 1)}`;
    await inCity();
    const c = await makeCampaign();
    vi.stubGlobal('fetch', vi.fn(async (url) => (String(url).endsWith('/domains') ? jsonResponse(401, { name: 'restricted_api_key' }) : jsonResponse(200, { id: 're_1' }))));
    const cap = (await api('get', '/campaigns/capacity?channel=email', tokenA)).body.data;
    expect(cap.domain).toMatchObject({ checked: false });
    expect(cap.domain.message).toMatch(/may only send email/);
    expect((await api('post', `/campaigns/${c.id}/start`, tokenA)).status).toBe(200);
  });

  it('backs off for a while when the provider keeps asking it to slow down, then carries on by itself', async () => {
    city = `Slow${(seq += 1)}`;
    for (let i = 0; i < 6; i += 1) await inCity();
    const c = await makeCampaign();
    vi.stubGlobal('fetch', domains([{ name: 'acme.test', status: 'verified' }]));
    await api('post', `/campaigns/${c.id}/start`, tokenA);
    const calls = vi.fn(async () => jsonResponse(429, { message: 'Too many requests', name: 'rate_limit_exceeded' }));
    vi.stubGlobal('fetch', calls);
    await runCampaignPass({ budget: 3 });
    const held = (await api('get', `/campaigns/${c.id}`, tokenA)).body.data;
    expect(held.status).toBe('running');
    expect(held.waitingReason).toMatch(/slow down/);
    expect(new Date(held.holdUntil).getTime()).toBeGreaterThan(Date.now() + 4 * 60_000);
    const before = calls.mock.calls.length;
    await runCampaignPass({ budget: 3 });
    expect(calls.mock.calls.length).toBe(before); // nothing sent while on hold
    const queued = await Communication.find({ campaignId: c.id });
    expect(queued.every((m) => m.status === 'queued' && m.nextRetryAt)).toBe(true); // the refused ones wait for a retry, not marked sent

    const ok = vi.fn(async () => jsonResponse(200, { id: `re_${(seq += 1)}` }));
    vi.stubGlobal('fetch', ok);
    await runCampaignPass({ budget: 10, now: new Date(Date.now() + 6 * 60_000) });
    expect(ok).toHaveBeenCalled();
    expect((await api('get', `/campaigns/${c.id}`, tokenA)).body.data.holdUntil).toBeNull();
  });
});

describe('campaign notifications', () => {
  it('tells the person who started a campaign when it is paused by itself and when it finishes', async () => {
    await connect('email', { mode: 'simulated' });
    const city = `Note${(seq += 1)}`;
    for (let i = 0; i < 2; i += 1) await makeLead({ location: { city } });
    const c = (await api('post', '/campaigns', tokenA).send({ name: `Done ${seq}`, channel: 'email', subject: 'Hi', bodyText: 'Hello', audience: { cities: [city] } })).body.data;
    await Notification.deleteMany({ userId: a.user._id });
    await api('post', `/campaigns/${c.id}/start`, tokenA);
    await runCampaignPass({ budget: 100 });
    const done = await Notification.findOne({ userId: a.user._id, type: 'campaign_update' });
    expect(done.title).toBe(`Campaign "${c.name}" finished sending`);
    expect(done.link).toMatchObject({ kind: 'campaign', id: c.id });

    const c2 = (await api('post', '/campaigns', tokenA).send({ name: `Paused ${seq}`, channel: 'email', subject: 'Hi', bodyText: 'Hello', audience: { cities: [city] } })).body.data;
    await Campaign.updateMany({ _id: { $ne: c2.id }, status: 'running' }, { $set: { status: 'cancelled' } });
    await api('post', `/campaigns/${c2.id}/start`, tokenA);
    await api('post', '/integrations/email/disconnect', tokenA);
    await runCampaignPass({ budget: 100 });
    const paused = await Notification.findOne({ userId: a.user._id, title: `Campaign "${c2.name}" was paused` });
    expect(paused.body).toMatch(/no longer connected/);
    await liveEmail();
  });

  it('is its own preference, which a person can switch off', async () => {
    const prefs = (await api('get', '/notifications/preferences', tokenA)).body.data;
    expect(prefs.find((p) => p.key === 'campaigns')).toMatchObject({ label: 'Campaign paused or finished', enabled: true });
    const off = await api('put', '/notifications/preferences', tokenA).send({ groups: { campaigns: false } });
    expect(off.status).toBe(200);
    await connect('email', { mode: 'simulated' });
    const city = `Quiet${(seq += 1)}`;
    await makeLead({ location: { city } });
    const c = (await api('post', '/campaigns', tokenA).send({ name: `Quiet ${seq}`, channel: 'email', subject: 'Hi', bodyText: 'Hello', audience: { cities: [city] } })).body.data;
    await Notification.deleteMany({ userId: a.user._id });
    await api('post', `/campaigns/${c.id}/start`, tokenA);
    await runCampaignPass({ budget: 100 });
    expect(await Notification.countDocuments({ userId: a.user._id, type: 'campaign_update' })).toBe(0);
    await api('put', '/notifications/preferences', tokenA).send({ groups: { campaigns: true } });
    await liveEmail();
  });
});

describe('campaign results on the Reports page', () => {
  it('lists campaigns that started in the period with delivery, replies, bookings and revenue', async () => {
    await connect('email', { mode: 'simulated' });
    const city = `Rep${(seq += 1)}`;
    const booked = await makeLead({ name: 'Booked Buyer', location: { city } });
    await makeLead({ name: 'Just Reader', location: { city } });
    const c = (await api('post', '/campaigns', tokenA).send({ name: `Report ${seq}`, channel: 'email', subject: 'Hi', bodyText: 'Hello', audience: { cities: [city] } })).body.data;
    await api('post', `/campaigns/${c.id}/start`, tokenA);
    await runCampaignPass({ budget: 100 });
    await Communication.updateMany({ campaignId: c.id }, { $set: { status: 'delivered', providerMessageId: undefined } });
    await Communication.updateOne({ campaignId: c.id, leadId: booked.id }, { $set: { status: 'read' } });
    await Communication.create({ companyId: a.company._id, leadId: booked.id, channel: 'email', direction: 'in', body: 'Interested', status: 'received' });

    const project = (await api('post', '/projects', tokenA).send({ name: 'Report Towers', address: { city: 'Pune' } })).body.data.id;
    const unit = (await api('post', '/properties', tokenA).send({ projectId: project, unitNumber: 'R-1', title: 'Report Towers R-1', type: 'apartment', priceMinor: 600_000_000 })).body.data.id;
    const booking = await api('post', '/bookings', tokenA).send({ leadId: booked.id, propertyId: unit, agreedPriceMinor: 600_000_000, bookingAmountMinor: 60_000_000, bookingDate: new Date().toISOString() });
    expect(booking.status).toBe(201);

    const res = await api('get', '/reports/campaigns', tokenA);
    expect(res.status).toBe(200);
    const row = res.body.data.campaigns.find((r) => r.id === c.id);
    expect(row).toMatchObject({ name: c.name, channel: 'email', messaged: 2, delivered: 2, read: 1, failed: 0, replied: 1, bookingLeads: 1, bookedValueMinor: 600_000_000 });
    expect(row.revenueMinor).toEqual(expect.any(Number));
    expect(res.body.data.totals).toMatchObject({ messaged: expect.any(Number), replied: expect.any(Number) });
    expect((await api('get', '/reports/campaigns?from=2020-01-01&to=2020-02-01', tokenA)).body.data).toMatchObject({ campaigns: [], totals: null });
    expect((await api('get', '/reports/campaigns', tokenB)).body.data.campaigns.some((r) => r.id === c.id)).toBe(false);
  });

  it('needs report:view and campaign:view, and hides revenue from someone without payment:view', async () => {
    const onlyReports = await createLimitedUser(a.company, ['report:view'], 'p14dreports', { dataScope: 'company' });
    expect((await api('get', '/reports/campaigns', await loginAs(app, onlyReports))).status).toBe(403);
    const viewer = await createLimitedUser(a.company, ['report:view', 'campaign:view', 'booking:view'], 'p14dviewer', { dataScope: 'company' });
    const res = await api('get', '/reports/campaigns', await loginAs(app, viewer));
    expect(res.status).toBe(200);
    for (const row of res.body.data.campaigns) {
      expect(row.siteVisitLeads).toBeNull(); // no sitevisit:view
      expect(row.revenueMinor).toBeNull(); // no payment:view
    }
  });
});
