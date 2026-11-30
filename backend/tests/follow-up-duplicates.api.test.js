// Duplicate follow-up prevention: manual, automation, simultaneous requests, edits, merge and hand-over.
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { ACTION_RUNNERS } from '../src/modules/automation/automation.actions.js';
import { dedupeKeyFor, findDuplicateGroups } from '../src/modules/follow-ups/follow-up.dedupe.js';
import { FollowUp } from '../src/modules/follow-ups/follow-up.model.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { getSettingsDocument } from '../src/modules/settings/company-settings.service.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));

const HOUR = 3_600_000;
/** A whole minute in the future; `plus` moves it by seconds. */
let slot = 0;
const nextSlot = () => new Date(Math.floor(Date.now() / 60_000) * 60_000 + (24 + (slot += 1)) * HOUR);
const plus = (date, seconds) => new Date(date.getTime() + seconds * 1000);

let a;
let token;
let sourceId;
let seq = 0;

const makeLead = async (over = {}) =>
  (await api('post', '/leads', token).send({ name: 'Dup Lead', phone: `97${String(30000000 + (seq += 1))}`, sourceId, ownerId: a.user._id.toString(), ...over })).body.data;
const create = (body, as = token) => api('post', '/follow-ups', as).send({ type: 'call', ...body });
const openCount = (leadId) => FollowUp.countDocuments({ leadId, status: 'pending' });

beforeAll(async () => {
  await FollowUp.init(); // the unique index must exist before the race tests
  a = await createCompanyAdmin('dupA');
  token = await loginAs(app, a);
  sourceId = (await api('get', '/settings/lookups', token)).body.data.sources[0].id;
});

describe('manual creation', () => {
  it('refuses the same lead, type and minute with 409 and the existing id', async () => {
    const lead = await makeLead();
    const due = nextSlot();
    const first = await create({ leadId: lead.id, dueAt: due });
    expect(first.status).toBe(201);

    const second = await create({ leadId: lead.id, dueAt: plus(due, 45), title: 'Another title' });
    expect(second.status).toBe(409);
    expect(second.body.code).toBe('DUPLICATE_FOLLOWUP');
    expect(second.body.details).toEqual({ existingFollowUpId: first.body.data.id });
    expect(await openCount(lead.id)).toBe(1);
  });

  it('stores the due time to the minute, and reads the same instant written with an offset as the same', async () => {
    const lead = await makeLead();
    const due = nextSlot();
    const first = await create({ leadId: lead.id, dueAt: plus(due, 30) });
    expect(first.body.data.dueAt).toBe(due.toISOString());
    const ist = new Date(due.getTime() + 5.5 * HOUR).toISOString().replace('Z', '+05:30');
    expect((await create({ leadId: lead.id, dueAt: ist })).status).toBe(409);
  });

  it('allows another time, another type or another lead', async () => {
    const lead = await makeLead();
    const other = await makeLead();
    const due = nextSlot();
    expect((await create({ leadId: lead.id, dueAt: due })).status).toBe(201);
    expect((await create({ leadId: lead.id, dueAt: plus(due, 60) })).status).toBe(201);
    expect((await create({ leadId: lead.id, dueAt: due, type: 'email' })).status).toBe(201);
    expect((await create({ leadId: other.id, dueAt: due })).status).toBe(201);
  });

  it('matches the title too for the free-form task type of a lead', async () => {
    const lead = await makeLead();
    const due = nextSlot();
    const body = { leadId: lead.id, dueAt: due, type: 'task' };
    expect((await create({ ...body, title: 'Send brochure' })).status).toBe(201);
    expect((await create({ ...body, title: 'Collect documents' })).status).toBe(201);
    expect((await create({ ...body, title: '  send   BROCHURE ' })).status).toBe(409);
  });

  it('matches general tasks by owner and normalized title', async () => {
    const due = nextSlot();
    const body = { type: 'task', dueAt: due, title: 'Prepare report' };
    expect((await create(body)).status).toBe(201);
    expect((await create({ ...body, title: ' PREPARE    report ' })).status).toBe(409);
    expect((await create({ ...body, title: 'Prepare reports' })).status).toBe(201);

    const colleague = await createLimitedUser(a.company, ['followup:view', 'followup:manage'], 'colleague');
    expect((await create(body, await loginAs(app, colleague))).status).toBe(201); // another owner
  });

  it('does not reveal the existing task to someone who may not open it', async () => {
    const lead = await makeLead();
    const due = nextSlot();
    expect((await create({ leadId: lead.id, dueAt: due })).status).toBe(201);
    const manageOnly = await createLimitedUser(a.company, ['lead:view', 'followup:manage'], 'manageonly');
    await Lead.updateOne({ _id: lead.id }, { $set: { ownerId: manageOnly.user._id } });
    const res = await create({ leadId: lead.id, dueAt: due }, await loginAs(app, manageOnly));
    expect(res.status).toBe(409);
    expect(res.body.details).toBeUndefined();
  });

  it.each(['complete', 'cancel'])('allows the task again after %s', async (action) => {
    const lead = await makeLead();
    const due = nextSlot();
    const first = await create({ leadId: lead.id, dueAt: due });
    expect((await api('post', `/follow-ups/${first.body.data.id}/${action}`, token).send({})).status).toBe(200);
    expect((await create({ leadId: lead.id, dueAt: due })).status).toBe(201);
  });

  it('still blocks while the task is in progress', async () => {
    const lead = await makeLead();
    const due = nextSlot();
    const first = await create({ leadId: lead.id, dueAt: due });
    await api('post', `/follow-ups/${first.body.data.id}/start`, token);
    expect((await create({ leadId: lead.id, dueAt: due })).status).toBe(409);
  });

  it('also sees a task saved before duplicate keys existed', async () => {
    const lead = await makeLead();
    const due = nextSlot();
    const first = await create({ leadId: lead.id, dueAt: due });
    await FollowUp.updateOne({ _id: first.body.data.id }, { $unset: { dedupeKey: 1 }, $set: { dueAt: plus(due, 17) } });
    expect((await create({ leadId: lead.id, dueAt: due })).status).toBe(409);
  });
});

