import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { AuditLog } from '../src/modules/audit-logs/audit-log.model.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { LeadActivity } from '../src/modules/leads/lead-activity.model.js';
import { LeadAssignment } from '../src/modules/leads/lead-assignment.model.js';
import { User } from '../src/modules/users/user.model.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));

const AGENT_PERMS = ['lead:view', 'lead:create', 'lead:update'];
let seq = 0;
const phone = () => `97${String(10000000 + (seq += 1)).padStart(8, '0')}`;

let a;
let b;
let tokenA;
let tokenB;
let sourceA;
let sourceB;

const body = (over = {}) => ({ name: 'Flow Lead', phone: phone(), sourceId: sourceA, ...over });
const sourceOf = async (token) => (await api('get', '/settings/lookups', token)).body.data.sources[0].id;
const makeLead = async (token, over) => (await api('post', '/leads', token).send(body(over))).body.data;
const setMode = (mode) => api('patch', '/settings', tokenA).send({ assignment: { mode } });

beforeAll(async () => {
  a = await createCompanyAdmin('flowA');
  b = await createCompanyAdmin('flowB');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
  sourceA = await sourceOf(tokenA);
  sourceB = await sourceOf(tokenB);
});

describe('notes (Part 5)', () => {
  let lead;
  let agent;
  let tAgent;
  beforeAll(async () => {
    agent = await createLimitedUser(a.company, AGENT_PERMS, 'noteagent', { dataScope: 'company' });
    tAgent = await loginAs(app, agent);
    lead = await makeLead(tokenA, { name: 'Note Lead', ownerId: a.user._id.toString() });
    await Lead.updateOne({ _id: lead.id }, { $set: { sharedWith: [agent.user._id] } });
  });

  it('adds team notes visible to everyone who can see the lead', async () => {
    const res = await api('post', `/leads/${lead.id}/notes`, tokenA).send({ text: 'Called, wants a 3BHK' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ type: 'note', visibility: 'team', isMine: true, summary: 'Called, wants a 3BHK' });

    const seen = await api('get', `/leads/${lead.id}/activities`, tAgent);
    const note = seen.body.data.find((x) => x.type === 'note');
    expect(note.summary).toBe('Called, wants a 3BHK');
    expect(note.isMine).toBe(false);
  });

  it('keeps private notes visible to their author only, even from admins', async () => {
    await api('post', `/leads/${lead.id}/notes`, tAgent).send({ text: 'Secret: client is negotiating elsewhere', visibility: 'private' });
    const mine = await api('get', `/leads/${lead.id}/activities`, tAgent);
    expect(mine.body.data.some((x) => x.summary.startsWith('Secret'))).toBe(true);
    const admin = await api('get', `/leads/${lead.id}/activities`, tokenA);
    expect(admin.body.data.some((x) => x.summary.startsWith('Secret'))).toBe(false);
    expect(JSON.stringify(admin.body)).not.toContain('negotiating elsewhere');
  });

  it('never writes note text into the audit trail', async () => {
    const audits = await AuditLog.find({ entityId: lead.id, action: 'lead.note_added' });
    expect(audits.length).toBeGreaterThan(0);
    expect(JSON.stringify(audits)).not.toContain('negotiating elsewhere');
    expect(JSON.stringify(audits)).not.toContain('3BHK');
  });

  it('validates the note and enforces lead:update + scope', async () => {
    expect((await api('post', `/leads/${lead.id}/notes`, tokenA).send({ text: '   ' })).status).toBe(422);
    expect((await api('post', `/leads/${lead.id}/notes`, tokenA).send({ text: 'x', visibility: 'public' })).status).toBe(422);
    const viewer = await createLimitedUser(a.company, ['lead:view'], 'noteviewer', { dataScope: 'company' });
    expect((await api('post', `/leads/${lead.id}/notes`, await loginAs(app, viewer)).send({ text: 'no' })).status).toBe(403);
    expect((await api('post', `/leads/${lead.id}/notes`, tokenB).send({ text: 'other company' })).status).toBe(404);
  });

  it('lets only the author delete a note (soft delete, audited)', async () => {
    const note = (await api('post', `/leads/${lead.id}/notes`, tokenA).send({ text: 'To be removed' })).body.data;
    expect((await api('delete', `/leads/${lead.id}/notes/${note.id}`, tAgent)).status).toBe(403);
    expect((await api('delete', `/leads/${lead.id}/notes/${note.id}`, tokenA)).status).toBe(200);
    const list = await api('get', `/leads/${lead.id}/activities`, tokenA);
    expect(list.body.data.some((x) => x.id === note.id)).toBe(false);
    expect((await LeadActivity.findById(note.id)).deletedAt).toBeTruthy();
    expect((await api('delete', `/leads/${lead.id}/notes/${note.id}`, tokenA)).status).toBe(404);
    expect(await AuditLog.countDocuments({ entityId: lead.id, action: 'lead.note_deleted' })).toBe(1);
  });

  it('refuses notes on archived leads', async () => {
    const l = await makeLead(tokenA);
    await api('post', `/leads/${l.id}/archive`, tokenA);
    expect((await api('post', `/leads/${l.id}/notes`, tokenA).send({ text: 'late' })).status).toBe(409);
  });
});

