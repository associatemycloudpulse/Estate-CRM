import { Company } from './company.model.js';

/**
 * This installation runs ONE company. The seed returns the company with this slug, creates it in an empty database, and
 * refuses to add a second one (for example when SEED_COMPANY_SLUG was changed after the first run). Records still carry
 * a companyId, so selling to more firms later only means lifting this rule.
 */
export async function findOrCreateSeedCompany({ slug, name, email }) {
  const existing = await Company.findOne({ slug });
  if (existing) return { company: existing, created: false };

  const other = await Company.findOne().select('slug').lean();
  if (other) {
    throw new Error(`This database already has the company "${other.slug}" and only one is allowed. Set SEED_COMPANY_SLUG=${other.slug} and run the seed again.`);
  }

  const company = await Company.create({ name, slug, status: 'active', contact: { email } });
  return { company, created: true };
}
