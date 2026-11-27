import request from 'supertest';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { Campaign } from '../src/modules/campaigns/campaign.model.js';
import { CampaignRecipient } from '../src/modules/campaigns/campaign-recipient.model.js';
import { runCampaignPass } from '../src/modules/campaigns/campaign-runner.service.js';
import { sanitizeEmailHtml, htmlToText, renderHtml } from '../src/modules/campaigns/email-html.js';
import { unsubscribeToken, readUnsubscribeToken } from '../src/modules/campaigns/unsubscribe.js';
import { Communication } from '../src/modules/communications/communication.model.js';
import { MessageTemplate } from '../src/modules/communications/message-template.model.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';
import { acceptingFetch, apiFor, jsonResponse, phoneNumbers, stubFetch } from './helpers/comms.js';

const app = createApp();
const api = apiFor(app);

let seq = 0;
const phone = phoneNumbers();

let a;
let b;
let tokenA;
let tokenB;
let sourceA;
let companyId;

const makeLead = async (over = {}) =>
  (await api('post', '/leads', tokenA).send({ name: 'Camp Lead', phone: phone(), email: `c${(seq += 1)}@example.com`, sourceId: sourceA, ...over })).body.data;
const setMode = async (provider, mode, extra = {}) => {
  const live =
    provider === 'email'
      ? { config: { provider: 'resend', fromEmail: 'sales@acme.test', ...extra }, credentials: { apiKey: 're_key' } }
      : { config: { phoneNumberId: '555', businessAccountId: 'WABA1', ...extra }, credentials: { accessToken: 'tok', appSecret: 'sec' } };
  const res = await api('put', `/integrations/${provider}`, tokenA).send(mode === 'live' ? { mode, ...live } : { mode });
  expect(res.status).toBe(200);
  if (mode === 'live') stubFetch(jsonResponse(200, { data: [] }));
  expect((await api('post', `/integrations/${provider}/test`, tokenA)).body.data.status).toBe('connected');
  vi.unstubAllGlobals();
};
const makeCampaign = async (over = {}) => {
  const res = await api('post', '/campaigns', tokenA).send({ name: `Camp ${(seq += 1)}`, channel: 'email', subject: 'Hello {{firstName}}', bodyText: 'Hi {{firstName}}, new launch!', audience: { cities: [tag] }, ...over });
  expect(res.status).toBe(201);
  return res.body.data;
};
let tag = 'Campville';
const inCity = (over = {}) => makeLead({ location: { city: tag }, ...over });
const start = (id) => api('post', `/campaigns/${id}/start`, tokenA);
const pass = (opts = {}) => runCampaignPass({ budget: 1000, ...opts });
const recipients = (id) => CampaignRecipient.find({ campaignId: id }).lean();
const messages = (id) => Communication.find({ campaignId: id }).lean();

beforeAll(async () => {
  await Communication.init();
  await CampaignRecipient.init();
  await Campaign.init();
  await MessageTemplate.init();
  a = await createCompanyAdmin('campA');
  b = await createCompanyAdmin('campB');
  companyId = a.company._id;
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
  sourceA = (await api('get', '/settings/lookups', tokenA)).body.data.sources[0].id;
  await setMode('email', 'simulated');
  await setMode('whatsapp', 'simulated');
});

afterEach(() => vi.unstubAllGlobals());
// Every test starts with no campaign still running, so one test's leftovers are never sent by another test's pass.
beforeEach(async () => {
  await Campaign.updateMany({ status: { $in: ['running', 'scheduled', 'paused'] } }, { $set: { status: 'cancelled' } });
});

