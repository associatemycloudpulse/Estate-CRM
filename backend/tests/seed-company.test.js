// One installation runs one company: the seed creates it once and never adds a second.
import { beforeAll, describe, expect, it } from 'vitest';
import { Company } from '../src/modules/companies/company.model.js';
import { findOrCreateSeedCompany } from '../src/modules/companies/seed-company.js';

const first = { slug: 'only-firm', name: 'Only Firm', email: 'owner@test.local' };

describe('seed company', () => {
  beforeAll(async () => {
    await Company.deleteMany({});
  });

  it('creates the company in an empty database and reuses it on the next run', async () => {
    const one = await findOrCreateSeedCompany(first);
    expect(one.created).toBe(true);
    const again = await findOrCreateSeedCompany({ ...first, name: 'Renamed in .env' });
    expect(again.created).toBe(false);
    expect(again.company.id).toBe(one.company.id);
    expect(again.company.name).toBe('Only Firm'); // the seed never overwrites what was edited in the app
  });

  it('refuses a second company and names the one that exists', async () => {
    await expect(findOrCreateSeedCompany({ ...first, slug: 'second-firm' })).rejects.toThrow(/already has the company "only-firm"/);
    expect(await Company.countDocuments()).toBe(1);
  });
});
