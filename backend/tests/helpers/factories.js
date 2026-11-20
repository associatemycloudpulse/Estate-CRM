import bcrypt from 'bcryptjs';
import request from 'supertest';
import { ADMIN_PERMISSIONS } from '../../src/constants/permissions.js';
import { SYSTEM_ROLES } from '../../src/constants/roles.js';
import { Company } from '../../src/modules/companies/company.model.js';
import { Role } from '../../src/modules/roles/role.model.js';
import { User } from '../../src/modules/users/user.model.js';
import { ensureSystemRoles } from '../../src/modules/roles/roles.service.js';

export const TEST_PASSWORD = 'Test@12345';

export async function createCompanyAdmin(suffix = Date.now()) {
  const company = await Company.create({
    name: `Test Co ${suffix}`,
    slug: `test-co-${suffix}`,
    status: 'active',
    contact: { email: `admin${suffix}@test.local` },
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
  const user = await User.create({
    companyId: company._id,
    name: 'Test Admin',
    email: `admin${suffix}@test.local`,
    passwordHash: await bcrypt.hash(TEST_PASSWORD, 4),
    roleId: role._id,
    status: 'active',
    emailVerifiedAt: new Date(),
  });
  return { company, role, user, email: user.email, password: TEST_PASSWORD };
}

/** Creates a user in an existing company with a custom role holding exactly `permissions`. */
export async function createLimitedUser(company, permissions, tag = 'limited', opts = {}) {
  const role = await Role.create({
    companyId: company._id,
    name: `Role ${tag}`,
    key: `custom_${tag}`,
    isSystem: false,
    permissions,
    dataScope: opts.dataScope ?? 'own',
    restrictedFields: opts.restrictedFields ?? [],
  });
  const user = await User.create({
    companyId: company._id,
    name: `User ${tag}`,
    email: `${tag}-${company._id}@test.local`,
    passwordHash: await bcrypt.hash(TEST_PASSWORD, 4),
    roleId: role._id,
    teamId: opts.teamId,
    status: 'active',
    emailVerifiedAt: new Date(),
  });
  return { role, user, email: user.email, password: TEST_PASSWORD };
}

export async function loginAs(app, { email, password }) {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data.accessToken;
}

export const bearer = (token) => ({ Authorization: `Bearer ${token}` });