describe('email HTML', () => {
  it('removes scripts, handlers, javascript links, iframes and remote CSS but keeps layout and inline styles', () => {
    const dirty =
      '<div style="color:#111;background:url(javascript:alert(1))" onclick="x()"><script>alert(1)</script><a href="javascript:alert(1)">bad</a><a href="https://ok.test/p?a=1&b=2">ok</a><iframe src="https://evil.test"></iframe><img src="data:image/png;base64,AAAA" onerror="x()"><img src="https://img.test/a.png" alt="a"><table><tr><td style="padding:8px">cell</td></tr></table><form><input name="x"></form></div>';
    const clean = sanitizeEmailHtml(dirty);
    expect(clean).not.toMatch(/script|onclick|onerror|javascript:|iframe|<form|<input|url\(|data:/i);
    expect(clean).toContain('href="https://ok.test/p?a=1&amp;b=2"');
    expect(clean).toContain('src="https://img.test/a.png"');
    expect(clean).toContain('<td style="padding:8px">cell</td>');
    expect(clean).toContain('color:#111');
  });

  it('escapes values filled into HTML, and makes a readable text version with link addresses', () => {
    expect(renderHtml('<p>Hi {{name}}</p>', { name: '<script>alert(1)</script> & co' })).toBe('<p>Hi &lt;script&gt;alert(1)&lt;/script&gt; &amp; co</p>');
    expect(htmlToText('<h1>Launch</h1><p>See <a href="https://x.test/a">the plan</a><br>Thanks</p>')).toBe('Launch\nSee the plan (https://x.test/a)\nThanks');
  });
});

describe('unsubscribe tokens', () => {
  it('round-trips and rejects any change', () => {
    const token = unsubscribeToken({ companyId: 'c1', leadId: 'l1' });
    expect(readUnsubscribeToken(token)).toEqual({ companyId: 'c1', leadId: 'l1', channel: 'email' });
    const [payload, sig] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ c: 'c1', l: 'l2', ch: 'email' })).toString('base64url');
    expect(readUnsubscribeToken(`${forged}.${sig}`)).toBeNull();
    expect(readUnsubscribeToken(`${payload}.x${sig.slice(1)}`)).toBeNull();
    expect(readUnsubscribeToken('nonsense')).toBeNull();
  });
});

describe('creating and editing', () => {
  it('needs campaign permissions, keeps drafts editable only, and cleans the HTML it stores', async () => {
    const viewer = await createLimitedUser(a.company, ['campaign:view'], 'campviewer', { dataScope: 'company' });
    const tokenV = await loginAs(app, viewer);
    expect((await api('get', '/campaigns', tokenV)).status).toBe(200);
    expect((await api('post', '/campaigns', tokenV).send({ name: 'Nope', channel: 'email' })).status).toBe(403);
    const none = await createLimitedUser(a.company, ['lead:view'], 'campnone', { dataScope: 'company' });
    expect((await api('get', '/campaigns', await loginAs(app, none))).status).toBe(403);

    const c = await makeCampaign({ bodyHtml: '<p onclick="x()">Hi <script>alert(1)</script>{{firstName}}</p>', editor: 'html' });
    expect(c.bodyHtml).toBe('<p>Hi {{firstName}}</p>');
    expect(c.status).toBe('draft');
    const edited = await api('patch', `/campaigns/${c.id}`, tokenA).send({ name: 'Renamed' });
    expect(edited.body.data.name).toBe('Renamed');
    expect((await api('get', `/campaigns/${c.id}`, tokenB)).status).toBe(404);
  });

  it('rejects unknown placeholders, a WhatsApp campaign with an email template, and bad audience values', async () => {
    const bad = await api('post', '/campaigns', tokenA).send({ name: 'Typo', channel: 'email', subject: 'Hi {{nmae}}', bodyText: 'x' });
    expect(bad.status).toBe(422);
    expect(bad.body.details[0].message).toMatch(/Unknown placeholder: \{\{nmae\}\}/);
    const emailTemplate = (await api('post', '/communications/templates', tokenA).send({ name: `E${(seq += 1)}`, channel: 'email', subject: 'S', body: 'B' })).body.data;
    expect((await api('post', '/campaigns', tokenA).send({ name: 'Wrong', channel: 'whatsapp', templateId: emailTemplate.id })).status).toBe(422);
    expect((await api('post', '/campaigns', tokenA).send({ name: 'Prio', channel: 'email', audience: { priorities: ['urgent'] } })).status).toBe(422);
  });
});

