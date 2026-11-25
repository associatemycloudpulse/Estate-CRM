import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { AuditLog } from '../src/modules/audit-logs/audit-log.model.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));

let a;
let b;
let tokenA;
let tokenB;

beforeAll(async () => {
  a = await createCompanyAdmin('setA');
  b = await createCompanyAdmin('setB');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
});

describe('settings: defaults and access', () => {
  it('creates defaults lazily: ten stages, lost reasons, fourteen system sources', async () => {
    const res = await api('get', '/settings', tokenA);
    expect(res.status).toBe(200);
    const stages = res.body.data.pipelineStages;
    expect(stages.map((s) => s.key)).toEqual([
      'new', 'contacted', 'interested', 'qualified', 'site_visit_scheduled',
      'site_visit_completed', 'negotiation', 'won', 'lost', 'cancelled',
    ]);
    expect(stages.filter((s) => s.category !== 'open').map((s) => s.category)).toEqual(['won', 'lost', 'cancelled']);
    expect(res.body.data.general).toEqual({ currency: 'INR', timezone: 'Asia/Kolkata', language: 'en', dateFormat: 'DD MMM YYYY' });
    expect(res.body.data.assignment.mode).toBe('manual');

    const sources = await api('get', '/settings/lead-sources', tokenA);
    expect(sources.body.data).toHaveLength(14); // 10 original + Meta Ads, Google Ads, Email, Other
    expect(sources.body.data.every((s) => s.isSystem)).toBe(true);
  });

  it('requires settings:view / settings:manage; lookups need only a lead permission', async () => {
    const viewer = await createLimitedUser(a.company, ['settings:view'], 'sview');
    const vt = await loginAs(app, viewer);
    expect((await api('get', '/settings', vt)).status).toBe(200);
    expect((await api('patch', '/settings', vt).send({ general: { currency: 'USD' } })).status).toBe(403);

    const agent = await createLimitedUser(a.company, ['lead:create'], 'sagent');
    const at = await loginAs(app, agent);
    expect((await api('get', '/settings', at)).status).toBe(403);
    const lookups = await api('get', '/settings/lookups', at);
    expect(lookups.status).toBe(200);
    expect(lookups.body.data.stages).toHaveLength(10);
    expect(lookups.body.data.sources.length).toBe(14);
    expect(lookups.body.data.priorities).toEqual(['hot', 'warm', 'cold', 'not_assessed']);

    const nobody = await createLimitedUser(a.company, ['report:view'], 'snobody');
    expect((await api('get', '/settings/lookups', await loginAs(app, nobody))).status).toBe(403);
  });
});

describe('settings: update', () => {
  it('updates company profile and general settings with audit', async () => {
    const res = await api('patch', '/settings', tokenA).send({
      company: { name: 'Renamed Estates', contact: { phone: '+91 99999 11111' } },
      general: { currency: 'usd', timezone: 'Asia/Dubai' },
      followUp: { defaultReminderMinutesBefore: 15 },
    });
    expect(res.status).toBe(200);
    expect(res.body.data.company.name).toBe('Renamed Estates');
    expect(res.body.data.general).toMatchObject({ currency: 'USD', timezone: 'Asia/Dubai' });
    expect(res.body.data.followUp.defaultReminderMinutesBefore).toBe(15);
    expect(await AuditLog.countDocuments({ companyId: a.company._id, action: 'settings.update' })).toBeGreaterThan(0);
  });

  it('validates input', async () => {
    const bad = await api('patch', '/settings', tokenA).send({
      general: { currency: 'RUPEE', timezone: 'Mars/Base' },
      assignment: { responseTargetMinutes: 1 },
      booking: { reservationHoldHours: 0 },
    });
    expect(bad.status).toBe(422);
    const paths = bad.body.details.map((d) => d.path);
    expect(paths).toEqual(
      expect.arrayContaining(['general.currency', 'general.timezone', 'assignment.responseTargetMinutes', 'booking.reservationHoldHours']),
    );
    expect((await api('patch', '/settings', tokenA).send({})).status).toBe(422);
  });

  it('writes a named audit action when assignment mode changes', async () => {
    const res = await api('patch', '/settings', tokenA).send({ assignment: { mode: 'automatic' } });
    expect(res.body.data.assignment.mode).toBe('automatic');
    const entry = await AuditLog.findOne({ companyId: a.company._id, action: 'settings.assignment_mode_changed' });
    expect(entry.meta).toMatchObject({ from: 'manual', to: 'automatic' });
    await api('patch', '/settings', tokenA).send({ assignment: { mode: 'manual' } });
  });

  it('rejects a fallback user from another company', async () => {
    const res = await api('patch', '/settings', tokenA).send({ assignment: { fallbackUserId: b.user._id.toString() } });
    expect(res.status).toBe(422);
  });

  it('is company-scoped', async () => {
    const res = await api('get', '/settings', tokenB);
    expect(res.body.data.company.name).toBe('Test Co setB');
    expect(res.body.data.general.currency).toBe('INR');
  });
});

