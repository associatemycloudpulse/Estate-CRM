import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { AuditLog } from '../src/modules/audit-logs/audit-log.model.js';
import { FollowUp } from '../src/modules/follow-ups/follow-up.model.js';
import { LeadActivity } from '../src/modules/leads/lead-activity.model.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { Notification } from '../src/modules/notifications/notification.model.js';
import { SiteVisit } from '../src/modules/site-visits/site-visit.model.js';
import { Team } from '../src/modules/teams/team.model.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));
const AGENT = ['lead:view', 'lead:create', 'lead:update', 'sitevisit:view', 'sitevisit:manage', 'followup:view', 'followup:manage', 'project:view', 'property:view', 'notification:view'];

const HOUR = 3_600_000;
const inFuture = (h) => new Date(Date.now() + h * HOUR).toISOString();
let seq = 0;
const phone = () => `93${String(50000000 + (seq += 1)).padStart(8, '0')}`;

let a;
let b;
let tokenA;
let tokenB;
let sourceA;
let projectA;
let unitA;

const lookups = async (token) => (await api('get', '/settings/lookups', token)).body.data;
const makeLead = async (token, sourceId, over = {}) => (await api('post', '/leads', token).send({ name: 'Visit Lead', phone: phone(), sourceId, ...over })).body.data;
const book = (token, leadId, over = {}) => api('post', '/site-visits', token).send({ leadId, projectId: projectA, scheduledAt: inFuture(48), ...over });

beforeAll(async () => {
  a = await createCompanyAdmin('svA');
  b = await createCompanyAdmin('svB');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
  sourceA = (await lookups(tokenA)).sources[0].id;
  projectA = (await api('post', '/projects', tokenA).send({ name: 'Visit Hills', address: { city: 'Pune' } })).body.data.id;
  unitA = (await api('post', '/properties', tokenA).send({ projectId: projectA, unitNumber: 'V-1', title: 'Visit Hills V-1', type: 'apartment', priceMinor: 500_000_000 })).body.data.id;
});