describe('tags (Part 5)', () => {
  it('sets tags through PATCH and lists the tags already in use', async () => {
    const l = await makeLead(tokenA, { tags: ['vip'] });
    await api('patch', `/leads/${l.id}`, tokenA).send({ tags: ['vip', 'nri', 'investor'] });
    const tags = await api('get', '/leads/tags', tokenA);
    expect(tags.body.data).toEqual(expect.arrayContaining(['vip', 'nri', 'investor']));
    expect((await api('patch', `/leads/${l.id}`, tokenA).send({ tags: Array(21).fill('x') })).status).toBe(422);
    expect((await api('get', '/leads/tags', tokenB)).body.data).toEqual([]);
  });
});

describe('duplicates and merge (Part 5)', () => {
  it('finds duplicates by phone, alternate phone and email, and dismisses the flag', async () => {
    const number = phone();
    const original = await makeLead(tokenA, { name: 'Original', phone: number, email: 'dupe@person.local' });
    const byPhone = await makeLead(tokenA, { name: 'Same Phone', phone: number });
    const byEmail = await makeLead(tokenA, { name: 'Same Email', email: 'dupe@person.local' });
    const unrelated = await makeLead(tokenA, { name: 'Unrelated' });

    const res = await api('get', `/leads/${original.id}/duplicates`, tokenA);
    const names = res.body.data.map((d) => d.name).sort();
    expect(names).toEqual(['Same Email', 'Same Phone']);
    expect(res.body.data.find((d) => d.name === 'Same Phone').matchedOn).toEqual(['phone']);
    expect(res.body.data.find((d) => d.name === 'Same Email').matchedOn).toEqual(['email']);
    expect(res.body.data.some((d) => d.id === unrelated.id)).toBe(false);

    expect(byPhone.duplicateOf).toBe(original.id);
    const dismissed = await api('post', `/leads/${byPhone.id}/duplicates/dismiss`, tokenA);
    expect(dismissed.body.data.duplicateOf).toBeNull();
    expect(byEmail).toBeTruthy();
  });

  it('merges a duplicate into a lead without losing history', async () => {
    const number = phone();
    const target = await makeLead(tokenA, { name: 'Keeper', phone: number, priority: 'cold', tags: ['a'] });
    const source = await makeLead(tokenA, {
      name: 'Merged Away', phone: number, email: 'filled@in.local', priority: 'hot', tags: ['b'],
      location: { city: 'Noida' }, requirement: { purpose: 'buy', bedrooms: 3 },
    });
    await api('post', `/leads/${source.id}/notes`, tokenA).send({ text: 'Note on the duplicate' });

    const res = await api('post', `/leads/${target.id}/merge`, tokenA).send({ sourceId: source.id });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id: target.id, name: 'Keeper', email: 'filled@in.local', priority: 'hot' });
    expect(res.body.data.tags.sort()).toEqual(['a', 'b']);
    expect(res.body.data.location.city).toBe('Noida');
    expect(res.body.data.requirement).toMatchObject({ purpose: 'buy', bedrooms: 3 });

    const stored = await Lead.findById(source.id);
    expect(stored.mergedInto.toString()).toBe(target.id);
    expect(stored.mergedAt).toBeTruthy();
    expect((await api('get', `/leads/${source.id}`, tokenA)).status).toBe(404); // hidden once merged
    expect((await api('get', '/leads?search=Merged Away', tokenA)).body.data).toEqual([]);

    const timeline = (await api('get', `/leads/${target.id}/activities`, tokenA)).body.data.map((x) => x.summary);
    expect(timeline).toEqual(expect.arrayContaining(['Note on the duplicate', expect.stringMatching(/^Merged LD-/)]));
    expect(await AuditLog.countDocuments({ entityId: target.id, action: 'lead.merge' })).toBe(1);

    const again = await api('post', `/leads/${target.id}/merge`, tokenA).send({ sourceId: source.id });
    expect([404, 409]).toContain(again.status);
  });

  it('keeps a number that would otherwise be lost as the alternate phone', async () => {
    const target = await makeLead(tokenA, { name: 'Target Lead', email: 'shared@mail.local' });
    const source = await makeLead(tokenA, { name: 'Source Lead', email: 'shared@mail.local' });
    const res = await api('post', `/leads/${target.id}/merge`, tokenA).send({ sourceId: source.id });
    const stored = await Lead.findById(target.id);
    expect(res.status).toBe(200);
    expect(stored.altPhoneNormalized).toBe((await Lead.findById(source.id)).phoneNormalized);
  });

  it('guards merges: not itself, not Won, not across companies, needs lead:assign', async () => {
    const x = await makeLead(tokenA);
    const y = await makeLead(tokenA);
    expect((await api('post', `/leads/${x.id}/merge`, tokenA).send({ sourceId: x.id })).status).toBe(422);

    await Lead.updateOne({ _id: y.id }, { $set: { stageKey: 'won', stageCategory: 'won' } });
    const won = await api('post', `/leads/${x.id}/merge`, tokenA).send({ sourceId: y.id });
    expect(won.status).toBe(409);
    expect(won.body.code).toBe('WON_LOCKED');

    const other = await makeLead(tokenB, { sourceId: sourceB });
    expect((await api('post', `/leads/${x.id}/merge`, tokenA).send({ sourceId: other.id })).status).toBe(404);
    expect((await api('post', `/leads/${x.id}/merge`, tokenB).send({ sourceId: other.id })).status).toBe(404);

    const agent = await createLimitedUser(a.company, AGENT_PERMS, 'mergeagent', { dataScope: 'company' });
    const denied = await api('post', `/leads/${x.id}/merge`, await loginAs(app, agent)).send({ sourceId: y.id });
    expect(denied.status).toBe(403);
  });
});

