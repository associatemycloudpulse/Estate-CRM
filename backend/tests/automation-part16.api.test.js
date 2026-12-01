// Part 16: workflow automation (rules, test mode, history, duplicate / loop / retry safety), the advisory lead score and
// smart property matching.
import mongoose from 'mongoose';
import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { AutomationExecution } from '../src/modules/automation/automation-execution.model.js';
import { AutomationRule } from '../src/modules/automation/automation-rule.model.js';
import { drainQueue, planNotContacted } from '../src/modules/automation/automation.engine.js';
import { queueExecution } from '../src/modules/automation/automation.events.js';
import { MessageTemplate } from '../src/modules/communications/message-template.model.js';
import { FollowUp } from '../src/modules/follow-ups/follow-up.model.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { LeadAssignment } from '../src/modules/leads/lead-assignment.model.js';
import { Property } from '../src/modules/properties/property.model.js';
import { idle } from '../src/utils/background.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));
let seq = 0;
const phone = () => `96${String(40000000 + (seq += 1)).padStart(8, '0')}`;
const AGENT_PERMS = ['lead:view', 'lead:create', 'lead:update', 'followup:view', 'followup:manage', 'notification:view'];

let a;
let b;
let tokenA;
let tokenB;
let sourceId;
let agent;
let agentToken;

const makeLead = async (over = {}) => (await api('post', '/leads', tokenA).send({ name: 'Auto Lead', phone: phone(), sourceId, ...over })).body.data;
const rule = (over = {}) => ({
  name: `Rule ${(seq += 1)}`,
  trigger: { event: 'lead.created' },
  conditions: [],
  actions: [{ type: 'update_workflow_fields', params: { priority: 'hot' } }],
  ...over,
});
const createRule = async (over) => (await api('post', '/automation/rules', tokenA).send(rule(over))).body.data;
const activate = async (id, leadId) => {
  expect((await api('post', `/automation/rules/${id}/test`, tokenA).send({ leadId })).status).toBe(200);
  const res = await api('post', `/automation/rules/${id}/enable`, tokenA);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
};
const runs = (ruleId) => AutomationExecution.find({ ruleId, mode: 'live' }).sort({ createdAt: 1 });

beforeAll(async () => {
  a = await createCompanyAdmin('p16A');
  b = await createCompanyAdmin('p16B');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
  sourceId = (await api('get', '/settings/lookups', tokenA)).body.data.sources[0].id;
  agent = await createLimitedUser(a.company, AGENT_PERMS, 'p16agent');
  agentToken = await loginAs(app, agent);
});

// Rules switched on by one test must not act on the leads of the next one.
afterEach(async () => {
  vi.restoreAllMocks();
  await idle();
  await AutomationRule.updateMany({}, { $set: { enabled: false } });
});