describe('audience', () => {
  it('counts who matches and who would really be messaged, and respects the filters', async () => {
    tag = `Aud${(seq += 1)}`;
    const ok = await inCity({ name: 'Fine One' });
    const noEmail = await inCity({ name: 'No Email', email: undefined });
    const out = await inCity({ name: 'Opted Out' });
    await Lead.updateOne({ _id: out.id }, { $set: { 'consent.email.status': 'withdrawn' } });
    await makeLead({ name: 'Elsewhere', location: { city: 'Faraway' } });
    const preview = await api('post', '/campaigns/audience-preview', tokenA).send({ channel: 'email', audience: { cities: [tag.toLowerCase()] } });
    expect(preview.status).toBe(200);
    expect(preview.body.data).toMatchObject({ matched: 3, noAddress: 1, optedOut: 1, eligible: 1, tooLarge: false });
    const wa = await api('post', '/campaigns/audience-preview', tokenA).send({ channel: 'whatsapp', audience: { cities: [tag] } });
    expect(wa.body.data).toMatchObject({ matched: 3, eligible: 3 });
    expect([ok, noEmail].every(Boolean)).toBe(true);
  });

  it('filters by every lead temperature, including the ones not assessed yet', async () => {
    tag = `Temp${(seq += 1)}`;
    await inCity({ name: 'Hot One', priority: 'hot' });
    await inCity({ name: 'Not Spoken To' });
    const old = await inCity({ name: 'Old Record' });
    await Lead.collection.updateOne({ _id: (await Lead.findById(old.id))._id }, { $unset: { priority: '' } });
    const count = async (priorities) => (await api('post', '/campaigns/audience-preview', tokenA).send({ channel: 'email', audience: { cities: [tag], priorities } }));
    const none = await count(['not_assessed']);
    expect(none.status).toBe(200);
    expect(none.body.data.matched).toBe(2);
    expect((await count(['hot'])).body.data.matched).toBe(1);
    expect((await count(['hot', 'not_assessed'])).body.data.matched).toBe(3);
    const saved = await makeCampaign({ audience: { priorities: ['not_assessed'] } });
    expect(saved.audience.priorities).toEqual(['not_assessed']);
  });

  it('only counts leads the user may see', async () => {
    tag = `Scope${(seq += 1)}`;
    await inCity();
    const agent = await createLimitedUser(a.company, ['campaign:view', 'campaign:manage', 'lead:view'], 'campagent', { dataScope: 'own' });
    const res = await api('post', '/campaigns/audience-preview', await loginAs(app, agent)).send({ channel: 'email', audience: { cities: [tag] } });
    expect(res.body.data.matched).toBe(0);
  });
});

describe('starting', () => {
  it('explains what is missing instead of starting', async () => {
    tag = `Ready${(seq += 1)}`;
    await inCity();
    const noSubject = await makeCampaign({ subject: undefined });
    const res = await start(noSubject.id);
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/subject/);
    const wa = await makeCampaign({ channel: 'whatsapp', subject: undefined, bodyText: undefined });
    expect((await start(wa.id)).body.message).toMatch(/approved WhatsApp template/);
    const empty = await makeCampaign({ audience: { cities: ['Nowhere-land'] } });
    const none = await start(empty.id);
    expect(none.status).toBe(422);
    expect(none.body.details[0].message).toMatch(/No lead in this audience/);
    expect((await api('get', `/campaigns/${empty.id}`, tokenA)).body.data.status).toBe('draft');
  });

  it('freezes the audience, marks who is skipped and why, and sends only to the rest', async () => {
    tag = `Run${(seq += 1)}`;
    const one = await inCity({ name: 'Anita Run' });
    await inCity({ name: 'Bharat Run' });
    await inCity({ name: 'No Mail Run', email: undefined });
    const out = await inCity({ name: 'Out Run' });
    await Lead.updateOne({ _id: out.id }, { $set: { 'consent.email.status': 'withdrawn' } });
    const c = await makeCampaign();
    const res = await start(c.id);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'running', totals: { matched: 4, eligible: 2, skipped: 2 } });
    expect((await recipients(c.id)).filter((r) => r.status === 'skipped').map((r) => r.skipReason).sort()).toEqual(['no_address', 'opted_out']);
    expect((await api('patch', `/campaigns/${c.id}`, tokenA).send({ name: 'XY' })).status).toBe(409); // no longer a draft

    await pass();
    const sent = await messages(c.id);
    expect(sent).toHaveLength(2);
    expect(sent.every((m) => m.status === 'simulated' && m.provider === 'simulated' && !m.providerMessageId && m.campaignId)).toBe(true);
    expect(sent.find((m) => String(m.leadId) === one.id)).toMatchObject({ subject: 'Hello Anita', direction: 'out' });
    expect(sent[0].body).toMatch(/Unsubscribe: http/);
    const after = (await api('get', `/campaigns/${c.id}`, tokenA)).body.data;
    expect(after.status).toBe('completed');
    expect(after.finishedAt).toBeTruthy();
    expect(await Lead.findById(one.id).then((l) => l.lastContactedAt)).toBeFalsy(); // simulated: nothing reached the lead
  });
});

