// Part 17: Super Admin platform controls, company profile and branches, CRM options and custom fields, private file storage
// and attachments for every owner, the audit trail (export, sensitive views, retention, protection) and consent history.
import bcrypt from 'bcryptjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { PERMISSIONS } from '../src/constants/permissions.js';
import { useStorageBackend } from '../src/helpers/storage.service.js';
import { AuditLog } from '../src/modules/audit-logs/audit-log.model.js';
import { Booking } from '../src/modules/bookings/booking.model.js';
import { Company } from '../src/modules/companies/company.model.js';
import { ConsentRecord } from '../src/modules/leads/consent-record.model.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { applyRules } from '../src/modules/leads/lead-assignment.service.js';
import { purgeDeletedFiles } from '../src/modules/media/files.service.js';
import { Media } from '../src/modules/media/media.model.js';
import { Notification } from '../src/modules/notifications/notification.model.js';
import { notify } from '../src/modules/notifications/notifications.service.js';
import { purgeExpiredAudit } from '../src/modules/platform/platform.service.js';
import { Role } from '../src/modules/roles/role.model.js';
import { User } from '../src/modules/users/user.model.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs, TEST_PASSWORD } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));
let seq = 0;
const phone = () => `97${String(10000000 + (seq += 1)).padStart(8, '0')}`;
const PNG = (extra = 16) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(extra, 1)]);
const PDF = Buffer.from('%PDF-1.4\n% test file\n');
const upload = (token, url, buffer, filename, fields = {}) => {
  let r = api('post', url, token);
  for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
  return r.attach('file', buffer, filename);
};

let a;
let b;
let tokenA;
let tokenB;
let superToken;
let sourceId;
let projectId;
let manager;
let tManager;
let limited;
let tLimited;

async function createSuperAdmin(company) {
  const role = await Role.findOne({ companyId: company._id, key: 'super_admin' });
  const user = await User.create({ companyId: company._id, name: 'Super P17', email: `super-p17@test.local`, passwordHash: await bcrypt.hash(TEST_PASSWORD, 4), roleId: role._id, status: 'active', emailVerifiedAt: new Date() });
  return { user, email: user.email, password: TEST_PASSWORD };
}

beforeAll(async () => {
  a = await createCompanyAdmin('p17A');
  b = await createCompanyAdmin('p17B');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
  superToken = await loginAs(app, await createSuperAdmin(a.company));
  sourceId = (await api('get', '/settings/lookups', tokenA)).body.data.sources[0].id;
  projectId = (await api('post', '/projects', tokenA).send({ name: 'P17 Towers', address: { city: 'Pune' } })).body.data.id;
  manager = await createLimitedUser(a.company, ['lead:view', 'booking:view', 'booking:create', 'sitevisit:view', 'payment:view', 'settings:view', 'audit:view'], 'p17manager', { dataScope: 'company' });
  tManager = await loginAs(app, manager);
  limited = await createLimitedUser(a.company, ['lead:view'], 'p17limited');
  tLimited = await loginAs(app, limited);
});

const newLead = async (over = {}) => (await api('post', '/leads', tokenA).send({ name: 'P17 Lead', phone: phone(), sourceId, ...over })).body.data;

/* ------------------------------------------------------ Super Admin controls */