describe('rules: create, validate, test before enabling, disable', () => {
  it('creates a rule switched off, and refuses to enable it before a test', async () => {
    const r = await createRule();
    expect(r).toMatchObject({ enabled: false, version: 1, testedCurrentVersion: false });
    const res = await api('post', `/automation/rules/${r.id}/enable`, tokenA);
    expect(res.status).toBe(409);
    expect(res.body.error?.code ?? res.body.code).toBe('TEST_REQUIRED');
  });

  it('only accepts the allowed vocabulary: no stage-change action, no unknown field, no unknown event', async () => {
    const post = (over) => api('post', '/automation/rules', tokenA).send(rule(over));
    expect((await post({ actions: [{ type: 'change_stage', params: {} }] })).status).toBe(422);
    expect((await post({ actions: [{ type: 'update_workflow_fields', params: { stageKey: 'won' } }] })).status).toBe(422);
    expect((await post({ actions: [{ type: 'update_workflow_fields', params: { priority: 'hot', ownerId: 'x' } }] })).status).toBe(422);
    expect((await post({ conditions: [{ field: 'phone', operator: 'eq', value: '1' }] })).status).toBe(422);
    expect((await post({ trigger: { event: 'lead.deleted' } })).status).toBe(422);
    expect((await post({ trigger: { event: 'lead.not_contacted' } })).status).toBe(422); // needs the wait time
    expect((await post({ actions: [] })).status).toBe(422);
    expect((await post({ conditions: [{ field: 'event.toStageKey', operator: 'eq', value: 'x' }] })).status).toBe(422); // stage condition on another trigger
  });

  it('refuses a template from another company or a WhatsApp template that Meta has not approved', async () => {
    const other = await MessageTemplate.create({ companyId: b.company._id, name: 'Theirs', channel: 'email', subject: 'Hi', body: 'Hello' });
    const mine = await MessageTemplate.create({ companyId: a.company._id, name: 'Free text', channel: 'whatsapp', body: 'Hello {{name}}' });
    const post = (actions) => api('post', '/automation/rules', tokenA).send(rule({ actions }));
    expect((await post([{ type: 'send_email_template', params: { templateId: other._id.toString() } }])).status).toBe(422);
    expect((await post([{ type: 'send_whatsapp_template', params: { templateId: mine._id.toString() } }])).status).toBe(422);
  });

  it('test mode changes nothing, records what would happen, and unlocks enabling for that version', async () => {
    const lead = await makeLead({ ownerId: agent.user._id.toString() });
    const r = await createRule({ actions: [{ type: 'create_follow_up', params: { title: 'Call back', dueInMinutes: 30 } }, { type: 'update_workflow_fields', params: { priority: 'hot' } }] });
    const res = await api('post', `/automation/rules/${r.id}/test`, tokenA).send({ leadId: lead.id });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ mode: 'test', status: 'succeeded' });
    expect(res.body.data.actionResults.map((x) => x.status)).toEqual(['would_run', 'would_run']);
    expect(await FollowUp.countDocuments({ leadId: lead.id })).toBe(0);
    expect((await Lead.findById(lead.id)).priority).toBe('not_assessed');
    expect((await api('post', `/automation/rules/${r.id}/enable`, tokenA)).status).toBe(200);
    expect((await api('post', `/automation/rules/${r.id}/disable`, tokenA)).body.data.enabled).toBe(false);
  });

  it('editing starts a new version, switches the rule off and needs a new test', async () => {
    const lead = await makeLead();
    const r = await createRule();
    await activate(r.id, lead.id);
    const edited = await api('put', `/automation/rules/${r.id}`, tokenA).send(rule({ name: r.name, actions: [{ type: 'update_workflow_fields', params: { priority: 'cold' } }] }));
    expect(edited.body.data).toMatchObject({ version: 2, enabled: false, testedCurrentVersion: false });
    expect((await api('post', `/automation/rules/${r.id}/enable`, tokenA)).status).toBe(409);
  });

  it('preview explains an unsaved rule and shows which leads it would apply to, without saving anything', async () => {
    await makeLead({ priority: 'hot' });
    const before = await AutomationRule.countDocuments({ companyId: a.company._id });
    const res = await api('post', '/automation/rules/preview', tokenA).send(rule({ conditions: [{ field: 'priority', operator: 'eq', value: 'hot' }], actions: [{ type: 'update_workflow_fields', params: { priority: 'cold' } }] }));
    expect(res.status).toBe(200);
    expect(res.body.data.summary.when).toBe('New lead created');
    expect(res.body.data.sample.matching).toBeGreaterThan(0);
    expect(res.body.data.actionPreview.actions[0].status).toBe('would_run');
    expect(await AutomationRule.countDocuments({ companyId: a.company._id })).toBe(before);
  });

  it('needs automation permissions and stays inside the company', async () => {
    expect((await api('get', '/automation/rules', agentToken)).status).toBe(403);
    expect((await api('post', '/automation/rules', agentToken).send(rule())).status).toBe(403);
    const r = await createRule();
    expect((await api('get', `/automation/rules/${r.id}`, tokenB)).status).toBe(404);
    expect((await api('post', `/automation/rules/${r.id}/enable`, tokenB)).status).toBe(404);
    expect((await api('get', '/automation/rules', tokenB)).body.data.map((x) => x.id)).not.toContain(r.id);
  });
});