describe('duplicate-send prevention', () => {
  it('never sends a lead twice, across repeated, overlapping and crash-recovered passes', async () => {
    tag = `Dup${(seq += 1)}`;
    for (let i = 0; i < 6; i += 1) await inCity({ name: `Dup ${i}` });
    const c = await makeCampaign();
    await start(c.id);
    await Promise.all([pass(), pass(), pass()]);
    await pass();
    expect(await messages(c.id)).toHaveLength(6);

    // A crash after the message was created but before the recipient was saved: the recipient is back to pending.
    const done = await CampaignRecipient.findOne({ campaignId: c.id, status: 'done' });
    await CampaignRecipient.updateOne({ _id: done._id }, { $set: { status: 'pending' }, $unset: { communicationId: 1 } });
    await Campaign.updateOne({ _id: c.id }, { $set: { status: 'running' } });
    await pass();
    expect(await messages(c.id)).toHaveLength(6);
    expect((await CampaignRecipient.findById(done._id)).status).toBe('done');
  });

  it('is enforced by the database too: a second message for the same lead and campaign is refused', async () => {
    tag = `Db${(seq += 1)}`;
    const lead = await inCity();
    const c = await makeCampaign();
    await start(c.id);
    await pass();
    const first = (await messages(c.id))[0];
    await expect(Communication.create({ companyId, leadId: lead.id, channel: 'email', direction: 'out', body: 'again', status: 'queued', campaignId: c.id })).rejects.toMatchObject({ code: 11000 });
    expect(first).toBeTruthy();
  });

  it('frees a recipient left "processing" by a dead process', async () => {
    tag = `Stale${(seq += 1)}`;
    await inCity();
    const c = await makeCampaign();
    await start(c.id);
    await CampaignRecipient.updateMany({ campaignId: c.id, status: 'pending' }, { $set: { status: 'processing', processingAt: new Date(Date.now() - 10 * 60_000) } });
    await pass();
    expect(await messages(c.id)).toHaveLength(1);
  });
});

describe('rate and daily limits', () => {
  it('sends at most the per-pass budget and carries on in the next pass', async () => {
    tag = `Rate${(seq += 1)}`;
    for (let i = 0; i < 5; i += 1) await inCity();
    const c = await makeCampaign();
    await start(c.id);
    await pass({ budget: 2 });
    expect(await messages(c.id)).toHaveLength(2);
    expect((await api('get', `/campaigns/${c.id}`, tokenA)).body.data.status).toBe('running');
    await pass({ budget: 2 });
    await pass({ budget: 2 });
    expect(await messages(c.id)).toHaveLength(5);
    expect((await api('get', `/campaigns/${c.id}`, tokenA)).body.data.status).toBe('completed');
  });

  it('shares one budget between campaigns of the same channel', async () => {
    tag = `Share${(seq += 1)}`;
    for (let i = 0; i < 3; i += 1) await inCity();
    const first = await makeCampaign();
    const second = await makeCampaign();
    await start(first.id);
    await start(second.id);
    await pass({ budget: 4 });
    expect((await messages(first.id)).length + (await messages(second.id)).length).toBe(4);
  });
});

