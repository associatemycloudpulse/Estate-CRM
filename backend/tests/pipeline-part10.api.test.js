import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { BASELINE_STAGE_KEYS, DEFAULT_STAGES, REQUIRED_FIELD_OPTIONS } from '../src/constants/lead.js';
import { AuditLog } from '../src/modules/audit-logs/audit-log.model.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { LeadStageHistory } from '../src/modules/leads/lead-stage-history.model.js';
import { Team } from '../src/modules/teams/team.model.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));

let seq = 0;
const phone = () => `96${String(10000000 + (seq += 1)).padStart(8, '0')}`;

let a;
let admin;
let source;
let agent;
let tAgent;

const stagesOf = async () => (await api('get', '/settings', admin)).body.data.pipelineStages;
/** The editor sends every stage back, with its rules. */
const asInput = (stages) =>
  stages.map((s) => ({ key: s.key, name: s.name, color: s.color, active: s.active, requiredFields: s.requiredFields, allowedNext: s.allowedNext, stalledAfterDays: s.stalledAfterDays }));
const saveStages = (stages) => api('put', '/settings/pipeline-stages', admin).send({ stages });
const patchStage = async (key, patch) => saveStages(asInput(await stagesOf()).map((s) => (s.key === key ? { ...s, ...patch } : s)));
const makeLead = async (over = {}) =>
  (await api('post', '/leads', admin).send({ name: 'Pipe Lead', phone: phone(), sourceId: source, ...over })).body.data;
const move = (id, stageKey, extra = {}, token = admin) => api('post', `/leads/${id}/stage`, token).send({ stageKey, ...extra });
const board = (query = '', token = admin) => api('get', `/leads/pipeline${query}`, token);
const col = (res, key) => res.body.data.columns.find((c) => c.stage.key === key);

beforeAll(async () => {
  a = await createCompanyAdmin('pipe10');
  admin = await loginAs(app, a);
  source = (await api('get', '/settings/lookups', admin)).body.data.sources[0].id;
  agent = await createLimitedUser(a.company, ['lead:view', 'lead:create', 'lead:update'], 'pipeagent', { dataScope: 'company' });
  tAgent = await loginAs(app, agent);
});

describe('baseline stages', () => {
  it('starts with the ten approved stages, in order, with the right outcomes', async () => {
    const stages = await stagesOf();
    expect(stages.map((s) => s.key)).toEqual(DEFAULT_STAGES.map((s) => s.key));
    expect(stages.map((s) => s.name)).toEqual([
      'New', 'Contacted', 'Interested', 'Qualified', 'Site Visit Scheduled', 'Site Visit Completed', 'Negotiation', 'Won', 'Lost', 'Cancelled',
    ]);
    expect(stages.filter((s) => s.category !== 'open').map((s) => s.category)).toEqual(['won', 'lost', 'cancelled']);
    expect(stages.every((s) => s.baseline === BASELINE_STAGE_KEYS.includes(s.key))).toBe(true);
    expect(stages.find((s) => s.key === 'new')).toMatchObject({ allowedNext: [], stalledAfterDays: 7 });
  });

  it('keeps priority independent of the stage', async () => {
    const lead = await makeLead({ priority: 'hot' });
    const moved = await move(lead.id, 'contacted');
    expect(moved.status).toBe(200);
    expect(moved.body.data).toMatchObject({ stageKey: 'contacted', priority: 'hot' });
  });

  it('offers the requirable fields and each stage rule to the lead screens', async () => {
    const lookups = (await api('get', '/settings/lookups', admin)).body.data;
    expect(lookups.requiredFieldOptions).toEqual(REQUIRED_FIELD_OPTIONS);
    expect(lookups.stages[0]).toHaveProperty('allowedNext');
    expect(lookups.stages[0]).toHaveProperty('stalledAfterDays');
  });
});

