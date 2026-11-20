import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { Communication } from '../src/modules/communications/communication.model.js';
import { Conversation } from '../src/modules/communications/conversation.model.js';
import { reopenConversation } from '../src/modules/communications/conversations.service.js';
import { createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';
import { apiFor, phoneNumbers } from './helpers/comms.js';

const app = createApp();
const api = apiFor(app);

let seq = 0;
const phone = phoneNumbers();
let a;
let b;
let tokenA;
let tokenB;
let sourceA;
let projectA;

const makeLead = async (over = {}) => (await api('post', '/leads', tokenA).send({ name: 'Inbox Lead', phone: phone(), email: `ib${(seq += 1)}@example.com`, sourceId: sourceA, ...over })).body.data;
const connect = async (provider) => {
  await api('put', `/integrations/${provider}`, tokenA).send({ mode: 'simulated' });
  expect((await api('post', `/integrations/${provider}/test`, tokenA)).body.data.status).toBe('connected');
};
const message = (lead, over = {}) =>
  Communication.create({ companyId: a.company._id, leadId: lead.id, channel: 'whatsapp', direction: 'in', body: 'Hello there', status: 'received', ...over });
const inbox = (query = '', token = tokenA) => api('get', `/communications/inbox${query}`, token);
const names = (res) => res.body.data.map((r) => r.leadName).sort();

beforeAll(async () => {
  await Communication.init();
  await Conversation.init();
  a = await createCompanyAdmin('inbA');
  b = await createCompanyAdmin('inbB');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
  sourceA = (await api('get', '/settings/lookups', tokenA)).body.data.sources[0].id;
  projectA = (await api('post', '/projects', tokenA).send({ name: 'Inbox Heights', address: { city: 'Pune' } })).body.data.id;
  await connect('whatsapp');
});

describe('inbox filters', () => {
  it('searches by name, code or phone; filters by channel, unread and owner; and shows owner and status', async () => {
    const riya = await makeLead({ name: 'Riya Filterson' });
    const sam = await makeLead({ name: 'Sam Filterson' });
    await message(riya, { channel: 'whatsapp' });
    await message(sam, { channel: 'email', subject: 'Hi', readAt: new Date() });
    await api('post', `/leads/${sam.id}/assign`, tokenA).send({ ownerId: String(a.user._id) });

    expect(names(await inbox('?q=filterson'))).toEqual(['Riya Filterson', 'Sam Filterson']);
    expect(names(await inbox('?q=riya fil'))).toEqual(['Riya Filterson']);
    expect(names(await inbox(`?q=${riya.leadCode}`))).toEqual(['Riya Filterson']);
    expect(names(await inbox(`?q=${riya.phone.slice(-6)}`))).toEqual(['Riya Filterson']);
    expect(names(await inbox('?q=.*'))).toEqual([]); // typed text is never read as a pattern

    expect(names(await inbox('?q=filterson&channel=email'))).toEqual(['Sam Filterson']);
    expect(names(await inbox('?q=filterson&unread=true'))).toEqual(['Riya Filterson']);
    expect(names(await inbox('?q=filterson&assignee=me'))).toEqual(['Sam Filterson']);
    expect(names(await inbox('?q=filterson&assignee=unassigned'))).toEqual(['Riya Filterson']);

    const row = (await inbox('?q=sam fil')).body.data[0];
    expect(row).toMatchObject({ ownerName: a.user.name, status: 'open', channels: ['email'] });
    expect(row.stageKey).toBeTruthy();
  });

  it('rejects an unknown status or channel instead of ignoring it', async () => {
    expect((await inbox('?status=archived')).status).toBe(422);
    expect((await inbox('?channel=sms')).status).toBe(422);
  });

  it('never lists another company, or a lead the user cannot see', async () => {
    const mine = await makeLead({ name: 'Visible Inbox' });
    await message(mine);
    expect(names(await inbox('?q=visible inbox', tokenB))).toEqual([]);
    const limited = await createLimitedUser(a.company, ['communication:view'], 'inbview');
    const tokenL = await loginAs(app, limited);
    expect(names(await inbox('?q=visible inbox', tokenL))).toEqual([]);
  });
});

describe('conversation status', () => {
  it('defaults to open, can be set, filters the inbox, and a customer reply reopens it', async () => {
    const lead = await makeLead({ name: 'Status Statuson' });
    await message(lead);
    expect((await inbox('?q=statuson&status=open')).body.data).toHaveLength(1);

    const set = await api('patch', `/communications/leads/${lead.id}/status`, tokenA).send({ status: 'resolved' });
    expect(set.status).toBe(200);
    expect(set.body.data).toEqual({ leadId: lead.id, status: 'resolved' });
    expect((await inbox('?q=statuson&status=open')).body.data).toHaveLength(0);
    expect((await inbox('?q=statuson&status=resolved')).body.data[0].status).toBe('resolved');

    await api('patch', `/communications/leads/${lead.id}/status`, tokenA).send({ status: 'pending' });
    expect((await inbox('?q=statuson&status=pending')).body.data).toHaveLength(1);

    await reopenConversation(a.company._id, lead.id);
    expect((await inbox('?q=statuson')).body.data[0].status).toBe('open');
    expect(await Conversation.countDocuments({ leadId: lead.id })).toBe(1);
  });

  it('is refused for a bad status, another company, and a user who cannot send', async () => {
    const lead = await makeLead({ name: 'Status Guard' });
    expect((await api('patch', `/communications/leads/${lead.id}/status`, tokenA).send({ status: 'closed' })).status).toBe(422);
    expect((await api('patch', `/communications/leads/${lead.id}/status`, tokenB).send({ status: 'pending' })).status).toBe(404);
    const viewer = await createLimitedUser(a.company, ['communication:view', 'lead:view'], 'inbviewer', { dataScope: 'company' });
    const tokenV = await loginAs(app, viewer);
    expect((await api('patch', `/communications/leads/${lead.id}/status`, tokenV).send({ status: 'pending' })).status).toBe(403);
  });
});

describe('template placeholders from visits, bookings and payments', () => {
  const make = async (body) =>
    (await api('post', '/communications/templates', tokenA).send({ name: `Ctx${(seq += 1)}`, channel: 'whatsapp', body })).body.data;

  it('accepts the new placeholders and still rejects typos', async () => {
    const ok = await api('post', '/communications/templates', tokenA).send({ name: `Ctx${(seq += 1)}`, channel: 'whatsapp', body: '{{project}} {{property}} {{siteVisitDate}} {{bookingId}} {{paymentDueDate}}' });
    expect(ok.status).toBe(201);
    const bad = await api('post', '/communications/templates', tokenA).send({ name: `Ctx${(seq += 1)}`, channel: 'whatsapp', body: '{{siteVisit}}' });
    expect(bad.status).toBe(422);
  });

  it('refuses to send a message whose visit, booking or payment value does not exist, and records nothing', async () => {
    const lead = await makeLead({ name: 'No Context' });
    const t = await make('Your visit to {{project}} is on {{siteVisitDate}}.');
    const res = await api('post', `/communications/leads/${lead.id}/send`, tokenA).send({ channel: 'whatsapp', templateId: t.id });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('MISSING_CONTEXT');
    expect(res.body.message).toMatch(/siteVisitDate\}\} needs an upcoming site visit/);
    expect(await Communication.countDocuments({ leadId: lead.id })).toBe(0);

    const booking = await make('Booking {{bookingId}}, next payment {{paymentDueDate}}');
    const second = await api('post', `/communications/leads/${lead.id}/send`, tokenA).send({ channel: 'whatsapp', templateId: booking.id });
    expect(second.body.message).toMatch(/bookingId\}\} needs an active booking/);
  });

  it('fills project, property and visit date from the lead’s upcoming site visit', async () => {
    const lead = await makeLead({ name: 'Has Visit' });
    const unit = (await api('post', '/properties', tokenA).send({ projectId: projectA, unitNumber: 'I-9', title: 'Inbox Heights I-9', type: 'apartment', priceMinor: 500_000_000 })).body.data.id;
    const when = new Date(Date.now() + 48 * 3600 * 1000);
    const visit = await api('post', '/site-visits', tokenA).send({ leadId: lead.id, projectId: projectA, propertyId: unit, scheduledAt: when.toISOString() });
    expect(visit.status).toBe(201);

    const t = await make('See {{project}} / {{property}} on {{siteVisitDate}}');
    const res = await api('post', `/communications/leads/${lead.id}/send`, tokenA).send({ channel: 'whatsapp', templateId: t.id });
    expect(res.status).toBe(201);
    expect(res.body.data.body).toContain('See Inbox Heights / Inbox Heights I-9 (I-9) on ');
    expect(res.body.data.body).toMatch(/on \d{1,2} \w{3} \d{4}, \d{1,2}:\d{2}\s?(am|pm)/i);
    expect(res.body.data.body).not.toMatch(/\{\{|undefined/);
  });
});