describe('settings: pipeline stages', () => {
  const stagesOf = async (token) => (await api('get', '/settings', token)).body.data.pipelineStages;
  const asInput = (stages) => stages.map(({ key, name, color, active }) => ({ key, name, color, active }));

  it('renames, recolours, reorders and adds an open stage; keys stay immutable', async () => {
    const stages = asInput(await stagesOf(tokenA));
    stages[1].name = 'First Contact Made';
    stages[2].color = '#123456';
    const [moved] = stages.splice(3, 1); // move "qualified" up
    stages.splice(1, 0, moved);
    stages.splice(5, 0, { name: 'Document Collection', color: '#0099aa' });

    const res = await api('put', '/settings/pipeline-stages', tokenA).send({ stages });
    expect(res.status).toBe(200);
    const out = res.body.data;
    expect(out.map((s) => s.order)).toEqual(out.map((_, i) => i));
    expect(out[1].key).toBe('qualified');
    expect(out.find((s) => s.key === 'contacted').name).toBe('First Contact Made');
    const added = out.find((s) => s.name === 'Document Collection');
    expect(added).toMatchObject({ key: 'document_collection', category: 'open', active: true });
    expect(await AuditLog.countDocuments({ companyId: a.company._id, action: 'settings.pipeline_updated' })).toBe(1);
  });

  it('refuses to remove stages or deactivate won / lost / cancelled', async () => {
    const stages = asInput(await stagesOf(tokenA));
    const removed = await api('put', '/settings/pipeline-stages', tokenA).send({ stages: stages.slice(1) });
    expect(removed.status).toBe(422);

    const deactivated = stages.map((s) => (s.key === 'won' ? { ...s, active: false } : s));
    const res = await api('put', '/settings/pipeline-stages', tokenA).send({ stages: deactivated });
    expect(res.status).toBe(422);
    expect(JSON.stringify(res.body.details)).toMatch(/must stay active/);
  });

  it('requires an active open stage, unique names and known keys', async () => {
    const stages = asInput(await stagesOf(tokenA));
    const noOpen = stages.map((s) => (['won', 'lost', 'cancelled'].includes(s.key) ? s : { ...s, active: false }));
    expect((await api('put', '/settings/pipeline-stages', tokenA).send({ stages: noOpen })).status).toBe(422);

    const dup = stages.map((s, i) => (i === 1 ? { ...s, name: stages[0].name } : s));
    expect((await api('put', '/settings/pipeline-stages', tokenA).send({ stages: dup })).status).toBe(422);

    const unknown = [...stages, { key: 'invented', name: 'Invented' }];
    expect((await api('put', '/settings/pipeline-stages', tokenA).send({ stages: unknown })).status).toBe(422);
    const badColor = stages.map((s, i) => (i === 0 ? { ...s, color: 'red' } : s));
    expect((await api('put', '/settings/pipeline-stages', tokenA).send({ stages: badColor })).status).toBe(422);
  });

  it("does not touch another company's pipeline", async () => {
    const stages = await stagesOf(tokenB);
    expect(stages.find((s) => s.key === 'document_collection')).toBeUndefined();
  });
});

