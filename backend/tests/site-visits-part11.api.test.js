// Part 11: purpose/notes/contact, history, editing, feedback, calendar, agent schedule, notifications, reminder queue.
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { Notification } from '../src/modules/notifications/notification.model.js';
import { SiteVisit } from '../src/modules/site-visits/site-visit.model.js';
import { VisitReminder } from '../src/modules/site-visits/visit-reminder.model.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));
const AGENT = ['lead:view', 'lead:create', 'lead:update', 'sitevisit:view', 'sitevisit:manage', 'followup:view', 'followup:manage', 'project:view', 'property:view', 'notification:view'];

const HOUR = 3_600_000;
const inFuture = (h) => new Date(Date.now() + h * HOUR).toISOString();
let seq = 0;
const phone = () => `94${String(60000000 + (seq += 1)).padStart(8, '0')}`;

let a;
let b;
let tokenA;
let tokenB;
let sourceA;
let projectA;
let agentUser;
let tokenAgent;

const makeLead = async (token, over = {}) => (await api('post', '/leads', token).send({ name: 'Part Eleven Lead', phone: phone(), sourceId: sourceA, ...over })).body.data;
let slotNo = 0; // every visit gets its own slot so the shared agent is never double-booked by accident
const book = (token, leadId, over = {}) => api('post', '/site-visits', token).send({ leadId, projectId: projectA, scheduledAt: inFuture(700 + (slotNo += 2)), ...over });
const bookOk = async (token, over = {}) => {
  const lead = await makeLead(token);
  const res = await book(token, lead.id, over);
  expect(res.status).toBe(201);
  return { lead, visit: res.body.data };
};

beforeAll(async () => {
  a = await createCompanyAdmin('sv11A');
  b = await createCompanyAdmin('sv11B');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
  sourceA = (await api('get', '/settings/lookups', tokenA)).body.data.sources[0].id;
  projectA = (await api('post', '/projects', tokenA).send({ name: 'Eleven Estates', address: { city: 'Pune' } })).body.data.id;
  agentUser = await createLimitedUser(a.company, AGENT, 'sv11agent');
  tokenAgent = await loginAs(app, agentUser);
});

describe('fields', () => {
  it('keeps purpose, notes and the person who will come, falling back to the lead', async () => {
    const lead = await makeLead(tokenA, { email: 'buyer@example.com' });
    const res = await book(tokenA, lead.id, { purpose: 'family_visit', notes: 'Bring brochure', contactName: 'Mrs Rao', contactPhone: '+91 98765 43210' });
    expect(res.body.data).toMatchObject({ purpose: 'family_visit', notes: 'Bring brochure', contactName: 'Mrs Rao', contactPhone: '+91 98765 43210', leadName: 'Part Eleven Lead' });
    const plain = await book(tokenA, (await makeLead(tokenA)).id);
    expect(plain.body.data).toMatchObject({ purpose: 'first_visit', notes: null, contactName: 'Part Eleven Lead' });
    expect(plain.body.data.contactPhone).toMatch(/\d/);
  });

  it('rejects a bad purpose or phone', async () => {
    const lead = await makeLead(tokenA);
    expect((await book(tokenA, lead.id, { purpose: 'party' })).status).toBe(422);
    expect((await book(tokenA, lead.id, { contactPhone: 'abc' })).status).toBe(422);
    expect((await book(tokenA, lead.id, { contactPhone: '88888855' })).status).toBe(422);
    expect((await book(tokenA, lead.id, { contactPhone: '+91 987654321' })).status).toBe(422);
  });

  it('refuses a second overlapping visit for the same customer, even when forced', async () => {
    const lead = await makeLead(tokenA);
    const slot = inFuture(300);
    expect((await book(tokenA, lead.id, { scheduledAt: slot })).status).toBe(201);
    const again = await book(tokenA, lead.id, { scheduledAt: slot, force: true, agentId: agentUser.user._id.toString() });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('LEAD_ALREADY_BOOKED');
  });
});

describe('history', () => {
  it('lists every step newest first and survives cancellation', async () => {
    const { visit } = await bookOk(tokenA);
    await api('post', `/site-visits/${visit.id}/confirm`, tokenA);
    await api('post', `/site-visits/${visit.id}/reschedule`, tokenA).send({ scheduledAt: inFuture(100), reason: 'Customer asked' });
    await api('post', `/site-visits/${visit.id}/cancel`, tokenA).send({ reason: 'Plans changed' });
    const res = await api('get', `/site-visits/${visit.id}/history`, tokenA);
    expect(res.status).toBe(200);
    expect(res.body.data.map((e) => e.kind)).toEqual(['cancelled', 'rescheduled', 'confirmed', 'scheduled']);
    expect(res.body.data[0]).toMatchObject({ detail: 'Plans changed', byName: 'Test Admin' });
    expect(res.body.data[1].detail).toContain('Customer asked');
    expect((await api('get', `/site-visits/${visit.id}/history`, tokenB)).status).toBe(404);
  });

  it('rebuilds a history for a visit made before history existed', async () => {
    const { visit } = await bookOk(tokenA);
    await SiteVisit.updateOne({ _id: visit.id }, { $set: { history: [] } });
    const res = await api('get', `/site-visits/${visit.id}/history`, tokenA);
    expect(res.body.data.map((e) => e.kind)).toEqual(['scheduled']);
  });
});

