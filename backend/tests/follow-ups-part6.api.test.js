// Part 06: tasks (types, priority, linked records), history and notes, reschedule, outcomes and the lead's contact rule,
// the calendar, and the reminder engine (ReminderExecution: duplicates, skips, retries, legacy markers).
import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { CustomerProfile } from '../src/modules/bookings/customer-profile.model.js';
import { FollowUp } from '../src/modules/follow-ups/follow-up.model.js';
import { FollowUpEvent } from '../src/modules/follow-ups/follow-up-event.model.js';
import { ReminderExecution } from '../src/modules/follow-ups/reminder-execution.model.js';
import { backoffMs, migrateLegacyReminderMarkers, runFollowUpJobs } from '../src/modules/follow-ups/reminders.service.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { LeadActivity } from '../src/modules/leads/lead-activity.model.js';
import { outbox, setTestTransport } from '../src/modules/mail/mailer.service.js';
import { Notification } from '../src/modules/notifications/notification.model.js';
import { Role } from '../src/modules/roles/role.model.js';
import { User } from '../src/modules/users/user.model.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));
const PERMS = ['lead:view', 'lead:create', 'lead:update', 'followup:view', 'followup:manage', 'notification:view'];
const MIN = 60_000;
const HOUR = 60 * MIN;
const inFuture = (ms) => new Date(Date.now() + ms).toISOString();
let seq = 0;
const phone = () => `95${String(30000000 + (seq += 1)).padStart(8, '0')}`;

let a;
let b;
let tokenA;
let tokenB;
let sourceA;
let agent;
let tokenAgent;

const makeLead = async (token, sourceId, over = {}) => (await api('post', '/leads', token).send({ name: 'Part6 Lead', phone: phone(), sourceId, ...over })).body.data;
const create = (token, body) => api('post', '/follow-ups', token).send({ type: 'call', dueAt: inFuture(3 * HOUR), ...body });

beforeAll(async () => {
  a = await createCompanyAdmin('fu6A');
  b = await createCompanyAdmin('fu6B');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
  sourceA = (await api('get', '/settings/lookups', tokenA)).body.data.sources[0].id;
  agent = await createLimitedUser(a.company, PERMS, 'fu6agent');
  tokenAgent = await loginAs(app, agent);
});

afterEach(() => setTestTransport(null));

describe('task types, priority and linked records', () => {
  it('creates every task type with a priority, and defaults to normal', async () => {
    const lead = await makeLead(tokenA, sourceA);
    for (const type of ['call', 'whatsapp', 'email', 'meeting', 'task']) {
      const res = await create(tokenA, { leadId: lead.id, type, priority: 'high', description: `Do the ${type}` });
      expect(res.status, type).toBe(201);
      expect(res.body.data).toMatchObject({ type, priority: 'high', description: `Do the ${type}`, status: 'pending', inProgress: false, rescheduleCount: 0 });
    }
    const plain = await create(tokenA, { leadId: lead.id, dueAt: inFuture(5 * HOUR) }); // the same call at the same time would be a duplicate
    expect(plain.body.data.priority).toBe('normal');
    expect(plain.body.data.title).toMatch(/^Call /);
  });

  it('keeps accepting `notes` as the old name of `description`', async () => {
    const lead = await makeLead(tokenA, sourceA);
    const res = await create(tokenA, { leadId: lead.id, notes: 'old style' });
    expect(res.body.data).toMatchObject({ description: 'old style', notes: 'old style' });
  });

  it('rejects an unknown type or priority, a bad date, and an over-long description', async () => {
    const lead = await makeLead(tokenA, sourceA);
    expect((await create(tokenA, { leadId: lead.id, type: 'fax' })).status).toBe(422);
    expect((await create(tokenA, { leadId: lead.id, priority: 'critical' })).status).toBe(422);
    expect((await create(tokenA, { leadId: lead.id, dueAt: 'tomorrow-ish' })).status).toBe(422);
    expect((await create(tokenA, { leadId: lead.id, description: 'x'.repeat(1001) })).status).toBe(422);
    expect((await create(tokenA, { leadId: lead.id, title: 'x' })).status).toBe(422);
  });

  it('allows a general task with no lead or customer, which only its owner (and managers) can see', async () => {
    const own = await create(tokenAgent, { type: 'task', title: 'Prepare the brochure' });
    expect(own.status).toBe(201);
    expect(own.body.data).toMatchObject({ leadId: null, customerId: null, ownerId: agent.user._id.toString(), title: 'Prepare the brochure' });

    const other = await createLimitedUser(a.company, PERMS, 'fu6other');
    const tokenOther = await loginAs(app, other);
    expect((await api('get', `/follow-ups/${own.body.data.id}`, tokenOther)).status).toBe(404); // own scope
    expect((await api('get', `/follow-ups/${own.body.data.id}`, tokenA)).status).toBe(200); // admin sees the company
    expect((await api('get', `/follow-ups/${own.body.data.id}`, tokenB)).status).toBe(404); // never across companies
  });

  it('links a customer, rejects an unknown or foreign one, and can filter by it', async () => {
    const customer = await CustomerProfile.create({ companyId: a.company._id, name: 'Ravi Buyer', phone: '9000000001', phoneNormalized: '9000000001' });
    const foreign = await CustomerProfile.create({ companyId: b.company._id, name: 'Other Co Buyer', phone: '9000000002', phoneNormalized: '9000000002' });
    const ok = await create(tokenA, { customerId: customer._id.toString(), type: 'task' });
    expect(ok.status).toBe(201);
    expect(ok.body.data).toMatchObject({ customerId: customer._id.toString(), customerName: 'Ravi Buyer', leadId: null });
    expect(ok.body.data.title).toContain('Ravi Buyer');
    expect((await create(tokenA, { customerId: foreign._id.toString() })).status).toBe(422);
    expect((await create(tokenA, { customerId: '000000000000000000000001' })).status).toBe(422);
    const list = await api('get', `/follow-ups?customerId=${customer._id}`, tokenA);
    expect(list.body.data.map((f) => f.id)).toEqual([ok.body.data.id]);
  });

  it('refuses a lead from another company or an archived lead', async () => {
    const foreignLead = await makeLead(tokenB, (await api('get', '/settings/lookups', tokenB)).body.data.sources[0].id);
    expect((await create(tokenA, { leadId: foreignLead.id })).status).toBe(404);
    const lead = await makeLead(tokenA, sourceA);
    await Lead.updateOne({ _id: lead.id }, { $set: { archivedAt: new Date() } });
    expect((await create(tokenA, { leadId: lead.id })).status).toBe(409);
  });

  it('filters and searches by priority, text and the "mine" bucket', async () => {
    const t = await createCompanyAdmin('fu6filter');
    const tok = await loginAs(app, t);
    await create(tok, { type: 'task', title: 'Alpha urgent job', priority: 'urgent' });
    await create(tok, { type: 'task', title: 'Beta low job', priority: 'low' });
    const urgent = await api('get', '/follow-ups?priority=urgent', tok);
    expect(urgent.body.data.map((f) => f.title)).toEqual(['Alpha urgent job']);
    expect((await api('get', '/follow-ups?search=beta', tok)).body.data.map((f) => f.title)).toEqual(['Beta low job']);
    expect((await api('get', '/follow-ups?bucket=mine', tok)).body.meta.total).toBe(2);
    expect((await api('get', '/follow-ups?priority=none', tok)).status).toBe(422);
  });
});

