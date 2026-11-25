import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { AuditLog } from '../src/modules/audit-logs/audit-log.model.js';
import { FollowUp } from '../src/modules/follow-ups/follow-up.model.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { RefreshToken } from '../src/modules/auth/refresh-token.model.js';
import { Team } from '../src/modules/teams/team.model.js';
import { lastDayKeys } from '../src/modules/dashboard/dashboard.service.js';
import { parseCsv } from '../src/utils/csv.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs, TEST_PASSWORD } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));
const AGENT = ['lead:view', 'lead:create', 'lead:update', 'dashboard:view', 'followup:view', 'followup:manage', 'report:view'];
const HOUR = 3_600_000;

let seq = 0;
const phone = () => `94${String(40000000 + (seq += 1)).padStart(8, '0')}`;

let a;
let b;
let tokenA;
let tokenB;
let sourceA;

const lookups = async (token) => (await api('get', '/settings/lookups', token)).body.data;
const makeLead = async (token, sourceId, over = {}) =>
  (await api('post', '/leads', token).send({ name: 'Insight Lead', phone: phone(), sourceId, ...over })).body.data;
const stage = (token, id, body) => api('post', `/leads/${id}/stage`, token).send(body);

beforeAll(async () => {
  a = await createCompanyAdmin('insA');
  b = await createCompanyAdmin('insB');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
  sourceA = (await lookups(tokenA)).sources.find((s) => s.name === 'Website').id;
});

