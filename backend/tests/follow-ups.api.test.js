import http from 'node:http';
import { io as connect } from 'socket.io-client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { runFollowUpJobs } from '../src/modules/follow-ups/jobs/follow-ups.jobs.js';
import { AuditLog } from '../src/modules/audit-logs/audit-log.model.js';
import { FollowUp } from '../src/modules/follow-ups/follow-up.model.js';
import { ReminderExecution } from '../src/modules/follow-ups/reminder-execution.model.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { LeadActivity } from '../src/modules/leads/lead-activity.model.js';
import { Notification } from '../src/modules/notifications/notification.model.js';
import { Team } from '../src/modules/teams/team.model.js';
import { closeRealtime, initRealtime } from '../src/realtime/index.js';
import { dayBounds } from '../src/utils/timezone.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));
const FU_PERMS = ['lead:view', 'lead:create', 'lead:update', 'followup:view', 'followup:manage', 'notification:view'];

const MIN = 60_000;
const HOUR = 60 * MIN;
const inFuture = (ms) => new Date(Date.now() + ms).toISOString();
let seq = 0;
const phone = () => `96${String(20000000 + (seq += 1)).padStart(8, '0')}`;

let a;
let b;
let tokenA;
let tokenB;
let sourceA;
let sourceB;

const sourceOf = async (token) => (await api('get', '/settings/lookups', token)).body.data.sources[0].id;
const makeLead = async (token, sourceId, over = {}) =>
  (await api('post', '/leads', token).send({ name: 'FU Lead', phone: phone(), sourceId, ...over })).body.data;
const schedule = (token, leadId, over = {}) =>
  api('post', '/follow-ups', token).send({ leadId, type: 'call', dueAt: inFuture(2 * HOUR), ...over });

beforeAll(async () => {
  a = await createCompanyAdmin('fuA');
  b = await createCompanyAdmin('fuB');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
  sourceA = await sourceOf(tokenA);
  sourceB = await sourceOf(tokenB);
});

describe('timezone helper', () => {
  it('computes the calendar day in the company timezone', () => {
    // 2026-11-17 22:00 UTC is already 03:30 on the 18th in India.
    const { start, end } = dayBounds(new Date('2026-11-17T22:00:00Z'), 'Asia/Kolkata');
    expect(start.toISOString()).toBe('2026-11-17T18:30:00.000Z');
    expect(end.toISOString()).toBe('2026-11-18T18:30:00.000Z');
    const utc = dayBounds(new Date('2026-11-17T22:00:00Z'), 'UTC');
    expect(utc.start.toISOString()).toBe('2026-11-17T00:00:00.000Z');
  });
});