describe('Super Admin platform controls', () => {
  it('only the Super Admin can set them, and the Admin can read them', async () => {
    const set = { controls: { maxFileMb: 1, storageQuotaMb: 50, auditRetentionDays: 120, deletedFileRetentionDays: 7 } };
    expect((await api('patch', '/super-admin/company', tokenA).send(set)).status).toBe(403);
    const ok = await api('patch', '/super-admin/company', superToken).send(set);
    expect(ok.status).toBe(200);
    expect(ok.body.data.controls).toMatchObject(set.controls);
    const limits = (await api('get', '/platform/limits', tokenA)).body.data;
    expect(limits).toMatchObject({ maxFileMb: 1, storageQuotaMb: 50, auditRetentionDays: 120, deletedFileRetentionDays: 7 });
    for (const bad of [{ maxFileMb: 99 }, { auditRetentionDays: 10 }, { storageQuotaMb: 1 }]) {
      expect((await api('patch', '/super-admin/company', superToken).send({ controls: bad })).status).toBe(422);
    }
  });

  it('the Admin can change the files and audit trail limits, and nothing else', async () => {
    const set = { maxFileMb: 2, storageQuotaMb: 60, auditRetentionDays: 200, deletedFileRetentionDays: 14 };
    const ok = await api('patch', '/platform/limits', tokenA).send(set);
    expect(ok.status).toBe(200);
    expect(ok.body.data).toEqual(set);
    const cleared = await api('patch', '/platform/limits', tokenA).send({ auditRetentionDays: null });
    expect(cleared.body.data).toEqual({ ...set, auditRetentionDays: null });
    for (const bad of [{ maxFileMb: 99 }, { auditRetentionDays: 10 }, { storageQuotaMb: 1 }, { maxUsers: 5 }, {}]) {
      expect((await api('patch', '/platform/limits', tokenA).send(bad)).status).toBe(422);
    }
    expect(await AuditLog.countDocuments({ companyId: a.company._id, action: 'settings.file_limits_update' })).toBe(2);
    // another role is refused, even with settings:manage
    const editor = await createLimitedUser(a.company, ['settings:view', 'settings:manage'], 'p17editor', { dataScope: 'company' });
    expect((await api('patch', '/platform/limits', await loginAs(app, editor)).send({ maxFileMb: 3 })).status).toBe(403);
    expect((await api('patch', '/platform/limits', tManager).send({ maxFileMb: 3 })).status).toBe(403);
    expect((await api('patch', '/platform/limits', superToken).send({ maxFileMb: 1, storageQuotaMb: 50, auditRetentionDays: 120, deletedFileRetentionDays: 7 })).status).toBe(200);
  });

  it('a file cap lowers the upload limit, and a full quota refuses uploads', async () => {
    const big = Buffer.concat([PNG(), Buffer.alloc(1.5 * 1024 * 1024, 2)]);
    const tooBig = await upload(tokenA, '/projects/' + projectId + '/photos', big, 'big.png');
    expect(tooBig.status).toBe(413);
    expect(tooBig.body.error?.code ?? tooBig.body.code).toBe('FILE_TOO_LARGE');
    await Company.updateOne({ _id: a.company._id }, { $set: { 'controls.storageQuotaMb': 0.0001 } }); // ~100 bytes
    const full = await upload(tokenA, '/projects/' + projectId + '/photos', PNG(400), 'full.png');
    expect(full.status).toBe(413);
    expect(full.body.error?.code ?? full.body.code).toBe('STORAGE_QUOTA');
    await Company.updateOne({ _id: a.company._id }, { $set: { 'controls.storageQuotaMb': 50 } });
    expect((await upload(tokenA, '/projects/' + projectId + '/photos', PNG(), 'ok.png')).status).toBe(201);
  });

  it('Super Admin entries are hidden from the Admin and visible to the Super Admin', async () => {
    const forAdmin = await api('get', '/audit-logs?limit=100&action=superadmin.', tokenA);
    expect(forAdmin.body.data).toEqual([]);
    expect((await api('get', '/audit-logs/actions', tokenA)).body.data.some((x) => x.startsWith('superadmin.'))).toBe(false);
    const forSuper = await api('get', '/audit-logs?limit=100&action=superadmin.', superToken);
    expect(forSuper.body.data.length).toBeGreaterThan(0);
  });

  it('retention erases only entries past the period and leaves a record of it', async () => {
    const old = new Date(Date.now() - 200 * 24 * 60 * 60 * 1000);
    await AuditLog.collection.insertOne({ companyId: a.company._id, action: 'test.old', summary: 'very old entry', createdAt: old });
    await AuditLog.collection.insertOne({ companyId: b.company._id, action: 'test.old_other_company', summary: 'other company', createdAt: old });
    await AuditLog.create({ companyId: a.company._id, action: 'test.recent', summary: 'recent entry' });
    const { purged } = await purgeExpiredAudit();
    expect(purged).toBeGreaterThanOrEqual(1);
    expect(await AuditLog.countDocuments({ action: 'test.old' })).toBe(0);
    expect(await AuditLog.countDocuments({ action: 'test.recent' })).toBe(1);
    expect(await AuditLog.countDocuments({ action: 'test.old_other_company' })).toBe(1); // company B set no retention
    expect(await AuditLog.countDocuments({ action: 'audit.retention_purge', companyId: a.company._id })).toBeGreaterThan(0);
  });

  it('the application cannot edit or delete audit entries', async () => {
    const entry = await AuditLog.create({ companyId: a.company._id, action: 'test.protected', summary: 'keep me' });
    await expect(AuditLog.deleteMany({ _id: entry._id })).rejects.toThrow(/immutable/);
    await expect(AuditLog.updateOne({ _id: entry._id }, { $set: { summary: 'changed' } })).rejects.toThrow(/immutable/);
    await expect(AuditLog.bulkWrite([{ deleteOne: { filter: { _id: entry._id } } }])).rejects.toThrow(/immutable/);
    const doc = await AuditLog.findById(entry._id);
    doc.summary = 'changed';
    await expect(doc.save()).rejects.toThrow(/immutable/);
    await expect(doc.deleteOne()).rejects.toThrow(/immutable/);
    expect((await AuditLog.findById(entry._id)).summary).toBe('keep me');
  });
});

