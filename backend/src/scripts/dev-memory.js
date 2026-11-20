/**
 * Local demo server without installed MongoDB.
 * Starts mongodb-memory-server, seeds admin, then listens like `npm run start`.
 */
import bcrypt from 'bcryptjs';
import { createApp } from '../app.js';
import { env } from '../config/env.js';
import { ADMIN_PERMISSIONS } from '../constants/permissions.js';
import { SYSTEM_ROLES } from '../constants/roles.js';
import { connectMemoryDb } from '../db/index.js';
import { startFollowUpScheduler } from '../modules/follow-ups/jobs/follow-ups.jobs.js';
import { initRealtime } from '../realtime/index.js';
import { Company } from '../modules/companies/company.model.js';
import { Role } from '../modules/roles/role.model.js';
import { User } from '../modules/users/user.model.js';
import { ensureSystemRoles } from '../modules/roles/roles.service.js';
import { ensureCompanyDefaults } from '../modules/settings/company-settings.service.js';

async function seed() {
  const existing = await User.findOne({ email: env.seed.adminEmail.toLowerCase() });
  if (existing) return;

  const company = await Company.create({
    name: env.seed.companyName,
    slug: env.seed.companySlug,
    status: 'active',
    contact: { email: env.seed.adminEmail },
  });
  const role = await Role.create({
    companyId: company._id,
    name: 'Admin',
    key: SYSTEM_ROLES.COMPANY_ADMIN,
    isSystem: true,
    permissions: ADMIN_PERMISSIONS,
    dataScope: 'company',
  });
  await ensureSystemRoles(company._id);
  await ensureCompanyDefaults(company._id);
  await User.create({
    companyId: company._id,
    name: env.seed.adminName,
    email: env.seed.adminEmail.toLowerCase(),
    passwordHash: await bcrypt.hash(env.seed.adminPassword, 12),
    roleId: role._id,
    status: 'active',
    emailVerifiedAt: new Date(),
  });
}

async function main() {
  const { uri } = await connectMemoryDb();
  await seed();
  const app = createApp();
  const server = app.listen(env.port, () => {
    console.info(`Estate CRM API (memory Mongo) on http://localhost:${env.port}`);
    console.info(`Mongo memory URI: ${uri}`);
    console.info(`Login: ${env.seed.adminEmail} / ${env.seed.adminPassword}`);
  });
  initRealtime(server);
  startFollowUpScheduler(env.jobIntervalMs);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