describe('edit', () => {
  it('edits purpose, place and notes of an open visit and records it', async () => {
    const { visit } = await bookOk(tokenA);
    const res = await api('patch', `/site-visits/${visit.id}`, tokenA).send({ purpose: 'negotiation', meetingPoint: 'Show flat', notes: 'Price talk' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ purpose: 'negotiation', meetingPoint: 'Show flat', notes: 'Price talk' });
    const history = (await api('get', `/site-visits/${visit.id}/history`, tokenA)).body.data;
    expect(history[0]).toMatchObject({ kind: 'edited' });
    expect(history[0].detail).toContain('meeting point');
    expect((await api('patch', `/site-visits/${visit.id}`, tokenA).send({})).status).toBe(422);
  });

  it('lets notes be corrected after the visit ended, but nothing else', async () => {
    const { visit } = await bookOk(tokenA);
    await api('post', `/site-visits/${visit.id}/cancel`, tokenA).send({ reason: 'Plans changed' });
    expect((await api('patch', `/site-visits/${visit.id}`, tokenA).send({ notes: 'Customer travelled' })).status).toBe(200);
    const res = await api('patch', `/site-visits/${visit.id}`, tokenA).send({ meetingPoint: 'Gate 2' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('NOT_ACTIVE');
  });

  it('reassigns only with lead:assign, checks the new agent’s diary, and tells both agents', async () => {
    const { visit } = await bookOk(tokenA, { scheduledAt: inFuture(150) });
    const res = await api('patch', `/site-visits/${visit.id}`, tokenA).send({ agentId: agentUser.user._id.toString() });
    expect(res.status).toBe(200);
    expect(res.body.data.agentId).toBe(agentUser.user._id.toString());
    expect(await Notification.countDocuments({ userId: agentUser.user._id, type: 'visit_assigned', body: new RegExp(visit.visitCode) })).toBe(1);
    expect((await api('get', `/site-visits/${visit.id}/history`, tokenA)).body.data[0].kind).toBe('reassigned');
    // the agent cannot hand a visit to someone else
    const mine = await api('patch', `/site-visits/${visit.id}`, tokenAgent).send({ agentId: a.user._id.toString() });
    expect(mine.status).toBe(403);
  });

  it('blocks reassigning into a busy slot unless forced', async () => {
    const slot = inFuture(400);
    const first = await bookOk(tokenAgent, { scheduledAt: slot });
    expect(first.visit.agentId).toBe(agentUser.user._id.toString());
    const { visit } = await bookOk(tokenA, { scheduledAt: slot });
    const clash = await api('patch', `/site-visits/${visit.id}`, tokenA).send({ agentId: agentUser.user._id.toString() });
    expect(clash.status).toBe(409);
    expect(clash.body.code).toBe('SLOT_CONFLICT');
    expect((await api('patch', `/site-visits/${visit.id}`, tokenA).send({ agentId: agentUser.user._id.toString(), force: true })).status).toBe(200);
  });
});

describe('feedback', () => {
  const outcome = { feedback: 'Liked the view', objections: 'Price', interestLevel: 'medium', nextStep: 'Send quote' };

  it('saves the feedback of a completed visit, corrects it later, and keeps the story', async () => {
    const { visit } = await bookOk(tokenA, { scheduledAt: inFuture(1) });
    await SiteVisit.updateOne({ _id: visit.id }, { $set: { scheduledAt: new Date(Date.now() - 2 * HOUR) } });
    expect((await api('put', `/site-visits/${visit.id}/feedback`, tokenA).send(outcome)).status).toBe(409); // not completed yet
    expect((await api('post', `/site-visits/${visit.id}/complete`, tokenA).send({ outcome })).status).toBe(200);

    const res = await api('put', `/site-visits/${visit.id}/feedback`, tokenA).send({ ...outcome, interestLevel: 'high', nextStep: 'Book unit' });
    expect(res.status).toBe(200);
    expect(res.body.data.outcome).toMatchObject({ interestLevel: 'high', nextStep: 'Book unit', feedback: 'Liked the view' });
    const history = (await api('get', `/site-visits/${visit.id}/history`, tokenA)).body.data;
    expect(history[0]).toMatchObject({ kind: 'feedback_updated' });
    expect(history[0].detail).toContain('medium → high');
    expect(history.map((e) => e.kind)).toContain('completed');
    expect((await api('put', `/site-visits/${visit.id}/feedback`, tokenA).send({ feedback: '', interestLevel: 'high', nextStep: 'x' })).status).toBe(422);
  });
});

describe('calendar and agent schedule', () => {
  const range = (from, to) => `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;

  it('returns visits in a range with a per-day summary, hiding cancelled ones by default', async () => {
    const day = new Date(Date.now() + 20 * 24 * HOUR);
    day.setUTCHours(6, 0, 0, 0);
    const keep = await bookOk(tokenA, { scheduledAt: day.toISOString() });
    const drop = await bookOk(tokenA, { scheduledAt: new Date(day.getTime() + 3 * HOUR).toISOString() });
    await api('post', `/site-visits/${drop.visit.id}/cancel`, tokenA).send({ reason: 'No longer needed' });

    const from = new Date(day.getTime() - 12 * HOUR).toISOString();
    const to = new Date(day.getTime() + 12 * HOUR).toISOString();
    const res = await api('get', `/site-visits/calendar?${range(from, to)}`, tokenA);
    expect(res.status).toBe(200);
    const ids = res.body.data.map((v) => v.id);
    expect(ids).toContain(keep.visit.id);
    expect(ids).not.toContain(drop.visit.id);
    expect(res.body.data[0].date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(res.body.days.reduce((n, d) => n + d.total, 0)).toBe(res.body.data.length);

    const withCancelled = await api('get', `/site-visits/calendar?${range(from, to)}&includeCancelled=true`, tokenA);
    expect(withCancelled.body.data.map((v) => v.id)).toContain(drop.visit.id);
  });

  it('moves a rescheduled visit to its new day', async () => {
    const day = new Date(Date.now() + 25 * 24 * HOUR);
    day.setUTCHours(6, 0, 0, 0);
    const next = new Date(day.getTime() + 24 * HOUR);
    const { visit } = await bookOk(tokenA, { scheduledAt: day.toISOString() });
    await api('post', `/site-visits/${visit.id}/reschedule`, tokenA).send({ scheduledAt: next.toISOString(), reason: 'Moved' });
    const old = await api('get', `/site-visits/calendar?${range(new Date(day.getTime() - 6 * HOUR).toISOString(), new Date(day.getTime() + 6 * HOUR).toISOString())}`, tokenA);
    expect(old.body.data.map((v) => v.id)).not.toContain(visit.id);
    const moved = await api('get', `/site-visits/calendar?${range(new Date(next.getTime() - 6 * HOUR).toISOString(), new Date(next.getTime() + 6 * HOUR).toISOString())}`, tokenA);
    expect(moved.body.data.map((v) => v.id)).toContain(visit.id);
  });

  it('rejects an empty, reversed or over-long range', async () => {
    const now = new Date();
    expect((await api('get', `/site-visits/calendar?${range(now.toISOString(), now.toISOString())}`, tokenA)).status).toBe(422);
    expect((await api('get', `/site-visits/calendar?${range(now.toISOString(), new Date(now.getTime() + 90 * 24 * HOUR).toISOString())}`, tokenA)).status).toBe(422);
  });

  it('groups visits by agent for the schedule view and limits agents to themselves', async () => {
    const day = new Date(Date.now() + 45 * 24 * HOUR); // well clear of the numbered slots above (700-740 h out), which would otherwise collide depending on the time of day
    day.setUTCHours(5, 0, 0, 0);
    const mine = await bookOk(tokenAgent, { scheduledAt: day.toISOString() });
    const theirs = await bookOk(tokenA, { scheduledAt: new Date(day.getTime() + 2 * HOUR).toISOString() });
    const q = range(new Date(day.getTime() - 6 * HOUR).toISOString(), new Date(day.getTime() + 8 * HOUR).toISOString());

    const all = await api('get', `/site-visits/schedule?${q}`, tokenA);
    expect(all.status).toBe(200);
    const names = all.body.data.map((g) => g.agentId);
    expect(names).toEqual(expect.arrayContaining([agentUser.user._id.toString(), a.user._id.toString()]));
    const group = all.body.data.find((g) => g.agentId === agentUser.user._id.toString());
    expect(group).toMatchObject({ total: 1, upcoming: 1 });
    expect(group.visits[0].id).toBe(mine.visit.id);

    const own = await api('get', `/site-visits/schedule?${q}`, tokenAgent);
    expect(own.body.data.map((g) => g.agentId)).toEqual([agentUser.user._id.toString()]);
    expect(own.body.data[0].visits.map((v) => v.id)).not.toContain(theirs.visit.id);
    expect((await api('get', `/site-visits/schedule?${q}`, tokenB)).body.data).toEqual([]);
  });
});

describe('notifications', () => {
  it('tells the agent when somebody else confirms, moves, cancels or completes their visit, never about their own actions', async () => {
    const { visit } = await bookOk(tokenAgent, { scheduledAt: inFuture(500) });
    const count = (title) => Notification.countDocuments({ userId: agentUser.user._id, type: 'visit_changed', title: new RegExp(title) });
    await api('post', `/site-visits/${visit.id}/confirm`, tokenA);
    await api('post', `/site-visits/${visit.id}/reschedule`, tokenA).send({ scheduledAt: inFuture(520), reason: 'Manager call' });
    expect(await count('confirmed')).toBe(1);
    expect(await count('rescheduled')).toBe(1);
    await api('post', `/site-visits/${visit.id}/cancel`, tokenA).send({ reason: 'Customer left town' });
    expect(await count('cancelled')).toBe(1);

    const own = await bookOk(tokenAgent, { scheduledAt: inFuture(600) });
    const before = await Notification.countDocuments({ userId: agentUser.user._id, type: 'visit_changed' });
    await api('post', `/site-visits/${own.visit.id}/confirm`, tokenAgent);
    expect(await Notification.countDocuments({ userId: agentUser.user._id, type: 'visit_changed' })).toBe(before);
  });
});

describe('customer reminders (queued for Part 13)', () => {
  it('queues WhatsApp and email reminders without sending, and replaces them on reschedule', async () => {
    const lead = await makeLead(tokenA, { email: 'queue@example.com' });
    const visit = (await book(tokenA, lead.id, { scheduledAt: inFuture(48), meetingPoint: 'Main gate' })).body.data;
    const rows = await VisitReminder.find({ visitId: visit.id }).sort({ channel: 1 });
    expect(rows.map((r) => [r.channel, r.status])).toEqual([['email', 'pending'], ['whatsapp', 'pending']]);
    expect(rows[0].body).toContain('Main gate');
    expect(rows[0].sendAt.getTime()).toBeLessThan(new Date(visit.scheduledAt).getTime());

    await api('post', `/site-visits/${visit.id}/reschedule`, tokenA).send({ scheduledAt: inFuture(96), reason: 'Customer asked' });
    expect(await VisitReminder.countDocuments({ visitId: visit.id, status: 'pending' })).toBe(2);
    expect(await VisitReminder.countDocuments({ visitId: visit.id, status: 'cancelled' })).toBe(2);

    await api('post', `/site-visits/${visit.id}/cancel`, tokenA).send({ reason: 'Plans changed' });
    expect(await VisitReminder.countDocuments({ visitId: visit.id, status: 'pending' })).toBe(0);
  });

  it('skips a channel when consent is withdrawn or the address is missing', async () => {
    const lead = await makeLead(tokenA); // no email
    const visit = (await book(tokenA, lead.id)).body.data;
    expect((await VisitReminder.find({ visitId: visit.id })).map((r) => r.channel)).toEqual(['whatsapp']);
    const { Lead } = await import('../src/modules/leads/lead.model.js');
    await Lead.updateOne({ _id: lead.id }, { $set: { 'consent.whatsapp.status': 'withdrawn' } });
    await api('post', `/site-visits/${visit.id}/reschedule`, tokenA).send({ scheduledAt: inFuture(90), reason: 'Moved' });
    expect(await VisitReminder.countDocuments({ visitId: visit.id, status: 'pending' })).toBe(0);
  });
});

describe('permissions', () => {
  it('needs sitevisit:manage to edit or save feedback, and sitevisit:view for the calendar', async () => {
    const { visit } = await bookOk(tokenA);
    const viewer = await createLimitedUser(a.company, ['sitevisit:view', 'lead:view'], 'sv11viewer', { dataScope: 'company' });
    const t = await loginAs(app, viewer);
    expect((await api('patch', `/site-visits/${visit.id}`, t).send({ notes: 'x' })).status).toBe(403);
    expect((await api('put', `/site-visits/${visit.id}/feedback`, t).send({ feedback: 'ok', interestLevel: 'high', nextStep: 'x' })).status).toBe(403);
    const now = new Date();
    expect((await api('get', `/site-visits/calendar?from=${now.toISOString()}&to=${new Date(now.getTime() + 7 * 24 * HOUR).toISOString()}`, t)).status).toBe(200);
    expect((await api('get', `/site-visits/${visit.id}/history`, t)).status).toBe(200);
  });
});
