// The seed logins of the seed company, in one place (used by `npm run seed` and `npm run seed:demo-users`). They are named like
// the Admin login (admin@estate.local): <role>@estate.local. Each role has its own password. They are for trying the roles on
// a development machine and must not exist in production.
import bcrypt from 'bcryptjs';
import { SYSTEM_ROLES } from '../constants/roles.js';
import { Lead } from '../modules/leads/lead.model.js';
import { Role } from '../modules/roles/role.model.js';
import { ensureSystemRoles } from '../modules/roles/roles.service.js';
import { User } from '../modules/users/user.model.js';

/** Every login the seed creates. `Estate Admin` (the company Admin) comes from SEED_ADMIN_* in the environment. */
export const DEMO_USERS = [
  { name: 'Super Admin', email: 'superadmin@estate.local', password: 'Super@12345', oldEmail: 'demo.superadmin@estate.local', roleKey: SYSTEM_ROLES.SUPER_ADMIN },
  { name: 'Sales Manager', email: 'manager@estate.local', password: 'SManger@12345', oldEmail: 'demo.manager@estate.local', roleKey: SYSTEM_ROLES.SALES_MANAGER },
  { name: 'Property Manager', email: 'property@estate.local', password: 'Property@12345', oldEmail: 'demo.property@estate.local', roleKey: SYSTEM_ROLES.PROPERTY_MANAGER },
  { name: 'Sales Agent', email: 'agent@estate.local', password: 'SAgent@12345', oldEmail: 'demo.agent@estate.local', roleKey: SYSTEM_ROLES.SALES_AGENT },
  { name: 'Telecaller', email: 'telecaller@estate.local', password: 'Tele@12345', oldEmail: 'demo.telecaller@estate.local', roleKey: SYSTEM_ROLES.TELECALLER },
];

/** Logins that used to be seeded and are removed on the next seed (the old "Demo Company Admin": Estate Admin is the Admin now). */
export const RETIRED_DEMO_EMAILS = ['demo.admin@estate.local'];

/** Creates or refreshes every demo login in `company` with its own password. Returns what was done, for printing. */
export async function upsertDemoUsers(company) {
  await ensureSystemRoles(company._id);
  const done = [];
  for (const demo of DEMO_USERS) {
    const role = await Role.findOne({ companyId: company._id, key: demo.roleKey });
    if (!role) throw new Error(`Role ${demo.roleKey} is missing`);
    // Sign-in finds a user by email alone, so an email that belongs to another company would clash.
    if (await User.findOne({ email: demo.email, companyId: { $ne: company._id } })) {
      done.push({ email: demo.email, role: role.name, result: 'skipped (belongs to another company)' });
      continue;
    }
    const passwordHash = await bcrypt.hash(demo.password, 12);
    // A login seeded under its old demo.* address is renamed in place, so the leads and tasks it owns stay with the same person.
    const existing = (await User.findOne({ companyId: company._id, email: demo.email })) ?? (await User.findOne({ companyId: company._id, email: demo.oldEmail }));
    if (existing) {
      Object.assign(existing, { email: demo.email, name: demo.name, roleId: role._id, status: 'active', passwordHash, failedLoginCount: 0, emailVerifiedAt: existing.emailVerifiedAt ?? new Date() });
      existing.lockedUntil = undefined;
      await existing.save();
      done.push({ email: demo.email, role: role.name, result: 'updated' });
    } else {
      await User.create({ companyId: company._id, name: demo.name, email: demo.email, passwordHash, roleId: role._id, status: 'active', emailVerifiedAt: new Date() });
      done.push({ email: demo.email, role: role.name, result: 'created' });
    }
  }
  return done;
}

/**
 * Removes the retired demo logins. A login that already owns leads is switched off instead of deleted, so no lead is left
 * pointing at a person who no longer exists.
 */
export async function removeRetiredDemoUsers(company) {
  const done = [];
  for (const email of RETIRED_DEMO_EMAILS) {
    const user = await User.findOne({ companyId: company._id, email });
    if (!user) continue;
    if (await Lead.exists({ companyId: company._id, ownerId: user._id })) {
      user.status = 'inactive';
      await user.save();
      done.push({ email, result: 'switched off (it owns leads)' });
    } else {
      await User.deleteOne({ _id: user._id });
      done.push({ email, result: 'removed' });
    }
  }
  return done;
}