describe('create follow-ups', () => {
  it('schedules a follow-up, syncs the lead, writes the timeline and audit', async () => {
    const lead = await makeLead(tokenA, sourceA, { ownerId: a.user._id.toString() });
    const res = await schedule(tokenA, lead.id, { notes: 'Ask about budget' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      leadId: lead.id, leadName: 'FU Lead', ownerName: 'Test Admin', type: 'call',
      title: 'Call FU Lead', status: 'pending', isOverdue: false, reminderMinutesBefore: 30,
    });
    const stored = await Lead.findById(lead.id);
    expect(stored.nextFollowUpAt.toISOString()).toBe(res.body.data.dueAt);
    expect(await LeadActivity.countDocuments({ leadId: lead.id, type: 'follow_up' })).toBe(1);
    expect(await AuditLog.countDocuments({ entityId: res.body.data.id, action: 'followup.create' })).toBe(1);
  });

  it("keeps the lead's next follow-up equal to the earliest pending one", async () => {
    const lead = await makeLead(tokenA, sourceA);
    const later = await schedule(tokenA, lead.id, { dueAt: inFuture(48 * HOUR) });
    const sooner = await schedule(tokenA, lead.id, { dueAt: inFuture(3 * HOUR) });
    expect((await Lead.findById(lead.id)).nextFollowUpAt.toISOString()).toBe(sooner.body.data.dueAt);
    await api('post', `/follow-ups/${sooner.body.data.id}/cancel`, tokenA);
    expect((await Lead.findById(lead.id)).nextFollowUpAt.toISOString()).toBe(later.body.data.dueAt);
    await api('post', `/follow-ups/${later.body.data.id}/cancel`, tokenA);
    expect((await Lead.findById(lead.id)).nextFollowUpAt).toBeUndefined();
  });

  it('validates input and rejects archived / other-company leads', async () => {
    const lead = await makeLead(tokenA, sourceA);
    const bad = await api('post', '/follow-ups', tokenA).send({ leadId: 'nope', type: 'fax', dueAt: 'tomorrow-ish' });
    expect(bad.status).toBe(422);
    expect(bad.body.details.map((d) => d.path)).toEqual(expect.arrayContaining(['leadId', 'type', 'dueAt']));
    expect((await api('post', '/follow-ups', tokenA).send({ leadId: lead.id, dueAt: inFuture(HOUR), reminderMinutesBefore: -5 })).status).toBe(422);

    const foreign = await makeLead(tokenB, sourceB);
    expect((await schedule(tokenA, foreign.id)).status).toBe(404);
    await api('post', `/leads/${lead.id}/archive`, tokenA);
    expect((await schedule(tokenA, lead.id)).status).toBe(409);
  });

  it('lets agents schedule only for themselves; managers can assign others and the owner is notified', async () => {
    const agent = await createLimitedUser(a.company, FU_PERMS, 'fuagent');
    const tAgent = await loginAs(app, agent);
    const mine = await makeLead(tAgent, sourceA);
    const own = await schedule(tAgent, mine.id);
    expect(own.status).toBe(201);
    expect(own.body.data.ownerId).toBe(agent.user._id.toString());
    expect((await schedule(tAgent, mine.id, { ownerId: a.user._id.toString() })).status).toBe(403);

    const lead = await makeLead(tokenA, sourceA);
    const assigned = await schedule(tokenA, lead.id, { ownerId: agent.user._id.toString(), title: 'Site visit prep' });
    expect(assigned.status).toBe(201);
    const note = await Notification.findOne({ userId: agent.user._id, type: 'followup_assigned' });
    expect(note.title).toContain('Site visit prep');
    expect((await schedule(tokenA, lead.id, { ownerId: b.user._id.toString() })).status).toBe(422);
  });

  it('enforces followup:view / followup:manage', async () => {
    const viewer = await createLimitedUser(a.company, ['lead:view', 'followup:view'], 'fuviewer', { dataScope: 'company' });
    const t = await loginAs(app, viewer);
    expect((await api('get', '/follow-ups', t)).status).toBe(200);
    const lead = await makeLead(tokenA, sourceA);
    expect((await schedule(t, lead.id)).status).toBe(403);
    const none = await createLimitedUser(a.company, ['lead:view'], 'funone');
    expect((await api('get', '/follow-ups', await loginAs(app, none))).status).toBe(403);
  });
});