describe('live email', () => {
  it('sends the HTML with an unsubscribe link and header, an idempotency key, and respects the daily limit', async () => {
    await setMode('email', 'live', { dailyLimit: '2' });
    tag = `Live${(seq += 1)}`;
    for (let i = 0; i < 3; i += 1) await inCity({ name: `Live ${i}` });
    const c = await makeCampaign({ bodyHtml: '<h1>Hi {{firstName}}</h1><p>Launch</p>', editor: 'html' });
    await start(c.id);
    const fetchMock = acceptingFetch();
    await pass();
    expect(fetchMock).toHaveBeenCalledTimes(2); // the daily limit is 2
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.resend.com/emails');
    const body = JSON.parse(init.body);
    expect(body.html).toMatch(/<h1>Hi Live<\/h1><p>Launch<\/p>/);
    expect(body.html).toMatch(/href="http[^"]*\/api\/v1\/public\/unsubscribe\//);
    expect(body.text).toMatch(/Unsubscribe: http/);
    expect(body.headers['List-Unsubscribe']).toMatch(/^<http.*\/public\/unsubscribe\/.+>$/);
    expect(body.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    expect(init.headers['Idempotency-Key']).toBeTruthy();
    const sent = await messages(c.id);
    expect(sent.filter((m) => m.status === 'sent')).toHaveLength(2);
    expect(sent.every((m) => m.providerMessageId)).toBe(true);
    await pass(); // the next pass has nothing left it may send today
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const mid = (await api('get', `/campaigns/${c.id}`, tokenA)).body.data;
    expect(mid.status).toBe('running');
    expect(mid.waitingReason).toMatch(/daily email limit \(2\)/);
    expect(mid.progress.pending).toBe(1);
    await setMode('email', 'simulated');
  });

  it('pauses by itself when the provider keeps refusing, and says why', async () => {
    await setMode('email', 'live', { dailyLimit: '' });
    tag = `Fail${(seq += 1)}`;
    for (let i = 0; i < 14; i += 1) await inCity();
    const c = await makeCampaign();
    await start(c.id);
    const fetchMock = vi.fn(async () => jsonResponse(403, { message: 'Domain not verified', name: 'validation_error' }));
    vi.stubGlobal('fetch', fetchMock);
    await pass();
    const state = (await api('get', `/campaigns/${c.id}`, tokenA)).body.data;
    expect(state.status).toBe('paused');
    expect(state.pausedReason).toMatch(/refused 5 messages in a row/);
    expect(fetchMock.mock.calls.length).toBeLessThan(14); // it stopped instead of trying everyone
    const failed = await Communication.find({ campaignId: c.id, status: 'failed' });
    expect(failed.length).toBeGreaterThanOrEqual(5);
    expect(failed[0].error).toBe('Domain not verified');

    const report = (await api('get', `/campaigns/${c.id}/report`, tokenA)).body.data;
    expect(report.delivery.failed).toBe(failed.length);
    expect(report.failures[0]).toMatchObject({ message: 'Domain not verified' });
    const list = await api('get', `/campaigns/${c.id}/outcomes?kind=failed`, tokenA);
    expect(list.body.data[0]).toMatchObject({ reason: 'failed', detail: 'Domain not verified' });
    expect(list.body.data[0].leadName).toMatch(/Camp Lead/);

    const resume = await api('post', `/campaigns/${c.id}/resume`, tokenA);
    expect(resume.body.data.status).toBe('running');
    await setMode('email', 'simulated');
  });

  it('sends a real test copy with example values, and only simulates in simulated mode', async () => {
    tag = `Test${(seq += 1)}`;
    await inCity();
    const c = await makeCampaign({ subject: 'Hello {{firstName}}' });
    const simulated = await api('post', `/campaigns/${c.id}/test-send`, tokenA).send({ to: 'me@example.com' });
    expect(simulated.body.data).toMatchObject({ status: 'simulated', sent: false });
    expect((await api('post', `/campaigns/${c.id}/test-send`, tokenA).send({ to: 'not-an-email' })).status).toBe(422);

    await setMode('email', 'live');
    const fetchMock = stubFetch(jsonResponse(200, { id: 're_test_1' }));
    const live = await api('post', `/campaigns/${c.id}/test-send`, tokenA).send({ to: 'me@example.com' });
    expect(live.body.data).toMatchObject({ status: 'sent', sent: true, providerMessageId: 're_test_1' });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toMatchObject({ to: ['me@example.com'], subject: '[Test] Hello Riya' });
    expect(await Communication.countDocuments({ campaignId: c.id })).toBe(0); // recorded against no lead
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(401, { message: 'Invalid API key' })));
    expect((await api('post', `/campaigns/${c.id}/test-send`, tokenA).send({ to: 'me@example.com' })).status).toBe(502);
    await setMode('email', 'simulated');
  });
});