describe('dashboard (Part 10)', () => {
  let c;
  let tokenC;
  let web;
  let fb;
  let agent;
  let tAgent;

  beforeAll(async () => {
    c = await createCompanyAdmin('insDash');
    tokenC = await loginAs(app, c);
    const lk = await lookups(tokenC);
    web = lk.sources.find((s) => s.name === 'Website').id;
    fb = lk.sources.find((s) => s.name === 'Facebook').id;
    agent = await createLimitedUser(c.company, AGENT, 'dashagent');
    tAgent = await loginAs(app, agent);

    const l1 = await makeLead(tokenC, web, { name: 'D1', priority: 'hot' });
    const l2 = await makeLead(tokenC, fb, { name: 'D2', priority: 'warm' });
    const l3 = await makeLead(tokenC, fb, { name: 'D3', priority: 'cold' });
    const l4 = await makeLead(tokenC, web, { name: 'D4' });
    await stage(tokenC, l2.id, { stageKey: 'contacted' });
    await stage(tokenC, l3.id, { stageKey: 'lost', lostReasonKey: 'other' });
    await Lead.updateOne({ _id: l4.id }, { $set: { stageKey: 'won', stageCategory: 'won', stageEnteredAt: new Date() } });
    await makeLead(tAgent, web, { name: 'Agent Own' });

    const base = { companyId: c.company._id, leadId: l1.id, ownerId: c.user._id, type: 'call' };
    await FollowUp.create({ ...base, title: 'Overdue', dueAt: new Date(Date.now() - 2 * HOUR) });
    await FollowUp.create({ ...base, title: 'Soon', dueAt: new Date(Date.now() + 5 * 60_000) });
    await FollowUp.create({ ...base, title: 'Far', dueAt: new Date(Date.now() + 72 * HOUR) });
    await FollowUp.create({ ...base, title: 'Done', dueAt: new Date(Date.now() - HOUR), status: 'completed' });
  });

  it('returns accurate metrics for the whole company', async () => {
    const res = await api('get', '/dashboard', tokenC);
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.metrics).toMatchObject({
      openLeads: 3, // D1 new, D2 contacted, Agent Own new  (D3 lost, D4 won are not open)
      newLast7Days: 5,
      unassigned: 2, // D1 and D2 are open with no owner; Agent Own has one
      wonThisMonth: 1,
      followUpsOverdue: 1,
    });
    expect(d.metrics.followUpsDue).toBeGreaterThanOrEqual(2); // overdue + due soon today (Far excluded)
  });

  it('breaks open leads down by stage, source and priority, and returns a zero-filled 14-day trend', async () => {
    const d = (await api('get', '/dashboard', tokenC)).body.data;
    expect(d.byStage.map((s) => s.key)).toEqual(['new', 'contacted', 'interested', 'qualified', 'site_visit_scheduled', 'site_visit_completed', 'negotiation']);
    expect(Object.fromEntries(d.byStage.map((s) => [s.key, s.count]))).toMatchObject({ new: 2, contacted: 1, interested: 0 });
    expect(Object.fromEntries(d.bySource.map((s) => [s.name, s.count]))).toEqual({ Website: 2, Facebook: 1 });
    expect(Object.fromEntries(d.byPriority.map((p) => [p.key, p.count]))).toEqual({ hot: 1, warm: 1, cold: 0, not_assessed: 1 });
    expect(d.trend).toHaveLength(14);
    expect(d.trend.reduce((sum, day) => sum + day.count, 0)).toBe(5);
    expect(d.trend[13].count).toBe(5); // all created today
    expect(d.trend[0].count).toBe(0);
    expect(d.recentLeads).toHaveLength(5);
    expect(d.upcomingFollowUps.map((f) => f.title)).toEqual(['Overdue', 'Soon', 'Far']);
    expect(d.upcomingFollowUps[0].isOverdue).toBe(true);
  });

  it('scopes an agent to their own leads and follow-ups and hides the unassigned count', async () => {
    const d = (await api('get', '/dashboard', tAgent)).body.data;
    expect(d.metrics).toMatchObject({ openLeads: 1, newLast7Days: 1, wonThisMonth: 0, followUpsDue: 0, followUpsOverdue: 0 });
    expect(d.metrics.unassigned).toBeNull();
    expect(d.recentLeads.map((l) => l.name)).toEqual(['Agent Own']);
    expect(d.upcomingFollowUps).toEqual([]);
  });

  it('is company-isolated and needs dashboard:view', async () => {
    const other = (await api('get', '/dashboard', tokenB)).body.data;
    expect(other.metrics.openLeads).toBe(0);
    const none = await createLimitedUser(c.company, ['lead:view'], 'dashnone');
    expect((await api('get', '/dashboard', await loginAs(app, none))).status).toBe(403);
    expect((await request(app).get('/api/v1/dashboard')).status).toBe(401);
  });

  it('builds day keys in the company timezone', () => {
    const keys = lastDayKeys(3, 'Asia/Kolkata', new Date('2026-11-17T22:00:00Z'));
    expect(keys).toEqual(['2026-11-16', '2026-11-17', '2026-11-18']);
    expect(lastDayKeys(2, 'UTC', new Date('2026-11-17T22:00:00Z'))).toEqual(['2026-11-16', '2026-11-17']);
  });
});