describe('simultaneous requests', () => {
  it('creates exactly one lead task', async () => {
    const lead = await makeLead();
    const due = nextSlot();
    const results = await Promise.all(Array.from({ length: 6 }, () => create({ leadId: lead.id, dueAt: due })));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409, 409]);
    expect(results.filter((r) => r.status === 409).every((r) => r.body.code === 'DUPLICATE_FOLLOWUP')).toBe(true);
    expect(await openCount(lead.id)).toBe(1);
  });

  it('creates exactly one general task', async () => {
    const body = { type: 'task', dueAt: nextSlot(), title: 'Race task' };
    const results = await Promise.all(Array.from({ length: 4 }, () => create(body)));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409]);
  });

  it('is refused by the database even without the service check', async () => {
    const identity = { leadId: (await makeLead()).id, ownerId: a.user._id, type: 'call', title: 'x1', dueAt: nextSlot() };
    const doc = { ...identity, companyId: a.company._id, dedupeKey: dedupeKeyFor(identity) };
    await FollowUp.create(doc);
    await expect(FollowUp.create(doc)).rejects.toMatchObject({ code: 11000 });
  });
});

describe('changing a task', () => {
  it('refuses a reschedule or edit onto an existing task, and still allows harmless edits', async () => {
    const lead = await makeLead();
    const one = nextSlot();
    const two = nextSlot();
    await create({ leadId: lead.id, dueAt: one });
    const second = (await create({ leadId: lead.id, dueAt: two })).body.data;

    const moved = await api('post', `/follow-ups/${second.id}/reschedule`, token).send({ dueAt: one });
    expect(moved.status).toBe(409);
    expect(moved.body.code).toBe('DUPLICATE_FOLLOWUP');
    expect((await api('patch', `/follow-ups/${second.id}`, token).send({ dueAt: one })).status).toBe(409);
    expect((await api('patch', `/follow-ups/${second.id}`, token).send({ priority: 'high' })).status).toBe(200);
    expect((await api('post', `/follow-ups/${second.id}/reschedule`, token).send({ dueAt: nextSlot() })).status).toBe(200);
    expect((await create({ leadId: lead.id, dueAt: two })).status).toBe(201); // the old time is free again
  });

  it('refuses a duplicate "next follow-up" without completing the task', async () => {
    const lead = await makeLead();
    const one = nextSlot();
    const two = nextSlot();
    const first = (await create({ leadId: lead.id, dueAt: one })).body.data;
    await create({ leadId: lead.id, dueAt: two });
    const res = await api('post', `/follow-ups/${first.id}/complete`, token).send({ next: { type: 'call', dueAt: two } });
    expect(res.status).toBe(409);
    expect((await FollowUp.findById(first.id)).status).toBe('pending');
  });
});