describe('schedule', () => {
  it('schedules a visit with a code, moves the lead to Site Visit Scheduled, and records timeline + audit', async () => {
    const lead = await makeLead(tokenA, sourceA, { ownerId: a.user._id.toString() });
    const res = await book(tokenA, lead.id, { propertyId: unitA, meetingPoint: 'Site gate', durationMinutes: 90 });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      visitCode: expect.stringMatching(/^SV-\d{6}$/), status: 'scheduled', leadName: 'Visit Lead', projectName: 'Visit Hills',
      propertyTitle: 'Visit Hills V-1', unitNumber: 'V-1', agentName: 'Test Admin', meetingPoint: 'Site gate', durationMinutes: 90,
    });
    expect(new Date(res.body.data.endsAt) - new Date(res.body.data.scheduledAt)).toBe(90 * 60_000);
    expect((await Lead.findById(lead.id)).stageKey).toBe('site_visit_scheduled');
    expect(await LeadActivity.countDocuments({ leadId: lead.id, type: 'site_visit' })).toBe(1);
    expect(await AuditLog.countDocuments({ entityId: res.body.data.id, action: 'site_visit.create' })).toBe(1);
  });

  it('generates sequential codes per company', async () => {
    const lead = await makeLead(tokenA, sourceA);
    const x = await book(tokenA, lead.id, { scheduledAt: inFuture(100) });
    const y = await book(tokenA, lead.id, { scheduledAt: inFuture(120) });
    const nx = Number(x.body.data.visitCode.slice(3));
    expect(Number(y.body.data.visitCode.slice(3))).toBe(nx + 1);
    const other = await makeLead(tokenB, (await lookups(tokenB)).sources[0].id);
    const pb = (await api('post', '/projects', tokenB).send({ name: 'B Project', address: { city: 'Delhi' } })).body.data.id;
    const first = await api('post', '/site-visits', tokenB).send({ leadId: other.id, projectId: pb, scheduledAt: inFuture(30) });
    expect(first.body.data.visitCode).toBe('SV-000001');
  });

  it('never moves a lead backwards or out of a later stage', async () => {
    const lead = await makeLead(tokenA, sourceA);
    await api('post', `/leads/${lead.id}/stage`, tokenA).send({ stageKey: 'negotiation' });
    await book(tokenA, lead.id);
    expect((await Lead.findById(lead.id)).stageKey).toBe('negotiation');
    const lost = await makeLead(tokenA, sourceA);
    await api('post', `/leads/${lost.id}/stage`, tokenA).send({ stageKey: 'lost', lostReasonKey: 'other' });
    await book(tokenA, lost.id);
    expect((await Lead.findById(lost.id)).stageKey).toBe('lost');
  });

  it('validates: at least a project or property, future time, duration, ids', async () => {
    const lead = await makeLead(tokenA, sourceA);
    const none = await api('post', '/site-visits', tokenA).send({ leadId: lead.id, scheduledAt: inFuture(5) });
    expect(none.status).toBe(422);
    expect(none.body.details.map((d) => d.path)).toContain('projectId');
    expect((await book(tokenA, lead.id, { scheduledAt: inFuture(-48) })).status).toBe(422);
    expect((await book(tokenA, lead.id, { scheduledAt: 'sometime' })).status).toBe(422);
    expect((await book(tokenA, lead.id, { durationMinutes: 5 })).status).toBe(422);
    expect((await book(tokenA, lead.id, { projectId: 'a'.repeat(24) })).status).toBe(422);
    expect((await api('post', '/site-visits', tokenA).send({ leadId: lead.id, propertyId: 'b'.repeat(24), scheduledAt: inFuture(5) })).status).toBe(422);
  });

  it('refuses archived and other-company leads, and other-company projects', async () => {
    const archived = await makeLead(tokenA, sourceA);
    await api('post', `/leads/${archived.id}/archive`, tokenA);
    expect((await book(tokenA, archived.id)).status).toBe(409);
    const foreign = await makeLead(tokenB, (await lookups(tokenB)).sources[0].id);
    expect((await book(tokenA, foreign.id)).status).toBe(404);
    const lead = await makeLead(tokenA, sourceA);
    const pb = (await api('post', '/projects', tokenB).send({ name: 'Foreign', address: { city: 'X City' } })).body.data.id;
    expect((await book(tokenA, lead.id, { projectId: pb })).status).toBe(422);
  });

  it('blocks overlapping visits for the same agent unless forced', async () => {
    const lead = await makeLead(tokenA, sourceA);
    const slot = inFuture(200);
    const first = await book(tokenA, lead.id, { scheduledAt: slot, durationMinutes: 60 });
    expect(first.status).toBe(201);
    const second = await makeLead(tokenA, sourceA); // a different customer, same agent
    const overlap = await book(tokenA, second.id, { scheduledAt: new Date(new Date(slot).getTime() + 30 * 60_000).toISOString() });
    expect(overlap.status).toBe(409);
    expect(overlap.body.code).toBe('SLOT_CONFLICT');
    expect(overlap.body.details.visitCode).toBe(first.body.data.visitCode);
    const adjacent = await book(tokenA, second.id, { scheduledAt: new Date(new Date(slot).getTime() + 60 * 60_000).toISOString() });
    expect(adjacent.status).toBe(201); // back-to-back is fine
    expect((await book(tokenA, (await makeLead(tokenA, sourceA)).id, { scheduledAt: slot, force: true })).status).toBe(201);
    await api('post', `/site-visits/${first.body.data.id}/cancel`, tokenA).send({ reason: 'Customer busy' });
    const other = await createLimitedUser(a.company, AGENT, 'svfree');
    expect((await book(await loginAs(app, other), (await makeLead(await loginAs(app, other), sourceA)).id, { scheduledAt: slot })).status).toBe(201); // another agent is free
  });

  it('agents schedule only for themselves; managers can assign another agent and the agent is notified', async () => {
    const agent = await createLimitedUser(a.company, AGENT, 'svagent');
    const tAgent = await loginAs(app, agent);
    const mine = await makeLead(tAgent, sourceA);
    const own = await book(tAgent, mine.id, { scheduledAt: inFuture(300) });
    expect(own.body.data.agentId).toBe(agent.user._id.toString());
    expect((await book(tAgent, mine.id, { agentId: a.user._id.toString(), scheduledAt: inFuture(310) })).status).toBe(403);

    const lead = await makeLead(tokenA, sourceA);
    const assigned = await book(tokenA, lead.id, { agentId: agent.user._id.toString(), scheduledAt: inFuture(320) });
    expect(assigned.status).toBe(201);
    expect(assigned.body.data.agentName).toBe('User svagent');
    expect((await Notification.findOne({ userId: agent.user._id, type: 'visit_assigned' })).title).toContain('Visit Lead');
    expect((await book(tokenA, lead.id, { agentId: b.user._id.toString(), scheduledAt: inFuture(330) })).status).toBe(422);
  });

  it('needs sitevisit:manage to schedule', async () => {
    const viewer = await createLimitedUser(a.company, ['lead:view', 'sitevisit:view'], 'svviewer', { dataScope: 'company' });
    const lead = await makeLead(tokenA, sourceA, { ownerId: a.user._id.toString() });
    expect((await book(await loginAs(app, viewer), lead.id)).status).toBe(403);
  });
});