describe('opt-out', () => {
  it('skips someone who opts out after the audience was frozen', async () => {
    tag = `Late${(seq += 1)}`;
    const stay = await inCity({ name: 'Stays' });
    const leave = await inCity({ name: 'Leaves' });
    const c = await makeCampaign();
    await start(c.id);
    await Lead.updateOne({ _id: leave.id }, { $set: { 'consent.email.status': 'withdrawn' } });
    await pass();
    expect((await messages(c.id)).map((m) => String(m.leadId))).toEqual([stay.id]);
    expect((await recipients(c.id)).find((r) => String(r.leadId) === leave.id)).toMatchObject({ status: 'skipped', skipReason: 'opted_out' });
  });

  it('the unsubscribe link asks first, opts out only on confirmation, and later campaigns skip that lead', async () => {
    tag = `Unsub${(seq += 1)}`;
    const lead = await inCity({ name: 'Unsub Person' });
    const link = `/api/v1/public/unsubscribe/${unsubscribeToken({ companyId, leadId: lead.id })}`;
    const page = await request(app).get(link);
    expect(page.status).toBe(200);
    expect(page.text).toMatch(/Yes, unsubscribe me/);
    expect((await Lead.findById(lead.id)).consent?.email?.status).not.toBe('withdrawn'); // a mail scanner opening the link does nothing

    const done = await request(app).post(link);
    expect(done.status).toBe(200);
    expect(done.text).toMatch(/You are unsubscribed/);
    expect((await Lead.findById(lead.id)).consent.email).toMatchObject({ status: 'withdrawn', source: 'unsubscribe_link' });
    expect((await request(app).post(link)).status).toBe(200); // doing it twice is harmless

    const preview = await api('post', '/campaigns/audience-preview', tokenA).send({ channel: 'email', audience: { cities: [tag] } });
    expect(preview.body.data).toMatchObject({ matched: 1, optedOut: 1, eligible: 0 });
    const direct = await api('post', `/communications/leads/${lead.id}/send`, tokenA).send({ channel: 'email', subject: 'Hi', text: 'Hi' });
    expect(direct.status).toBe(409);
    expect(direct.body.code).toBe('CONSENT_WITHDRAWN');

    expect((await request(app).get('/api/v1/public/unsubscribe/not-a-real-token-value')).status).toBe(404);
    expect((await request(app).post('/api/v1/public/unsubscribe/abcdefghij.klmnop')).status).toBe(404);
  });
});