describe('list, buckets and scope', () => {
  let c;
  let tokenC;
  let sourceC;
  let leadId;

  beforeAll(async () => {
    c = await createCompanyAdmin('fuList');
    tokenC = await loginAs(app, c);
    sourceC = await sourceOf(tokenC);
    leadId = (await makeLead(tokenC, sourceC)).id;
    const mk = (title, dueAt, extra = {}) =>
      FollowUp.create({ companyId: c.company._id, leadId, ownerId: c.user._id, title, dueAt, type: 'call', ...extra });
    const { end } = dayBounds(new Date(), 'Asia/Kolkata');
    await mk('Overdue one', new Date(Date.now() - 3 * HOUR));
    await mk('Overdue two', new Date(Date.now() - 26 * HOUR));
    await mk('Later today', new Date(Math.min(Date.now() + 10 * MIN, end.getTime() - MIN)));
    await mk('Tomorrow', new Date(end.getTime() + 2 * HOUR));
    await mk('Next week', new Date(Date.now() + 7 * 24 * HOUR));
    await mk('Done already', new Date(Date.now() - 5 * HOUR), { status: 'completed', completedAt: new Date() });
    await mk('Cancelled one', new Date(Date.now() + HOUR), { status: 'cancelled' });
  });

  const titles = async (query, token = tokenC) =>
    (await api('get', `/follow-ups?${query}`, token)).body.data.map((f) => f.title);

  it('splits pending follow-ups into disjoint overdue / today / upcoming buckets', async () => {
    expect((await titles('bucket=overdue')).sort()).toEqual(['Overdue one', 'Overdue two']);
    expect(await titles('bucket=today')).toEqual(['Later today']);
    expect(await titles('bucket=upcoming')).toEqual(['Tomorrow', 'Next week']);
    expect(await titles('bucket=completed')).toEqual(['Done already']);
    const counts = (await api('get', '/follow-ups/counts', tokenC)).body.data;
    expect(counts).toMatchObject({ overdue: 2, today: 1, upcoming: 2, completed: 1, cancelled: 1, all: 7 });
  });

  it('marks overdue rows, orders by due date, and paginates', async () => {
    const all = await api('get', '/follow-ups?bucket=overdue', tokenC);
    expect(all.body.data.every((f) => f.isOverdue)).toBe(true);
    expect(all.body.data.map((f) => f.title)).toEqual(['Overdue two', 'Overdue one']); // oldest first
    const page = await api('get', '/follow-ups?limit=2&page=2', tokenC);
    expect(page.body.meta).toMatchObject({ page: 2, limit: 2, total: 7, totalPages: 4 });
  });

  it('filters by date range, status, type, lead and owner', async () => {
    const from = new Date(Date.now() + 6 * 24 * HOUR).toISOString();
    expect(await titles(`from=${encodeURIComponent(from)}`)).toEqual(['Next week']);
    expect(await titles('status=cancelled')).toEqual(['Cancelled one']);
    expect((await titles('type=meeting')).length).toBe(0);
    expect((await titles(`leadId=${leadId}`)).length).toBe(7);
    expect((await titles(`ownerId=${c.user._id}`)).length).toBe(7);
    expect((await api('get', '/follow-ups?bucket=nonsense', tokenC)).status).toBe(422);
  });

  it('limits agents to their own follow-ups and teams to their team, and isolates companies', async () => {
    const team = await Team.create({ companyId: c.company._id, name: 'FU Team' });
    const lead1 = await createLimitedUser(c.company, FU_PERMS, 'fulead', { dataScope: 'team', teamId: team._id });
    const mate = await createLimitedUser(c.company, FU_PERMS, 'fumate', { dataScope: 'own', teamId: team._id });
    const tLead = await loginAs(app, lead1);
    const tMate = await loginAs(app, mate);

    expect((await titles('', tMate)).length).toBe(0); // admin's follow-ups are not theirs
    const mateLead = await makeLead(tMate, sourceC);
    await schedule(tMate, mateLead.id, { title: 'Mate follow-up' });
    expect(await titles('', tMate)).toEqual(['Mate follow-up']);
    expect(await titles('', tLead)).toEqual(['Mate follow-up']); // team scope
    expect((await titles('', tokenC)).length).toBe(8);
    expect((await titles('', tokenB)).length).toBe(0);

    const stray = await FollowUp.findOne({ title: 'Mate follow-up' });
    expect((await api('get', `/follow-ups/${stray._id}`, tokenB)).status).toBe(404);
    expect((await api('post', `/follow-ups/${stray._id}/cancel`, tokenB)).status).toBe(404);
  });
});