describe('lifecycle', () => {
  const fresh = async (over) => {
    const lead = await makeLead(tokenA, sourceA, { ownerId: a.user._id.toString() });
    const visit = (await book(tokenA, lead.id, { scheduledAt: inFuture(400 + (seq += 5)), ...over })).body.data;
    return { lead, visit };
  };

  it('confirms (idempotently) and then reschedules back to scheduled with history', async () => {
    const { visit } = await fresh();
    const confirmed = await api('post', `/site-visits/${visit.id}/confirm`, tokenA);
    expect(confirmed.body.data.status).toBe('confirmed');
    expect(confirmed.body.data.confirmedAt).toBeTruthy();
    expect((await api('post', `/site-visits/${visit.id}/confirm`, tokenA)).status).toBe(200);

    const newTime = inFuture(900 + (seq += 5));
    const moved = await api('post', `/site-visits/${visit.id}/reschedule`, tokenA).send({ scheduledAt: newTime, reason: 'Customer travelling' });
    expect(moved.status).toBe(200);
    expect(moved.body.data).toMatchObject({ status: 'scheduled', confirmedAt: null, scheduledAt: newTime });
    expect(moved.body.data.rescheduleHistory).toHaveLength(1);
    expect(moved.body.data.rescheduleHistory[0]).toMatchObject({ reason: 'Customer travelling', to: newTime });
    expect(await AuditLog.countDocuments({ entityId: visit.id, action: 'site_visit.reschedule' })).toBe(1);

    expect((await api('post', `/site-visits/${visit.id}/reschedule`, tokenA).send({ scheduledAt: inFuture(950) })).status).toBe(422); // reason required
    expect((await api('post', `/site-visits/${visit.id}/reschedule`, tokenA).send({ scheduledAt: inFuture(-50), reason: 'Back in time' })).status).toBe(422);
  });

  it('cancels with a reason and then treats the visit as terminal', async () => {
    const { visit } = await fresh();
    expect((await api('post', `/site-visits/${visit.id}/cancel`, tokenA).send({})).status).toBe(422);
    const res = await api('post', `/site-visits/${visit.id}/cancel`, tokenA).send({ reason: 'Customer changed plans' });
    expect(res.body.data).toMatchObject({ status: 'cancelled', cancelReason: 'Customer changed plans' });
    for (const call of [
      api('post', `/site-visits/${visit.id}/confirm`, tokenA),
      api('post', `/site-visits/${visit.id}/reschedule`, tokenA).send({ scheduledAt: inFuture(999), reason: 'again' }),
      api('post', `/site-visits/${visit.id}/cancel`, tokenA).send({ reason: 'twice' }),
      api('post', `/site-visits/${visit.id}/complete`, tokenA).send({ outcome: { feedback: 'ok', interestLevel: 'high', nextStep: 'call' } }),
    ]) {
      const r = await call;
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('NOT_ACTIVE');
    }
  });

  it('marks no-show only after the scheduled time', async () => {
    const { visit } = await fresh();
    const early = await api('post', `/site-visits/${visit.id}/no-show`, tokenA);
    expect(early.status).toBe(409);
    expect(early.body.code).toBe('TOO_EARLY');
    await SiteVisit.updateOne({ _id: visit.id }, { $set: { scheduledAt: new Date(Date.now() - HOUR) } });
    const res = await api('post', `/site-visits/${visit.id}/no-show`, tokenA);
    expect(res.body.data.status).toBe('no_show');
    expect((await api('post', `/site-visits/${visit.id}/no-show`, tokenA)).status).toBe(409);
  });

  it('completes with a required outcome, moves the lead to Site Visit Completed, and can schedule a follow-up', async () => {
    const { lead, visit } = await fresh();
    const missing = await api('post', `/site-visits/${visit.id}/complete`, tokenA).send({ outcome: { attendees: 2 } });
    expect(missing.status).toBe(422);
    expect(missing.body.details.map((d) => d.path)).toEqual(expect.arrayContaining(['outcome.feedback', 'outcome.interestLevel', 'outcome.nextStep']));
    expect((await api('post', `/site-visits/${visit.id}/complete`, tokenA).send({ outcome: { feedback: 'Liked it', interestLevel: 'maybe', nextStep: 'x y' } })).status).toBe(422);

    const dueAt = new Date(Math.floor(Date.parse(inFuture(30)) / 60_000) * 60_000).toISOString() /* stored to the minute */;
    // The visit is booked for later, so completing it needs the time the customer really came, and that cannot be ahead.
    const outcome = { feedback: 'Liked it', interestLevel: 'high', nextStep: 'Call' };
    const unsaid = await api('post', `/site-visits/${visit.id}/complete`, tokenA).send({ outcome });
    expect(unsaid.status).toBe(422);
    expect(unsaid.body.details.map((d) => d.path)).toEqual(['visitedAt']);
    expect((await api('post', `/site-visits/${visit.id}/complete`, tokenA).send({ outcome, visitedAt: inFuture(2) })).status).toBe(422);
    const visitedAt = new Date(Date.now() - HOUR).toISOString();

    const res = await api('post', `/site-visits/${visit.id}/complete`, tokenA).send({
      visitedAt,
      outcome: { attendees: 3, feedback: 'Liked the layout', objections: 'Price', interestLevel: 'high', nextStep: 'Send payment plan' },
      followUp: { dueAt, type: 'call' },
    });
    expect(res.status).toBe(200);
    expect(res.body.data.visit).toMatchObject({ status: 'completed', visitedAt, scheduledAt: visit.scheduledAt });
    expect(res.body.data.visit.outcome).toMatchObject({ attendees: 3, interestLevel: 'high', nextStep: 'Send payment plan' });
    expect(res.body.data.visit.completedAt).toBeTruthy();
    expect(res.body.data.followUp).toMatchObject({ type: 'call', dueAt });
    expect((await Lead.findById(lead.id)).stageKey).toBe('site_visit_completed');
    expect(await FollowUp.countDocuments({ leadId: lead.id, status: 'pending' })).toBe(1);
    const timeline = (await LeadActivity.find({ leadId: lead.id, type: 'site_visit' })).map((x) => x.summary);
    expect(timeline.some((s) => /completed — interest: high/.test(s))).toBe(true);
  });

  it('keeps outcome details out of non-completed visits', async () => {
    const { visit } = await fresh();
    expect((await api('get', `/site-visits/${visit.id}`, tokenA)).body.data.outcome).toBeNull();
  });
});

