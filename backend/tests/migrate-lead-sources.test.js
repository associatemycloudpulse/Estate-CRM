// The optional historical-source migration: a dry run changes nothing, an apply maps Facebook / Instagram / Google, and
// the backup restores every lead exactly. Run against the test database only; the real migration is never run here.
import { beforeAll, describe, expect, it } from 'vitest';
import { Lead } from '../src/modules/leads/lead.model.js';
import { LeadSource } from '../src/modules/settings/lead-source.model.js';
import { ensureCompanyDefaults } from '../src/modules/settings/company-settings.service.js';
import { applyCompany, planCompany, rollback } from '../src/scripts/migrate-lead-sources.js';
import { createCompanyAdmin } from './helpers/factories.js';

let company;
let src;
let seq = 0;
const mk = (key, extra = {}) =>
  Lead.create({
    companyId: company._id,
    leadCode: `LD-MIG${(seq += 1)}`,
    name: 'Historic Lead',
    phone: `+9198000${String(10000 + seq)}`,
    phoneNormalized: `+9198000${String(10000 + seq)}`,
    sourceId: src[key]._id,
    stageKey: 'new',
    stageCategory: 'open',
    stageEnteredAt: new Date(),
    priority: 'warm',
    ...extra,
  });
const sourceKeyOf = async (lead) => (await LeadSource.findById((await Lead.findById(lead._id)).sourceId)).key;

beforeAll(async () => {
  company = (await createCompanyAdmin('migrateSrc')).company;
  await ensureCompanyDefaults(company._id);
  src = Object.fromEntries((await LeadSource.find({ companyId: company._id })).map((s) => [s.key, s]));
});

describe('migrate-lead-sources', () => {
  it('a dry run counts what would change and changes nothing', async () => {
    const [fb, ig, g, manual] = [await mk('facebook'), await mk('instagram'), await mk('google'), await mk('manual')];
    const plan = await planCompany(company);
    const row = (from) => plan.rows.find((r) => r.from === from);
    expect(row('facebook')).toMatchObject({ to: 'meta_ads', platform: 'facebook', leads: 1 });
    expect(row('instagram')).toMatchObject({ to: 'meta_ads', platform: 'instagram', leads: 1 });
    expect(row('google')).toMatchObject({ to: 'google_ads', leads: 1 });
    expect(row('manual')).toBeUndefined(); // only with --include-manual
    expect((await planCompany(company, { includeManual: true })).rows.find((r) => r.from === 'manual').leads).toBe(1);
    for (const [lead, key] of [[fb, 'facebook'], [ig, 'instagram'], [g, 'google'], [manual, 'manual']]) expect(await sourceKeyOf(lead)).toBe(key);
  });

  it('applies the mapping, keeps everything else, and the backup restores every lead', async () => {
    const fb = await mk('facebook', { priority: 'hot' });
    const ig = await mk('instagram');
    const g = await mk('google');
    const web = await mk('website');
    const manual = await mk('manual');
    const entries = [];
    await applyCompany(company, {}, entries);
    expect(await sourceKeyOf(fb)).toBe('meta_ads');
    expect((await Lead.findById(fb._id)).sourcePlatform).toBe('facebook');
    expect((await Lead.findById(ig._id)).sourcePlatform).toBe('instagram');
    expect(await sourceKeyOf(g)).toBe('google_ads');
    expect(await sourceKeyOf(web)).toBe('website'); // other sources untouched
    expect(await sourceKeyOf(manual)).toBe('manual'); // not mapped by default
    expect((await Lead.findById(fb._id)).priority).toBe('hot'); // nothing but source / platform changes

    expect(entries.length).toBeGreaterThanOrEqual(3);
    await rollback(entries);
    expect(await sourceKeyOf(fb)).toBe('facebook');
    expect((await Lead.findById(fb._id)).sourcePlatform).toBeUndefined();
    expect(await sourceKeyOf(g)).toBe('google');
  });
});