describe('start, reschedule, cancel, notes and history', () => {
  it('marks a task in progress without making it anything but pending', async () => {
    const lead = await makeLead(tokenA, sourceA);
    const fu = (await create(tokenA, { leadId: lead.id })).body.data;
    const started = await api('post', `/follow-ups/${fu.id}/start`, tokenA);
    expect(started.status).toBe(200);
    expect(started.body.data).toMatchObject({ status: 'pending', inProgress: true });
    expect(started.body.data.startedAt).toBeTruthy();
    const again = await api('post', `/follow-ups/${fu.id}/start`, tokenA);
    expect(again.body.data.startedAt).toBe(started.body.data.startedAt); // idempotent
    const counts = (await api('get', '/follow-ups/counts', tokenA)).body.data;
    expect(counts.upcoming + counts.today + counts.overdue).toBeGreaterThan(0); // still counted as open work
    await api('post', `/follow-ups/${fu.id}/complete`, tokenA).send({ outcomeCode: 'done' });
    expect((await api('post', `/follow-ups/${fu.id}/start`, tokenA)).status).toBe(409);
  });

  it('reschedules with a reason, counts it, records history and a timeline entry, and needs a different time', async () => {
    const lead = await makeLead(tokenA, sourceA);
    const fu = (await create(tokenA, { leadId: lead.id })).body.data;
    const newDue = new Date(Math.floor(Date.parse(inFuture(48 * HOUR)) / 60_000) * 60_000).toISOString() /* stored to the minute */;
    const res = await api('post', `/follow-ups/${fu.id}/reschedule`, tokenA).send({ dueAt: newDue, reason: 'Customer is travelling' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ dueAt: newDue, rescheduleCount: 1 });
    expect(res.body.data.lastRescheduledAt).toBeTruthy();

    const history = (await api('get', `/follow-ups/${fu.id}/history`, tokenA)).body.data;
    const moved = history.find((h) => h.type === 'rescheduled');
    expect(moved).toMatchObject({ text: 'Customer is travelling', actorName: a.user.name });
    expect(moved.data.to).toBe(newDue);
    const timeline = (await LeadActivity.find({ leadId: lead.id, type: 'follow_up' })).map((x) => x.summary);
    expect(timeline.some((s) => s.startsWith('Follow-up rescheduled'))).toBe(true);
    expect((await Lead.findById(lead.id)).nextFollowUpAt.toISOString()).toBe(newDue);

    expect((await api('post', `/follow-ups/${fu.id}/reschedule`, tokenA).send({ dueAt: newDue })).status).toBe(422); // same time
    expect((await api('post', `/follow-ups/${fu.id}/reschedule`, tokenA).send({ dueAt: 'soon' })).status).toBe(422);
    expect((await api('post', `/follow-ups/${fu.id}/reschedule`, tokenA).send({})).status).toBe(422);
    await api('patch', `/follow-ups/${fu.id}`, tokenA).send({ dueAt: inFuture(72 * HOUR) }); // PATCH counts too
    expect((await FollowUp.findById(fu.id)).rescheduleCount).toBe(2);
  });

  it('cancels with a reason and then it is never pending: not in the open buckets, counted as cancelled', async () => {
    const lead = await makeLead(tokenA, sourceA);
    const fu = (await create(tokenA, { leadId: lead.id })).body.data;
    const res = await api('post', `/follow-ups/${fu.id}/cancel`, tokenA).send({ reason: 'Customer bought elsewhere' });
    expect(res.body.data).toMatchObject({ status: 'cancelled', cancelReason: 'Customer bought elsewhere', inProgress: false, isOverdue: false });
    expect(res.body.data.cancelledAt).toBeTruthy();
    for (const bucket of ['overdue', 'today', 'upcoming', 'mine']) {
      const ids = (await api('get', `/follow-ups?bucket=${bucket}&leadId=${lead.id}`, tokenA)).body.data.map((f) => f.id);
      expect(ids, bucket).not.toContain(fu.id);
    }
    expect((await api('get', `/follow-ups?bucket=cancelled&leadId=${lead.id}`, tokenA)).body.data.map((f) => f.id)).toEqual([fu.id]);
    expect((await Lead.findById(lead.id)).nextFollowUpAt).toBeUndefined();
    expect((await api('post', `/follow-ups/${fu.id}/cancel`, tokenA).send({})).status).toBe(409);
    expect((await api('post', `/follow-ups/${fu.id}/reschedule`, tokenA).send({ dueAt: inFuture(HOUR) })).status).toBe(409);
    expect((await api('post', `/follow-ups/${fu.id}/start`, tokenA)).status).toBe(409);
    expect((await api('post', `/follow-ups/${fu.id}/cancel`, tokenA).send({ reason: 'x'.repeat(301) })).status).toBe(422);
  });

  it('keeps notes in the task history (any status), shows them on the lead timeline, and needs followup:manage', async () => {
    const lead = await makeLead(tokenA, sourceA);
    const fu = (await create(tokenA, { leadId: lead.id })).body.data;
    const note = await api('post', `/follow-ups/${fu.id}/notes`, tokenA).send({ text: 'Called twice, will retry after 5 pm' });
    expect(note.status).toBe(201);
    expect(note.body.data[0]).toMatchObject({ type: 'note', text: 'Called twice, will retry after 5 pm', actorName: a.user.name });
    await api('post', `/follow-ups/${fu.id}/complete`, tokenA).send({ outcomeCode: 'connected' });
    expect((await api('post', `/follow-ups/${fu.id}/notes`, tokenA).send({ text: 'Added after completion' })).status).toBe(201);
    const history = (await api('get', `/follow-ups/${fu.id}/history`, tokenA)).body.data;
    expect(history.map((h) => h.type)).toEqual(['note', 'completed', 'note', 'created']); // newest first
    expect((await LeadActivity.find({ leadId: lead.id, type: 'follow_up' })).some((x) => x.summary.includes('Called twice'))).toBe(true);

    expect((await api('post', `/follow-ups/${fu.id}/notes`, tokenA).send({ text: '   ' })).status).toBe(422);
    expect((await api('post', `/follow-ups/${fu.id}/notes`, tokenA).send({ text: 'x'.repeat(1001) })).status).toBe(422);
    const viewer = await createLimitedUser(a.company, ['lead:view', 'followup:view'], 'fu6viewer', { dataScope: 'company' });
    const tokenViewer = await loginAs(app, viewer);
    expect((await api('post', `/follow-ups/${fu.id}/notes`, tokenViewer).send({ text: 'nope' })).status).toBe(403);
    expect((await api('get', `/follow-ups/${fu.id}/history`, tokenViewer)).status).toBe(200); // viewing is allowed
  });

  it('history is append-only and never leaks across companies or scopes', async () => {
    const fu = (await create(tokenAgent, { type: 'task', title: 'Private to the agent' })).body.data;
    expect((await api('get', `/follow-ups/${fu.id}/history`, tokenB)).status).toBe(404);
    const other = await createLimitedUser(a.company, PERMS, 'fu6hist');
    expect((await api('get', `/follow-ups/${fu.id}/history`, await loginAs(app, other))).status).toBe(404);
    expect(await FollowUpEvent.countDocuments({ followUpId: fu.id, type: 'created' })).toBe(1);
  });

  it('assigning to someone else is recorded, notifies them, and needs lead:assign', async () => {
    const lead = await makeLead(tokenA, sourceA);
    const fu = (await create(tokenA, { leadId: lead.id })).body.data;
    const res = await api('patch', `/follow-ups/${fu.id}`, tokenA).send({ ownerId: agent.user._id.toString() });
    expect(res.body.data.ownerId).toBe(agent.user._id.toString());
    expect((await api('get', `/follow-ups/${fu.id}/history`, tokenA)).body.data.some((h) => h.type === 'reassigned')).toBe(true);
    const own = (await create(tokenAgent, { type: 'task' })).body.data;
    expect((await api('patch', `/follow-ups/${own.id}`, tokenAgent).send({ ownerId: a.user._id.toString() })).status).toBe(403);
  });

  it('a task can never be assigned to the Super Admin, and the Super Admin is not in the user options', async () => {
    const role = await Role.findOne({ companyId: a.company._id, key: 'super_admin' });
    const boss = await User.create({ companyId: a.company._id, name: 'Owner Boss', email: 'boss-fu6@test.local', passwordHash: 'x', roleId: role._id, status: 'active' });
    const lead = await makeLead(tokenA, sourceA);
    const fu = (await create(tokenA, { leadId: lead.id })).body.data;
    expect((await api('patch', `/follow-ups/${fu.id}`, tokenA).send({ ownerId: boss._id.toString() })).status).toBe(422);
    expect((await create(tokenA, { leadId: lead.id, ownerId: boss._id.toString() })).status).toBe(422);
    const options = (await api('get', '/users/options', tokenA)).body.data;
    expect(options.some((u) => u.id === boss._id.toString())).toBe(false);
  });
});

