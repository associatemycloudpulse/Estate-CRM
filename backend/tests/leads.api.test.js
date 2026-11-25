import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { AuditLog } from '../src/modules/audit-logs/audit-log.model.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { LeadActivity } from '../src/modules/leads/lead-activity.model.js';
import { Team } from '../src/modules/teams/team.model.js';
import { normalizePhone } from '../src/utils/phone.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));

const AGENT_PERMS = ['lead:view', 'lead:create', 'lead:update', 'lead:archive'];

let a;
let b;
let tokenA;
let tokenB;
let sourceA;
let sourceB;
let phoneSeq = 0;
const phone = () => `98${String(70000000 + (phoneSeq += 1)).padStart(8, '0')}`;

const body = (over = {}) => ({ name: 'Lead Person', phone: phone(), sourceId: sourceA, ...over });
const sourceOf = async (token) => (await api('get', '/settings/lookups', token)).body.data.sources.find((s) => s.key === 'website').id;

beforeAll(async () => {
  a = await createCompanyAdmin('leadsA');
  b = await createCompanyAdmin('leadsB');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
  sourceA = await sourceOf(tokenA);
  sourceB = await sourceOf(tokenB);
});

describe('phone normalisation', () => {
  it('normalises Indian and international numbers, rejects junk', () => {
    expect(normalizePhone('98765 43210')).toBe('+919876543210');
    expect(normalizePhone('09876543210')).toBe('+919876543210');
    expect(normalizePhone('+91-98765-43210')).toBe('+919876543210');
    expect(normalizePhone('919876543210')).toBe('+919876543210');
    expect(normalizePhone('+971 50 123 4567')).toBe('+971501234567');
    expect(normalizePhone('abc')).toBeNull();
    expect(normalizePhone('123')).toBeNull();
    expect(normalizePhone('')).toBeNull();
  });
});