describe('update, reschedule, complete, cancel', () => {
  it('reschedules a follow-up, counts it, and gives the new time its own reminder', async () => {
    const lead = await makeLead(tokenA, sourceA);
    const created = (await schedule(tokenA, lead.id)).body.data;

    const newDue = new Date(Math.floor(Date.parse(inFuture(30 * HOUR)) / 60_000) * 60_000).toISOString() /* stored to the minute */;
    const res = await api('patch', `/follow-ups/${created.id}`, tokenA).send({ dueAt: newDue, notes: 'moved' });
    expect(res.status).toBe(200);
    expect(res.body.data.dueAt).toBe(newDue);
    const stored = await FollowUp.findById(created.id);
    expect(stored.rescheduleCount).toBe(1);
    expect(stored.lastRescheduledAt).toBeTruthy();
    expect((await Lead.findById(lead.id)).nextFollowUpAt.toISOString()).toBe(newDue);
    expect(await AuditLog.countDocuments({ entityId: created.id, action: 'followup.reschedule' })).toBe(1);
    expect((await api('patch', `/follow-ups/${created.id}`, tokenA).send({})).status).toBe(422);
  });

  it('completes a call with a confirmed outcome: records it, marks contact, and can schedule the next step', async () => {
    const lead = await makeLead(tokenA, sourceA);
    const fu = (await schedule(tokenA, lead.id)).body.data;
    const nextDue = new Date(Math.floor(Date.parse(inFuture(72 * HOUR)) / 60_000) * 60_000).toISOString() /* stored to the minute */;
    const res = await api('post', `/follow-ups/${fu.id}/complete`, tokenA).send({
      outcomeCode: 'interested',
      outcome: 'Interested, wants a visit',
      next: { type: 'site_visit', dueAt: nextDue },
    });
    expect(res.status).toBe(200);
    expect(res.body.data.followUp).toMatchObject({ status: 'completed', outcome: 'Interested, wants a visit', outcomeCode: 'interested', contactConfirmed: true });
    expect(res.body.data.next).toMatchObject({ type: 'site_visit', status: 'pending', dueAt: nextDue });

    const stored = await Lead.findById(lead.id);
    expect(stored.firstContactedAt).toBeTruthy();
    expect(stored.lastContactedAt).toBeTruthy();
    expect(stored.nextFollowUpAt.toISOString()).toBe(nextDue);
    const timeline = (await LeadActivity.find({ leadId: lead.id, type: 'follow_up' })).map((x) => x.summary);
    expect(timeline.some((s) => s.startsWith('Follow-up completed') && s.includes('Interested'))).toBe(true);

    expect((await api('post', `/follow-ups/${fu.id}/complete`, tokenA).send({})).status).toBe(409);
    expect((await api('patch', `/follow-ups/${fu.id}`, tokenA).send({ title: 'Edited' })).status).toBe(409);
    expect((await api('post', `/follow-ups/${fu.id}/cancel`, tokenA)).status).toBe(409);
  });

  it('does not count a plain task as contact with the lead', async () => {
    const lead = await makeLead(tokenA, sourceA);
    const fu = (await schedule(tokenA, lead.id, { type: 'task' })).body.data;
    await api('post', `/follow-ups/${fu.id}/complete`, tokenA).send({});
    expect((await Lead.findById(lead.id)).firstContactedAt).toBeUndefined();
  });

  it('cancels a follow-up and needs followup:manage', async () => {
    const lead = await makeLead(tokenA, sourceA, { ownerId: a.user._id.toString() });
    const fu = (await schedule(tokenA, lead.id)).body.data;
    const viewer = await createLimitedUser(a.company, ['lead:view', 'followup:view'], 'fuview2', { dataScope: 'company' });
    expect((await api('post', `/follow-ups/${fu.id}/cancel`, await loginAs(app, viewer))).status).toBe(403);
    const res = await api('post', `/follow-ups/${fu.id}/cancel`, tokenA);
    expect(res.body.data.status).toBe('cancelled');
  });
});