/* ------------------------------------------------- company profile, branches */

describe('company profile, date format and notification defaults', () => {
  it('saves address, contact, date format and notification defaults', async () => {
    const res = await api('patch', '/settings', tokenA).send({
      company: { address: { line1: '12 MG Road', city: 'Pune', state: 'MH', pincode: '411001', country: 'India' }, contact: { phone: '+912012345678' } },
      general: { dateFormat: 'DD/MM/YYYY', timezone: 'Asia/Kolkata', currency: 'INR' },
      notificationDefaults: { disabledGroups: ['campaigns'] },
    });
    expect(res.status).toBe(200);
    const s = (await api('get', '/settings', tokenA)).body.data;
    expect(s.company.address).toMatchObject({ line1: '12 MG Road', city: 'Pune', pincode: '411001' });
    expect(s.general.dateFormat).toBe('DD/MM/YYYY');
    expect(s.notificationDefaults.disabledGroups).toEqual(['campaigns']);
    expect((await api('get', '/settings/lookups', tokenA)).body.data.dateFormat).toBe('DD/MM/YYYY');
    expect((await api('patch', '/settings', tokenA).send({ general: { dateFormat: 'whenever' } })).status).toBe(422);
    expect((await api('patch', '/settings', tLimited).send({ general: { dateFormat: 'YYYY-MM-DD' } })).status).toBe(403);
  });

  it('company defaults apply to people who have not chosen, and a personal choice wins', async () => {
    const fresh = await createLimitedUser(a.company, ['notification:view'], 'p17notify');
    await notify({ companyId: a.company._id, userId: fresh.user._id, type: 'campaign_update', title: 'Campaign done' });
    expect(await Notification.countDocuments({ userId: fresh.user._id })).toBe(0); // company switched campaigns off
    const t = await loginAs(app, fresh);
    const prefs = (await api('get', '/notifications/preferences', t)).body.data;
    expect(prefs.find((p) => p.key === 'campaigns').enabled).toBe(false);
    await api('put', '/notifications/preferences', t).send({ groups: { campaigns: true } });
    await notify({ companyId: a.company._id, userId: fresh.user._id, type: 'campaign_update', title: 'Campaign done' });
    expect(await Notification.countDocuments({ userId: fresh.user._id })).toBe(1);
  });
});

describe('branches, team coverage', () => {
  it('manages branches and refuses to delete one that has teams', async () => {
    const branch = (await api('post', '/settings/branches', tokenA).send({ name: 'Pune HQ', code: 'pnq', city: 'Pune' })).body.data;
    expect(branch).toMatchObject({ name: 'Pune HQ', code: 'PNQ', status: 'active', teamCount: 0 });
    expect((await api('post', '/settings/branches', tokenA).send({ name: 'Pune HQ', city: 'Pune' })).status).toBe(422);
    const team = await api('post', '/teams', tokenA).send({ name: 'Baner Team', branchId: branch.id, territories: ['Baner', 'Aundh'], projectIds: [projectId] });
    expect(team.status).toBe(201);
    expect(team.body.data).toMatchObject({ branchId: branch.id, territories: ['Baner', 'Aundh'], projectIds: [projectId] });
    expect((await api('get', '/settings/branches', tokenA)).body.data.find((x) => x.id === branch.id).teamCount).toBe(1);
    const del = await api('delete', `/settings/branches/${branch.id}`, tokenA);
    expect(del.status).toBe(409);
    expect(del.body.error?.code ?? del.body.code).toBe('BRANCH_IN_USE');
    expect((await api('patch', `/settings/branches/${branch.id}`, tokenA).send({ status: 'inactive' })).body.data.status).toBe('inactive');
    // a team cannot be put in another company's branch or an inactive one
    const theirs = (await api('post', '/settings/branches', tokenB).send({ name: 'Theirs', city: 'Delhi' })).body.data;
    expect((await api('post', '/teams', tokenA).send({ name: 'Bad Team', branchId: theirs.id })).status).toBe(422);
    expect((await api('post', '/teams', tokenA).send({ name: 'Bad Team 2', branchId: branch.id })).status).toBe(422);
    expect((await api('post', '/settings/branches', tLimited).send({ name: 'Nope', city: 'X1' })).status).toBe(403);
    expect((await api('get', '/settings/branches', tokenB)).body.data.map((x) => x.id)).not.toContain(branch.id);
  });

  it('an agent with no territory of their own works inside the team coverage', () => {
    const lead = { location: { city: 'Baner' } };
    const own = { _id: 1, profile: { territories: ['Kothrud'] }, teamCoverage: { territories: ['Baner'] } };
    const viaTeam = { _id: 2, profile: {}, teamCoverage: { territories: ['Baner'] } };
    const elsewhere = { _id: 3, profile: {}, teamCoverage: { territories: ['Hinjewadi'] } };
    const unrestricted = { _id: 4, profile: {}, teamCoverage: undefined };
    const pool = applyRules([own, viaTeam, elsewhere, unrestricted], lead, { matchTerritory: true });
    expect(pool.map((u) => u._id)).toEqual([2, 4]);
  });
});