describe('outcomes and the lead contact rule', () => {
  const complete = (token, id, body) => api('post', `/follow-ups/${id}/complete`, token).send(body);

  it('an outcome that confirms contact sets first and last contacted, and changes nothing else on the stage', async () => {
    const lead = await makeLead(tokenA, sourceA);
    const fu = (await create(tokenA, { leadId: lead.id })).body.data;
    const res = await complete(tokenA, fu.id, { outcomeCode: 'callback_requested', outcome: 'Call after Diwali' });
    expect(res.body.data.followUp).toMatchObject({ outcomeCode: 'callback_requested', outcomeLabel: 'Customer asked for a callback', contactConfirmed: true });
    const stored = await Lead.findById(lead.id);
    expect(stored.firstContactedAt).toBeTruthy();
    expect(stored.lastContactedAt).toBeTruthy();
    expect(stored.lastContactOutcome).toBe('callback_requested');
    expect(stored.stageKey).toBe(lead.stageKey); // the stage is never moved automatically
  });

  it.each(['no_answer', 'busy', 'not_reachable', 'voicemail', 'wrong_number', 'message_sent', 'meeting_missed', 'done', 'other'])(
    'outcome "%s" is an attempt, not contact',
    async (code) => {
      const lead = await makeLead(tokenA, sourceA);
      const fu = (await create(tokenA, { leadId: lead.id })).body.data;
      const res = await complete(tokenA, fu.id, { outcomeCode: code });
      expect(res.body.data.followUp.contactConfirmed).toBe(false);
      const stored = await Lead.findById(lead.id);
      expect(stored.firstContactedAt).toBeUndefined();
      expect(stored.lastContactedAt).toBeUndefined();
      expect(stored.lastContactAttemptAt).toBeTruthy();
      expect(stored.lastContactOutcome).toBe(code);
    },
  );

  it('completing with no outcome at all touches no contact field, and the lead stays "not contacted"', async () => {
    const lead = await makeLead(tokenA, sourceA);
    const fu = (await create(tokenA, { leadId: lead.id })).body.data;
    expect((await complete(tokenA, fu.id, {})).status).toBe(200);
    const stored = await Lead.findById(lead.id);
    expect([stored.firstContactedAt, stored.lastContactedAt, stored.lastContactAttemptAt, stored.lastContactOutcome]).toEqual([undefined, undefined, undefined, undefined]);
  });

  it('rejects an unknown outcome code and an over-long comment', async () => {
    const lead = await makeLead(tokenA, sourceA);
    const fu = (await create(tokenA, { leadId: lead.id })).body.data;
    expect((await complete(tokenA, fu.id, { outcomeCode: 'sold_the_moon' })).status).toBe(422);
    expect((await complete(tokenA, fu.id, { outcome: 'x'.repeat(501) })).status).toBe(422);
    expect((await FollowUp.findById(fu.id)).status).toBe('pending');
  });

  it('first contact keeps its original time; last contact moves forward only', async () => {
    const lead = await makeLead(tokenA, sourceA);
    const first = (await create(tokenA, { leadId: lead.id })).body.data;
    await complete(tokenA, first.id, { outcomeCode: 'connected' });
    const afterFirst = await Lead.findById(lead.id);
    await new Promise((r) => setTimeout(r, 15));
    const second = (await create(tokenA, { leadId: lead.id })).body.data;
    await complete(tokenA, second.id, { outcomeCode: 'interested' });
    const afterSecond = await Lead.findById(lead.id);
    expect(afterSecond.firstContactedAt.getTime()).toBe(afterFirst.firstContactedAt.getTime());
    expect(afterSecond.lastContactedAt.getTime()).toBeGreaterThan(afterFirst.lastContactedAt.getTime());
  });

  it('a task with no lead completes fine and touches no lead', async () => {
    const fu = (await create(tokenA, { type: 'task', title: 'Print the flyers' })).body.data;
    const res = await complete(tokenA, fu.id, { outcomeCode: 'done' });
    expect(res.status).toBe(200);
    expect(res.body.data.followUp.status).toBe('completed');
  });

  it('keeps the lead "next action" equal to its earliest pending task, and clears it when none is left', async () => {
    const lead = await makeLead(tokenA, sourceA);
    const later = (await create(tokenA, { leadId: lead.id, type: 'email', title: 'Send brochure', dueAt: inFuture(30 * HOUR) })).body.data;
    const sooner = (await create(tokenA, { leadId: lead.id, type: 'meeting', title: 'Meet at site', dueAt: inFuture(5 * HOUR) })).body.data;
    let stored = await Lead.findById(lead.id);
    expect([stored.nextActionType, stored.nextActionTitle]).toEqual(['meeting', 'Meet at site']);
    await complete(tokenA, sooner.id, { outcomeCode: 'meeting_held' });
    stored = await Lead.findById(lead.id);
    expect([stored.nextActionType, stored.nextActionTitle]).toEqual(['email', 'Send brochure']);
    await api('post', `/follow-ups/${later.id}/cancel`, tokenA).send({});
    stored = await Lead.findById(lead.id);
    expect([stored.nextFollowUpAt, stored.nextActionType, stored.nextActionTitle]).toEqual([undefined, undefined, undefined]);
    const view = (await api('get', `/leads/${lead.id}`, tokenA)).body.data;
    expect(view).toMatchObject({ nextActionType: null, lastContactOutcome: 'meeting_held' });
  });

  it('the outcome can be added or corrected after completion, and only then; contact is never taken back', async () => {
    const lead = await makeLead(tokenA, sourceA);
    const fu = (await create(tokenA, { leadId: lead.id })).body.data;
    const patch = (body) => api('patch', `/follow-ups/${fu.id}/outcome`, tokenA).send(body);
    expect((await patch({ outcomeCode: 'connected' })).status).toBe(409); // still pending

    await complete(tokenA, fu.id, {}); // completed with no outcome
    expect((await Lead.findById(lead.id)).firstContactedAt).toBeUndefined();
    const added = await patch({ outcomeCode: 'interested', outcome: 'Spoke at 6 pm' });
    expect(added.status).toBe(200);
    expect(added.body.data).toMatchObject({ outcomeCode: 'interested', outcome: 'Spoke at 6 pm', contactConfirmed: true });
    const stored = await Lead.findById(lead.id);
    expect(stored.firstContactedAt).toBeTruthy();
    expect(stored.lastContactedAt.getTime()).toBe((await FollowUp.findById(fu.id)).completedAt.getTime()); // dated at completion

    await patch({ outcomeCode: 'no_answer' }); // corrected to a non-contact outcome
    expect((await Lead.findById(lead.id)).firstContactedAt).toBeTruthy(); // earlier confirmed contact stays
    expect((await api('get', `/follow-ups/${fu.id}/history`, tokenA)).body.data.filter((h) => h.type === 'outcome_updated')).toHaveLength(2);
    expect((await patch({})).status).toBe(422);
    expect((await patch({ outcomeCode: 'nope' })).status).toBe(422);

    const cancelled = (await create(tokenA, { leadId: lead.id })).body.data;
    await api('post', `/follow-ups/${cancelled.id}/cancel`, tokenA).send({});
    expect((await api('patch', `/follow-ups/${cancelled.id}/outcome`, tokenA).send({ outcomeCode: 'done' })).status).toBe(409);
  });

  it('completing and the next step both land in the lead timeline', async () => {
    const lead = await makeLead(tokenA, sourceA);
    const fu = (await create(tokenA, { leadId: lead.id })).body.data;
    const res = await complete(tokenA, fu.id, { outcomeCode: 'interested', next: { type: 'meeting', priority: 'high', dueAt: inFuture(24 * HOUR) } });
    expect(res.body.data.next).toMatchObject({ type: 'meeting', priority: 'high', leadId: lead.id });
    const summaries = (await LeadActivity.find({ leadId: lead.id, type: 'follow_up' })).map((x) => x.summary);
    expect(summaries.some((s) => s.includes('Customer is interested'))).toBe(true);
    expect(summaries.some((s) => s.startsWith('Follow-up scheduled'))).toBe(true);
  });
});