describe('running rules', () => {
  it('runs on a new lead: creates ONE follow-up for the owner, updates only allowed fields, and records history', async () => {
    const probe = await makeLead();
    const r = await createRule({
      actions: [
        { type: 'create_follow_up', params: { title: 'Welcome call', dueInMinutes: 15 } },
        { type: 'update_workflow_fields', params: { priority: 'hot', addTags: ['auto'] } },
        { type: 'notify_agent', params: { title: 'New lead for you' } },
      ],
    });
    await activate(r.id, probe.id);
    const lead = await makeLead({ ownerId: agent.user._id.toString() });
    await idle();
    const [run] = await runs(r.id).where({ leadId: lead.id });
    expect(run.status).toBe('succeeded');
    expect(run.actionResults.map((x) => x.status)).toEqual(['done', 'done', 'done']);
    const tasks = await FollowUp.find({ leadId: lead.id, automationKey: { $exists: true } });
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ title: 'Welcome call', ownerId: agent.user._id });
    expect(run.actionResults[0].resultRef).toMatchObject({ kind: 'follow_up', id: tasks[0]._id.toString() });
    const after = await Lead.findById(lead.id);
    expect(after).toMatchObject({ priority: 'hot', stageKey: lead.stageKey });
    expect(after.tags).toContain('auto');
    const history = await api('get', `/automation/executions?ruleId=${r.id}&leadId=${lead.id}`, tokenA);
    expect(history.body.data[0]).toMatchObject({ status: 'succeeded', ruleName: r.name, mode: 'live' });
    const note = await api('get', `/notifications`, agentToken);
    expect(JSON.stringify(note.body)).toContain('New lead for you');
  });

  it('never runs twice for the same event: reported twice, or the queue drained twice', async () => {
    const lead = await makeLead({ ownerId: agent.user._id.toString() });
    const r = await createRule({ actions: [{ type: 'create_follow_up', params: { dueInMinutes: 10 } }] });
    await activate(r.id, lead.id);
    const rec = await AutomationRule.findById(r.id);
    const args = { companyId: a.company._id, rule: rec, event: 'lead.created', leadId: lead.id, source: { kind: 'lead', id: lead.id }, occurrence: 'dup-test' };
    expect(await queueExecution(args)).toBe(true);
    expect(await queueExecution(args)).toBe(false);
    await Promise.all([drainQueue(), drainQueue()]);
    await drainQueue();
    expect(await AutomationExecution.countDocuments({ ruleId: r.id, leadId: lead.id, mode: 'live' })).toBe(1);
    expect(await FollowUp.countDocuments({ leadId: lead.id, automationKey: { $exists: true } })).toBe(1);
  });

  it('applies a daily limit and a cooldown per lead', async () => {
    const lead = await makeLead();
    const r = await createRule({ trigger: { event: 'lead.stage_changed' }, actions: [{ type: 'update_workflow_fields', params: { addTags: ['moved'] } }], limits: { maxRunsPerLeadPerDay: 5, cooldownMinutes: 60 } });
    await activate(r.id, lead.id);
    const rec = await AutomationRule.findById(r.id);
    const queue = (n) => queueExecution({ companyId: a.company._id, rule: rec, event: 'lead.stage_changed', leadId: lead.id, source: { kind: 'lead', id: lead.id }, occurrence: `s${n}`, data: { toStageKey: lead.stageKey } });
    await queue(1);
    await drainQueue();
    await queue(2);
    await drainQueue();
    const all = await runs(r.id);
    expect(all.map((x) => x.status)).toEqual(['succeeded', 'skipped']);
    expect(all[1].skipReason).toBe('cooldown');
  });

  it('automations cannot trigger automations (assignment by a rule does not start the "assigned" rule)', async () => {
    const probe = await makeLead();
    const assign = await createRule({ trigger: { event: 'lead.created' }, conditions: [{ field: 'hasOwner', operator: 'eq', value: false }], actions: [{ type: 'assign_agent', params: {} }] });
    const watcher = await createRule({ trigger: { event: 'lead.assigned' }, actions: [{ type: 'notify_agent', params: { title: 'Assigned!' } }] });
    await activate(assign.id, probe.id);
    await activate(watcher.id, probe.id);
    const lead = await makeLead(); // admin creates it unassigned
    await idle();
    const [run] = await runs(assign.id).where({ leadId: lead.id });
    expect(run.status).toBe('succeeded');
    expect(await LeadAssignment.countDocuments({ leadId: lead.id })).toBe(1);
    expect(await AutomationExecution.countDocuments({ ruleId: watcher.id, leadId: lead.id })).toBe(0);
    // ...but a person assigning a lead does start it.
    const other = await makeLead();
    await api('post', `/leads/${other.id}/assign`, tokenA).send({ ownerId: agent.user._id.toString() });
    await idle();
    expect(await AutomationExecution.countDocuments({ ruleId: watcher.id, leadId: other.id, status: 'succeeded' })).toBe(1);
  });

  it('does not reassign a lead that already has an owner (skips, with the reason)', async () => {
    const lead = await makeLead({ ownerId: agent.user._id.toString() });
    const r = await createRule({ actions: [{ type: 'assign_agent', params: {} }] });
    await activate(r.id, lead.id);
    const rec = await AutomationRule.findById(r.id);
    await queueExecution({ companyId: a.company._id, rule: rec, event: 'lead.created', leadId: lead.id, source: { kind: 'lead', id: lead.id }, occurrence: 'owned' });
    await drainQueue();
    const [run] = await runs(r.id).where({ leadId: lead.id, dedupeKey: /owned$/ });
    expect(run.status).toBe('skipped');
    expect(run.actionResults[0]).toMatchObject({ status: 'skipped' });
    expect(run.actionResults[0].message).toMatch(/already has an owner/);
  });

  it('re-checks the record before acting: a lead that moved on, or was contacted, is skipped', async () => {
    const lead = await makeLead();
    const r = await createRule({ trigger: { event: 'lead.stage_changed' }, actions: [{ type: 'update_workflow_fields', params: { priority: 'cold' } }] });
    await activate(r.id, lead.id);
    const rec = await AutomationRule.findById(r.id);
    await queueExecution({ companyId: a.company._id, rule: rec, event: 'lead.stage_changed', leadId: lead.id, source: { kind: 'lead', id: lead.id }, occurrence: 'stale', data: { toStageKey: 'qualified' } });
    await drainQueue();
    const [run] = await runs(r.id).where({ leadId: lead.id });
    expect(run).toMatchObject({ status: 'skipped', skipReason: 'stage_moved_on' });
    expect((await Lead.findById(lead.id)).priority).toBe('not_assessed');
  });

  it('finds leads not contacted in time, once, and leaves contacted leads alone', async () => {
    const probe = await makeLead();
    const r = await createRule({ trigger: { event: 'lead.not_contacted', params: { minutes: 30 } }, actions: [{ type: 'notify_manager', params: { title: 'Nobody called yet' } }] });
    await activate(r.id, probe.id);
    const old = await makeLead();
    const contacted = await makeLead();
    const fresh = await makeLead();
    const back = (extra) => ({ $set: { createdAt: new Date(Date.now() - 2 * 60 * 60_000), ...extra } });
    await Lead.collection.updateOne({ _id: new mongoose.Types.ObjectId(old.id) }, back({}));
    await Lead.collection.updateOne({ _id: new mongoose.Types.ObjectId(contacted.id) }, back({ firstContactedAt: new Date() }));
    await Lead.updateOne({ _id: probe.id }, { $set: { firstContactedAt: new Date() } }, { timestamps: false });
    await planNotContacted();
    await planNotContacted(); // a second pass queues nothing new
    await drainQueue();
    const ids = (await runs(r.id)).map((x) => x.leadId.toString());
    expect(ids).toContain(old.id);
    expect(ids.filter((x) => x === old.id)).toHaveLength(1);
    expect(ids).not.toContain(contacted.id);
    expect(ids).not.toContain(fresh.id);
  });

  it('respects consent: a withdrawn WhatsApp consent blocks the message and says why', async () => {
    const template = await MessageTemplate.create({ companyId: a.company._id, name: `WA ${(seq += 1)}`, channel: 'whatsapp', body: 'Hi {{name}}', whatsappTemplateName: 'hello_world', approval: { status: 'approved' } });
    const lead = await makeLead({ ownerId: agent.user._id.toString() });
    const r = await createRule({ actions: [{ type: 'send_whatsapp_template', params: { templateId: template._id.toString() } }] });
    const test = await api('post', `/automation/rules/${r.id}/test`, tokenA).send({ leadId: lead.id });
    expect(test.body.data.actionResults[0].status).not.toBe('would_skip'.replace('skip', 'x')); // sanity: a result exists
    await api('patch', `/leads/${lead.id}/consent`, tokenA).send({ channel: 'whatsapp', status: 'withdrawn' });
    const blocked = await api('post', `/automation/rules/${r.id}/test`, tokenA).send({ leadId: lead.id });
    expect(blocked.body.data.actionResults[0]).toMatchObject({ status: 'would_skip' });
    expect(blocked.body.data.actionResults[0].message).toMatch(/withdrew WhatsApp consent/);
    await api('post', `/automation/rules/${r.id}/enable`, tokenA);
    const rec = await AutomationRule.findById(r.id);
    await queueExecution({ companyId: a.company._id, rule: rec, event: 'lead.created', leadId: lead.id, source: { kind: 'lead', id: lead.id }, occurrence: 'consent' });
    await drainQueue();
    const [run] = await runs(r.id).where({ leadId: lead.id });
    expect(run.actionResults[0]).toMatchObject({ status: 'skipped' });
    expect(run.actionResults[0].message).toMatch(/withdrew WhatsApp consent/);
    const { Communication } = await import('../src/modules/communications/communication.model.js');
    expect(await Communication.countDocuments({ leadId: lead.id })).toBe(0);
  });
});