/* ------------------------------------------------------------- CRM options */

describe('priority, property type and task type labels', () => {
  it('saves labels, offers them in the lookups, and keeps the keys fixed', async () => {
    const items = [{ key: 'hot', label: 'Urgent', color: '#ff0000' }, { key: 'warm', label: 'Normal', color: '#ffaa00' }, { key: 'cold', label: 'Later', color: '#0000ff' }, { key: 'not_assessed', label: 'Unrated', color: '#94a3b8' }];
    const res = await api('put', '/settings/crm-options/priorities', tokenA).send({ items });
    expect(res.status).toBe(200);
    expect((await api('get', '/settings/lookups', tokenA)).body.data.priorityOptions.map((p) => p.label)).toEqual(['Urgent', 'Normal', 'Later', 'Unrated']);
    expect((await api('get', '/settings/lookups', tokenA)).body.data.priorities).toEqual(['hot', 'warm', 'cold', 'not_assessed']); // the keys are unchanged
    expect((await api('put', '/settings/crm-options/priorities', tokenA).send({ items: items.slice(0, 3) })).status).toBe(422); // a key is missing
    expect((await api('put', '/settings/crm-options/priorities', tokenA).send({ items: [...items.slice(0, 3), { key: 'blazing', label: 'Blazing', color: '#111111' }] })).status).toBe(422);
    expect((await api('put', '/settings/crm-options/priorities', tokenA).send({ items: items.map((i) => ({ ...i, label: 'Same' })) })).status).toBe(422); // duplicate labels
    expect((await api('put', '/settings/crm-options/priorities', tLimited).send({ items })).status).toBe(403);
    expect(await AuditLog.countDocuments({ companyId: a.company._id, action: 'settings.options_updated' })).toBeGreaterThan(0);
  });

  it('a switched-off property type or task type is not offered for new records, and one must stay on', async () => {
    const all = (await api('get', '/settings/crm-options', tokenA)).body.data;
    const types = all.propertyTypes.map((t) => ({ key: t.key, label: t.label, active: t.key !== 'villa' }));
    expect((await api('put', '/settings/crm-options/property-types', tokenA).send({ items: types })).status).toBe(200);
    expect((await api('get', '/settings/lookups', tokenA)).body.data.propertyTypes.map((t) => t.key)).not.toContain('villa');
    const villa = await api('post', '/properties', tokenA).send({ title: 'Villa X1', type: 'villa', priceMinor: 100_000_00 });
    expect(villa.status).toBe(422);
    expect((await api('post', '/properties', tokenA).send({ title: 'Flat X1', type: 'apartment', priceMinor: 100_000_00 })).status).toBe(201);
    expect((await api('put', '/settings/crm-options/property-types', tokenA).send({ items: types.map((t) => ({ ...t, active: false })) })).status).toBe(422);

    const lead = await newLead();
    const tasks = all.followUpTypes.map((t) => ({ key: t.key, label: t.label, active: t.key !== 'whatsapp' }));
    await api('put', '/settings/crm-options/follow-up-types', tokenA).send({ items: tasks });
    const due = new Date(Date.now() + 3 * 3600_000).toISOString();
    expect((await api('post', '/follow-ups', tokenA).send({ leadId: lead.id, type: 'whatsapp', dueAt: due })).status).toBe(422);
    expect((await api('post', '/follow-ups', tokenA).send({ leadId: lead.id, type: 'call', dueAt: due })).status).toBe(201);
  });
});