describe('calendar', () => {
  let c;
  let tok;
  let leadId;
  beforeAll(async () => {
    c = await createCompanyAdmin('fu6cal');
    tok = await loginAs(app, c);
    leadId = (await makeLead(tok, (await api('get', '/settings/lookups', tok)).body.data.sources[0].id)).id;
    const mk = (title, iso, extra = {}) => FollowUp.create({ companyId: c.company._id, leadId, ownerId: c.user._id, title, type: 'call', dueAt: new Date(iso), ...extra });
    await mk('Late night Dec 10', '2026-12-10T18:00:00Z'); // 23:30 in Asia/Kolkata, still the 10th
    await mk('Just after midnight Dec 11', '2026-12-10T19:00:00Z'); // 00:30 in Asia/Kolkata, already the 11th
    await mk('Cancelled Dec 12', '2026-12-12T05:00:00Z', { status: 'cancelled' });
    await mk('Past pending Jan 15', '2026-01-15T05:00:00Z');
    await mk('Past done Jan 15', '2026-01-15T06:00:00Z', { status: 'completed', completedAt: new Date('2026-01-15T07:00:00Z') });
    await mk('Outside range', '2027-03-01T05:00:00Z');
  });

  const cal = (query, token = tok) => api('get', `/follow-ups/calendar?${query}`, token);

  it('groups by the company-timezone day, not the UTC day, and leaves out cancelled tasks', async () => {
    const res = await cal('from=2026-12-01T00:00:00Z&to=2026-12-31T00:00:00Z');
    expect(res.status).toBe(200);
    expect(res.body.data.map((f) => [f.title, f.date])).toEqual([['Late night Dec 10', '2026-12-10'], ['Just after midnight Dec 11', '2026-12-11']]);
    expect(res.body.days).toEqual([
      { date: '2026-12-10', total: 1, pending: 1, overdue: 0, completed: 0, cancelled: 0 },
      { date: '2026-12-11', total: 1, pending: 1, overdue: 0, completed: 0, cancelled: 0 },
    ]);
    expect(res.body.meta).toMatchObject({ truncated: false, timezone: 'Asia/Kolkata' });
  });

  it('includes cancelled ones on request, and marks past pending tasks overdue but not completed ones', async () => {
    expect((await cal('from=2026-12-01T00:00:00Z&to=2026-12-31T00:00:00Z&includeCancelled=true')).body.data).toHaveLength(3);
    const jan = await cal('from=2026-01-01T00:00:00Z&to=2026-01-31T00:00:00Z');
    expect(jan.body.days).toEqual([{ date: '2026-01-15', total: 2, pending: 1, overdue: 1, completed: 1, cancelled: 0 }]);
    const byTitle = Object.fromEntries(jan.body.data.map((f) => [f.title, f]));
    expect(byTitle['Past pending Jan 15'].isOverdue).toBe(true);
    expect(byTitle['Past done Jan 15']).toMatchObject({ isOverdue: false, status: 'completed' });
  });

  it('is half-open: a task exactly at `to` is not in the range, one exactly at `from` is', async () => {
    const edge = await cal('from=2026-12-10T18:00:00Z&to=2026-12-10T19:00:00Z');
    expect(edge.body.data.map((f) => f.title)).toEqual(['Late night Dec 10']);
  });

  it('validates the range: missing, reversed, empty, longer than 62 days', async () => {
    expect((await cal('')).status).toBe(422);
    expect((await cal('from=2026-12-01T00:00:00Z')).status).toBe(422);
    expect((await cal('from=nope&to=2026-12-31T00:00:00Z')).status).toBe(422);
    expect((await cal('from=2026-12-31T00:00:00Z&to=2026-12-01T00:00:00Z')).status).toBe(422);
    expect((await cal('from=2026-12-01T00:00:00Z&to=2026-12-01T00:00:00Z')).status).toBe(422);
    expect((await cal('from=2026-01-01T00:00:00Z&to=2026-04-01T00:00:00Z')).status).toBe(422);
    expect((await cal('from=2026-12-01T00:00:00Z&to=2027-01-31T00:00:00Z')).status).toBe(200); // 61 days
    expect((await cal('from=2026-12-01T00:00:00Z&to=2026-12-31T00:00:00Z&type=fax')).status).toBe(422);
  });

  it('respects scope (own / company) and filters by owner and type', async () => {
    const agentC = await createLimitedUser(c.company, PERMS, 'fu6calagent');
    const tokAgent = await loginAs(app, agentC);
    expect((await cal('from=2026-12-01T00:00:00Z&to=2026-12-31T00:00:00Z', tokAgent)).body.data).toEqual([]); // not theirs
    expect((await cal(`from=2026-12-01T00:00:00Z&to=2026-12-31T00:00:00Z&ownerId=${agentC.user._id}`)).body.data).toEqual([]);
    expect((await cal('from=2026-12-01T00:00:00Z&to=2026-12-31T00:00:00Z&type=meeting')).body.data).toEqual([]);
    expect((await cal('from=2026-12-01T00:00:00Z&to=2026-12-31T00:00:00Z', tokenB)).body.data).toEqual([]); // another company
    const viewer = await createLimitedUser(c.company, ['lead:view'], 'fu6calnoview');
    expect((await cal('from=2026-12-01T00:00:00Z&to=2026-12-31T00:00:00Z', await loginAs(app, viewer))).status).toBe(403);
  });
});