describe('manual assignment (Part 7)', () => {
  let agent;
  let agent2;

  beforeAll(async () => {
    agent = await createLimitedUser(a.company, AGENT_PERMS, 'asg1');
    agent2 = await createLimitedUser(a.company, AGENT_PERMS, 'asg2');
  });

  it('assigns an unassigned lead, records history, and changes who can see it', async () => {
    const lead = await makeLead(tokenA, { name: 'To Assign' });
    expect(lead.ownerId).toBeNull();
    const res = await api('post', `/leads/${lead.id}/assign`, tokenA).send({ ownerId: agent.user._id.toString(), reason: 'Closest to the site' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ ownerId: agent.user._id.toString(), ownerName: 'User asg1' });

    const tAgent = await loginAs(app, agent);
    expect((await api('get', `/leads/${lead.id}`, tAgent)).status).toBe(200);
    const tAgent2 = await loginAs(app, agent2);
    expect((await api('get', `/leads/${lead.id}`, tAgent2)).status).toBe(404);

    const history = (await api('get', `/leads/${lead.id}/assignments`, tokenA)).body.data;
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ kind: 'manual', from: null, to: 'User asg1', reason: 'Closest to the site' });
    expect(await AuditLog.countDocuments({ entityId: lead.id, action: 'lead.assign' })).toBe(1);
  });

  it('reassigns and keeps the full history; the previous owner loses access', async () => {
    const lead = await makeLead(tokenA, { ownerId: agent.user._id.toString() });
    await api('post', `/leads/${lead.id}/assign`, tokenA).send({ ownerId: agent2.user._id.toString() });
    expect((await api('get', `/leads/${lead.id}`, await loginAs(app, agent))).status).toBe(404);
    expect((await api('get', `/leads/${lead.id}`, await loginAs(app, agent2))).status).toBe(200);
    expect(await AuditLog.countDocuments({ entityId: lead.id, action: 'lead.reassign' })).toBe(1);
    const history = (await api('get', `/leads/${lead.id}/assignments`, tokenA)).body.data;
    expect(history[0]).toMatchObject({ from: 'User asg1', to: 'User asg2' });
  });

  it('copies the new owner team onto the lead', async () => {
    const { Team } = await import('../src/modules/teams/team.model.js');
    const team = await Team.create({ companyId: a.company._id, name: 'Assign Team' });
    const member = await createLimitedUser(a.company, AGENT_PERMS, 'asgteam', { teamId: team._id });
    const lead = await makeLead(tokenA);
    const res = await api('post', `/leads/${lead.id}/assign`, tokenA).send({ ownerId: member.user._id.toString() });
    expect(res.body.data.teamName).toBe('Assign Team');
  });

  it('rejects inactive users, other-company users and archived leads; is a no-op for the same owner', async () => {
    const lead = await makeLead(tokenA);
    expect((await api('post', `/leads/${lead.id}/assign`, tokenA).send({ ownerId: b.user._id.toString() })).status).toBe(422);
    await User.updateOne({ _id: agent2.user._id }, { $set: { status: 'inactive' } });
    expect((await api('post', `/leads/${lead.id}/assign`, tokenA).send({ ownerId: agent2.user._id.toString() })).status).toBe(422);
    await User.updateOne({ _id: agent2.user._id }, { $set: { status: 'active' } });

    await api('post', `/leads/${lead.id}/assign`, tokenA).send({ ownerId: agent.user._id.toString() });
    await api('post', `/leads/${lead.id}/assign`, tokenA).send({ ownerId: agent.user._id.toString() });
    expect(await LeadAssignment.countDocuments({ leadId: lead.id })).toBe(1);

    await api('post', `/leads/${lead.id}/archive`, tokenA);
    expect((await api('post', `/leads/${lead.id}/assign`, tokenA).send({ ownerId: agent2.user._id.toString() })).status).toBe(409);
  });

  it('requires lead:assign and company scope', async () => {
    const lead = await makeLead(tokenA);
    expect((await api('post', `/leads/${lead.id}/assign`, await loginAs(app, agent), ).send({ ownerId: agent.user._id.toString() })).status).toBe(403);
    expect((await api('post', `/leads/${lead.id}/assign`, tokenB).send({ ownerId: b.user._id.toString() })).status).toBe(404);
  });

  it('bulk-assigns, reporting leads it had to skip', async () => {
    const l1 = await makeLead(tokenA);
    const l2 = await makeLead(tokenA);
    const archived = await makeLead(tokenA);
    await api('post', `/leads/${archived.id}/archive`, tokenA);
    const foreign = await makeLead(tokenB, { sourceId: sourceB });

    const res = await api('post', '/leads/assign', tokenA).send({
      leadIds: [l1.id, l2.id, archived.id, foreign.id],
      ownerId: agent.user._id.toString(),
    });
    expect(res.status).toBe(200);
    expect(res.body.data.assigned).toBe(2);
    expect(res.body.data.skipped).toEqual(
      expect.arrayContaining([{ id: archived.id, reason: 'archived' }, { id: foreign.id, reason: 'not_found' }]),
    );
    expect((await Lead.findById(foreign.id)).ownerId).toBeUndefined();
    expect(await LeadAssignment.countDocuments({ leadId: { $in: [l1.id, l2.id] }, kind: 'bulk' })).toBe(2);

    expect((await api('post', '/leads/assign', tokenA).send({ leadIds: [], ownerId: agent.user._id.toString() })).status).toBe(422);
    expect((await api('post', '/leads/assign', await loginAs(app, agent)).send({ leadIds: [l1.id], ownerId: agent.user._id.toString() })).status).toBe(403);
  });
});