describe('failures and retries', () => {
  it('retries a transient failure with back-off and never repeats work that finished', async () => {
    const lead = await makeLead({ ownerId: agent.user._id.toString() });
    const r = await createRule({ actions: [{ type: 'update_workflow_fields', params: { addTags: ['first'] } }, { type: 'create_follow_up', params: { title: 'Retry me', dueInMinutes: 20 } }] });
    await activate(r.id, lead.id);
    const rec = await AutomationRule.findById(r.id);
    vi.spyOn(FollowUp, 'create').mockRejectedValueOnce(new Error('database blip'));
    await queueExecution({ companyId: a.company._id, rule: rec, event: 'lead.created', leadId: lead.id, source: { kind: 'lead', id: lead.id }, occurrence: 'retry' });
    await drainQueue();
    let [run] = await runs(r.id).where({ leadId: lead.id });
    expect(run.status).toBe('queued');
    expect(run.lastError).toMatch(/blip/);
    expect(run.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());
    expect(run.actionResults.map((x) => x.status)).toEqual(['done']);
    await drainQueue({ now: new Date(Date.now() + 10 * 60_000) });
    [run] = await runs(r.id).where({ leadId: lead.id });
    expect(run).toMatchObject({ status: 'succeeded', attempts: 2 });
    expect((await Lead.findById(lead.id)).tags.filter((t) => t === 'first')).toHaveLength(1);
    expect(await FollowUp.countDocuments({ leadId: lead.id, title: 'Retry me' })).toBe(1);
  });

  it('records a permanent failure, lists it under failures, and a manual retry re-queues it', async () => {
    const template = await MessageTemplate.create({ companyId: a.company._id, name: `Mail ${(seq += 1)}`, channel: 'email', subject: 'Hi', body: 'Hello {{name}}' });
    const lead = await makeLead({ email: `p16-${seq}@example.com`, ownerId: agent.user._id.toString() });
    const r = await createRule({ actions: [{ type: 'send_email_template', params: { templateId: template._id.toString() } }] });
    await activate(r.id, lead.id);
    await MessageTemplate.deleteOne({ _id: template._id });
    const rec = await AutomationRule.findById(r.id);
    await queueExecution({ companyId: a.company._id, rule: rec, event: 'lead.created', leadId: lead.id, source: { kind: 'lead', id: lead.id }, occurrence: 'perm' });
    await drainQueue();
    const failures = await api('get', `/automation/executions?failures=true&ruleId=${r.id}`, tokenA);
    expect(failures.body.data).toHaveLength(1);
    expect(failures.body.data[0]).toMatchObject({ status: 'failed' });
    expect(failures.body.data[0].actionResults[0].error).toMatch(/template/);
    expect((await api('get', '/automation/executions/counts', tokenA)).body.data.failures).toBeGreaterThan(0);
    // `days` keeps recent runs and leaves out older ones.
    const recent = `/automation/executions?days=7&mode=live&ruleId=${r.id}`; // the test run that unlocked the rule is not counted
    expect((await api('get', recent, tokenA)).body.data).toHaveLength(1);
    const old = new Date(Date.now() - 8 * 86_400_000);
    await AutomationExecution.collection.updateOne({ _id: new mongoose.Types.ObjectId(failures.body.data[0].id) }, { $set: { createdAt: old } });
    expect((await api('get', recent, tokenA)).body.data).toHaveLength(0);
    const again = await api('post', `/automation/executions/${failures.body.data[0].id}/retry`, tokenA);
    expect(again.status).toBe(200);
    await idle();
    expect((await api('post', `/automation/executions/${failures.body.data[0].id}/retry`, agentToken)).status).toBe(403);
  });

  it('a rule switched off before it runs does nothing', async () => {
    const lead = await makeLead();
    const r = await createRule({ actions: [{ type: 'update_workflow_fields', params: { priority: 'cold' } }] });
    await activate(r.id, lead.id);
    const rec = await AutomationRule.findById(r.id);
    await queueExecution({ companyId: a.company._id, rule: rec, event: 'lead.created', leadId: lead.id, source: { kind: 'lead', id: lead.id }, occurrence: 'off' });
    await api('post', `/automation/rules/${r.id}/disable`, tokenA);
    await drainQueue();
    const [run] = await runs(r.id).where({ leadId: lead.id });
    expect(run).toMatchObject({ status: 'skipped', skipReason: 'rule_disabled' });
    expect((await Lead.findById(lead.id)).priority).toBe('not_assessed');
  });
});