describe('reports (Part 10)', () => {
  let c;
  let tokenC;
  let web;
  let fb;
  let a1;
  let a2;
  let t1;

  beforeAll(async () => {
    c = await createCompanyAdmin('insRep');
    tokenC = await loginAs(app, c);
    const lk = await lookups(tokenC);
    web = lk.sources.find((s) => s.name === 'Website').id;
    fb = lk.sources.find((s) => s.name === 'Facebook').id;
    const team = await Team.create({ companyId: c.company._id, name: 'Report Team' });
    a1 = await createLimitedUser(c.company, AGENT, 'repone', { teamId: team._id });
    a2 = await createLimitedUser(c.company, AGENT, 'reptwo');
    t1 = await loginAs(app, a1);

    const mk = async (over, ownerId) => makeLead(tokenC, over.sourceId, { ...over, ownerId: ownerId?.toString() });
    const one = await mk({ name: 'R1', sourceId: web }, a1.user._id);
    const two = await mk({ name: 'R2', sourceId: web }, a1.user._id);
    const three = await mk({ name: 'R3', sourceId: fb }, a2.user._id);
    await mk({ name: 'R4', sourceId: fb }, a2.user._id);
    await mk({ name: 'R5 unowned', sourceId: fb });
    await stage(tokenC, two.id, { stageKey: 'lost', lostReasonKey: 'price_too_high' });
    await stage(tokenC, three.id, { stageKey: 'lost', lostReasonKey: 'price_too_high' });
    await Lead.updateOne({ _id: one.id }, { $set: { stageKey: 'won', stageCategory: 'won', stageEnteredAt: new Date(), firstContactedAt: new Date(Date.now() + 30 * 60_000) } });
    await FollowUp.create({ companyId: c.company._id, leadId: one.id, ownerId: a1.user._id, title: 'x', type: 'call', dueAt: new Date(), status: 'completed', completedAt: new Date() });
    await FollowUp.create({ companyId: c.company._id, leadId: two.id, ownerId: a1.user._id, title: 'y', type: 'call', dueAt: new Date(Date.now() - HOUR) });
  });

  it('summarises the period: totals, conversion, response time, sources, stages, lost reasons, daily', async () => {
    const res = await api('get', '/reports/summary', tokenC);
    expect(res.status).toBe(200);
    const r = res.body.data;
    expect(r.totals).toMatchObject({ created: 5, won: 1, lost: 2, conversionRate: 20 });
    expect(r.totals.avgFirstResponseMinutes).toBeGreaterThanOrEqual(29);
    expect(Object.fromEntries(r.bySource.map((s) => [s.name, s.count]))).toEqual({ Website: 2, Facebook: 3 });
    expect(Object.fromEntries(r.byStage.map((s) => [s.name, s.count]))).toMatchObject({ New: 2, Lost: 2, Won: 1 });
    expect(r.lostReasons).toEqual([expect.objectContaining({ key: 'price_too_high', name: 'Price too high', count: 2 })]);
    expect(r.daily.reduce((s, d) => s + d.count, 0)).toBe(5);
  });

  it('honours the date range and validates it', async () => {
    const future = new Date(Date.now() + 5 * 24 * HOUR).toISOString().slice(0, 10);
    const empty = (await api('get', `/reports/summary?from=${future}`, tokenC)).body.data;
    expect(empty.totals).toMatchObject({ created: 0, won: 0, conversionRate: 0, avgFirstResponseMinutes: null });
    const today = new Date().toISOString().slice(0, 10);
    expect((await api('get', `/reports/summary?from=${today}&to=${today}`, tokenC)).body.data.totals.created).toBe(5); // bare end date is inclusive
    expect((await api('get', '/reports/summary?from=2026-12-01&to=2026-11-01', tokenC)).status).toBe(422);
    expect((await api('get', '/reports/summary?from=2020-01-01&to=2026-11-01', tokenC)).status).toBe(422); // > 1 year
    expect((await api('get', '/reports/summary?from=not-a-date', tokenC)).status).toBe(422);
  });

  it('ranks agents by outcomes with follow-up discipline', async () => {
    const res = await api('get', '/reports/agents', tokenC);
    const agents = res.body.data.agents;
    expect(agents.map((x) => x.name)).toEqual(['User repone', 'User reptwo']);
    expect(agents[0]).toMatchObject({
      teamName: 'Report Team', leads: 2, contacted: 1, open: 0, won: 1, lost: 1, conversionRate: 50,
      followUpsCompleted: 1, followUpsOverdue: 1,
    });
    expect(agents[1]).toMatchObject({ teamName: null, leads: 2, won: 0, lost: 1, open: 1, followUpsCompleted: 0 });
    expect(agents[0].avgFirstResponseMinutes).toBeGreaterThanOrEqual(29);
    expect(agents[1].avgFirstResponseMinutes).toBeNull();
  });

  it('exports agent performance as CSV', async () => {
    const res = await api('get', '/reports/agents?format=csv', tokenC);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toContain('agent-performance.csv');
    const rows = parseCsv(res.text);
    expect(rows[0]).toEqual(expect.arrayContaining(['Agent', 'Leads', 'Won', 'Conversion %']));
    expect(rows.slice(1).map((r) => r[0])).toEqual(['User repone', 'User reptwo']);
  });

  it('applies data scope: an agent only sees their own results', async () => {
    const mine = (await api('get', '/reports/agents', t1)).body.data.agents;
    expect(mine.map((x) => x.name)).toEqual(['User repone']);
    const summary = (await api('get', '/reports/summary', t1)).body.data;
    expect(summary.totals.created).toBe(2);
  });

  it('needs report:view and never leaks another company', async () => {
    const none = await createLimitedUser(c.company, ['lead:view'], 'repnone');
    expect((await api('get', '/reports/summary', await loginAs(app, none))).status).toBe(403);
    expect((await api('get', '/reports/agents', await loginAs(app, none))).status).toBe(403);
    expect((await api('get', '/reports/summary', tokenB)).body.data.totals.created).toBe(0);
    expect((await api('get', '/reports/agents', tokenB)).body.data.agents).toEqual([]);
  });
});