describe('reminder, overdue and escalation jobs', () => {
  let c;
  let tokenC;
  let sourceC;
  let agent;

  beforeAll(async () => {
    c = await createCompanyAdmin('fuJobs');
    tokenC = await loginAs(app, c);
    sourceC = await sourceOf(tokenC);
    agent = await createLimitedUser(c.company, FU_PERMS, 'jobagent');
  });

  const mk = async (over = {}) => {
    const lead = await makeLead(tokenC, sourceC);
    return FollowUp.create({
      companyId: c.company._id, leadId: lead.id, ownerId: agent.user._id, title: 'Job follow-up', type: 'call',
      dueAt: new Date(Date.now() + 10 * MIN), reminderMinutesBefore: 30, ...over,
    });
  };
  const countFor = (type, followUp) => Notification.countDocuments({ userId: agent.user._id, type, 'link.id': followUp.leadId.toString() });

  it('sends a reminder inside the window, exactly once, and not before it', async () => {
    const soon = await mk();
    const far = await mk({ dueAt: new Date(Date.now() + 5 * HOUR) });
    const first = await runFollowUpJobs();
    expect(first.reminders).toBeGreaterThanOrEqual(1);
    const second = await runFollowUpJobs();
    expect(second.reminders).toBe(0); // idempotent re-run
    expect(await countFor('followup_reminder', soon)).toBe(1);
    expect(await countFor('followup_reminder', far)).toBe(0);
    const execution = await ReminderExecution.findOne({ followUpId: soon._id, kind: 'reminder' });
    expect(execution).toMatchObject({ status: 'sent', attempts: 1 });
  });

  it('honours a per-follow-up reminder lead time and skips completed or cancelled ones', async () => {
    const early = await mk({ dueAt: new Date(Date.now() + 90 * MIN), reminderMinutesBefore: 120 });
    const done = await mk({ status: 'completed', completedAt: new Date() });
    const cancelled = await mk({ status: 'cancelled' });
    await runFollowUpJobs();
    expect(await countFor('followup_reminder', early)).toBe(1);
    expect(await countFor('followup_reminder', done)).toBe(0);
    expect(await countFor('followup_reminder', cancelled)).toBe(0);
  });

  it('notifies once when a follow-up becomes overdue', async () => {
    const late = await mk({ dueAt: new Date(Date.now() - 2 * HOUR) });
    await runFollowUpJobs();
    await runFollowUpJobs();
    expect(await countFor('followup_overdue', late)).toBe(1);
    expect(await countFor('followup_reminder', late)).toBe(0); // no reminder for something already late
  });

  it('re-arms notifications after a reschedule', async () => {
    const f = await mk({ dueAt: new Date(Date.now() - HOUR) });
    await runFollowUpJobs();
    expect(await countFor('followup_overdue', f)).toBe(1);
    const t = await loginAs(app, agent);
    await api('patch', `/follow-ups/${f._id}`, t).send({ dueAt: inFuture(5 * MIN) });
    await runFollowUpJobs();
    expect(await countFor('followup_reminder', f)).toBe(1);
  });

  it('escalates to the team manager when an agent has too many overdue follow-ups', async () => {
    const manager = await createLimitedUser(c.company, FU_PERMS, 'jobmanager');
    const team = await Team.create({ companyId: c.company._id, name: 'Job Team', managerId: manager.user._id });
    const member = await createLimitedUser(c.company, FU_PERMS, 'jobmember', { teamId: team._id });
    await api('patch', '/settings', tokenC).send({ followUp: { escalationAfterOverdueCount: 2 } });
    const lead = await makeLead(tokenC, sourceC);
    const base = { companyId: c.company._id, leadId: lead.id, ownerId: member.user._id, teamId: team._id, type: 'call' };
    await FollowUp.create({ ...base, title: 'Late A', dueAt: new Date(Date.now() - 3 * HOUR) });
    await runFollowUpJobs();
    expect(await Notification.countDocuments({ userId: manager.user._id, type: 'followup_escalated' })).toBe(0); // only 1 overdue
    await FollowUp.create({ ...base, title: 'Late B', dueAt: new Date(Date.now() - 2 * HOUR) });
    const stats = await runFollowUpJobs();
    expect(stats.escalations).toBe(1);
    const esc = await Notification.findOne({ userId: manager.user._id, type: 'followup_escalated' });
    expect(esc.title).toContain('User jobmember has 2 overdue follow-ups');
    await runFollowUpJobs();
    expect(await Notification.countDocuments({ userId: manager.user._id, type: 'followup_escalated' })).toBe(1);
  });

  it('turns escalation off when the threshold is 0', async () => {
    const d = await createCompanyAdmin('fuNoEsc');
    const t = await loginAs(app, d);
    const src = await sourceOf(t);
    await api('patch', '/settings', t).send({ followUp: { escalationAfterOverdueCount: 0 } });
    const lead = await makeLead(t, src);
    for (let i = 0; i < 3; i += 1) {
      await FollowUp.create({ companyId: d.company._id, leadId: lead.id, ownerId: d.user._id, title: `Late ${i}`, type: 'call', dueAt: new Date(Date.now() - (i + 1) * HOUR) });
    }
    const stats = await runFollowUpJobs();
    expect(stats.escalations).toBe(0);
  });
});