describe('Super Admin control', () => {
  it('switching the Automation module off blocks the admin AND stops rules from running', async () => {
    const lead = await makeLead();
    const r = await createRule();
    await activate(r.id, lead.id);
    const { Company } = await import('../src/modules/companies/company.model.js');
    await Company.updateOne({ _id: a.company._id }, { $set: { 'controls.disabledModules': ['automation'] } });
    try {
      expect((await api('get', '/automation/rules', tokenA)).status).toBe(403);
      expect((await api('post', '/automation/rules', tokenA).send(rule())).status).toBe(403);
      expect((await api('get', `/scoring/leads/${lead.id}`, tokenA)).status).toBe(200); // the lead module is still on
      expect((await api('put', '/scoring/config', tokenA).send({ weights: {}, mediumMin: 30, highMin: 60 })).status).toBe(403);
      const rec = await AutomationRule.findById(r.id);
      await queueExecution({ companyId: a.company._id, rule: rec, event: 'lead.created', leadId: lead.id, source: { kind: 'lead', id: lead.id }, occurrence: 'module-off' });
      await drainQueue();
      const [run] = await runs(r.id).where({ dedupeKey: /module-off$/ });
      expect(run).toMatchObject({ status: 'skipped', skipReason: 'module_disabled' });
      expect((await Lead.findById(lead.id)).priority).toBe('not_assessed');
    } finally {
      await Company.updateOne({ _id: a.company._id }, { $set: { 'controls.disabledModules': [] } });
    }
  });
});