describe('lead custom fields', () => {
  let key;

  it('defines fields, gives each a stable key, and refuses removal', async () => {
    const res = await api('put', '/settings/custom-fields', tokenA).send({
      fields: [{ label: 'Preferred Facing', type: 'select', options: ['North', 'South'], required: true }, { label: 'Family Size', type: 'number' }, { label: 'Pet Friendly', type: 'boolean' }],
    });
    expect(res.status).toBe(200);
    key = res.body.data[0].key;
    expect(res.body.data.map((f) => f.key)).toEqual(['preferred_facing', 'family_size', 'pet_friendly']);
    expect((await api('get', '/settings/lookups', tokenA)).body.data.customFields).toHaveLength(3);
    const dup = await api('put', '/settings/custom-fields', tokenA).send({ fields: [...res.body.data, { label: 'family size', type: 'text' }] });
    expect(dup.status).toBe(422);
    const removed = await api('put', '/settings/custom-fields', tokenA).send({ fields: res.body.data.slice(1) });
    expect(removed.status).toBe(422);
    expect((await api('put', '/settings/custom-fields', tokenA).send({ fields: [...res.body.data, { label: 'Pick', type: 'select' }] })).status).toBe(422); // a select needs choices
  });

  it('validates the values on a lead, requires the required ones, and lets an empty value clear a field', async () => {
    expect((await api('post', '/leads', tokenA).send({ name: 'No Facing', phone: phone(), sourceId })).status).toBe(422); // required field missing
    expect((await api('post', '/leads', tokenA).send({ name: 'Bad Facing', phone: phone(), sourceId, customFields: { [key]: 'East' } })).status).toBe(422);
    expect((await api('post', '/leads', tokenA).send({ name: 'Unknown', phone: phone(), sourceId, customFields: { [key]: 'North', nonsense: 1 } })).status).toBe(422);
    const lead = (await api('post', '/leads', tokenA).send({ name: 'Good Facing', phone: phone(), sourceId, customFields: { [key]: 'North', family_size: '4', pet_friendly: true } })).body.data;
    expect(lead.customFields).toEqual({ preferred_facing: 'North', family_size: 4, pet_friendly: true });
    expect((await api('patch', `/leads/${lead.id}`, tokenA).send({ customFields: { family_size: 'many' } })).status).toBe(422);
    const cleared = await api('patch', `/leads/${lead.id}`, tokenA).send({ customFields: { family_size: '' } });
    expect(cleared.body.data.customFields).toEqual({ preferred_facing: 'North', pet_friendly: true });
    expect((await api('patch', `/leads/${lead.id}`, tokenA).send({ customFields: { [key]: '' } })).status).toBe(422); // required
  });

  it('a type cannot change once leads hold values, and a switched-off field keeps its stored values', async () => {
    const current = (await api('get', '/settings/custom-fields', tokenA)).body.data;
    const retyped = current.map((f) => (f.key === 'pet_friendly' ? { ...f, type: 'text' } : f));
    expect((await api('put', '/settings/custom-fields', tokenA).send({ fields: retyped })).status).toBe(422);
    const off = current.map((f) => (f.key === key ? { ...f, required: false, active: false } : f));
    expect((await api('put', '/settings/custom-fields', tokenA).send({ fields: off })).status).toBe(200);
    expect((await api('get', '/settings/lookups', tokenA)).body.data.customFields.map((f) => f.key)).not.toContain(key);
    const lead = await Lead.findOne({ companyId: a.company._id, 'customFields.preferred_facing': 'North' });
    expect(lead).toBeTruthy(); // nothing was erased by switching the field off
    expect((await api('post', '/leads', tokenA).send({ name: 'After Off', phone: phone(), sourceId })).status).toBe(201);
    expect(await AuditLog.countDocuments({ companyId: a.company._id, action: 'settings.custom_fields_updated' })).toBeGreaterThanOrEqual(2);
  });
});

/* ------------------------------------------------------------ files and logo */

describe('company logo', () => {
  it('is uploaded, shown to signed-in people only, replaced and removed', async () => {
    expect((await api('get', '/files/logo', tokenA)).status).toBe(204);
    expect((await api('put', '/files/logo', tokenA).attach('file', Buffer.from('not an image at all'), 'logo.png')).status).toBe(422);
    const first = await api('put', '/files/logo', tokenA).attach('file', PNG(), 'logo.png');
    expect(first.status).toBe(200);
    const shown = await api('get', '/files/logo', tManager);
    expect(shown.status).toBe(200);
    expect(shown.headers['content-type']).toBe('image/png');
    expect((await request(app).get('/api/v1/files/logo')).status).toBe(401); // never public
    expect((await api('get', '/settings', tokenA)).body.data.company.hasLogo).toBe(true);
    await api('put', '/files/logo', tokenA).attach('file', PNG(40), 'second.png');
    expect(await Media.countDocuments({ companyId: a.company._id, ownerType: 'company', kind: 'logo', deletedAt: null })).toBe(1); // one logo
    expect((await api('put', '/files/logo', tLimited).attach('file', PNG(), 'x.png')).status).toBe(403);
    expect((await api('delete', '/files/logo', tokenA)).status).toBe(200);
    expect((await api('get', '/files/logo', tokenA)).status).toBe(204);
    expect((await api('get', '/settings', tokenA)).body.data.company.hasLogo).toBe(false);
    expect((await api('get', '/files/logo', tokenB)).status).toBe(204); // another company has its own (none)
  });
});