describe('schedule, pause, resume, cancel', () => {
  it('starts a scheduled campaign only when its time comes', async () => {
    tag = `Sched${(seq += 1)}`;
    await inCity();
    const c = await makeCampaign();
    expect((await api('post', `/campaigns/${c.id}/schedule`, tokenA).send({ scheduledAt: new Date(Date.now() + 10_000).toISOString() })).status).toBe(422);
    const when = new Date(Date.now() + 3_600_000);
    const res = await api('post', `/campaigns/${c.id}/schedule`, tokenA).send({ scheduledAt: when.toISOString() });
    expect(res.body.data).toMatchObject({ status: 'scheduled', totals: { eligible: 1 } });
    await pass();
    expect(await messages(c.id)).toHaveLength(0);
    await pass({ now: new Date(when.getTime() + 1000) });
    expect(await messages(c.id)).toHaveLength(1);
    expect((await api('get', `/campaigns/${c.id}`, tokenA)).body.data.status).toBe('completed');
  });

  it('can be unscheduled back to a draft, and the frozen audience is dropped', async () => {
    tag = `Unsch${(seq += 1)}`;
    await inCity();
    const c = await makeCampaign();
    await api('post', `/campaigns/${c.id}/schedule`, tokenA).send({ scheduledAt: new Date(Date.now() + 3_600_000).toISOString() });
    const res = await api('post', `/campaigns/${c.id}/unschedule`, tokenA);
    expect(res.body.data.status).toBe('draft');
    expect(await recipients(c.id)).toHaveLength(0);
    expect((await api('patch', `/campaigns/${c.id}`, tokenA).send({ name: 'Back to draft' })).status).toBe(200);
  });

  it('pausing stops sending, resuming continues, cancelling skips the rest and cannot be undone', async () => {
    tag = `Ctl${(seq += 1)}`;
    for (let i = 0; i < 4; i += 1) await inCity();
    const c = await makeCampaign();
    await start(c.id);
    await pass({ budget: 1 });
    expect((await api('post', `/campaigns/${c.id}/pause`, tokenA)).body.data.status).toBe('paused');
    await pass();
    expect(await messages(c.id)).toHaveLength(1);
    expect((await api('post', `/campaigns/${c.id}/pause`, tokenA)).status).toBe(409);
    await api('post', `/campaigns/${c.id}/resume`, tokenA);
    await pass({ budget: 1 });
    expect(await messages(c.id)).toHaveLength(2);
    const cancelled = await api('post', `/campaigns/${c.id}/cancel`, tokenA);
    expect(cancelled.body.data.status).toBe('cancelled');
    await pass();
    expect(await messages(c.id)).toHaveLength(2);
    expect((await recipients(c.id)).filter((r) => r.skipReason === 'campaign_cancelled')).toHaveLength(2);
    expect((await api('post', `/campaigns/${c.id}/resume`, tokenA)).status).toBe(409);
    expect((await api('delete', `/campaigns/${c.id}`, tokenA)).status).toBe(409); // it sent messages, so its history stays
  });

  it('pauses when the channel gets disconnected', async () => {
    tag = `Disc${(seq += 1)}`;
    await inCity();
    const c = await makeCampaign();
    await start(c.id);
    await api('post', '/integrations/email/disconnect', tokenA);
    await pass();
    const state = (await api('get', `/campaigns/${c.id}`, tokenA)).body.data;
    expect(state.status).toBe('paused');
    expect(state.pausedReason).toMatch(/no longer connected/);
    await setMode('email', 'simulated');
  });

  it('deletes a draft but not a running campaign', async () => {
    const draft = await makeCampaign();
    expect((await api('delete', `/campaigns/${draft.id}`, tokenA)).status).toBe(200);
    expect((await api('get', `/campaigns/${draft.id}`, tokenA)).status).toBe(404);
  });
});

describe('WhatsApp campaigns', () => {
  it('need a WhatsApp template; send its filled text and parameters; skip leads missing visit data', async () => {
    tag = `Wa${(seq += 1)}`;
    const withVisit = await inCity({ name: 'Has Visit' });
    await inCity({ name: 'No Visit' });
    const project = (await api('post', '/projects', tokenA).send({ name: 'Camp Heights', address: { city: 'Pune' } })).body.data.id;
    const visit = await api('post', '/site-visits', tokenA).send({ leadId: withVisit.id, projectId: project, scheduledAt: new Date(Date.now() + 48 * 3_600_000).toISOString() });
    expect(visit.status).toBe(201);
    const template = (await api('post', '/communications/templates', tokenA).send({ name: `W${(seq += 1)}`, channel: 'whatsapp', body: 'Hi {{firstName}}, your visit to {{project}} is on {{siteVisitDate}}.', whatsappTemplateName: 'visit_reminder', language: 'en' })).body.data;
    const c = await makeCampaign({ channel: 'whatsapp', templateId: template.id, subject: undefined, bodyText: undefined });
    const res = await start(c.id);
    expect(res.body.data.totals).toMatchObject({ matched: 2, eligible: 2 });
    await pass();
    const sent = await messages(c.id);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ channel: 'whatsapp', status: 'simulated' });
    expect(sent[0].body).toMatch(/^Hi Has, your visit to Camp Heights is on \d/);
    expect(sent[0].delivery.template).toMatchObject({ name: 'visit_reminder', params: ['Has', 'Camp Heights', expect.any(String)] });
    const skipped = (await recipients(c.id)).filter((r) => r.status === 'skipped');
    expect(skipped).toHaveLength(1);
    expect(skipped[0]).toMatchObject({ skipReason: 'missing_data' });
    expect(skipped[0].detail).toMatch(/siteVisitDate\}\} needs an upcoming site visit/);
  });
});