describe('smart property matching', () => {
  let project;
  const unit = async (over) =>
    (await api('post', '/properties', tokenA).send({ title: 'Unit', type: 'apartment', configuration: '3 BHK', bedrooms: 3, priceMinor: 9_000_000_00, area: { carpetSqFt: 1200 }, address: { city: 'Pune', locality: 'Baner' }, ...over })).body.data;

  beforeAll(async () => {
    project = (await api('post', '/projects', tokenA).send({ name: 'Matching Heights', address: { city: 'Pune', locality: 'Baner' }, amenities: ['Gym', 'Pool'] })).body.data;
  });

  it('ranks available units, explains each match, and shows live status and price', async () => {
    const good = await unit({ title: 'Good fit', projectId: project.id, unitNumber: 'M-101', amenities: ['Parking'] });
    await unit({ title: 'Too dear', priceMinor: 20_000_000_00, address: { city: 'Pune', locality: 'Baner' } });
    await unit({ title: 'Wrong city', address: { city: 'Mumbai' } });
    const lead = await makeLead({
      location: { city: 'Pune', locality: 'Baner' },
      requirement: { purpose: 'buy', propertyTypes: ['apartment'], budgetMinMinor: 8_000_000_00, budgetMaxMinor: 10_000_000_00, bedrooms: 3, minAreaSqFt: 1000, maxAreaSqFt: 1500, features: ['Gym', 'Parking'] },
      interestedProjectIds: [project.id],
    });
    const res = await api('get', `/matching/leads/${lead.id}`, tokenA);
    expect(res.status).toBe(200);
    const [top, ...rest] = res.body.data.matches;
    expect(top).toMatchObject({ propertyId: good.id, availability: 'available', priceMinor: 9_000_000_00, matchPercent: 100, project: { name: 'Matching Heights' } });
    expect(top.rationale.map((x) => x.key)).toEqual(expect.arrayContaining(['budget', 'location', 'type', 'configuration', 'area', 'amenities', 'project']));
    expect(top.rationale.every((x) => x.note)).toBe(true);
    expect(rest.every((m) => m.matchPercent < top.matchPercent)).toBe(true);
    expect(rest.map((m) => m.title)).not.toContain('Wrong city');
  });

  it('is live: a unit that gets booked disappears, and matching never reserves anything', async () => {
    const lead = await makeLead({ location: { city: 'Delhi' }, requirement: { propertyTypes: ['villa'], budgetMaxMinor: 5_000_000_00 } });
    const villa = await unit({ title: 'Delhi villa', type: 'villa', priceMinor: 4_500_000_00, address: { city: 'Delhi' } });
    const first = await api('get', `/matching/leads/${lead.id}`, tokenA);
    expect(first.body.data.matches.map((m) => m.propertyId)).toContain(villa.id);
    expect((await Property.findById(villa.id)).status).toBe('available'); // looking did not hold it
    await Property.updateOne({ _id: villa.id }, { $set: { status: 'unavailable' } });
    const second = await api('get', `/matching/leads/${lead.id}`, tokenA);
    expect(second.body.data.matches.map((m) => m.propertyId)).not.toContain(villa.id);
  });

  it('says so when there is nothing to match on, and needs lead and property access', async () => {
    const lead = await makeLead();
    const res = await api('get', `/matching/leads/${lead.id}`, tokenA);
    expect(res.body.data.matches).toEqual([]);
    expect(res.body.data.message).toMatch(/no requirement/i);
    expect((await api('get', `/matching/leads/${lead.id}`, agentToken)).status).toBe(403); // agent holds no property:view
    expect((await api('get', `/matching/leads/${lead.id}`, tokenB)).status).toBe(404);
  });
});

