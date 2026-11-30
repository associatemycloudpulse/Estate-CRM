// Who a follow-up can be given to: the eligible-people list, automatic assignment from the lead owner, team scope,
// "complete and schedule next", and handing pending tasks over when someone is deactivated.
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { FollowUpEvent } from '../src/modules/follow-ups/follow-up-event.model.js';
import { FollowUp } from '../src/modules/follow-ups/follow-up.model.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { Notification } from '../src/modules/notifications/notification.model.js';
import { Team } from '../src/modules/teams/team.model.js';
import { User } from '../src/modules/users/user.model.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));
const AGENT = ['lead:view', 'lead:create', 'lead:update', 'followup:view', 'followup:manage', 'notification:view'];
const MANAGER = [...AGENT, 'lead:assign', 'lead:reassign'];
const inHours = (n) => new Date(Date.now() + n * 3_600_000).toISOString();
let seq = 0;

let admin;
let tAdmin;
let source;
let teamA;
let manager; // team scope, can assign
let mate; // same team
let other; // another team
let blind; // no follow-up permissions
let gone; // inactive
let tManager;
let tMate;

const idOf = (who) => who.user._id.toString();
const makeLead = async (ownerId, over = {}) => {
  const res = await api('post', '/leads', tAdmin).send({ name: 'Assign Lead', phone: `95${String(30000000 + (seq += 1))}`, sourceId: source, ownerId: idOf(admin) });
  // The owner is set directly: the lead API would refuse some of the owners these tests need.
  await Lead.updateOne({ _id: res.body.data.id }, ownerId === null ? { $unset: { ownerId: 1 }, ...over } : { ownerId, ...over });
  return res.body.data.id;
};
let tasks = 0; // each scheduled task gets its own title: two alike would be refused as duplicates
const schedule = (token, body = {}) => api('post', '/follow-ups', token).send({ type: 'task', title: `Task ${(tasks += 1)}`, dueAt: inHours(2), ...body });
const assignees = (token, leadId) => api('get', `/follow-ups/assignees${leadId ? `?leadId=${leadId}` : ''}`, token);
const fieldError = (res) => res.body.details?.[0];

beforeAll(async () => {
  admin = await createCompanyAdmin('assign');
  tAdmin = await loginAs(app, admin);
  source = (await api('get', '/settings/lookups', tAdmin)).body.data.sources[0].id;
  teamA = await Team.create({ companyId: admin.company._id, name: 'Team A' });
  const teamB = await Team.create({ companyId: admin.company._id, name: 'Team B' });
  manager = await createLimitedUser(admin.company, MANAGER, 'asmanager', { dataScope: 'team', teamId: teamA._id });
  mate = await createLimitedUser(admin.company, AGENT, 'asmate', { teamId: teamA._id });
  other = await createLimitedUser(admin.company, AGENT, 'asother', { teamId: teamB._id });
  blind = await createLimitedUser(admin.company, ['lead:view', 'lead:update'], 'asblind', { teamId: teamA._id });
  gone = await createLimitedUser(admin.company, AGENT, 'asgone', { teamId: teamA._id });
  await User.updateOne({ _id: gone.user._id }, { status: 'inactive' });
  tManager = await loginAs(app, manager);
  tMate = await loginAs(app, mate);
});

describe('GET /follow-ups/assignees', () => {
  it('offers an Admin every active person who can work on follow-ups, with role and team', async () => {
    const res = await assignees(tAdmin);
    expect(res.status).toBe(200);
    const ids = res.body.data.map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining([idOf(admin), idOf(manager), idOf(mate), idOf(other)]));
    expect(ids).not.toContain(idOf(blind));
    expect(ids).not.toContain(idOf(gone));
    expect(res.body.data.find((p) => p.id === idOf(mate))).toMatchObject({ roleName: 'Role asmate', teamName: 'Team A' });
  });

  it('offers a team manager only their own team, and an agent only themselves', async () => {
    expect((await assignees(tManager)).body.data.map((p) => p.id).sort()).toEqual([idOf(manager), idOf(mate)].sort());
    expect((await assignees(tMate)).body.data.map((p) => p.id)).toEqual([idOf(mate)]);
  });

  it('says who gets the task by default, or why nobody can', async () => {
    const owned = await makeLead(idOf(mate));
    expect((await assignees(tAdmin, owned)).body.auto).toMatchObject({ ownerId: idOf(mate), source: 'lead_owner', problem: null });
    expect((await assignees(tAdmin)).body.auto).toMatchObject({ ownerId: idOf(admin), source: 'me' });
    const stale = await makeLead(idOf(gone));
    const auto = (await assignees(tAdmin, stale)).body.auto;
    expect(auto.ownerId).toBeNull();
    expect(auto.problem).toMatch(/is inactive/);
  });
});

