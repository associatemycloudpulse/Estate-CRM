import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { AuditLog } from '../src/modules/audit-logs/audit-log.model.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { LeadActivity } from '../src/modules/leads/lead-activity.model.js';
import { renderText, leadVars, PLACEHOLDERS } from '../src/modules/communications/templates.service.js';
import { CompanySettings } from '../src/modules/settings/company-settings.model.js';
import { Team } from '../src/modules/teams/team.model.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));

let admin;
let token;
let source;
let seq = 0;
const phone = () => `97${String(60000000 + (seq += 1)).padStart(8, '0')}`;
const make = async (over = {}) =>
  (await api('post', '/leads', token).send({ name: 'Part Four', phone: phone(), sourceId: source, ...over })).body.data;
const DAY = 24 * 60 * 60 * 1000;

beforeAll(async () => {
  admin = await createCompanyAdmin('leadsP4');
  token = await loginAs(app, admin);
  source = (await api('get', '/settings/lookups', token)).body.data.sources[0].id;
});

describe('new lead fields', () => {
  it('stores configuration, area range, campaign, explicit team and an initial note', async () => {
    const team = await Team.create({ companyId: admin.company._id, name: 'Closers' });
    const res = await api('post', '/leads', token).send({
      name: 'Rich Fields',
      phone: phone(),
      sourceId: source,
      campaignName: 'Diwali Push',
      teamId: team._id.toString(),
      notes: 'Wants a park-facing flat',
      requirement: { configuration: '3 BHK', minAreaSqFt: 1200, maxAreaSqFt: 1800, propertyTypes: ['apartment'], purpose: 'buy' },
    });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      campaignName: 'Diwali Push',
      teamId: team._id.toString(),
      teamName: 'Closers',
      createdByName: 'Test Admin',
      lastContactedAt: null,
      requirement: { configuration: '3 BHK', minAreaSqFt: 1200, maxAreaSqFt: 1800, propertyTypes: ['apartment'] },
    });
    const note = await LeadActivity.findOne({ leadId: res.body.data.id, type: 'note' });
    expect(note.summary).toBe('Wants a park-facing flat');
  });

  it('rejects an inverted area range and an unknown team with field errors', async () => {
    const bad = await api('post', '/leads', token).send({
      name: 'Bad Area', phone: phone(), sourceId: source, requirement: { minAreaSqFt: 2000, maxAreaSqFt: 1000 },
    });
    expect(bad.status).toBe(422);
    expect(JSON.stringify(bad.body)).toContain('Minimum area cannot exceed maximum area');
    const noTeam = await api('post', '/leads', token).send({ name: 'No Team', phone: phone(), sourceId: source, teamId: '64b000000000000000000000' });
    expect(noTeam.status).toBe(422);
  });

  it('only lets a user with lead:assign choose a team', async () => {
    const agent = await createLimitedUser(admin.company, ['lead:view', 'lead:create'], 'p4agent');
    const t = await loginAs(app, agent);
    const team = await Team.create({ companyId: admin.company._id, name: 'Other Team' });
    const res = await api('post', '/leads', t).send({ name: 'Agent Lead', phone: phone(), sourceId: source, teamId: team._id.toString() });
    expect(res.status).toBe(403);
  });

  it('sorts by last contacted date and filters by follow-up presence', async () => {
    const early = await make({ name: 'Sort Early' });
    const late = await make({ name: 'Sort Late' });
    await Lead.updateOne({ _id: early.id }, { lastContactedAt: new Date(Date.now() - 5 * DAY), nextFollowUpAt: new Date() });
    await Lead.updateOne({ _id: late.id }, { lastContactedAt: new Date(Date.now() - DAY) });
    const sorted = await api('get', '/leads?search=Sort&sort=-lastContactedAt', token);
    expect(sorted.body.data.map((l) => l.name)).toEqual(['Sort Late', 'Sort Early']);
    expect(sorted.body.data[0].lastContactedAt).toBeTruthy();
    const withFollowUp = await api('get', '/leads?search=Sort&hasFollowUp=true', token);
    expect(withFollowUp.body.data.map((l) => l.name)).toEqual(['Sort Early']);
  });
});

describe('lookups', () => {
  it('lists active teams for the lead form and list filter', async () => {
    await Team.create({ companyId: admin.company._id, name: 'Lookup Team' });
    await Team.create({ companyId: admin.company._id, name: 'Dormant Team', status: 'inactive' });
    const res = await api('get', '/settings/lookups', token);
    const names = res.body.data.teams.map((t) => t.name);
    expect(names).toContain('Lookup Team');
    expect(names).not.toContain('Dormant Team');
  });
});