describe('attachments on bookings, customers, payments and site visits', () => {
  let booking;
  let customerId;
  let paymentId;
  let visitId;
  let sensitiveId;

  beforeAll(async () => {
    const lead = await newLead();
    const unit = (await api('post', '/properties', tokenA).send({ projectId, unitNumber: `T-${(seq += 1)}`, title: `T-${seq}`, type: 'apartment', priceMinor: 750_000_000 })).body.data;
    booking = (await api('post', '/bookings', tokenA).send({ leadId: lead.id, propertyId: unit.id, bookingAmountMinor: 50_000_000 })).body.data;
    customerId = (await Booking.findById(booking.id)).customerProfileId.toString();
    paymentId = (await api('get', `/bookings/${booking.id}/payments`, tokenA)).body.data[0].id;
    visitId = (await api('post', '/site-visits', tokenA).send({ leadId: lead.id, projectId, scheduledAt: new Date(Date.now() + 48 * 3600_000).toISOString() })).body.data.id;
  });

  it('accepts files for each owner and checks type, content and owner', async () => {
    expect((await upload(tokenA, `/customers/${customerId}/documents`, PDF, 'kyc.pdf', { kind: 'attachment' })).status).toBe(201);
    expect((await upload(tokenA, `/payments/${paymentId}/documents`, PNG(), 'receipt.png', { kind: 'receipt_proof' })).status).toBe(201);
    expect((await upload(tokenA, `/site-visits/${visitId}/documents`, PDF, 'notes.pdf', { kind: 'attachment' })).status).toBe(201);
    expect((await upload(tokenA, `/customers/${customerId}/documents`, Buffer.from('MZ-not-a-pdf'), 'evil.pdf', { kind: 'attachment' })).status).toBe(422); // content does not match
    expect((await upload(tokenA, `/customers/${customerId}/documents`, PDF, 'run.exe', { kind: 'attachment' })).status).toBe(422); // type not allowed
    expect((await upload(tokenA, `/payments/${paymentId}/documents`, PDF, 'x.pdf', { kind: 'attachment' })).status).toBe(422); // a payment holds proofs only
    expect((await upload(tokenA, `/customers/${customerId}/documents`, PDF, 'x.pdf')).status).toBe(422); // kind is needed when several are possible
    expect((await upload(tokenB, `/customers/${customerId}/documents`, PDF, 'x.pdf', { kind: 'attachment' })).status).toBe(404); // another company
    expect((await api('get', `/customers/${customerId}/documents`, tokenB)).status).toBe(404);
  });

  it('keeps ID proofs and agreements behind file:view_sensitive, and records who opened them', async () => {
    const up = await upload(tokenA, `/bookings/${booking.id}/documents`, PDF, 'aadhaar.pdf', { kind: 'id_proof' });
    expect(up.status).toBe(201);
    sensitiveId = up.body.data.id;
    expect(up.body.data.sensitive).toBe(true);
    await upload(tokenA, `/bookings/${booking.id}/documents`, PDF, 'brochure.pdf', { kind: 'booking_document' });
    // the manager has booking:view but NOT file:view_sensitive
    const listed = (await api('get', `/bookings/${booking.id}/documents`, tManager)).body.data.map((f) => f.name);
    expect(listed).toContain('brochure.pdf');
    expect(listed).not.toContain('aadhaar.pdf');
    expect((await api('get', `/bookings/${booking.id}/documents/${sensitiveId}/file`, tManager)).status).toBe(404);
    expect((await upload(tManager, `/bookings/${booking.id}/documents`, PDF, 'mine.pdf', { kind: 'id_proof' })).status).toBe(403);
    expect((await api('delete', `/bookings/${booking.id}/documents/${sensitiveId}`, tManager)).status).toBe(404);
    expect((await api('get', `/bookings/${booking.id}/documents`, tokenA)).body.data.map((f) => f.name)).toContain('aadhaar.pdf');
    const file = await api('get', `/bookings/${booking.id}/documents/${sensitiveId}/file`, tokenA);
    expect(file.status).toBe(200);
    expect(file.headers['content-security-policy']).toContain('sandbox');
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    expect(await AuditLog.countDocuments({ action: 'file.view_sensitive', actorId: a.user._id })).toBeGreaterThan(0);
  });

  it('shows file metadata and storage use, hides sensitive files from people without the permission, and never offers a download here', async () => {
    const summary = (await api('get', '/files/summary', tokenA)).body.data;
    expect(summary.usedBytes).toBeGreaterThan(0);
    expect(summary.provider).toBe('local');
    const all = (await api('get', '/files?limit=100', tokenA)).body;
    const names = all.data.map((f) => f.name);
    expect(names).toEqual(expect.arrayContaining(['aadhaar.pdf', 'kyc.pdf', 'receipt.png', 'notes.pdf']));
    expect(all.data.find((f) => f.name === 'kyc.pdf')).toMatchObject({ ownerType: 'customer', ownerLabel: 'Customer', uploadedByName: 'Test Admin' });
    expect(all.data[0]).not.toHaveProperty('storageKey');
    const theirs = (await api('get', '/files?limit=100', tManager)).body.data.map((f) => f.name);
    expect(theirs).toContain('kyc.pdf');
    expect(theirs).not.toContain('aadhaar.pdf');
    expect((await api('get', '/files', tLimited)).status).toBe(403);
    expect((await api('get', '/files?limit=100', tokenB)).body.data.map((f) => f.name)).not.toContain('kyc.pdf');
  });

  it('removes a file softly and erases it for good only after the retention period', async () => {
    const doc = (await api('get', `/bookings/${booking.id}/documents`, tokenA)).body.data.find((f) => f.name === 'brochure.pdf');
    expect((await api('delete', `/bookings/${booking.id}/documents/${doc.id}`, tokenA)).status).toBe(200);
    const record = await Media.findById(doc.id);
    expect(record.deletedAt).toBeTruthy();
    expect((await api('get', `/bookings/${booking.id}/documents/${doc.id}/file`, tokenA)).status).toBe(404);
    expect((await api('get', '/files?deleted=true&limit=100', tokenA)).body.data.map((f) => f.name)).toContain('brochure.pdf');
    const early = await purgeDeletedFiles({ now: new Date(Date.now() + 3 * 24 * 3600_000) }); // retention is 7 days for company A
    expect(await Media.findById(doc.id)).toBeTruthy();
    expect(early.purged).toBe(0);
    const later = await purgeDeletedFiles({ now: new Date(Date.now() + 8 * 24 * 3600_000) });
    expect(later.purged).toBeGreaterThanOrEqual(1);
    expect(await Media.findById(doc.id)).toBeNull();
    expect(fs.existsSync(path.join(process.env.UPLOAD_DIR, record.storageKey))).toBe(false);
    expect(await AuditLog.countDocuments({ action: 'file.retention_purge', companyId: a.company._id })).toBeGreaterThan(0);
  });
});