describe('notifications API', () => {
  let agent;
  let tAgent;
  beforeAll(async () => {
    agent = await createLimitedUser(a.company, FU_PERMS, 'noteuser');
    tAgent = await loginAs(app, agent);
    for (let i = 0; i < 3; i += 1) {
      await Notification.create({ companyId: a.company._id, userId: agent.user._id, type: 'system', title: `Hello ${i}` });
    }
    await Notification.create({ companyId: a.company._id, userId: a.user._id, type: 'system', title: 'Admin only' });
  });

  it('lists only my notifications, newest first, with unread count and pagination', async () => {
    const res = await api('get', '/notifications?limit=2', tAgent);
    expect(res.status).toBe(200);
    expect(res.body.data.map((n) => n.title)).toEqual(['Hello 2', 'Hello 1']);
    expect(res.body.meta.total).toBe(3);
    expect(res.body.data.every((n) => n.read === false)).toBe(true);
    expect((await api('get', '/notifications/unread-count', tAgent)).body.data.count).toBe(3);
    expect(JSON.stringify(res.body)).not.toContain('Admin only');
  });

  it('marks one or all notifications read, and cannot touch someone else’s', async () => {
    const first = (await api('get', '/notifications', tAgent)).body.data[0];
    expect((await api('post', `/notifications/${first.id}/read`, tAgent)).status).toBe(200);
    expect((await api('get', '/notifications/unread-count', tAgent)).body.data.count).toBe(2);
    expect((await api('get', '/notifications?unread=true', tAgent)).body.meta.total).toBe(2);

    const adminOne = await Notification.findOne({ userId: a.user._id, title: 'Admin only' });
    expect((await api('post', `/notifications/${adminOne._id}/read`, tAgent)).status).toBe(404);
    expect((await api('post', `/notifications/${adminOne._id}/read`, tokenB)).status).toBe(404);

    expect((await api('post', '/notifications/read-all', tAgent)).body.data.updated).toBe(2);
    expect((await api('get', '/notifications/unread-count', tAgent)).body.data.count).toBe(0);
    expect((await Notification.findById(adminOne._id)).readAt).toBeUndefined();
  });

  it('requires notification:view', async () => {
    const none = await createLimitedUser(a.company, ['lead:view'], 'nonotif');
    expect((await api('get', '/notifications', await loginAs(app, none))).status).toBe(403);
    expect((await request(app).get('/api/v1/notifications')).status).toBe(401);
  });
});

describe('realtime (Socket.IO)', () => {
  let server;
  let url;
  let agent;
  let token;
  const sockets = [];

  beforeAll(async () => {
    server = http.createServer(app);
    initRealtime(server);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${server.address().port}`;
    agent = await createLimitedUser(a.company, FU_PERMS, 'rtagent');
    token = await loginAs(app, agent);
  });

  afterAll(async () => {
    sockets.forEach((s) => s.close());
    await closeRealtime();
    await new Promise((resolve) => server.close(resolve));
  });

  const open = (auth) =>
    new Promise((resolve, reject) => {
      const s = connect(url, { auth, transports: ['websocket'], reconnection: false });
      sockets.push(s);
      s.on('connect', () => resolve(s));
      s.on('connect_error', reject);
    });

  it('rejects sockets without a valid token', async () => {
    await expect(open({})).rejects.toThrow(/unauthorized/);
    await expect(open({ token: 'garbage' })).rejects.toThrow(/unauthorized/);
  });

  it('pushes a new notification to that user only, as soon as it is created', async () => {
    const mine = await open({ token });
    const other = await open({ token: tokenA });
    const got = new Promise((resolve) => mine.once('notification', resolve));
    let leaked = false;
    other.on('notification', () => {
      leaked = true;
    });

    const lead = await makeLead(tokenA, sourceA);
    await schedule(tokenA, lead.id, { ownerId: agent.user._id.toString(), title: 'Live push' });
    const payload = await got;
    expect(payload).toMatchObject({ type: 'followup_assigned', read: false });
    expect(payload.title).toContain('Live push');
    await new Promise((r) => setTimeout(r, 100));
    expect(leaked).toBe(false);
  });

  it('broadcasts lead changes to the company room only', async () => {
    const same = await open({ token });
    const otherCompany = await open({ token: tokenB });
    const got = new Promise((resolve) => same.once('lead:changed', resolve));
    let leaked = false;
    otherCompany.on('lead:changed', () => {
      leaked = true;
    });
    const lead = await makeLead(tokenA, sourceA);
    expect((await got).id).toBe(lead.id);
    await new Promise((r) => setTimeout(r, 100));
    expect(leaked).toBe(false);
  });
});
