// Creates (or refreshes) the demo company, its default roles/settings/lead sources and the admin login.
// Safe to run repeatedly. Run it again after upgrading so new default roles and settings appear in an existing database.
import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';
import { connectDb } from '../db/index.js';
import { ADMIN_PERMISSIONS } from '../constants/permissions.js';
import { SYSTEM_ROLES } from '../constants/roles.js';
import { Company } from '../modules/companies/company.model.js';
import { Role } from '../modules/roles/role.model.js';
import { User } from '../modules/users/user.model.js';
import { ensureSystemRoles } from '../modules/roles/roles.service.js';
import { ensureCompanyDefaults } from '../modules/settings/company-settings.service.js';
import { DEMO_PASSWORD, removeRetiredDemoUsers, upsertDemoUsers } from './demo-users.js';

async function seed() {
  await connectDb();

  let company = await Company.findOne({ slug: env.seed.companySlug });
  if (!company) {
    company = await Company.create({
      name: env.seed.companyName,
      slug: env.seed.companySlug,
      status: 'active',
      contact: { email: env.seed.adminEmail },
    });
    console.info(`Created company ${company.slug}`);
  } else {
    console.info(`Company exists: ${company.slug}`);
  }

  await ensureSystemRoles(company._id);
  await ensureCompanyDefaults(company._id);
  let role = await Role.findOne({ companyId: company._id, key: SYSTEM_ROLES.COMPANY_ADMIN });
  if (!role) {
    role = await Role.create({
      companyId: company._id,
      name: 'Admin',
      key: SYSTEM_ROLES.COMPANY_ADMIN,
      isSystem: true,
      permissions: ADMIN_PERMISSIONS,
      dataScope: 'company',
    });
    console.info('Created company_admin role');
  }

  const email = env.seed.adminEmail.toLowerCase();
  let user = await User.findOne({ companyId: company._id, email });
  const passwordHash = await bcrypt.hash(env.seed.adminPassword, 12);

  if (!user) {
    user = await User.create({
      companyId: company._id,
      name: env.seed.adminName,
      email,
      passwordHash,
      roleId: role._id,
      status: 'active',
      emailVerifiedAt: new Date(),
    });
    console.info(`Created admin user ${email}`);
  } else {
    user.passwordHash = passwordHash;
    user.roleId = role._id;
    user.status = 'active';
    user.name = env.seed.adminName;
    await user.save();
    console.info(`Updated admin user ${email}`);
  }

  // Every role gets a demo login too, with the same password, so each one can be tried straight away.
  for (const row of await upsertDemoUsers(company)) console.info(`${row.result}: ${row.email} (${row.role})`);
  for (const row of await removeRetiredDemoUsers(company)) console.info(`${row.result}: ${row.email}`);

  console.info('Seed complete. Logins (all with the same password):');
  console.info(`  Admin         ${email} / ${env.seed.adminPassword}`);
  console.info(`  Super Admin   superadmin@estate.local / ${DEMO_PASSWORD}`);
  console.info(`  Sales Manager manager@estate.local / ${DEMO_PASSWORD}`);
  console.info(`  Property Mgr  property@estate.local / ${DEMO_PASSWORD}`);
  console.info(`  Sales Agent   agent@estate.local / ${DEMO_PASSWORD}`);
  console.info(`  Telecaller    telecaller@estate.local / ${DEMO_PASSWORD}`);
  process.exit(0);
}

seed().catch((error) => {
  console.error(error);
  process.exit(1);
});