describe('audit log API (Part 10)', () => {
  let c;
  let tokenC;
  let src;

  beforeAll(async () => {
    c = await createCompanyAdmin('insAudit');
    tokenC = await loginAs(app, c);
    src = (await lookups(tokenC)).sources[0].id;
    const lead = await makeLead(tokenC, src, { name: 'Audited' });
    await api('patch', `/leads/${lead.id}`, tokenC).send({ name: 'Audited Renamed', priority: 'hot' });
    await api('post', '/teams', tokenC).send({ name: 'Audit Team' });
  });

  it('lists company activity newest first with who/what/when and before-after diffs', async () => {
    const res = await api('get', '/audit-logs?limit=100', tokenC);
    expect(res.status).toBe(200);
    const actions = res.body.data.map((e) => e.action);
    expect(actions).toEqual(expect.arrayContaining(['auth.login', 'lead.create', 'lead.update', 'team.create']));
    const dates = res.body.data.map((e) => new Date(e.createdAt).getTime());
    expect(dates).toEqual([...dates].sort((x, y) => y - x));

    const update = res.body.data.find((e) => e.action === 'lead.update');
    expect(update).toMatchObject({ actorName: 'Test Admin', entityType: 'Lead' });
    expect(update.changes.before.name).toBe('Insight Lead'.replace('Insight Lead', 'Audited'));
    expect(update.changes.after.name).toBe('Audited Renamed');
    expect(update.requestId).toBeTruthy();
  });

  it('filters by action prefix, exact action, entity, actor, date and free text; paginates', async () => {
    const leadOnly = await api('get', '/audit-logs?action=lead.&limit=100', tokenC);
    expect(leadOnly.body.data.every((e) => e.action.startsWith('lead.'))).toBe(true);
    expect((await api('get', '/audit-logs?action=team.create', tokenC)).body.meta.total).toBe(1);
    expect((await api('get', '/audit-logs?entityType=Team', tokenC)).body.data.every((e) => e.entityType === 'Team')).toBe(true);
    expect((await api('get', `/audit-logs?actorId=${c.user._id}`, tokenC)).body.meta.total).toBeGreaterThan(0);
    expect((await api('get', `/audit-logs?actorId=${a.user._id}`, tokenC)).body.meta.total).toBe(0);
    expect((await api('get', '/audit-logs?search=Audit Team', tokenC)).body.data.some((e) => e.action === 'team.create')).toBe(true);
    expect((await api('get', '/audit-logs?from=2999-01-01', tokenC)).body.meta.total).toBe(0);
    const page = await api('get', '/audit-logs?limit=2&page=2', tokenC);
    expect(page.body.meta).toMatchObject({ page: 2, limit: 2 });
    expect(page.body.data).toHaveLength(2);
    expect((await api('get', '/audit-logs?limit=1000', tokenC)).status).toBe(422);
  });

  it('lists the distinct actions for the filter dropdown', async () => {
    const res = await api('get', '/audit-logs/actions', tokenC);
    expect(res.body.data).toEqual(expect.arrayContaining(['auth.login', 'lead.create', 'team.create']));
    expect(new Set(res.body.data).size).toBe(res.body.data.length);
  });

  it('never exposes secrets and is company-scoped and permission-gated', async () => {
    const text = JSON.stringify((await api('get', '/audit-logs?limit=100', tokenC)).body);
    expect(text).not.toContain(TEST_PASSWORD);
    expect(text).not.toMatch(/passwordHash|\$2[aby]\$/);
    expect((await api('get', '/audit-logs', tokenB)).body.data.every((e) => e.summary !== 'Created team Audit Team')).toBe(true);
    const agent = await createLimitedUser(c.company, AGENT, 'auditnone');
    expect((await api('get', '/audit-logs', await loginAs(app, agent))).status).toBe(403);
    const viewer = await createLimitedUser(c.company, ['audit:view'], 'auditview');
    expect((await api('get', '/audit-logs', await loginAs(app, viewer))).status).toBe(200);
    expect(await AuditLog.countDocuments({ companyId: c.company._id })).toBeGreaterThan(3);
  });
});

