// The seed's demo logins: one per role with its own password, and the retired "Demo Company Admin" is removed.
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { DEMO_USERS, RETIRED_DEMO_EMAILS, removeRetiredDemoUsers, upsertDemoUsers } from '../src/scripts/demo-users.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { User } from '../src/modules/users/user.model.js';
import { createCompanyAdmin } from './helpers/factories.js';

const app = createApp();
const passwordOf = (email) => DEMO_USERS.find((u) => u.email === email).password;
const login = (email, password) => request(app).post('/api/v1/auth/login').send({ email, password });

let a;

beforeAll(async () => {
  a = await createCompanyAdmin('seedDemo');
});

describe('demo logins', () => {
  it('gives every login its own password and has no "Demo Company Admin"', () => {
    expect(new Set(DEMO_USERS.map((u) => u.password)).size).toBe(DEMO_USERS.length);
    expect(DEMO_USERS.map((u) => u.name)).not.toContain('Demo Company Admin');
    expect(DEMO_USERS.every((u) => /^[a-z]+@estate.local$/.test(u.email) && !u.name.startsWith('Demo'))).toBe(true); // named like admin@estate.local
    expect(DEMO_USERS.map((u) => u.roleKey)).toEqual(['super_admin', 'sales_manager', 'property_manager', 'sales_agent', 'telecaller']);
  });

  it('creates every login, which can sign in with its password, and is safe to repeat', async () => {
    const first = await upsertDemoUsers(a.company);
    expect(first.every((r) => r.result === 'created')).toBe(true);
    const again = await upsertDemoUsers(a.company);
    expect(again.every((r) => r.result === 'updated')).toBe(true);
    expect(await User.countDocuments({ companyId: a.company._id, email: { $in: DEMO_USERS.map((u) => u.email) } })).toBe(DEMO_USERS.length);
    for (const u of DEMO_USERS) expect((await login(u.email, u.password)).status, u.email).toBe(200);
    expect((await login(DEMO_USERS[0].email, 'wrong')).status).toBe(401);
  });

  it('renames a login seeded under its old demo.* address instead of making a second person', async () => {
    const role = a.role;
    const old = await User.create({ companyId: a.company._id, name: 'Demo Telecaller', email: 'demo.telecaller@estate.local', passwordHash: 'old', roleId: role._id, status: 'active' });
    await User.deleteOne({ companyId: a.company._id, email: 'telecaller@estate.local' });
    await upsertDemoUsers(a.company);
    const renamed = await User.findById(old._id);
    expect(renamed).toMatchObject({ email: 'telecaller@estate.local', name: 'Telecaller' });
    expect(await User.countDocuments({ email: 'demo.telecaller@estate.local' })).toBe(0);
    expect((await login('telecaller@estate.local', passwordOf('telecaller@estate.local'))).status).toBe(200);
    expect((await login('demo.telecaller@estate.local', passwordOf('telecaller@estate.local'))).status).toBe(401);
  });

  it('removes the retired login, or switches it off when it already owns leads', async () => {
    const retired = RETIRED_DEMO_EMAILS[0];
    const make = (email) => User.create({ companyId: a.company._id, name: 'Demo Company Admin', email, passwordHash: 'x', roleId: a.role._id, status: 'active' });
    await make(retired);
    expect((await removeRetiredDemoUsers(a.company))[0]).toMatchObject({ email: retired, result: 'removed' });
    expect(await User.exists({ email: retired })).toBeNull();

    const owner = await make(retired);
    await Lead.collection.insertOne({ companyId: a.company._id, ownerId: owner._id, name: 'Kept', stageCategory: 'open' });
    expect((await removeRetiredDemoUsers(a.company))[0].result).toMatch(/switched off/);
    expect((await User.findById(owner._id)).status).toBe('inactive');
    expect((await removeRetiredDemoUsers(a.company))[0].result).toMatch(/switched off/); // repeating changes nothing
  });
});