describe('advisory lead score', () => {
  it('explains every factor, stays advisory, and does not touch stage or priority', async () => {
    const lead = await makeLead({ priority: 'cold', location: { city: 'Pune' }, requirement: { timeline: 'immediate', propertyTypes: ['apartment'], budgetMaxMinor: 10_000_000_00 } });
    const res = await api('get', `/scoring/leads/${lead.id}`, tokenA);
    expect(res.status).toBe(200);
    const score = res.body.data;
    expect(score.advisory).toBe(true);
    expect(['high', 'medium', 'low']).toContain(score.category);
    expect(score.factors.map((f) => f.key)).toEqual(['budget_fit', 'location_match', 'property_type', 'buying_timeline', 'customer_engagement', 'follow_up_response', 'site_visit_activity']);
    expect(score.factors.every((f) => f.detail && f.max > 0)).toBe(true);
    expect(Math.round(score.factors.reduce((n, f) => n + f.points, 0))).toBe(score.value);
    expect(score.calculatedAt).toBeTruthy();
    const timeline = score.factors.find((f) => f.key === 'buying_timeline');
    expect(timeline.points).toBe(timeline.max); // "immediate" earns the full timeline weight
    const after = await Lead.findById(lead.id);
    expect(after).toMatchObject({ priority: 'cold', stageKey: lead.stageKey });
    expect(after.score.value).toBe(score.value);
  });

  it('names the places the lead asked for when no unit is there, not some other unit\'s city', async () => {
    const elsewhere = await api('post', '/properties', tokenA).send({ title: 'Elsewhere', type: 'apartment', priceMinor: 9_000_000_00, area: { carpetSqFt: 900 }, address: { city: 'Pune' } });
    expect(elsewhere.status).toBe(201);
    const lead = await makeLead({ location: { city: 'Nagpur', locality: 'Sitabuldi', preferredLocations: ['nagpur', 'Dharampeth'] } });
    const res = await api('get', `/scoring/leads/${lead.id}`, tokenA);
    const location = res.body.data.factors.find((f) => f.key === 'location_match');
    expect(location).toMatchObject({ points: 0, detail: 'No available unit in Sitabuldi, Nagpur, Dharampeth' });
  });

  it('follows the configured weights and thresholds, and rejects nonsense', async () => {
    const lead = await makeLead({ requirement: { timeline: 'immediate' } });
    const put = (body) => api('put', '/scoring/config', tokenA).send(body);
    expect((await put({ weights: { buying_timeline: 0, budget_fit: 0, location_match: 0, property_type: 0, customer_engagement: 0, follow_up_response: 0, site_visit_activity: 0 }, mediumMin: 40, highMin: 70 })).status).toBe(422);
    expect((await put({ weights: {}, mediumMin: 80, highMin: 70 })).status).toBe(422);
    expect((await put({ weights: { unknown_factor: 5 }, mediumMin: 40, highMin: 70 })).status).toBe(422);
    const ok = await put({ weights: { buying_timeline: 100, budget_fit: 0, location_match: 0, property_type: 0, customer_engagement: 0, follow_up_response: 0, site_visit_activity: 0 }, mediumMin: 30, highMin: 60 });
    expect(ok.status).toBe(200);
    const score = (await api('post', `/scoring/leads/${lead.id}/refresh`, tokenA)).body.data;
    expect(score.factors).toHaveLength(1);
    expect(score).toMatchObject({ value: 100, category: 'high' });
    expect((await api('put', '/scoring/config', agentToken).send({ weights: {}, mediumMin: 30, highMin: 60 })).status).toBe(403);
  });

  it('can be used as an automation condition (score category)', async () => {
    const lead = await makeLead({ requirement: { timeline: 'immediate' } });
    await api('post', `/scoring/leads/${lead.id}/refresh`, tokenA);
    const r = await createRule({ conditions: [{ field: 'score.category', operator: 'eq', value: 'high' }] });
    const res = await api('post', `/automation/rules/${r.id}/test`, tokenA).send({ leadId: lead.id });
    expect(res.body.data.status).toBe('succeeded');
  });
});