describe('list and scope', () => {
  let c;
  let tokenC;
  let leadC;
  let proj;
  const titles = async (query, token = tokenC) => (await api('get', `/site-visits?${query}`, token)).body.data.map((v) => v.visitCode);

  beforeAll(async () => {
    c = await createCompanyAdmin('svList');
    tokenC = await loginAs(app, c);
    leadC = await makeLead(tokenC, (await lookups(tokenC)).sources[0].id, { ownerId: c.user._id.toString() });
    proj = (await api('post', '/projects', tokenC).send({ name: 'List Proj', address: { city: 'Goa' } })).body.data.id;
    const mk = (extra) => SiteVisit.create({
      companyId: c.company._id, leadId: leadC.id, projectId: proj, agentId: c.user._id, scheduledAt: new Date(), durationMinutes: 60, ...extra,
    });
    await mk({ visitCode: 'SV-900001', scheduledAt: new Date(Date.now() + 5 * 24 * HOUR) });
    await mk({ visitCode: 'SV-900002', scheduledAt: new Date(Date.now() + 2 * 24 * HOUR), status: 'confirmed' });
    await mk({ visitCode: 'SV-900003', scheduledAt: new Date(Date.now() - 3 * 24 * HOUR), status: 'completed' });
    await mk({ visitCode: 'SV-900004', scheduledAt: new Date(Date.now() + 3 * 24 * HOUR), status: 'cancelled' });
  });

  it('buckets visits and orders them sensibly', async () => {
    expect(await titles('bucket=upcoming')).toEqual(['SV-900002', 'SV-900001']); // soonest first, cancelled excluded
    const past = await titles('bucket=past');
    expect(past).toEqual(expect.arrayContaining(['SV-900003', 'SV-900004']));
    expect(past).not.toContain('SV-900001');
  });

  it('filters by status, lead, project, agent and date range, and paginates', async () => {
    expect(await titles('status=completed')).toEqual(['SV-900003']);
    expect((await titles(`leadId=${leadC.id}`)).length).toBe(4);
    expect((await titles(`projectId=${proj}`)).length).toBe(4);
    expect((await titles(`agentId=${c.user._id}`)).length).toBe(4);
    const from = new Date(Date.now() + 4 * 24 * HOUR).toISOString();
    expect(await titles(`from=${encodeURIComponent(from)}`)).toEqual(['SV-900001']);
    const page = await api('get', '/site-visits?limit=2&page=2', tokenC);
    expect(page.body.meta).toMatchObject({ page: 2, limit: 2, total: 4 });
    expect((await api('get', '/site-visits?status=bogus', tokenC)).status).toBe(422);
  });

  it('limits agents to their own visits and teams to their team, and isolates companies', async () => {
    const team = await Team.create({ companyId: c.company._id, name: 'Visit Team' });
    const lead = await createLimitedUser(c.company, AGENT, 'svteamlead', { dataScope: 'team', teamId: team._id });
    const mate = await createLimitedUser(c.company, AGENT, 'svmate', { dataScope: 'own', teamId: team._id });
    const tLead = await loginAs(app, lead);
    const tMate = await loginAs(app, mate);
    expect((await titles('', tMate)).length).toBe(0);
    const mateLead = await makeLead(tMate, (await lookups(tokenC)).sources[0].id);
    const created = await api('post', '/site-visits', tMate).send({ leadId: mateLead.id, projectId: proj, scheduledAt: inFuture(60) });
    expect(created.status).toBe(201);
    expect(await titles('', tMate)).toEqual([created.body.data.visitCode]);
    expect(await titles('', tLead)).toEqual([created.body.data.visitCode]); // team scope
    expect((await titles('', tokenC)).length).toBe(5);
    const foreign = await titles('', tokenB); // company B has its own visits, but none of C's
    expect(foreign.some((code) => ['SV-900001', 'SV-900002', created.body.data.visitCode].includes(code) && code.startsWith('SV-9'))).toBe(false);
    expect(foreign).not.toContain('SV-900001');

    const stray = await SiteVisit.findOne({ visitCode: 'SV-900001' });
    expect((await api('get', `/site-visits/${stray._id}`, tMate)).status).toBe(404);
    expect((await api('get', `/site-visits/${stray._id}`, tokenB)).status).toBe(404);
    expect((await api('post', `/site-visits/${stray._id}/cancel`, tokenB).send({ reason: 'hack attempt' })).status).toBe(404);
  });

  it('lets Property Managers read but not change visits', async () => {
    const pm = await createLimitedUser(c.company, ['sitevisit:view'], 'svpm', { dataScope: 'company' });
    const t = await loginAs(app, pm);
    expect((await titles('', t)).length).toBeGreaterThan(0);
    const stray = await SiteVisit.findOne({ visitCode: 'SV-900001' });
    expect((await api('post', `/site-visits/${stray._id}/confirm`, t)).status).toBe(403);
    const none = await createLimitedUser(c.company, ['lead:view'], 'svnone');
    expect((await api('get', '/site-visits', await loginAs(app, none))).status).toBe(403);
  });
});