describe('automation', () => {
  const run = async (lead, { exec = '650000000000000000000001', index = 0 } = {}) =>
    ACTION_RUNNERS.create_follow_up({
      companyId: a.company._id,
      lead: await Lead.findById(lead.id),
      settings: await getSettingsDocument(a.company._id),
      rule: { _id: '650000000000000000000002', name: 'Rule' },
      exec: { _id: exec },
      index,
      action: { type: 'create_follow_up', params: { type: 'call', dueInMinutes: 120 } },
    });

  it('keeps retry protection, and skips a task that already exists', async () => {
    const lead = await makeLead();
    // Both runs must fall in the same minute.
    const left = 60_000 - (Date.now() % 60_000);
    if (left < 5_000) await new Promise((resolve) => setTimeout(resolve, left));

    expect((await run(lead)).status).toBe('done');
    const retry = await run(lead);
    expect(retry).toMatchObject({ status: 'done', message: 'The task already exists' });
    const otherRule = await run(lead, { exec: '650000000000000000000003' });
    expect(otherRule.status).toBe('skipped');
    expect(await openCount(lead.id)).toBe(1);
    expect((await FollowUp.findOne({ leadId: lead.id })).dueAt.getTime() % 60_000).toBe(0);
  }, 20_000);

  it('creates one task when two executions run at the same moment', async () => {
    const lead = await makeLead();
    const left = 60_000 - (Date.now() % 60_000);
    if (left < 5_000) await new Promise((resolve) => setTimeout(resolve, left));
    const results = await Promise.all([run(lead, { exec: '650000000000000000000004' }), run(lead, { exec: '650000000000000000000005' })]);
    expect(results.map((r) => r.status).sort()).toEqual(['done', 'skipped']);
    expect(await openCount(lead.id)).toBe(1);
  }, 20_000);
});

describe('lead merge and user hand-over', () => {
  it('merges even when tasks clash, reports them, and keeps both', async () => {
    const target = await makeLead();
    const source = await makeLead();
    const due = nextSlot();
    await create({ leadId: target.id, dueAt: due });
    await create({ leadId: source.id, dueAt: due });
    const res = await api('post', `/leads/${target.id}/merge`, token).send({ sourceId: source.id });
    expect(res.status).toBe(200);
    expect(res.body.data.followUpClashes).toBe(1);
    expect(await openCount(target.id)).toBe(2);
    expect(await FollowUp.countDocuments({ leadId: target.id, dedupeKey: { $type: 'string' } })).toBe(1);
    const groups = await findDuplicateGroups({ leadId: target.id });
    expect(groups).toHaveLength(1);
    expect(groups[0]).toHaveLength(2);
  });

  it('protects a moved task under its new lead', async () => {
    const target = await makeLead();
    const source = await makeLead();
    const due = nextSlot();
    await create({ leadId: source.id, dueAt: due });
    await api('post', `/leads/${target.id}/merge`, token).send({ sourceId: source.id });
    const moved = await FollowUp.findOne({ leadId: target.id });
    expect(moved.dedupeKey).toBe(dedupeKeyFor(moved));
    expect((await create({ leadId: target.id, dueAt: due })).status).toBe(409);
  });

  it('hands tasks over to another person even when they clash', async () => {
    const leaver = await createLimitedUser(a.company, ['followup:view', 'followup:manage'], 'leaver');
    const heir = await createLimitedUser(a.company, ['followup:view', 'followup:manage'], 'heir');
    const body = { type: 'task', dueAt: nextSlot(), title: 'Hand over' };
    await create(body, await loginAs(app, leaver));
    await create(body, await loginAs(app, heir));
    const res = await api('post', `/users/${leaver.user._id}/status`, token).send({
      status: 'inactive', followUps: 'reassign', followUpAssigneeId: heir.user._id.toString(),
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ movedFollowUps: 1, followUpClashes: 1 });
    expect(await FollowUp.countDocuments({ ownerId: heir.user._id, status: 'pending' })).toBe(2);
  });
});