describe('stage history', () => {
  it('records how a lead entered the pipeline, and every move with who, when and how long', async () => {
    const lead = await makeLead({ name: 'History Lead' });
    await move(lead.id, 'contacted');
    await move(lead.id, 'qualified');
    const res = await api('get', `/leads/${lead.id}/stage-history`, admin);
    expect(res.status).toBe(200);
    expect(res.body.data.current).toMatchObject({ stageKey: 'qualified', stageName: 'Qualified', stageCategory: 'open' });
    const rows = res.body.data.history;
    expect(rows.map((r) => `${r.fromStageKey ?? '-'}>${r.toStageKey}`)).toEqual(['contacted>qualified', 'new>contacted', '->new']);
    expect(rows[0]).toMatchObject({ via: 'manual', actorName: 'Test Admin', toStageName: 'Qualified', fromStageName: 'Contacted' });
    expect(rows[0].actorId).toBe(a.user._id.toString());
    expect(rows[0].durationMs).toBeGreaterThanOrEqual(0);
    expect(rows[2]).toMatchObject({ via: 'created', durationMs: null });
    expect(new Date(rows[0].at) >= new Date(rows[1].at)).toBe(true);
  });

  it('keeps history readable after a stage is renamed, and records the lost reason', async () => {
    const lead = await makeLead({ name: 'Rename Lead' });
    await move(lead.id, 'interested');
    await patchStage('interested', { name: 'Warm Interest' });
    const lost = await move(lead.id, 'lost', { lostReasonKey: 'price_too_high', lostNote: 'Wanted 20% off' });
    expect(lost.status).toBe(200);
    const rows = (await api('get', `/leads/${lead.id}/stage-history`, admin)).body.data.history;
    expect(rows[0]).toMatchObject({ toStageKey: 'lost', toCategory: 'lost', lostReasonKey: 'price_too_high', note: 'Wanted 20% off' });
    expect(rows[1].toStageName).toBe('Interested'); // the name at the time
    await patchStage('interested', { name: 'Interested' });
  });

  it('rebuilds older moves from the timeline for a lead that has no history rows', async () => {
    const lead = await makeLead({ name: 'Legacy Lead' });
    await move(lead.id, 'contacted');
    await LeadStageHistory.deleteMany({ leadId: lead.id });
    const rows = (await api('get', `/leads/${lead.id}/stage-history`, admin)).body.data.history;
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ legacy: true, fromStageKey: 'new', toStageKey: 'contacted' });
    expect(rows[1]).toMatchObject({ legacy: true, fromStageKey: null, toStageKey: 'new', via: 'created' }); // how it entered
  });

  it('lists older timeline moves only once when real history rows exist too', async () => {
    const lead = await makeLead({ name: 'Mixed Lead' });
    await move(lead.id, 'contacted');
    await LeadStageHistory.deleteMany({ leadId: lead.id, toStageKey: 'new' }); // the creation row predates history
    await move(lead.id, 'qualified');
    const rows = (await api('get', `/leads/${lead.id}/stage-history`, admin)).body.data.history;
    expect(rows.map((r) => `${r.fromStageKey ?? '-'}>${r.toStageKey}`)).toEqual(['contacted>qualified', 'new>contacted', '->new']);
    expect(rows.filter((r) => r.legacy)).toHaveLength(1); // only the rebuilt entry point
  });

  it('is written for bulk moves, and only people who can view the lead may read it', async () => {
    const lead = await makeLead({ name: 'Bulk History' });
    const bulk = await api('post', '/leads/bulk', admin).send({ action: 'stage', leadIds: [lead.id], stageKey: 'contacted' });
    expect(bulk.status).toBe(200);
    expect((await LeadStageHistory.findOne({ leadId: lead.id, toStageKey: 'contacted' })).via).toBe('bulk');
    const nobody = await createLimitedUser(a.company, ['dashboard:view'], 'nohist', { dataScope: 'company' });
    expect((await api('get', `/leads/${lead.id}/stage-history`, await loginAs(app, nobody))).status).toBe(403);
  });
});