describe('PATCH archive / restore', () => {
  it('archives and restores with PATCH and keeps the POST aliases', async () => {
    const lead = await make({ name: 'Patch Archive' });
    expect((await api('patch', `/leads/${lead.id}/archive`, token)).body.data.archivedAt).toBeTruthy();
    expect((await api('patch', `/leads/${lead.id}/restore`, token)).body.data.archivedAt).toBeNull();
    expect((await api('post', `/leads/${lead.id}/archive`, token)).status).toBe(200);
    expect((await api('post', `/leads/${lead.id}/restore`, token)).status).toBe(200);
  });

  it('needs lead:archive', async () => {
    const lead = await make();
    const viewer = await createLimitedUser(admin.company, ['lead:view', 'lead:update'], 'p4noarchive', { dataScope: 'company' });
    const t = await loginAs(app, viewer);
    expect((await api('patch', `/leads/${lead.id}/archive`, t)).status).toBe(403);
  });
});

describe('bulk operations', () => {
  it('archives, restores, re-prioritises and moves many leads and reports the ones it cannot change', async () => {
    const one = await make({ name: 'Bulk One' });
    const two = await make({ name: 'Bulk Two' });
    const ghost = '64b000000000000000000001';

    const arch = await api('post', '/leads/bulk', token).send({ action: 'archive', leadIds: [one.id, two.id, ghost] });
    expect(arch.status).toBe(200);
    expect(arch.body.data.succeeded.sort()).toEqual([one.id, two.id].sort());
    expect(arch.body.data.failed).toEqual([expect.objectContaining({ id: ghost, code: 'NOT_FOUND' })]);

    // Archived leads are read-only, so a priority change is reported per lead.
    const blocked = await api('post', '/leads/bulk', token).send({ action: 'priority', leadIds: [one.id], priority: 'hot' });
    expect(blocked.body.data.failed[0].code).toBe('ARCHIVED');

    await api('post', '/leads/bulk', token).send({ action: 'restore', leadIds: [one.id, two.id] });
    const prio = await api('post', '/leads/bulk', token).send({ action: 'priority', leadIds: [one.id, two.id], priority: 'hot' });
    expect(prio.body.data.succeeded).toHaveLength(2);
    const stage = await api('post', '/leads/bulk', token).send({ action: 'stage', leadIds: [one.id, two.id], stageKey: 'contacted' });
    expect(stage.body.data.succeeded).toHaveLength(2);

    const fresh = await Lead.find({ _id: { $in: [one.id, two.id] } });
    expect(fresh.every((l) => l.priority === 'hot' && l.stageKey === 'contacted')).toBe(true);
    const types = (await LeadActivity.find({ leadId: one.id })).map((a) => a.type);
    expect(types).toEqual(expect.arrayContaining(['archived', 'restored', 'priority_changed', 'stage_changed']));
    expect(await AuditLog.countDocuments({ action: 'lead.bulk_update', companyId: admin.company._id })).toBeGreaterThanOrEqual(4);
  });

  it('refuses Won through bulk stage change, per lead', async () => {
    const lead = await make();
    const res = await api('post', '/leads/bulk', token).send({ action: 'stage', leadIds: [lead.id], stageKey: 'won' });
    expect(res.body.data.failed[0].code).toBe('WON_REQUIRES_BOOKING');
  });

  it('validates the body and checks the permission of the action', async () => {
    const lead = await make();
    expect((await api('post', '/leads/bulk', token).send({ action: 'stage', leadIds: [lead.id] })).status).toBe(422);
    expect((await api('post', '/leads/bulk', token).send({ action: 'priority', leadIds: [lead.id] })).status).toBe(422);
    expect((await api('post', '/leads/bulk', token).send({ action: 'nuke', leadIds: [lead.id] })).status).toBe(422);
    expect((await api('post', '/leads/bulk', token).send({ action: 'archive', leadIds: [] })).status).toBe(422);
    const noArchive = await createLimitedUser(admin.company, ['lead:view', 'lead:update'], 'p4bulk', { dataScope: 'company' });
    const t = await loginAs(app, noArchive);
    expect((await api('post', '/leads/bulk', t).send({ action: 'archive', leadIds: [lead.id] })).status).toBe(403);
    expect((await api('post', '/leads/bulk', t).send({ action: 'priority', leadIds: [lead.id], priority: 'cold' })).status).toBe(200);
  });

  it('does not touch leads the caller cannot see', async () => {
    const other = await createCompanyAdmin('leadsP4Other');
    const otherToken = await loginAs(app, other);
    const lead = await make({ name: 'Mine Only' });
    const res = await api('post', '/leads/bulk', otherToken).send({ action: 'archive', leadIds: [lead.id] });
    expect(res.body.data.succeeded).toEqual([]);
    expect((await Lead.findById(lead.id)).archivedAt).toBeFalsy();
  });
});