describe('creating a task', () => {
  it('goes to the active lead owner, else to the person creating it', async () => {
    const owned = await schedule(tAdmin, { leadId: await makeLead(idOf(mate)) });
    expect(owned.body.data.ownerId).toBe(idOf(mate));
    const unowned = await schedule(tAdmin, { leadId: await makeLead(null) });
    expect(unowned.body.data.ownerId).toBe(idOf(admin));
    expect((await schedule(tAdmin)).body.data.ownerId).toBe(idOf(admin));
  });

  it('asks for a manual choice when the lead owner is inactive or cannot work on follow-ups', async () => {
    for (const [owner, reason] of [[gone, /is inactive/], [blind, /permission/]]) {
      const res = await schedule(tAdmin, { leadId: await makeLead(idOf(owner)) });
      expect(res.status).toBe(422);
      expect(fieldError(res).path).toBe('ownerId');
      expect(fieldError(res).message).toMatch(reason);
      expect(fieldError(res).message).toMatch(/Choose who should do this follow-up/);
    }
  });

  it('refuses an inactive, unauthorised or unknown person chosen by hand', async () => {
    for (const ownerId of [idOf(gone), idOf(blind), '0123456789abcdef01234567']) {
      expect((await schedule(tAdmin, { ownerId })).status).toBe(422);
    }
    expect((await schedule(tMate, { ownerId: idOf(manager) })).status).toBe(403);
  });

  it('keeps a team manager inside their team, saving nothing when refused', async () => {
    const before = await FollowUp.countDocuments();
    const res = await schedule(tManager, { ownerId: idOf(other) });
    expect(res.status).toBe(422);
    expect(fieldError(res).message).toMatch(/outside your team/);
    expect(await FollowUp.countDocuments()).toBe(before);
    expect((await schedule(tManager, { ownerId: idOf(mate) })).status).toBe(201);
  });

  it('still gives the lead owner the task when the creator cannot assign', async () => {
    const leadId = await makeLead(idOf(other), { sharedWith: [mate.user._id] });
    const res = await schedule(tMate, { leadId });
    expect(res.status).toBe(201);
    expect(res.body.data.ownerId).toBe(idOf(other));
  });
});

describe('editing and reassigning', () => {
  it('reassigns within scope, notifying the new person and keeping both ids in the history', async () => {
    const task = (await schedule(tAdmin, { ownerId: idOf(mate) })).body.data;
    const res = await api('patch', `/follow-ups/${task.id}`, tAdmin).send({ ownerId: idOf(other) });
    expect(res.status).toBe(200);
    expect(res.body.data.ownerId).toBe(idOf(other));
    const event = await FollowUpEvent.findOne({ followUpId: task.id, type: 'reassigned' }).lean();
    expect(event.data).toMatchObject({ fromId: idOf(mate), toId: idOf(other) });
    expect(await Notification.countDocuments({ userId: other.user._id, title: `Follow-up assigned to you: ${task.title}` })).toBe(1);
  });

  it('leaves an existing task editable although its assignee has become inactive', async () => {
    const task = await FollowUp.create({ companyId: admin.company._id, ownerId: gone.user._id, title: 'Old task', type: 'task', dueAt: inHours(5) });
    const res = await api('patch', `/follow-ups/${task._id}`, tAdmin).send({ title: 'Old task, renamed', ownerId: idOf(gone) });
    expect(res.status).toBe(200);
    expect(res.body.data.ownerId).toBe(idOf(gone));
  });
});

describe('complete and schedule the next task', () => {
  it('gives the next task to the person completing it when the lead owner cannot take it', async () => {
    const leadId = await makeLead(idOf(gone));
    const task = (await schedule(tAdmin, { leadId, ownerId: idOf(admin) })).body.data;
    const res = await api('post', `/follow-ups/${task.id}/complete`, tAdmin).send({ next: { type: 'task', dueAt: inHours(30) } });
    expect(res.status).toBe(200);
    expect(res.body.data.followUp.status).toBe('completed');
    expect(res.body.data.next.ownerId).toBe(idOf(admin));
    expect(res.body.data.next.assignmentWarning).toMatch(/is inactive, so the new follow-up was assigned to you/);
  });
});

describe('deactivating a user', () => {
  const leaver = async (tag) => {
    const who = await createLimitedUser(admin.company, AGENT, tag, { teamId: teamA._id });
    const task = (await schedule(tAdmin, { ownerId: idOf(who) })).body.data;
    return { who, task };
  };

  it('keeps pending tasks unless asked to move them', async () => {
    const { who, task } = await leaver('askeep');
    const res = await api('post', `/users/${idOf(who)}/status`, tAdmin).send({ status: 'inactive' });
    expect(res.body.data.movedFollowUps).toBe(0);
    expect(String((await FollowUp.findById(task.id)).ownerId)).toBe(idOf(who));
  });

  it('moves pending tasks to the chosen person, and checks that person before changing anything', async () => {
    const { who, task } = await leaver('asmove');
    const done = await FollowUp.create({ companyId: admin.company._id, ownerId: who.user._id, title: 'Done', type: 'task', dueAt: inHours(1), status: 'completed' });
    const send = (followUpAssigneeId) => api('post', `/users/${idOf(who)}/status`, tAdmin).send({ status: 'inactive', followUps: 'reassign', followUpAssigneeId });

    for (const bad of [undefined, idOf(who), idOf(gone), idOf(blind)]) expect((await send(bad)).status).toBe(422);
    expect((await User.findById(who.user._id)).status).toBe('active');

    const res = await send(idOf(other));
    expect(res.status).toBe(200);
    expect(res.body.data.movedFollowUps).toBe(1);
    const moved = await FollowUp.findById(task.id);
    expect(String(moved.ownerId)).toBe(idOf(other));
    expect(String((await FollowUp.findById(done._id)).ownerId)).toBe(idOf(who));
    expect(await FollowUpEvent.countDocuments({ followUpId: task.id, type: 'reassigned' })).toBe(1);
    expect(await Notification.countDocuments({ userId: other.user._id, title: '1 follow-up handed over to you' })).toBe(1);
  });
});