describe('transition rules', () => {
  it('rejects a move the stage does not allow, and allows the ones it does', async () => {
    expect((await patchStage('new', { allowedNext: ['contacted', 'lost'] })).status).toBe(200);
    const lead = await makeLead({ name: 'Rule Lead' });
    const blocked = await move(lead.id, 'negotiation');
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('STAGE_TRANSITION_NOT_ALLOWED');
    expect(blocked.body.message).toMatch(/Contacted, Lost/);
    expect((await Lead.findById(lead.id)).stageKey).toBe('new');
    expect(await LeadStageHistory.countDocuments({ leadId: lead.id })).toBe(1); // only the creation

    expect((await move(lead.id, 'contacted')).status).toBe(200);
    expect((await move(lead.id, 'negotiation')).status).toBe(200); // Contacted has no rule
    await patchStage('new', { allowedNext: [] });
  });

  it('applies to bulk moves too, reporting the lead as failed', async () => {
    await patchStage('new', { allowedNext: ['contacted'] });
    const lead = await makeLead({ name: 'Bulk Rule' });
    const res = await api('post', '/leads/bulk', admin).send({ action: 'stage', leadIds: [lead.id], stageKey: 'qualified' });
    expect(res.status).toBe(200);
    expect(res.body.data.failed).toHaveLength(1);
    expect((await Lead.findById(lead.id)).stageKey).toBe('new');
    await patchStage('new', { allowedNext: [] });
  });

  it('refuses rules that point at a missing stage, itself, or an automatic stage', async () => {
    for (const bad of [['nowhere'], ['new'], ['won'], ['cancelled']]) {
      const res = await patchStage('new', { allowedNext: bad });
      expect(res.status).toBe(422);
    }
    expect((await patchStage('new', { requiredFields: ['passwordHash'] })).status).toBe(422);
    expect(await stagesOf()).toSatisfy((list) => list.find((s) => s.key === 'new').allowedNext.length === 0);
  });

  it('keeps Won and Cancelled for the booking: neither can be chosen by hand', async () => {
    const lead = await makeLead({ name: 'Auto Stages' });
    expect((await move(lead.id, 'won')).body.code).toBe('WON_REQUIRES_BOOKING');
    const cancelled = await move(lead.id, 'cancelled');
    expect(cancelled.status).toBe(409);
    expect(cancelled.body.code).toBe('CANCELLED_REQUIRES_BOOKING');
    expect((await Lead.findById(lead.id)).stageKey).toBe('new');
  });

  it('requires a Lost reason', async () => {
    const lead = await makeLead({ name: 'Lost Needs Reason' });
    const none = await move(lead.id, 'lost');
    expect(none.status).toBe(422);
    expect(JSON.stringify(none.body.details)).toMatch(/lostReasonKey/);
    expect((await move(lead.id, 'lost', { lostReasonKey: 'made_up' })).status).toBe(422);
    expect((await move(lead.id, 'lost', { lostReasonKey: 'not_interested' })).status).toBe(200);
  });
});

describe('required fields before a stage', () => {
  it('blocks entry until the lead has the fields, then lets it in', async () => {
    expect((await patchStage('qualified', { requiredFields: ['email', 'requirement.budgetMaxMinor'] })).status).toBe(200);
    const lead = await makeLead({ name: 'Needs Fields' });
    const blocked = await move(lead.id, 'qualified');
    expect(blocked.status).toBe(422);
    expect(blocked.body.code).toBe('STAGE_REQUIRES_FIELDS');
    expect(blocked.body.details.map((d) => d.path)).toEqual(['email', 'requirement.budgetMaxMinor']);

    const filled = await api('patch', `/leads/${lead.id}`, admin).send({ email: 'needs@example.com', requirement: { budgetMaxMinor: 9000000 } });
    expect(filled.status).toBe(200);
    expect((await move(lead.id, 'qualified')).status).toBe(200);
    await patchStage('qualified', { requiredFields: [] });
  });
});

describe('configuring stages', () => {
  it('adds, renames, reorders, deactivates and sets the stalled limit; each save is audited', async () => {
    const input = asInput(await stagesOf());
    input.splice(4, 0, { name: 'Loan Check', color: '#0099aa', stalledAfterDays: 3 });
    const res = await saveStages(input);
    expect(res.status).toBe(200);
    const added = res.body.data.find((s) => s.name === 'Loan Check');
    expect(added).toMatchObject({ key: 'loan_check', category: 'open', stalledAfterDays: 3, baseline: false });
    expect(res.body.data.map((s) => s.order)).toEqual(res.body.data.map((_, i) => i));

    expect((await patchStage('loan_check', { active: false })).status).toBe(200);
    expect((await api('get', '/settings/lookups', admin)).body.data.stages.some((s) => s.key === 'loan_check')).toBe(false);
    expect((await move((await makeLead({ name: 'To Inactive' })).id, 'loan_check')).status).toBe(422);
    await patchStage('loan_check', { active: true });
    expect(await AuditLog.countDocuments({ companyId: a.company._id, action: 'settings.pipeline_updated' })).toBeGreaterThan(2);
  });

  it('only people with settings:manage can configure, and nobody can set a stalled limit out of range', async () => {
    const stages = asInput(await stagesOf());
    expect((await api('put', '/settings/pipeline-stages', tAgent).send({ stages })).status).toBe(403);
    expect((await api('delete', '/settings/pipeline-stages/loan_check', tAgent).send({})).status).toBe(403);
    expect((await patchStage('new', { stalledAfterDays: 0 })).status).toBe(422);
    expect((await patchStage('new', { stalledAfterDays: 400 })).status).toBe(422);
  });
});

