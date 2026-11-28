// Adds (or refreshes) the demo logins, one for each role (Super Admin first), each with its own password, so each role can be
// tried by signing in. `npm run seed` already does this; this script is for refreshing them alone. Safe to run repeatedly.
// Run: npm run seed:demo-users   (run `npm run seed` once first if the company does not exist yet)
import { env } from '../config/env.js';
import { connectDb } from '../db/index.js';
import { Company } from '../modules/companies/company.model.js';
import { DEMO_USERS, removeRetiredDemoUsers, upsertDemoUsers } from './demo-users.js';

export { DEMO_USERS } from './demo-users.js';

async function seedDemoUsers() {
  await connectDb();
  const company = await Company.findOne({ slug: env.seed.companySlug });
  if (!company) throw new Error(`Company "${env.seed.companySlug}" not found. Run "npm run seed" first.`);
  for (const row of await upsertDemoUsers(company)) console.info(`${row.result}: ${row.email} (${row.role})`);
  for (const row of await removeRetiredDemoUsers(company)) console.info(`${row.result}: ${row.email}`);
  console.info('Demo logins ready:');
  for (const demo of DEMO_USERS) console.info(`  ${demo.email} / ${demo.password}`);
  process.exit(0);
}

seedDemoUsers().catch((error) => {
  console.error(error);
  process.exit(1);
});