describe('permanent delete', () => {
  it('refuses active leads, then leads still inside the retention period', async () => {
    const lead = await make({ name: 'Purge Me' });
    const active = await api('delete', `/leads/${lead.id}`, token);
    expect(active.status).toBe(409);
    expect(active.body.code).toBe('NOT_ARCHIVED');

    await api('patch', `/leads/${lead.id}/archive`, token);
    const early = await api('delete', `/leads/${lead.id}`, token);
    expect(early.status).toBe(409);
    expect(early.body.code).toBe('RETENTION_PERIOD');
    expect(await Lead.exists({ _id: lead.id })).toBeTruthy();
  });

  it('deletes after the retention period, keeps the activity history and writes an audit snapshot', async () => {
    const lead = await make({ name: 'Purge Ready' });
    await api('patch', `/leads/${lead.id}/archive`, token);
    await Lead.updateOne({ _id: lead.id }, { archivedAt: new Date(Date.now() - 31 * DAY) });

    const res = await api('delete', `/leads/${lead.id}`, token);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ deleted: true, leadCode: lead.leadCode });
    expect(await Lead.exists({ _id: lead.id })).toBeNull();

    const types = (await LeadActivity.find({ leadId: lead.id })).map((a) => a.type);
    expect(types).toEqual(expect.arrayContaining(['created', 'archived', 'purged']));
    const audit = await AuditLog.findOne({ action: 'lead.purge', entityId: lead.id });
    expect(audit.changes.before.leadCode).toBe(lead.leadCode);
    expect((await api('get', `/leads/${lead.id}`, token)).status).toBe(404);
  });

  it('follows a stricter company retention setting', async () => {
    await CompanySettings.updateOne({ companyId: admin.company._id }, { $set: { 'retention.archivedLeadPurgeDays': 90 } });
    const lead = await make({ name: 'Purge Strict' });
    await api('patch', `/leads/${lead.id}/archive`, token);
    await Lead.updateOne({ _id: lead.id }, { archivedAt: new Date(Date.now() - 31 * DAY) });
    expect((await api('delete', `/leads/${lead.id}`, token)).body.code).toBe('RETENTION_PERIOD');
    await Lead.updateOne({ _id: lead.id }, { archivedAt: new Date(Date.now() - 91 * DAY) });
    expect((await api('delete', `/leads/${lead.id}`, token)).status).toBe(200);
    await CompanySettings.updateOne({ companyId: admin.company._id }, { $set: { 'retention.archivedLeadPurgeDays': null } });
  });

  it('is limited to lead:delete holders', async () => {
    const lead = await make();
    const user = await createLimitedUser(admin.company, ['lead:view', 'lead:update', 'lead:archive'], 'p4nodelete', { dataScope: 'company' });
    const t = await loginAs(app, user);
    expect((await api('delete', `/leads/${lead.id}`, t)).status).toBe(403);
  });
});

describe('private notes stay private', () => {
  it('are visible only to their author and never reach customer message text', async () => {
    const lead = await make({ name: 'Secret Keeper' });
    const secret = 'INTERNAL: budget is higher than stated';
    await api('post', `/leads/${lead.id}/notes`, token).send({ text: secret, visibility: 'private' });

    const mine = await api('get', `/leads/${lead.id}/activities`, token);
    expect(mine.body.data.some((a) => a.summary === secret)).toBe(true);

    const peer = await createLimitedUser(admin.company, ['lead:view', 'lead:assign'], 'p4peer', { dataScope: 'company' });
    const peerToken = await loginAs(app, peer);
    const theirs = await api('get', `/leads/${lead.id}/activities`, peerToken);
    expect(theirs.body.data.some((a) => a.summary === secret)).toBe(false);

    // Message templates can only use whitelisted lead fields, none of which carries notes.
    const doc = await Lead.findById(lead.id);
    const text = renderText(PLACEHOLDERS.map((p) => `{{${p}}}`).join(' '), leadVars({ lead: doc, agentName: 'A', companyName: 'C' }));
    expect(text).not.toContain('INTERNAL');
    expect(PLACEHOLDERS.join(',')).not.toMatch(/note/i);
    // Neither the lead record nor the audit trail carries the note text.
    expect(JSON.stringify(doc)).not.toContain('INTERNAL');
    expect(JSON.stringify(await AuditLog.find({ entityId: lead.id }))).not.toContain('INTERNAL');
  });
});

describe('database indexes', () => {
  it('has the indexes the lead list and search rely on', async () => {
    await Lead.init();
    const indexes = await Lead.collection.indexes();
    const keys = indexes.map((i) => Object.keys(i.key).join(','));
    for (const expected of [
      'companyId,leadCode',
      'companyId,phoneNormalized',
      'companyId,altPhoneNormalized',
      'companyId,email',
      'companyId,stageCategory,stageKey,updatedAt',
      'companyId,priority,createdAt',
      'companyId,sourceId,createdAt',
      'companyId,ownerId,stageCategory,nextFollowUpAt',
      'companyId,createdAt',
    ]) {
      expect(keys).toContain(expected);
    }
    const unique = indexes.find((i) => Object.keys(i.key).join(',') === 'companyId,leadCode');
    expect(unique.unique).toBe(true);
  });
});