describe('deleting a stage', () => {
  it('never deletes a built-in stage', async () => {
    for (const key of ['new', 'won', 'lost']) {
      const res = await api('delete', `/settings/pipeline-stages/${key}`, admin).send({});
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('STAGE_PROTECTED');
    }
    expect((await api('delete', '/settings/pipeline-stages/missing', admin).send({})).status).toBe(404);
  });

  it('refuses a stage that still holds leads until they are moved safely, then keeps their history', async () => {
    const input = asInput(await stagesOf());
    input.splice(2, 0, { name: 'Brochure Sent', color: '#445566' });
    expect((await saveStages(input)).status).toBe(200);
    // another stage points at it, to prove that rule is cleaned up
    expect((await patchStage('new', { allowedNext: ['contacted', 'brochure_sent'] })).status).toBe(200);

    const one = await makeLead({ name: 'Brochure One' });
    const two = await makeLead({ name: 'Brochure Two' });
    await move(one.id, 'brochure_sent');
    await move(two.id, 'brochure_sent');
    // an archived lead counts too
    await Lead.updateOne({ _id: two.id }, { $set: { archivedAt: new Date() } });

    const blocked = await api('delete', '/settings/pipeline-stages/brochure_sent', admin).send({});
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('STAGE_IN_USE');
    expect(blocked.body.details.leads).toBe(2);
    expect((await stagesOf()).some((s) => s.key === 'brochure_sent')).toBe(true);

    for (const bad of ['won', 'lost', 'brochure_sent', 'nowhere']) {
      const res = await api('delete', '/settings/pipeline-stages/brochure_sent', admin).send({ migrateToKey: bad });
      expect(res.status).toBe(422);
    }
    expect((await Lead.countDocuments({ stageKey: 'brochure_sent', companyId: a.company._id }))).toBe(2);

    const done = await api('delete', '/settings/pipeline-stages/brochure_sent', admin).send({ migrateToKey: 'interested' });
    expect(done.status).toBe(200);
    expect(done.body.data.moved).toBe(2);
    expect(done.body.data.stages.some((s) => s.key === 'brochure_sent')).toBe(false);
    expect(done.body.data.stages.map((s) => s.order)).toEqual(done.body.data.stages.map((_, i) => i));
    expect(done.body.data.stages.find((s) => s.key === 'new').allowedNext).toEqual(['contacted']);

    for (const lead of [one, two]) {
      expect(await Lead.findById(lead.id)).toMatchObject({ stageKey: 'interested', stageCategory: 'open' });
      const last = (await LeadStageHistory.find({ leadId: lead.id }).sort({ createdAt: -1, _id: -1 }))[0];
      expect(last).toMatchObject({ via: 'stage_removed', fromStageKey: 'brochure_sent', fromStageName: 'Brochure Sent', toStageKey: 'interested' });
      expect(last.note).toMatch(/was deleted/);
    }
    expect(await AuditLog.countDocuments({ companyId: a.company._id, action: 'settings.pipeline_stage_deleted' })).toBe(1);
    await patchStage('new', { allowedNext: [] });
  });

  it('deletes an empty custom stage without a target', async () => {
    const input = asInput(await stagesOf());
    input.push({ name: 'Parking Lot', color: '#778899' });
    await saveStages(input);
    const res = await api('delete', '/settings/pipeline-stages/parking_lot', admin).send({});
    expect(res.status).toBe(200);
    expect(res.body.data.moved).toBe(0);
  });
});