describe('S3-compatible storage', () => {
  it('works through the same interface, so the app does not care where bytes live', async () => {
    const bucket = new Map();
    const calls = [];
    useStorageBackend({
      save: async (key, buffer) => { bucket.set(key, buffer); calls.push(['save', key]); },
      stream: async (key) => (await import('node:stream')).Readable.from(bucket.get(key)),
      buffer: async (key) => bucket.get(key),
      remove: async (key) => { bucket.delete(key); calls.push(['remove', key]); },
    });
    try {
      const up = await upload(tokenA, `/projects/${projectId}/photos`, PNG(60), 'remote.png');
      expect(up.status).toBe(201);
      const key = (await Media.findById(up.body.data.id)).storageKey;
      expect(bucket.has(key)).toBe(true);
      expect(key.startsWith(`${a.company._id}/`)).toBe(true); // keys are made by the server, namespaced by company
      const down = await api('get', `/projects/${projectId}/photos/${up.body.data.id}/file`, tokenA);
      expect(down.status).toBe(200);
      expect(down.headers['content-type']).toBe('image/png');
    } finally {
      useStorageBackend(null);
    }
  });
});

/* ----------------------------------------------------------- audit and consent */

describe('audit export, sensitive views and consent history', () => {
  it('exports the trail as CSV only with audit:export, records the export, and leaves out Super Admin entries', async () => {
    expect((await api('get', '/audit-logs/export', tManager)).status).toBe(403); // can view, cannot export
    const res = await api('get', '/audit-logs/export?search=lead', tokenA);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['cache-control']).toContain('no-store');
    expect(res.text).toContain('Time (UTC),Person,Action,Record type,Record id,Summary');
    expect(res.text).not.toMatch(/superadmin\./);
    expect(res.text).not.toMatch(/passwordHash|REDACTED/);
    expect(await AuditLog.countDocuments({ action: 'audit.export', companyId: a.company._id })).toBeGreaterThan(0);
    const superCsv = await api('get', '/audit-logs/export?action=superadmin.', superToken);
    expect(superCsv.text).toMatch(/superadmin\.company_update/);
  });

  it('records when someone opens another person\'s lead (once an hour) but not when owners open their own', async () => {
    const owner = await createLimitedUser(a.company, ['lead:view', 'lead:update', 'lead:create'], 'p17owner');
    const lead = await newLead({ ownerId: owner.user._id.toString() });
    const count = () => AuditLog.countDocuments({ action: 'lead.view_contact', entityId: lead.id });
    await api('get', `/leads/${lead.id}`, tManager);
    await api('get', `/leads/${lead.id}`, tManager); // same person, same hour: one entry
    expect(await count()).toBe(1);
    await api('get', `/leads/${lead.id}`, await loginAs(app, owner)); // the owner: not logged
    expect(await count()).toBe(1);
    await api('get', `/leads/${lead.id}`, tokenA); // a different person: logged
    expect(await count()).toBe(2);
  });

  it('keeps an append-only history of consent and opt-out, newest first', async () => {
    const lead = await newLead({ email: `p17-${seq}@example.com` });
    await api('patch', `/leads/${lead.id}/consent`, tokenA).send({ channel: 'whatsapp', status: 'granted', source: 'verbal' });
    await api('patch', `/leads/${lead.id}/consent`, tokenA).send({ channel: 'whatsapp', status: 'withdrawn', source: 'verbal', note: 'asked on call' });
    const history = (await api('get', `/leads/${lead.id}/consent-history`, tokenA)).body.data;
    expect(history.map((h) => h.status)).toEqual(['withdrawn', 'granted']);
    expect(history[0]).toMatchObject({ channel: 'whatsapp', source: 'verbal', note: 'asked on call', recordedByName: 'Test Admin' });
    expect(history[0].address).toBeTruthy();
    expect((await Lead.findById(lead.id)).consent.whatsapp.status).toBe('withdrawn'); // the current answer is still on the lead
    await expect(ConsentRecord.deleteMany({ leadId: lead.id })).rejects.toThrow(/immutable/);
    await expect(ConsentRecord.updateOne({ leadId: lead.id }, { $set: { status: 'granted' } })).rejects.toThrow(/immutable/);
    expect((await api('get', `/leads/${lead.id}/consent-history`, tokenB)).status).toBe(404);
  });
});