describe('profile (own account)', () => {
  let u;
  let token;
  beforeAll(async () => {
    u = await createLimitedUser(a.company, ['lead:view'], 'profileuser');
    token = await loginAs(app, u);
  });

  it('updates own name and phone, with validation and audit', async () => {
    const res = await api('patch', '/auth/profile', token).send({ name: 'Renamed Person', phone: '+91 98765 11111' });
    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({ name: 'Renamed Person', phone: '+91 98765 11111' });
    expect((await api('get', '/auth/me', token)).body.data.user.name).toBe('Renamed Person');
    expect((await api('patch', '/auth/profile', token).send({ name: 'x' })).status).toBe(422);
    expect((await api('patch', '/auth/profile', token).send({})).status).toBe(422);
    expect((await request(app).patch('/api/v1/auth/profile').send({ name: 'Nope Nope' })).status).toBe(401);
    expect(await AuditLog.countDocuments({ entityId: u.user._id, action: 'user.profile_update' })).toBe(1);
  });

  it('does not let the profile endpoint change role, status or email', async () => {
    await api('patch', '/auth/profile', token).send({ name: 'Still Me', roleId: a.role._id.toString(), email: 'hacker@x.local', status: 'inactive' });
    const me = (await api('get', '/auth/me', token)).body.data;
    expect(me.user.email).toBe(u.email);
    expect(me.permissions).toEqual(['lead:view']);
  });

  it('changes the password only with the correct current one, then ends all sessions', async () => {
    const wrong = await api('post', '/auth/change-password', token).send({ currentPassword: 'wrong-one', newPassword: 'BrandNew123' });
    expect(wrong.status).toBe(422);
    expect(wrong.body.details[0].path).toBe('currentPassword');
    expect((await api('post', '/auth/change-password', token).send({ currentPassword: TEST_PASSWORD, newPassword: 'short' })).status).toBe(422);
    expect((await api('post', '/auth/change-password', token).send({ currentPassword: TEST_PASSWORD, newPassword: TEST_PASSWORD })).status).toBe(422);

    await new Promise((r) => setTimeout(r, 1100)); // passwordChangedAt is second-granular vs token iat
    const ok = await api('post', '/auth/change-password', token).send({ currentPassword: TEST_PASSWORD, newPassword: 'BrandNew123' });
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({ ok: true, reauthenticate: true });
    expect((await api('get', '/auth/me', token)).status).toBe(401); // old token no longer valid
    expect(await RefreshToken.countDocuments({ subjectId: u.user._id, revokedAt: null })).toBe(0);
    await expect(loginAs(app, { email: u.email, password: TEST_PASSWORD })).rejects.toThrow();
    await expect(loginAs(app, { email: u.email, password: 'BrandNew123' })).resolves.toBeTruthy();
    expect(await AuditLog.countDocuments({ entityId: u.user._id, action: 'user.password_change' })).toBe(1);
  });
});