describe('pipeline board', () => {
  let team;
  let board1;
  let board2;
  let board3;

  beforeAll(async () => {
    team = await Team.create({ companyId: a.company._id, name: 'Board Team' });
    board1 = await makeLead({ name: 'Board One', priority: 'hot', requirement: { budgetMaxMinor: 5_000_000 }, teamId: team._id.toString() });
    board2 = await makeLead({ name: 'Board Two', priority: 'cold', requirement: { budgetMinMinor: 2_000_000 }, ownerId: agent.user._id.toString() });
    board3 = await makeLead({ name: 'Board Three', priority: 'hot' });
    await move(board1.id, 'qualified');
    await move(board2.id, 'qualified');
  });

  it('counts, values and summarises from the data in MongoDB', async () => {
    const res = await board();
    expect(res.status).toBe(200);
    const total = res.body.data.columns.reduce((s, c) => s + c.total, 0);
    expect(res.body.data.summary.total).toBe(total);
    expect(total).toBe(await Lead.countDocuments({ companyId: a.company._id, archivedAt: null, mergedAt: null }));
    expect(col(res, 'qualified').total).toBe(await Lead.countDocuments({ companyId: a.company._id, stageKey: 'qualified', archivedAt: null }));
    // value = largest stated budget, else the smallest, else 0
    expect(col(await board('?search=Board'), 'qualified').valueMinor).toBe(7_000_000);
    expect(res.body.data.summary.pipelineValueMinor).toBe(res.body.data.columns.filter((c) => c.stage.category === 'open').reduce((s, c) => s + c.valueMinor, 0));
    expect(col(res, 'won').valueMinor).toBe(0);
    expect(col(res, 'qualified').stage).toMatchObject({ allowedNext: [], stalledAfterDays: 7 });
  });

  it('filters by priority, owner, team and search, and the counts follow', async () => {
    expect(col(await board('?priority=hot&search=Board'), 'qualified').total).toBe(1);
    expect(col(await board('?priority=cold&search=Board'), 'qualified').leads[0].name).toBe('Board Two');
    expect(col(await board(`?ownerId=${agent.user._id}`), 'qualified').total).toBe(1);
    const byTeam = await board(`?teamId=${team._id}`);
    expect(byTeam.body.data.summary.total).toBe(1);
    expect(col(byTeam, 'qualified').leads[0].name).toBe('Board One');
    expect(col(await board('?search=Board%20Three'), 'new').total).toBe(1);
    expect((await board('?priority=urgent')).status).toBe(422);
    expect((await board('?teamId=nope')).status).toBe(422);
  });

  it('flags and filters stalled leads using each stage\'s own limit', async () => {
    const old = new Date(Date.now() - 10 * 86_400_000);
    await Lead.updateOne({ _id: board3.id }, { $set: { stageEnteredAt: old } }); // 10 days in New (limit 7)
    await Lead.updateOne({ _id: board2.id }, { $set: { stageEnteredAt: new Date(Date.now() - 2 * 86_400_000) } }); // 2 days in Qualified
    const res = await board();
    const stalledLead = col(res, 'new').leads.find((l) => l.id === board3.id);
    expect(stalledLead).toMatchObject({ stalled: true, daysInStage: 10 });
    expect(col(res, 'qualified').leads.find((l) => l.id === board2.id).stalled).toBe(false);
    expect(col(res, 'new').stalledCount).toBeGreaterThanOrEqual(1);

    const only = await board('?stalled=true');
    expect(only.body.data.summary.stalled).toBe(only.body.data.summary.total);
    expect(col(only, 'new').leads.every((l) => l.stalled)).toBe(true);
    expect(col(only, 'qualified').total).toBe(0);

    // a tighter limit on Qualified catches board2 (2 days) too
    await patchStage('qualified', { stalledAfterDays: 1 });
    expect(col(await board('?stalled=true'), 'qualified').leads.some((l) => l.id === board2.id)).toBe(true);
    await patchStage('qualified', { stalledAfterDays: 7 });
    // a stage with no limit never stalls
    await patchStage('new', { stalledAfterDays: null });
    expect(col(await board('?stalled=true'), 'new').total).toBe(0);
    await patchStage('new', { stalledAfterDays: 7 });
  });

  it('shows only what the caller may see, and needs lead:view', async () => {
    const own = await createLimitedUser(a.company, ['lead:view'], 'ownboard', { dataScope: 'own' });
    const res = await board('', await loginAs(app, own));
    expect(res.status).toBe(200);
    expect(res.body.data.summary.total).toBe(0);
    const nobody = await createLimitedUser(a.company, ['dashboard:view'], 'noboard', { dataScope: 'company' });
    expect((await board('', await loginAs(app, nobody))).status).toBe(403);
  });
});

describe('drag and drop persists', () => {
  it('a move through the stage endpoint is what the next board load shows', async () => {
    const lead = await makeLead({ name: 'Dragged Lead', ownerId: agent.user._id.toString() });
    expect(col(await board(), 'new').leads.some((l) => l.id === lead.id)).toBe(true);
    expect((await move(lead.id, 'interested', {}, tAgent)).status).toBe(200);
    const after = await board();
    expect(col(after, 'new').leads.some((l) => l.id === lead.id)).toBe(false);
    expect(col(after, 'interested').leads.find((l) => l.id === lead.id)).toBeTruthy();
    expect((await Lead.findById(lead.id)).stageKey).toBe('interested');
    const row = await LeadStageHistory.findOne({ leadId: lead.id, toStageKey: 'interested' });
    expect(String(row.actorId)).toBe(String(agent.user._id));
  });

  it('a person who cannot update leads cannot move one', async () => {
    const viewer = await createLimitedUser(a.company, ['lead:view'], 'viewonly', { dataScope: 'company' });
    const lead = await makeLead({ name: 'Locked In' });
    expect((await move(lead.id, 'contacted', {}, await loginAs(app, viewer))).status).toBe(403);
    expect((await Lead.findById(lead.id)).stageKey).toBe('new');
  });
});