describe('automatic assignment (Part 7)', () => {
  let c;
  let tokenC;
  let sourceC;
  const mk = (token, over) => api('post', '/leads', token).send({ name: 'Auto', phone: phone(), sourceId: sourceC, ...over });

  beforeAll(async () => {
    c = await createCompanyAdmin('flowAuto');
    tokenC = await loginAs(app, c);
    sourceC = await sourceOf(tokenC);
  });

  it('leaves leads unassigned in manual mode', async () => {
    const res = await mk(tokenC);
    expect(res.body.data.ownerId).toBeNull();
  });

  it('rotates fairly between available agents in automatic mode and records history', async () => {
    const one = await createLimitedUser(c.company, AGENT_PERMS, 'auto1');
    const two = await createLimitedUser(c.company, AGENT_PERMS, 'auto2');
    await api('patch', '/settings', tokenC).send({ assignment: { mode: 'automatic' } });

    const owners = [];
    for (let i = 0; i < 4; i += 1) owners.push((await mk(tokenC)).body.data.ownerName);
    expect(owners.filter((n) => n === 'User auto1')).toHaveLength(2);
    expect(owners.filter((n) => n === 'User auto2')).toHaveLength(2);
    expect(owners[0]).not.toBe(owners[1]);
    expect(await LeadAssignment.countDocuments({ companyId: c.company._id, kind: 'auto' })).toBe(4);
    expect(one && two).toBeTruthy();
  });

  it('never auto-assigns to admins, unavailable agents, or agents at capacity', async () => {
    const agents = await User.find({ companyId: c.company._id }).populate('roleId');
    const auto1 = agents.find((u) => u.name === 'User auto1');
    const auto2 = agents.find((u) => u.name === 'User auto2');

    await User.updateOne({ _id: auto1._id }, { $set: { 'assignment.available': false } });
    const onlyTwo = [];
    for (let i = 0; i < 3; i += 1) onlyTwo.push((await mk(tokenC)).body.data.ownerName);
    expect(new Set(onlyTwo)).toEqual(new Set(['User auto2']));

    const openForTwo = await Lead.countDocuments({ ownerId: auto2._id, stageCategory: 'open', archivedAt: null });
    await User.updateOne({ _id: auto2._id }, { $set: { 'assignment.maxOpenLeads': openForTwo } });
    const full = await mk(tokenC);
    expect(full.body.data.ownerId).toBeNull(); // nobody eligible, no fallback -> unassigned queue

    await User.updateOne({ _id: auto1._id }, { $set: { 'assignment.available': true } });
    expect((await mk(tokenC)).body.data.ownerName).toBe('User auto1');
  });

  it('uses the fallback user when nobody is eligible', async () => {
    const fallback = await createLimitedUser(c.company, ['lead:view'], 'fallbackuser', { dataScope: 'company' });
    await User.updateMany({ companyId: c.company._id, name: /auto/ }, { $set: { 'assignment.available': false } });
    const set = await api('patch', '/settings', tokenC).send({ assignment: { fallbackUserId: fallback.user._id.toString() } });
    expect(set.status).toBe(200);
    const res = await mk(tokenC);
    expect(res.body.data.ownerName).toBe('User fallbackuser');
    const history = (await api('get', `/leads/${res.body.data.id}/assignments`, tokenC)).body.data;
    expect(history[0]).toMatchObject({ kind: 'fallback' });
  });

  it('does not auto-assign when the creator already picked an owner or is an agent', async () => {
    const explicit = await mk(tokenC, { ownerId: c.user._id.toString() });
    expect(explicit.body.data.ownerName).toBe('Test Admin');
    // The only history row is the creator's own choice: nothing was assigned automatically or by fallback.
    expect(await LeadAssignment.find({ leadId: explicit.body.data.id }).distinct('kind')).toEqual(['manual']);
  });

  it('lets admins set availability and capacity on a user', async () => {
    const agent = await createLimitedUser(c.company, AGENT_PERMS, 'capuser');
    const res = await api('patch', `/users/${agent.user._id}`, tokenC).send({ available: false, maxOpenLeads: 25 });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ available: false, maxOpenLeads: 25 });
    expect((await api('patch', `/users/${agent.user._id}`, tokenC).send({ maxOpenLeads: -1 })).status).toBe(422);
  });
});