describe('what the audit trail covers', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');
  const read = (dir) => fs.readdirSync(path.join(root, dir), { recursive: true }).filter((f) => String(f).endsWith('.js')).map((f) => fs.readFileSync(path.join(root, dir, String(f)), 'utf8')).join('\n');
  const source = read('modules');

  // The actions Part 17 names, and where this codebase writes them.
  const REQUIRED = {
    create: ['lead.create', 'property.create', 'project.create', 'user.create', 'team.create', 'branch.create'],
    update: ['lead.update', 'property.update', 'user.update', 'settings.update', 'branch.update'],
    'archive / delete': ['lead.archive', 'lead.purge', 'user.deactivate', 'team.delete', 'branch.delete'],
    'view sensitive data': ['lead.view_contact', 'file.view_sensitive', 'lead.attachment_download'],
    export: ['lead.export', 'report.export', 'audit.export'],
    'assign / reassign': ['lead.assign', 'lead.reassign'],
    permissions: ['role.update', 'role.create', 'superadmin.restrict'],
    settings: ['settings.update', 'settings.pipeline_updated', 'settings.options_updated', 'settings.custom_fields_updated', 'settings.assignment_mode_changed', 'superadmin.company_update'],
    booking: ['booking.confirm', 'booking.cancel'],
    payments: ['payment.record', 'payment.refund', 'booking.refund_processed', 'payment.void'],
  };

  for (const [group, actions] of Object.entries(REQUIRED)) {
    it(`writes an audit entry for: ${group}`, () => {
      for (const action of actions) expect(source.includes(`'${action}'`) || source.includes(`\`${action}\``) || source.includes(`.${action.split('.')[1]}\``), `no audit action "${action}" in the code`).toBe(true);
    });
  }

  it('never writes secrets: the redactor masks passwords, tokens and provider secrets', async () => {
    const { redact } = await import('../src/modules/audit-logs/audit.service.js');
    const out = redact({ name: 'x', password: 'p', passwordHash: 'h', accessToken: 't', apiKey: 'k', client_secret: 's', nested: { refreshToken: 'r' } });
    expect(JSON.stringify(out)).not.toMatch(/"p"|"h"|"t"|"k"|"s"|"r"/);
    expect(out.name).toBe('x');
  });

  it('the new permissions exist in the catalogue', () => {
    expect(PERMISSIONS).toEqual(expect.arrayContaining(['file:view_sensitive', 'audit:export']));
  });
});