describe('report and attribution', () => {
  it('reflects provider results and follows messaged leads to replies, stages, visits and bookings', async () => {
    tag = `Rep${(seq += 1)}`;
    const replier = await inCity({ name: 'Replier' });
    const visitor = await inCity({ name: 'Visitor' });
    await inCity({ name: 'Quiet' });
    const c = await makeCampaign();
    await start(c.id);
    await pass();
    // The provider's own reports arrive later: simulate delivered/read on two messages, a bounce on one.
    const msgs = await messages(c.id);
    await Communication.updateOne({ _id: msgs[0]._id }, { $set: { status: 'read', providerMessageId: 'p1' } });
    await Communication.updateOne({ _id: msgs[1]._id }, { $set: { status: 'delivered', providerMessageId: 'p2' } });
    await Communication.updateOne({ _id: msgs[2]._id }, { $set: { status: 'bounced', error: 'Mailbox does not exist', errorCode: 'bounced', providerMessageId: 'p3' } });
    await Communication.create({ companyId, leadId: replier.id, channel: 'email', direction: 'in', body: 'Interested!', status: 'received' });
    const project = (await api('post', '/projects', tokenA).send({ name: 'Report Hills', address: { city: 'Pune' } })).body.data.id;
    expect((await api('post', '/site-visits', tokenA).send({ leadId: visitor.id, projectId: project, scheduledAt: new Date(Date.now() + 96 * 3_600_000).toISOString() })).status).toBe(201);

    const report = (await api('get', `/campaigns/${c.id}/report`, tokenA)).body.data;
    expect(report.audience).toEqual({ matched: 3, eligible: 3, skipped: 0 });
    expect(report.delivery).toMatchObject({ read: 1, delivered: 1, bounced: 1, simulated: 0, failed: 0 });
    expect(report.failures).toEqual([{ code: 'bounced', message: 'Mailbox does not exist', count: 1 }]);
    expect(report.outcome).toMatchObject({ messaged: 3, replied: 1, won: 0 });
    expect(report.outcome.siteVisits).toMatchObject({ leads: 1, scheduled: 1 });
    expect(report.outcome.stages.reduce((n, s) => n + s.count, 0)).toBe(3);
    expect(report.outcome.bookings).toMatchObject({ leads: 0, count: 0, valueMinor: 0 });
    const bounced = await api('get', `/campaigns/${c.id}/outcomes?kind=failed`, tokenA);
    expect(bounced.body.data).toHaveLength(1);
    expect(bounced.body.data[0]).toMatchObject({ reason: 'bounced', detail: 'Mailbox does not exist' });

    // A reply that came BEFORE the campaign is not credited to it.
    const old = await inCity({ name: 'Old Reply' });
    await Communication.create({ companyId, leadId: old.id, channel: 'email', direction: 'in', body: 'Earlier', status: 'received', createdAt: new Date(Date.now() - 86_400_000) });
    const again = (await api('get', `/campaigns/${c.id}/report`, tokenA)).body.data;
    expect(again.outcome.replied).toBe(1);
  });

  it('hides booking and visit figures from a user without those permissions', async () => {
    tag = `Perm${(seq += 1)}`;
    await inCity();
    const c = await makeCampaign();
    await start(c.id);
    await pass();
    const limited = await createLimitedUser(a.company, ['campaign:view'], 'campreport', { dataScope: 'company' });
    const report = (await api('get', `/campaigns/${c.id}/report`, await loginAs(app, limited))).body.data;
    expect(report.outcome.siteVisits).toBeNull();
    expect(report.outcome.bookings).toBeNull();
  });
});