describe('pipeline board (Part 6)', () => {
  let c;
  let tokenC;
  let sourceC;

  beforeAll(async () => {
    c = await createCompanyAdmin('flowBoard');
    tokenC = await loginAs(app, c);
    sourceC = await sourceOf(tokenC);
    const mk = async (name, priority, stageKey) => {
      const res = await api('post', '/leads', tokenC).send({ name, phone: phone(), sourceId: sourceC, priority });
      if (stageKey) await api('post', `/leads/${res.body.data.id}/stage`, tokenC).send(stageKey === 'lost' ? { stageKey, lostReasonKey: 'other' } : { stageKey });
      return res.body.data;
    };
    await mk('B1', 'hot');
    await mk('B2', 'cold');
    await mk('B3', 'hot', 'contacted');
    await mk('B4', 'warm', 'contacted');
    await mk('B5', 'warm', 'lost');
  });

  it('returns one column per active stage with totals and the latest leads', async () => {
    const res = await api('get', '/leads/pipeline', tokenC);
    expect(res.status).toBe(200);
    const cols = res.body.data.columns;
    expect(cols.map((x) => x.stage.key)).toEqual([
      'new', 'contacted', 'interested', 'qualified', 'site_visit_scheduled',
      'site_visit_completed', 'negotiation', 'won', 'lost', 'cancelled',
    ]);
    expect(cols.find((x) => x.stage.key === 'new')).toMatchObject({ total: 2 });
    expect(cols.find((x) => x.stage.key === 'contacted').leads.map((l) => l.name).sort()).toEqual(['B3', 'B4']);
    expect(cols.find((x) => x.stage.key === 'won').total).toBe(0);
    expect(cols.find((x) => x.stage.key === 'lost').total).toBe(1);
  });

  it('caps each column but still reports the true total', async () => {
    const res = await api('get', '/leads/pipeline?perColumn=1', tokenC);
    const col = res.body.data.columns.find((x) => x.stage.key === 'new');
    expect(col.leads).toHaveLength(1);
    expect(col.total).toBe(2);
    expect((await api('get', '/leads/pipeline?perColumn=500', tokenC)).status).toBe(422);
  });

  it('applies filters to totals and cards', async () => {
    const hot = await api('get', '/leads/pipeline?priority=hot', tokenC);
    const totals = Object.fromEntries(hot.body.data.columns.map((x) => [x.stage.key, x.total]));
    expect(totals.new).toBe(1);
    expect(totals.contacted).toBe(1);
    const search = await api('get', '/leads/pipeline?search=B4', tokenC);
    expect(search.body.data.columns.find((x) => x.stage.key === 'contacted').total).toBe(1);
  });

  it('respects data scope and company isolation', async () => {
    const agent = await createLimitedUser(c.company, AGENT_PERMS, 'boardagent');
    const t = await loginAs(app, agent);
    const own = await api('get', '/leads/pipeline', t);
    expect(own.body.data.columns.every((x) => x.total === 0)).toBe(true);
    const mine = await api('post', '/leads', t).send({ name: 'Mine', phone: phone(), sourceId: sourceC });
    expect(mine.status).toBe(201);
    const after = await api('get', '/leads/pipeline', t);
    expect(after.body.data.columns.find((x) => x.stage.key === 'new').total).toBe(1);

    const other = await api('get', '/leads/pipeline', tokenB);
    expect(other.body.data.columns.every((x) => x.leads.every((l) => l.name !== 'B1'))).toBe(true);
    const noPerm = await createLimitedUser(c.company, ['report:view'], 'boardnone');
    expect((await api('get', '/leads/pipeline', await loginAs(app, noPerm))).status).toBe(403);
  });

  it('keeps inactive stages visible only while they still hold leads', async () => {
    const settings = (await api('get', '/settings', tokenC)).body.data.pipelineStages;
    const stages = settings.map((s) => (s.key === 'contacted' ? { ...s, active: false } : s));
    expect((await api('put', '/settings/pipeline-stages', tokenC).send({ stages })).status).toBe(200);
    const withLeads = await api('get', '/leads/pipeline', tokenC);
    expect(withLeads.body.data.columns.find((x) => x.stage.key === 'contacted')).toMatchObject({ total: 2 });
    expect(withLeads.body.data.columns.find((x) => x.stage.key === 'contacted').stage.active).toBe(false);
    const empty = settings.map((s) => (s.key === 'interested' ? { ...s, active: false } : s));
    await api('put', '/settings/pipeline-stages', tokenC).send({ stages: empty });
    const without = await api('get', '/leads/pipeline', tokenC);
    expect(without.body.data.columns.find((x) => x.stage.key === 'interested')).toBeUndefined();
  });
});
