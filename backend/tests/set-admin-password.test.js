import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { setAdminPassword } from '../src/scripts/set-admin-password.js';
import { setEnvValue } from '../src/utils/env-file.js';
import { createCompanyAdmin, loginAs } from './helpers/factories.js';

const app = createApp();

describe('setEnvValue (.env editing)', () => {
  const sample = '# comment\nPORT=5000\nSEED_ADMIN_PASSWORD=old-one\nSEED_ADMIN_NAME=Estate Admin\n';

  it('replaces only the one line and keeps comments and the other settings exactly as they were', () => {
    expect(setEnvValue(sample, 'SEED_ADMIN_PASSWORD', 'N3w-Passw0rd')).toBe('# comment\nPORT=5000\nSEED_ADMIN_PASSWORD=N3w-Passw0rd\nSEED_ADMIN_NAME=Estate Admin\n');
  });

  it('adds the key when it is missing, and keeps Windows line endings', () => {
    expect(setEnvValue('PORT=5000\n', 'SEED_ADMIN_PASSWORD', 'abc12345')).toBe('PORT=5000\nSEED_ADMIN_PASSWORD=abc12345\n');
    expect(setEnvValue('PORT=5000', 'SEED_ADMIN_PASSWORD', 'abc12345')).toBe('PORT=5000\nSEED_ADMIN_PASSWORD=abc12345\n');
    expect(setEnvValue('A=1\r\nSEED_ADMIN_PASSWORD=x\r\n', 'SEED_ADMIN_PASSWORD', 'abc12345')).toBe('A=1\r\nSEED_ADMIN_PASSWORD=abc12345\r\n');
  });

  it('quotes a value that dotenv would otherwise misread (space, #, $) and refuses one it cannot store', () => {
    expect(setEnvValue('', 'K', 'a b#c$1')).toBe("K='a b#c$1'\n");
    expect(() => setEnvValue('', 'K', "it's 1 a")).toThrow(/single quote/);
    expect(() => setEnvValue('', 'K', 'a\nb')).toThrow(/line break/);
  });

  it('does not touch a longer key that merely starts with the same letters', () => {
    expect(setEnvValue('SEED_ADMIN_PASSWORD_HINT=x\n', 'SEED_ADMIN_PASSWORD', 'abc12345')).toBe('SEED_ADMIN_PASSWORD_HINT=x\nSEED_ADMIN_PASSWORD=abc12345\n');
  });
});

describe('setAdminPassword (database)', () => {
  let c;
  let slug;
  beforeAll(async () => {
    c = await createCompanyAdmin('seedPw');
    slug = c.company.slug;
  });

  it('lets the admin sign in with the new password and not the old one', async () => {
    expect(await loginAs(app, c)).toBeTruthy(); // the old password works first
    expect(await setAdminPassword({ companySlug: slug, email: c.email, password: 'Brand-New-1' })).toBe(true);
    const oldLogin = await request(app).post('/api/v1/auth/login').send({ email: c.email, password: c.password });
    expect(oldLogin.status).toBe(401);
    const newLogin = await request(app).post('/api/v1/auth/login').send({ email: c.email, password: 'Brand-New-1' });
    expect(newLogin.status).toBe(200);
  });

  it('ends the admin’s open sessions so an old token stops working', async () => {
    const before = await request(app).post('/api/v1/auth/login').send({ email: c.email, password: 'Brand-New-1' });
    const token = before.body.data.accessToken;
    expect((await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).status).toBe(200);
    await new Promise((r) => setTimeout(r, 1100)); // tokens carry whole seconds
    await setAdminPassword({ companySlug: slug, email: c.email, password: 'Another-Pass-2' });
    expect((await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).status).toBe(401);
  });

  it('changes nothing and says so when the company or admin does not exist', async () => {
    expect(await setAdminPassword({ companySlug: 'no-such-company', email: c.email, password: 'Whatever-1' })).toBe(false);
    expect(await setAdminPassword({ companySlug: slug, email: 'nobody@test.local', password: 'Whatever-1' })).toBe(false);
    const still = await request(app).post('/api/v1/auth/login').send({ email: c.email, password: 'Another-Pass-2' });
    expect(still.status).toBe(200);
  });
});