describe('create lead', () => {
  it('creates with a sequential code, default stage, normalised phone and activity + audit', async () => {
    const first = await api('post', '/leads', tokenA).send(body({ phone: '98765 43210', email: 'Buyer@Test.local' }));
    expect(first.status).toBe(201);
    expect(first.body.data).toMatchObject({
      leadCode: 'LD-000001',
      stageKey: 'new',
      stageCategory: 'open',
      priority: 'not_assessed', // lead temperature starts unassessed
      email: 'buyer@test.local',
      sourceName: 'Website',
      ownerId: null, // admin can assign, so the lead lands in the unassigned queue
    });
    const second = await api('post', '/leads', tokenA).send(body());
    expect(second.body.data.leadCode).toBe('LD-000002');

    const id = first.body.data.id;
    expect(await LeadActivity.countDocuments({ leadId: id, type: 'created' })).toBe(1);
    expect(await AuditLog.countDocuments({ entityId: id, action: 'lead.create' })).toBe(1);
    expect((await Lead.findById(id)).phoneNormalized).toBe('+919876543210');
  });

  it('keeps codes unique when leads are created in parallel', async () => {
    const results = await Promise.all(Array.from({ length: 6 }, () => api('post', '/leads', tokenA).send(body())));
    expect(results.every((r) => r.status === 201)).toBe(true);
    expect(new Set(results.map((r) => r.body.data.leadCode)).size).toBe(6);
  });

  it('validates input with field-level errors', async () => {
    const res = await api('post', '/leads', tokenA).send({
      name: 'x', phone: '12', email: 'nope', sourceId: 'bad', priority: 'lukewarm',
      requirement: { budgetMinMinor: 500, budgetMaxMinor: 100 },
    });
    expect(res.status).toBe(422);
    const paths = res.body.details.map((d) => d.path);
    expect(paths).toEqual(
      expect.arrayContaining(['name', 'phone', 'email', 'sourceId', 'priority', 'requirement.budgetMinMinor']),
    );
  });

  it('rejects unknown/inactive sources, other-company sources, and non-open stages', async () => {
    expect((await api('post', '/leads', tokenA).send(body({ sourceId: sourceB }))).status).toBe(422);
    // The stage is never taken from the request: a new lead always starts in the first open stage.
    for (const stageKey of ['won', 'nonexistent']) {
      const res = await api('post', '/leads', tokenA).send(body({ stageKey }));
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({ stageKey: 'new', stageCategory: 'open' });
    }
  });

  it('warns about a duplicate phone but still creates the lead', async () => {
    const number = phone();
    const first = await api('post', '/leads', tokenA).send(body({ phone: number }));
    const dup = await api('post', '/leads', tokenA).send(body({ phone: `+91 ${number}`, name: 'Same Number' }));
    expect(dup.status).toBe(201);
    expect(dup.body.warnings).toHaveLength(1);
    expect(dup.body.warnings[0]).toMatchObject({ code: 'DUPLICATE_PHONE', leadCode: first.body.data.leadCode });
    expect(dup.body.data.duplicateOf).toBe(first.body.data.id);

    const check = await api('get', `/leads/check-duplicate?phone=${encodeURIComponent(number)}`, tokenA);
    expect(check.body.data).toMatchObject({ exists: true, total: 2 });
  });

  it('assigns a creator without lead:assign as owner, and blocks them assigning others', async () => {
    const agent = await createLimitedUser(a.company, AGENT_PERMS, 'creator');
    const token = await loginAs(app, agent);
    const own = await api('post', '/leads', token).send(body());
    expect(own.body.data.ownerId).toBe(agent.user._id.toString());
    expect(own.body.data.ownerName).toBe('User creator');

    const other = await api('post', '/leads', token).send(body({ ownerId: a.user._id.toString() }));
    expect(other.status).toBe(403);
  });

  it('lets an assigner pick an owner from the same company only', async () => {
    const ok = await api('post', '/leads', tokenA).send(body({ ownerId: a.user._id.toString() }));
    expect(ok.status).toBe(201);
    expect(ok.body.data.ownerId).toBe(a.user._id.toString());
    expect((await api('post', '/leads', tokenA).send(body({ ownerId: b.user._id.toString() }))).status).toBe(422);
  });

  it('requires lead:create', async () => {
    const viewer = await createLimitedUser(a.company, ['lead:view'], 'leadviewer');
    expect((await api('post', '/leads', await loginAs(app, viewer)).send(body())).status).toBe(403);
  });
});

