// Sets system roles back to their latest default permissions and data scope, for the seed company.
// By default only Sales Manager and Property Manager; name others to include them:
//   npm run roles:reset-defaults                       (sales_manager, property_manager)
//   npm run roles:reset-defaults -- sales_agent telecaller
// This OVERWRITES what an administrator customised on those roles, so run it deliberately. Company Admin is never touched.
// Afterwards the administrator can change any of it again from the Roles page.
import { env } from '../config/env.js';
import { connectDb } from '../db/index.js';
import { PERMISSIONS_VERSION } from '../constants/permissions.js';
import { DEFAULT_ROLES, SYSTEM_ROLES } from '../constants/roles.js';
import { Company } from '../modules/companies/company.model.js';
import { Role } from '../modules/roles/role.model.js';
import { ensureSystemRoles } from '../modules/roles/roles.service.js';

const requested = process.argv.slice(2);
const keys = requested.length ? requested : [SYSTEM_ROLES.SALES_MANAGER, SYSTEM_ROLES.PROPERTY_MANAGER];

async function run() {
  await connectDb();
  const company = await Company.findOne({ slug: env.seed.companySlug });
  if (!company) throw new Error(`Company "${env.seed.companySlug}" not found. Run "npm run seed" first.`);
  await ensureSystemRoles(company._id);

  for (const key of keys) {
    const def = DEFAULT_ROLES.find((r) => r.key === key);
    if (!def || key === SYSTEM_ROLES.COMPANY_ADMIN) {
      console.warn(`Skipped "${key}": not a resettable system role.`);
      continue;
    }
    const role = await Role.findOne({ companyId: company._id, key });
    const had = new Set(role.permissions);
    const want = new Set(def.permissions);
    const added = def.permissions.filter((p) => !had.has(p));
    const removed = role.permissions.filter((p) => !want.has(p));
    await Role.updateOne(
      { _id: role._id },
      { $set: { permissions: def.permissions, dataScope: def.dataScope, permissionsVersion: PERMISSIONS_VERSION } },
    );
    console.info(`${role.name}: ${role.permissions.length} -> ${def.permissions.length} permissions (data scope: ${def.dataScope}). Added ${added.length}, removed ${removed.length}.`);
  }
  process.exit(0);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