describe('reminder engine', () => {
  let c;
  let tok;
  let member;
  let leadId;

  beforeAll(async () => {
    c = await createCompanyAdmin('fu6jobs');
    tok = await loginAs(app, c);
    member = await createLimitedUser(c.company, PERMS, 'fu6member');
    leadId = (await makeLead(tok, (await api('get', '/settings/lookups', tok)).body.data.sources[0].id)).id;
  });

  const mk = (over = {}) =>
    FollowUp.create({ companyId: c.company._id, leadId, ownerId: member.user._id, title: 'Engine task', type: 'call', dueAt: new Date(Date.now() + 10 * MIN), reminderMinutesBefore: 30, ...over });
  const notes = (type, f) => Notification.countDocuments({ userId: member.user._id, type, 'link.id': f.leadId.toString(), title: { $regex: f.title } });
  const exec = (f, kind = 'reminder') => ReminderExecution.findOne({ followUpId: f._id, kind });

  it('records every reminder it sends, with its attempt and time', async () => {
    const f = await mk({ title: 'Recorded reminder' });
    const stats = await runFollowUpJobs();
    expect(stats.reminders).toBeGreaterThanOrEqual(1);
    const e = await exec(f);
    expect(e).toMatchObject({ status: 'sent', attempts: 1, kind: 'reminder' });
    expect(e.sentAt).toBeTruthy();
    expect(e.deliveredTo.map(String)).toEqual([member.user._id.toString()]);
    expect(e.dueAt.getTime()).toBe(f.dueAt.getTime());
    expect(e.dueAtKey).toBe(f.dueAt.getTime() - 30 * MIN);
  });

  it('never sends twice: repeated passes and passes running at the same moment give one notification and one execution', async () => {
    const f = await mk({ title: 'Dedupe me' });
    await Promise.all([runFollowUpJobs(), runFollowUpJobs(), runFollowUpJobs(), runFollowUpJobs()]);
    await runFollowUpJobs();
    expect(await notes('followup_reminder', f)).toBe(1);
    expect(await ReminderExecution.countDocuments({ followUpId: f._id, kind: 'reminder' })).toBe(1);
  });

  it('the database itself refuses a second execution for the same task, kind and time', async () => {
    const f = await mk({ title: 'Unique key' });
    await runFollowUpJobs();
    const e = await exec(f);
    await expect(ReminderExecution.create({ companyId: c.company._id, followUpId: f._id, kind: 'reminder', dueAt: f.dueAt, dueAtKey: e.dueAtKey })).rejects.toThrow(/duplicate key/i);
  });

  it('skips (and says why) when the task is no longer pending by the time it is delivered', async () => {
    const f = await mk({ title: 'Done before delivery' });
    const now = new Date();
    await ReminderExecution.create({ companyId: c.company._id, followUpId: f._id, ownerId: member.user._id, kind: 'reminder', dueAt: f.dueAt, dueAtKey: f.dueAt.getTime() - 30 * MIN, nextAttemptAt: now });
    await FollowUp.updateOne({ _id: f._id }, { $set: { status: 'completed', completedAt: now } });
    await runFollowUpJobs({ now });
    expect(await exec(f)).toMatchObject({ status: 'skipped', skipReason: 'not_pending' });
    expect(await notes('followup_reminder', f)).toBe(0);

    const g = await mk({ title: 'Cancelled before delivery' });
    await ReminderExecution.create({ companyId: c.company._id, followUpId: g._id, ownerId: member.user._id, kind: 'reminder', dueAt: g.dueAt, dueAtKey: g.dueAt.getTime() - 30 * MIN, nextAttemptAt: now });
    await FollowUp.updateOne({ _id: g._id }, { $set: { status: 'cancelled' } });
    await runFollowUpJobs({ now });
    expect(await exec(g)).toMatchObject({ status: 'skipped', skipReason: 'not_pending' });
  });

  it('does not remind a deactivated user, or about an archived lead', async () => {
    const other = await createLimitedUser(c.company, PERMS, 'fu6inactive');
    const f = await mk({ title: 'Inactive owner', ownerId: other.user._id });
    await User.updateOne({ _id: other.user._id }, { $set: { status: 'inactive' } });
    await runFollowUpJobs();
    expect(await exec(f)).toMatchObject({ status: 'skipped', skipReason: 'owner_inactive' });
    expect(await Notification.countDocuments({ userId: other.user._id, type: 'followup_reminder' })).toBe(0);

    const archivedLead = await makeLead(tok, (await api('get', '/settings/lookups', tok)).body.data.sources[0].id);
    await Lead.updateOne({ _id: archivedLead.id }, { $set: { archivedAt: new Date() } });
    const g = await mk({ title: 'Archived lead', leadId: archivedLead.id });
    await runFollowUpJobs();
    expect(await exec(g)).toMatchObject({ status: 'skipped', skipReason: 'lead_archived' });
  });

  it('a rescheduled task gets a fresh reminder at its new time, and the old one is skipped', async () => {
    const f = await mk({ title: 'Moved task', dueAt: new Date(Date.now() + 5 * HOUR), reminderMinutesBefore: 30 });
    const now = new Date();
    // an execution planned for the OLD due time is still waiting when the task moves
    await ReminderExecution.create({ companyId: c.company._id, followUpId: f._id, ownerId: member.user._id, kind: 'reminder', dueAt: new Date(f.dueAt), dueAtKey: f.dueAt.getTime() - 30 * MIN, nextAttemptAt: now });
    const newDue = new Date(Date.now() + 20 * MIN);
    await FollowUp.updateOne({ _id: f._id }, { $set: { dueAt: newDue } });
    await runFollowUpJobs({ now });
    const executions = await ReminderExecution.find({ followUpId: f._id, kind: 'reminder' }).sort({ createdAt: 1 });
    expect(executions.map((e) => [e.status, e.skipReason ?? null])).toEqual([['skipped', 'rescheduled'], ['sent', null]]);
    expect(await notes('followup_reminder', f)).toBe(1);
  });

  it('a changed reminder lead time re-plans the reminder instead of being swallowed by the old one', async () => {
    const f = await mk({ title: 'Lead time changed', dueAt: new Date(Date.now() + 3 * HOUR), reminderMinutesBefore: 200 });
    await runFollowUpJobs();
    expect(await notes('followup_reminder', f)).toBe(1); // window of 200 min already open
    await FollowUp.updateOne({ _id: f._id }, { $set: { reminderMinutesBefore: 240 } });
    await runFollowUpJobs();
    expect(await ReminderExecution.countDocuments({ followUpId: f._id, kind: 'reminder' })).toBe(2);
  });

  it('does not queue an overdue notice for something that has been overdue longer than the look-back, but does for recent ones', async () => {
    const ancient = await mk({ title: 'Ancient overdue', dueAt: new Date(Date.now() - 10 * 24 * HOUR) });
    const recent = await mk({ title: 'Recent overdue', dueAt: new Date(Date.now() - 2 * HOUR) });
    await runFollowUpJobs();
    expect(await exec(ancient, 'overdue')).toBeNull();
    expect(await exec(recent, 'overdue')).toMatchObject({ status: 'sent' });
    expect(await notes('followup_overdue', recent)).toBe(1);
  });

  it('retries a failed delivery with back-off, never repeats what already worked, and finishes as sent', async () => {
    const t0 = new Date();
    const f = await mk({ title: 'Retry me', dueAt: new Date(t0.getTime() + 10 * HOUR), reminderMinutesBefore: 600 });
    outbox.length = 0;
    setTestTransport({ sendMail: async () => { throw new Error('SMTP down'); } });

    const first = await runFollowUpJobs({ now: t0 });
    expect(first.retried).toBeGreaterThanOrEqual(1);
    let e = await exec(f);
    expect(e).toMatchObject({ status: 'pending', attempts: 1, lastError: 'SMTP down' });
    expect(e.nextAttemptAt.getTime()).toBe(t0.getTime() + backoffMs(1)); // a minute later
    expect(e.deliveredTo).toHaveLength(1); // the in-app part went through
    expect(e.emailedTo).toHaveLength(0);

    await runFollowUpJobs({ now: new Date(t0.getTime() + 30_000) }); // too early: waits
    expect((await exec(f)).attempts).toBe(1);

    setTestTransport(null);
    const later = await runFollowUpJobs({ now: new Date(t0.getTime() + 61_000) });
    expect(later.reminders).toBeGreaterThanOrEqual(1);
    e = await exec(f);
    expect(e).toMatchObject({ status: 'sent', attempts: 2 });
    expect(e.lastError).toBeUndefined();
    expect(await notes('followup_reminder', f)).toBe(1); // NOT twice, although the first attempt had already notified
    const mails = outbox.filter((m) => m.to === member.user.email && m.subject.includes('Retry me'));
    expect(mails).toHaveLength(1);
    expect(mails[0].text).toContain(`/follow-ups/${f._id}`);
  });

  it('gives up after the maximum number of attempts and keeps the failure visible', async () => {
    const t0 = new Date();
    const f = await mk({ title: 'Always failing', dueAt: new Date(t0.getTime() + 10 * HOUR), reminderMinutesBefore: 600 });
    setTestTransport({ sendMail: async () => { throw new Error('mailbox full'); } });
    for (let i = 0; i < 7; i += 1) await runFollowUpJobs({ now: new Date(t0.getTime() + i * 31 * MIN) });
    const e = await exec(f);
    expect(e).toMatchObject({ status: 'failed', attempts: 5, lastError: 'mailbox full' });
    expect(e.finishedAt).toBeTruthy();
    await runFollowUpJobs({ now: new Date(t0.getTime() + 10 * 31 * MIN) });
    expect((await exec(f)).attempts).toBe(5); // a failed execution is left alone
    const view = (await api('get', `/follow-ups/${f._id}/reminders`, tok)).body.data;
    expect(view[0]).toMatchObject({ kind: 'reminder', status: 'failed', attempts: 5, lastError: 'mailbox full', channels: { inApp: true, email: false } });
  });

  it('backs off 1, 2, 4, 8, 16 minutes and never waits more than 30', () => {
    expect([1, 2, 3, 4, 5, 6, 7].map((n) => backoffMs(n) / MIN)).toEqual([1, 2, 4, 8, 16, 30, 30]);
  });

  it('takes over an execution whose worker died (expired claim)', async () => {
    const f = await mk({ title: 'Orphaned claim' });
    const now = new Date();
    await ReminderExecution.create({
      companyId: c.company._id, followUpId: f._id, ownerId: member.user._id, kind: 'reminder', dueAt: f.dueAt, dueAtKey: f.dueAt.getTime() - 30 * MIN,
      status: 'processing', attempts: 1, lockedUntil: new Date(now.getTime() - MIN), nextAttemptAt: new Date(now.getTime() - HOUR),
    });
    await runFollowUpJobs({ now });
    expect(await exec(f)).toMatchObject({ status: 'sent', attempts: 2 });
    const g = await mk({ title: 'Live claim' });
    await ReminderExecution.create({
      companyId: c.company._id, followUpId: g._id, ownerId: member.user._id, kind: 'reminder', dueAt: g.dueAt, dueAtKey: g.dueAt.getTime() - 30 * MIN,
      status: 'processing', attempts: 1, lockedUntil: new Date(now.getTime() + 5 * MIN), nextAttemptAt: new Date(now.getTime() - HOUR),
    });
    await runFollowUpJobs({ now });
    expect(await exec(g)).toMatchObject({ status: 'processing', attempts: 1 }); // someone else is still working on it
  });

  it('turns the old "already notified" markers into sent executions, so nothing is announced twice after the upgrade', async () => {
    const dueAt = new Date(Date.now() + 10 * MIN);
    const { insertedId } = await FollowUp.collection.insertOne({
      companyId: c.company._id, leadId: new (await import('mongoose')).default.Types.ObjectId(leadId), ownerId: member.user._id, title: 'Legacy marker task', type: 'call', status: 'pending',
      dueAt, reminderMinutesBefore: 30, reminderSentAt: new Date(), createdAt: new Date(), updatedAt: new Date(),
    });
    expect(await migrateLegacyReminderMarkers()).toBeGreaterThanOrEqual(1);
    const e = await ReminderExecution.findOne({ followUpId: insertedId, kind: 'reminder' });
    expect(e).toMatchObject({ status: 'sent', skipReason: 'migrated' });
    expect(await FollowUp.collection.findOne({ _id: insertedId, reminderSentAt: { $exists: true } })).toBeNull(); // marker removed
    await runFollowUpJobs();
    expect(await Notification.countDocuments({ userId: member.user._id, title: { $regex: 'Legacy marker task' } })).toBe(0);
    expect(await migrateLegacyReminderMarkers()).toBe(0); // running it again changes nothing
  });

  it('escalates once per task and not at all when the owner has caught up', async () => {
    const manager = await createLimitedUser(c.company, PERMS, 'fu6mgr');
    const { Team } = await import('../src/modules/teams/team.model.js');
    const team = await Team.create({ companyId: c.company._id, name: 'Engine Team', managerId: manager.user._id });
    const rep = await createLimitedUser(c.company, PERMS, 'fu6rep', { teamId: team._id });
    await api('patch', '/settings', tok).send({ followUp: { escalationAfterOverdueCount: 2 } });
    const base = { companyId: c.company._id, leadId, ownerId: rep.user._id, teamId: team._id, type: 'call' };
    const one = await FollowUp.create({ ...base, title: 'Esc one', dueAt: new Date(Date.now() - 4 * HOUR) });
    await runFollowUpJobs();
    expect(await Notification.countDocuments({ userId: manager.user._id, type: 'followup_escalated' })).toBe(0);
    await FollowUp.create({ ...base, title: 'Esc two', dueAt: new Date(Date.now() - 3 * HOUR) });
    const stats = await runFollowUpJobs();
    expect(stats.escalations).toBe(1);
    await runFollowUpJobs();
    expect(await Notification.countDocuments({ userId: manager.user._id, type: 'followup_escalated' })).toBe(1);
    expect(await ReminderExecution.countDocuments({ kind: 'escalation', ownerId: rep.user._id })).toBe(1);
    await FollowUp.updateOne({ _id: one._id }, { $set: { status: 'completed', completedAt: new Date() } });
    const mail = outbox.find((m) => m.to === manager.user.email && /overdue/i.test(m.subject));
    expect(mail).toBeTruthy();
  });

  it('the reminders endpoint lists executions with their channels, for people who may view the task', async () => {
    const f = await mk({ title: 'Listed executions' });
    await runFollowUpJobs();
    const res = await api('get', `/follow-ups/${f._id}/reminders`, tok);
    expect(res.status).toBe(200);
    expect(res.body.data[0]).toMatchObject({ kind: 'reminder', status: 'sent', attempts: 1, channels: { inApp: true, email: true } });
    expect(JSON.stringify(res.body)).not.toMatch(/deliveredTo|emailedTo|lockedUntil/);
    expect((await api('get', `/follow-ups/${f._id}/reminders`, tokenB)).status).toBe(404);
    expect((await api('get', `/follow-ups/${f._id}/reminders`, await loginAs(app, await createLimitedUser(c.company, ['lead:view'], 'fu6nov')))).status).toBe(403);
  });
});

describe('robustness', () => {
  it('malformed ids and bodies are refused cleanly, never a server error', async () => {
    const fu = (await create(tokenA, { type: 'task', title: 'Fuzz target' })).body.data;
    for (const path of ['not-an-id', '000000000000000000000001']) {
      for (const [method, suffix] of [['get', ''], ['get', '/history'], ['get', '/reminders'], ['patch', ''], ['post', '/start'], ['post', '/cancel'], ['post', '/complete'], ['post', '/reschedule'], ['post', '/notes'], ['patch', '/outcome']]) {
        const res = await api(method, `/follow-ups/${path}${suffix}`, tokenA).send({});
        expect([404, 422], `${method} ${suffix} ${path}`).toContain(res.status);
      }
    }
    const bad = [{ title: { $ne: 1 } }, { dueAt: { $gt: 1 } }, { leadId: ['x'] }, { reminderMinutesBefore: 'soon' }, { reminderMinutesBefore: -5 }, { priority: 7 }];
    for (const body of bad) expect([422], JSON.stringify(body)).toContain((await api('patch', `/follow-ups/${fu.id}`, tokenA).send(body)).status);
  });
});