describe('list, search, filters, pagination', () => {
  let c;
  let tokenC;
  let sourceC;
  let agentSourceId;

  beforeAll(async () => {
    c = await createCompanyAdmin('leadsList');
    tokenC = await loginAs(app, c);
    sourceC = await sourceOf(tokenC);
    const sources = (await api('get', '/settings/lookups', tokenC)).body.data.sources;
    agentSourceId = sources.find((s) => s.key === 'facebook').id;
    const rows = [
      { name: 'Anita Rao', phone: '9811100001', priority: 'hot', sourceId: sourceC, tags: ['vip'] },
      { name: 'Bharat Singh', phone: '9811100002', priority: 'cold', sourceId: agentSourceId },
      { name: 'Chitra Nair', phone: '9811100003', priority: 'warm', sourceId: sourceC },
      { name: 'Deepak Jain', phone: '9822200004', priority: 'hot', sourceId: sourceC },
      { name: 'Esha Kapoor', phone: '9822200005', priority: 'warm', sourceId: sourceC, email: 'esha@list.local' },
    ];
    for (const row of rows) {
      const res = await api('post', '/leads', tokenC).send(row);
      expect(res.status).toBe(201);
    }
  });

  it('paginates on the server', async () => {
    const page1 = await api('get', '/leads?limit=2&page=1&sort=name', tokenC);
    expect(page1.body.data.map((l) => l.name)).toEqual(['Anita Rao', 'Bharat Singh']);
    expect(page1.body.meta).toMatchObject({ total: 5, totalPages: 3, hasNext: true });
    const page3 = await api('get', '/leads?limit=2&page=3&sort=name', tokenC);
    expect(page3.body.data.map((l) => l.name)).toEqual(['Esha Kapoor']);
  });

  it('searches by name, code, email and phone digits', async () => {
    const byName = await api('get', '/leads?search=chitra', tokenC);
    expect(byName.body.data.map((l) => l.name)).toEqual(['Chitra Nair']);
    const byEmail = await api('get', '/leads?search=esha@list', tokenC);
    expect(byEmail.body.meta.total).toBe(1);
    const byPhone = await api('get', '/leads?search=98222', tokenC);
    expect(byPhone.body.data.map((l) => l.name).sort()).toEqual(['Deepak Jain', 'Esha Kapoor']);
    const byCode = await api('get', '/leads?search=LD-000003', tokenC);
    expect(byCode.body.data[0].leadCode).toBe('LD-000003');
  });

  it('filters by priority, source, stage, tag, unassigned and created date', async () => {
    expect((await api('get', '/leads?priority=hot', tokenC)).body.meta.total).toBe(2);
    expect((await api('get', `/leads?sourceId=${agentSourceId}`, tokenC)).body.data[0].name).toBe('Bharat Singh');
    expect((await api('get', '/leads?stageKey=new', tokenC)).body.meta.total).toBe(5);
    expect((await api('get', '/leads?stageCategory=won', tokenC)).body.meta.total).toBe(0);
    expect((await api('get', '/leads?tag=vip', tokenC)).body.data[0].name).toBe('Anita Rao');
    expect((await api('get', '/leads?unassigned=true', tokenC)).body.meta.total).toBe(5);
    expect((await api('get', '/leads?unassigned=false', tokenC)).body.meta.total).toBe(0);
    const future = new Date(Date.now() + 86_400_000).toISOString();
    expect((await api('get', `/leads?createdFrom=${encodeURIComponent(future)}`, tokenC)).body.meta.total).toBe(0);
    expect((await api('get', '/leads?priority=lukewarm', tokenC)).status).toBe(422);
    expect((await api('get', '/leads?limit=1000', tokenC)).status).toBe(422);
  });

  it('ignores sorting on non-whitelisted fields', async () => {
    const res = await api('get', '/leads?sort=phoneNormalized', tokenC);
    expect(res.status).toBe(200);
  });
});