describe('settings: lost reasons', () => {
  it('adds and deactivates reasons but never removes them', async () => {
    const current = (await api('get', '/settings', tokenA)).body.data.lostReasons;
    const input = current.map((r) => (r.key === 'other' ? { ...r, active: false } : r));
    input.push({ label: 'Family decision' });
    const res = await api('put', '/settings/lost-reasons', tokenA).send({ reasons: input });
    expect(res.status).toBe(200);
    expect(res.body.data.find((r) => r.key === 'other').active).toBe(false);
    expect(res.body.data.find((r) => r.label === 'Family decision').key).toBe('family_decision');

    const lookups = await api('get', '/settings/lookups', tokenA);
    expect(lookups.body.data.lostReasons.find((r) => r.key === 'other')).toBeUndefined();

    expect((await api('put', '/settings/lost-reasons', tokenA).send({ reasons: input.slice(1) })).status).toBe(422);
  });
});

describe('lead sources', () => {
  it('creates, renames and deactivates custom sources; rejects duplicates', async () => {
    const created = await api('post', '/settings/lead-sources', tokenA).send({ name: 'Hoarding QR', channel: 'offline' });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ isSystem: false, active: true, key: 'custom_hoarding_qr' });
    const id = created.body.data.id;

    expect((await api('post', '/settings/lead-sources', tokenA).send({ name: 'Hoarding QR', channel: 'offline' })).status).toBe(409);
    expect((await api('post', '/settings/lead-sources', tokenA).send({ name: 'X', channel: 'nope' })).status).toBe(422);

    const renamed = await api('patch', `/settings/lead-sources/${id}`, tokenA).send({ name: 'Hoarding Banner' });
    expect(renamed.body.data.name).toBe('Hoarding Banner');
    const off = await api('patch', `/settings/lead-sources/${id}`, tokenA).send({ active: false });
    expect(off.body.data.active).toBe(false);
    const lookups = await api('get', '/settings/lookups', tokenA);
    expect(lookups.body.data.sources.find((s) => s.id === id)).toBeUndefined();

    expect((await api('delete', `/settings/lead-sources/${id}`, tokenA)).status).toBe(200);
  });

  it('protects system sources and is company-scoped', async () => {
    const sources = (await api('get', '/settings/lead-sources', tokenA)).body.data;
    const system = sources.find((s) => s.key === 'website');
    expect((await api('patch', `/settings/lead-sources/${system.id}`, tokenA).send({ name: 'Renamed' })).status).toBe(403);
    expect((await api('delete', `/settings/lead-sources/${system.id}`, tokenA)).status).toBe(403);
    expect((await api('patch', `/settings/lead-sources/${system.id}`, tokenA).send({ active: false })).status).toBe(200);
    await api('patch', `/settings/lead-sources/${system.id}`, tokenA).send({ active: true });

    expect((await api('patch', `/settings/lead-sources/${system.id}`, tokenB).send({ active: false })).status).toBe(404);
    expect((await api('delete', `/settings/lead-sources/${system.id}`, tokenB)).status).toBe(404);
  });

  it('refuses to delete a source that leads use', async () => {
    const created = await api('post', '/settings/lead-sources', tokenA).send({ name: 'Used Source', channel: 'manual' });
    const lead = await api('post', '/leads', tokenA).send({ name: 'Source User', phone: '9876500001', sourceId: created.body.data.id });
    expect(lead.status).toBe(201);
    const del = await api('delete', `/settings/lead-sources/${created.body.data.id}`, tokenA);
    expect(del.status).toBe(409);
    expect(del.body.code).toBe('SOURCE_IN_USE');
  });
});