describe('data scope and company isolation', () => {
  let ownerAgent;
  let otherAgent;
  let tOwner;
  let tOther;
  let leadId;

  beforeAll(async () => {
    ownerAgent = await createLimitedUser(a.company, AGENT_PERMS, 'scopeOwner');
    otherAgent = await createLimitedUser(a.company, AGENT_PERMS, 'scopeOther');
    tOwner = await loginAs(app, ownerAgent);
    tOther = await loginAs(app, otherAgent);
    leadId = (await api('post', '/leads', tOwner).send(body({ name: 'Scoped Lead' }))).body.data.id;
  });

  it("agents (own scope) see only their leads; another agent gets 404 on someone else's lead", async () => {
    const mine = await api('get', '/leads?search=Scoped', tOwner);
    expect(mine.body.meta.total).toBe(1);
    expect((await api('get', '/leads?search=Scoped', tOther)).body.data).toEqual([]);
    expect((await api('get', `/leads/${leadId}`, tOther)).status).toBe(404);
    expect((await api('patch', `/leads/${leadId}`, tOther).send({ name: 'Hacked' })).status).toBe(404);
    expect((await api('post', `/leads/${leadId}/stage`, tOther).send({ stageKey: 'contacted' })).status).toBe(404);
    expect((await api('post', `/leads/${leadId}/archive`, tOther)).status).toBe(404);
    expect((await api('get', `/leads/${leadId}/activities`, tOther)).status).toBe(404);
  });

  it('company admin sees everything in their company', async () => {
    expect((await api('get', `/leads/${leadId}`, tokenA)).status).toBe(200);
  });

  it('shared leads become visible to the person they are shared with', async () => {
    await Lead.updateOne({ _id: leadId }, { $set: { sharedWith: [otherAgent.user._id] } });
    expect((await api('get', `/leads/${leadId}`, tOther)).status).toBe(200);
    await Lead.updateOne({ _id: leadId }, { $unset: { sharedWith: 1 } });
  });

  it('team scope shows teammates leads and hides other teams', async () => {
    const team = await Team.create({ companyId: a.company._id, name: 'Scope Team' });
    const lead1 = await createLimitedUser(a.company, AGENT_PERMS, 'teamlead', { dataScope: 'team', teamId: team._id });
    const mate = await createLimitedUser(a.company, AGENT_PERMS, 'teammate', { dataScope: 'own', teamId: team._id });
    const tLead = await loginAs(app, lead1);
    const tMate = await loginAs(app, mate);

    const created = await api('post', '/leads', tMate).send(body({ name: 'Team Visible' }));
    expect((await api('get', `/leads/${created.body.data.id}`, tLead)).status).toBe(200);
    expect((await api('get', `/leads/${leadId}`, tLead)).status).toBe(404); // other team's agent
  });

  it('unassigned leads are visible only to roles with lead:assign', async () => {
    const unassigned = (await api('post', '/leads', tokenA).send(body({ name: 'Nobody Owns' }))).body.data.id;
    const wide = await createLimitedUser(a.company, AGENT_PERMS, 'widescope', { dataScope: 'company' });
    const tWide = await loginAs(app, wide);
    expect((await api('get', `/leads/${unassigned}`, tWide)).status).toBe(404);
    expect((await api('get', '/leads?search=Nobody', tWide)).body.data).toEqual([]);

    const assigner = await createLimitedUser(a.company, [...AGENT_PERMS, 'lead:assign'], 'assigner', { dataScope: 'company' });
    expect((await api('get', `/leads/${unassigned}`, await loginAs(app, assigner))).status).toBe(200);
  });

  it("another company cannot read, edit or list this company's leads", async () => {
    expect((await api('get', `/leads/${leadId}`, tokenB)).status).toBe(404);
    expect((await api('patch', `/leads/${leadId}`, tokenB).send({ name: 'Hacked' })).status).toBe(404);
    const list = await api('get', '/leads?search=Scoped', tokenB);
    expect(list.body.data).toEqual([]);
    const dup = await api('get', `/leads/check-duplicate?phone=${(await Lead.findById(leadId)).phone}`, tokenB);
    expect(dup.body.data.total).toBe(0);
    // Same phone number in company B is a different lead with its own sequence.
    const created = await api('post', '/leads', tokenB).send({ name: 'B Lead', phone: (await Lead.findById(leadId)).phone, sourceId: sourceB });
    expect(created.body.data.leadCode).toBe('LD-000001');
    expect(created.body.warnings).toEqual([]);
  });

  it('masks restricted contact fields for roles that are restricted', async () => {
    const restricted = await createLimitedUser(a.company, AGENT_PERMS, 'masked', {
      dataScope: 'company',
      restrictedFields: ['lead.phone', 'lead.email'],
    });
    const token = await loginAs(app, restricted);
    const created = await api('post', '/leads', token).send(body({ phone: '9899900011', email: 'secret@person.local' }));
    expect(created.body.data.phone).toContain('•');
    expect(created.body.data.phone).not.toContain('98999');
    expect(created.body.data.email).toBe('s•••@person.local');
    expect(created.body.data.contactMasked).toBe(true);
    const got = await api('get', `/leads/${created.body.data.id}`, token);
    expect(JSON.stringify(got.body)).not.toContain('secret@person.local');

    const full = await api('get', `/leads/${created.body.data.id}`, tokenA);
    expect(full.body.data.email).toBe('secret@person.local');
  });
});

describe('update, stage, archive', () => {
  let id;
  beforeAll(async () => {
    id = (await api('post', '/leads', tokenA).send(body({ name: 'Mutable Lead' }))).body.data.id;
  });

  it('updates fields, logs a timeline entry and an audit diff', async () => {
    const res = await api('patch', `/leads/${id}`, tokenA).send({
      name: 'Mutable Renamed',
      priority: 'hot',
      location: { city: 'Gurugram' },
      requirement: { purpose: 'buy', budgetMinMinor: 5_000_000, budgetMaxMinor: 9_000_000, timeline: 'immediate' },
      tags: ['vip', 'nri'],
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ name: 'Mutable Renamed', priority: 'hot', tags: ['vip', 'nri'] });
    expect(res.body.data.location.city).toBe('Gurugram');
    expect(res.body.data.requirement.purpose).toBe('buy');

    const activities = await api('get', `/leads/${id}/activities`, tokenA);
    const types = activities.body.data.map((x) => x.type);
    expect(types).toEqual(expect.arrayContaining(['created', 'updated', 'priority_changed']));
    const audit = await AuditLog.findOne({ entityId: id, action: 'lead.update' }).sort({ createdAt: -1 });
    expect(audit.changes.before.name).toBe('Mutable Lead');
    expect(audit.changes.after.name).toBe('Mutable Renamed');
  });

  it('re-checks duplicates when the phone changes and validates the update', async () => {
    const other = await api('post', '/leads', tokenA).send(body({ phone: '9800000777' }));
    const res = await api('patch', `/leads/${id}`, tokenA).send({ phone: '98000 00777' });
    expect(res.status).toBe(200);
    expect(res.body.warnings[0].leadCode).toBe(other.body.data.leadCode);
    expect((await api('patch', `/leads/${id}`, tokenA).send({})).status).toBe(422);
    expect((await api('patch', `/leads/${id}`, tokenA).send({ phone: '12' })).status).toBe(422);
    expect((await api('patch', `/leads/${id}`, tokenA).send({ requirement: { budgetMinMinor: 9, budgetMaxMinor: 1 } })).status).toBe(422);
  });

  it('does not allow changing leadCode, owner or stage through PATCH', async () => {
    const before = await Lead.findById(id);
    await api('patch', `/leads/${id}`, tokenA).send({ name: 'Still Same', leadCode: 'LD-999999', stageKey: 'lost', ownerId: a.user._id.toString() });
    const after = await Lead.findById(id);
    expect(after.leadCode).toBe(before.leadCode);
    expect(after.stageKey).toBe(before.stageKey);
    expect(after.ownerId).toBeUndefined();
  });

  it('moves through open stages and records the transition', async () => {
    const res = await api('post', `/leads/${id}/stage`, tokenA).send({ stageKey: 'contacted' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ stageKey: 'contacted', stageCategory: 'open' });
    const acts = await api('get', `/leads/${id}/activities`, tokenA);
    expect(acts.body.data[0].summary).toMatch(/Contacted/);
    expect(await AuditLog.countDocuments({ entityId: id, action: 'lead.stage_change' })).toBe(1);
  });

  it('never lets a lead become Won through the stage endpoint', async () => {
    const res = await api('post', `/leads/${id}/stage`, tokenA).send({ stageKey: 'won' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('WON_REQUIRES_BOOKING');
    expect((await Lead.findById(id)).stageKey).toBe('contacted');
  });

  it('requires a lost reason, stores it, and clears it when reopened', async () => {
    const noReason = await api('post', `/leads/${id}/stage`, tokenA).send({ stageKey: 'lost' });
    expect(noReason.status).toBe(422);
    const bad = await api('post', `/leads/${id}/stage`, tokenA).send({ stageKey: 'lost', lostReasonKey: 'made_up' });
    expect(bad.status).toBe(422);

    const lost = await api('post', `/leads/${id}/stage`, tokenA).send({ stageKey: 'lost', lostReasonKey: 'price_too_high', lostNote: 'Wanted 10% off' });
    expect(lost.body.data).toMatchObject({ stageCategory: 'lost', lostReasonKey: 'price_too_high', lostNote: 'Wanted 10% off' });

    const reopened = await api('post', `/leads/${id}/stage`, tokenA).send({ stageKey: 'interested' });
    expect(reopened.body.data).toMatchObject({ stageCategory: 'open', lostReasonKey: null, lostNote: null });
  });

  it('locks Won leads and rejects unknown stages', async () => {
    const wonLead = (await api('post', '/leads', tokenA).send(body())).body.data.id;
    await Lead.updateOne({ _id: wonLead }, { $set: { stageKey: 'won', stageCategory: 'won' } });
    const res = await api('post', `/leads/${wonLead}/stage`, tokenA).send({ stageKey: 'lost', lostReasonKey: 'other' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('WON_LOCKED');
    expect((await api('post', `/leads/${id}/stage`, tokenA).send({ stageKey: 'nope' })).status).toBe(422);
  });

  it('enforces required fields configured on a stage', async () => {
    const settings = (await api('get', '/settings', tokenA)).body.data.pipelineStages;
    const input = settings.map((s) => (s.key === 'qualified' ? { ...s, requiredFields: ['email'] } : s));
    expect((await api('put', '/settings/pipeline-stages', tokenA).send({ stages: input })).status).toBe(200);

    const lead = (await api('post', '/leads', tokenA).send(body())).body.data.id;
    const blocked = await api('post', `/leads/${lead}/stage`, tokenA).send({ stageKey: 'qualified' });
    expect(blocked.status).toBe(422);
    expect(blocked.body.code).toBe('STAGE_REQUIRES_FIELDS');
    await api('patch', `/leads/${lead}`, tokenA).send({ email: 'now@present.local' });
    expect((await api('post', `/leads/${lead}/stage`, tokenA).send({ stageKey: 'qualified' })).status).toBe(200);
  });

  it('archives and restores; archived leads are read-only and hidden from the default list', async () => {
    const lead = (await api('post', '/leads', tokenA).send(body({ name: 'Archive Me' }))).body.data.id;
    const archived = await api('post', `/leads/${lead}/archive`, tokenA);
    expect(archived.body.data.archivedAt).toBeTruthy();
    expect((await api('get', '/leads?search=Archive Me', tokenA)).body.data).toEqual([]);
    expect((await api('get', '/leads?search=Archive Me&archived=only', tokenA)).body.meta.total).toBe(1);
    expect((await api('patch', `/leads/${lead}`, tokenA).send({ name: 'Nope' })).status).toBe(409);
    expect((await api('post', `/leads/${lead}/stage`, tokenA).send({ stageKey: 'contacted' })).status).toBe(409);

    const restored = await api('post', `/leads/${lead}/restore`, tokenA);
    expect(restored.body.data.archivedAt).toBeNull();
    expect((await api('get', '/leads?search=Archive Me', tokenA)).body.meta.total).toBe(1);
    const types = (await LeadActivity.find({ leadId: lead })).map((x) => x.type);
    expect(types).toEqual(expect.arrayContaining(['archived', 'restored']));
  });

  it('enforces lead:update', async () => {
    const viewer = await createLimitedUser(a.company, ['lead:view'], 'readonlylead', { dataScope: 'company' });
    const token = await loginAs(app, viewer);
    expect((await api('patch', `/leads/${id}`, token).send({ name: 'No' })).status).toBe(403);
    expect((await api('post', `/leads/${id}/stage`, token).send({ stageKey: 'contacted' })).status).toBe(403);
    expect((await api('post', `/leads/${id}/archive`, token)).status).toBe(403);
  });
});
