import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createCompanyAdmin } from './helpers/factories.js';

const app = createApp();
let admin;

beforeAll(async () => {
  admin = await createCompanyAdmin('auth');
});

describe('GET /api/v1/health', () => {
  it('returns ok', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.data.ok).toBe(true);
  });
});

describe('auth flow', () => {
  it('rejects wrong password', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: admin.email, password: 'wrong-password' });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
  });

  it('logs in, reads /me, and rejects /me without a token', async () => {
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: admin.email, password: admin.password });
    expect(login.status).toBe(200);
    const token = login.body.data.accessToken;
    expect(token).toBeTruthy();
    expect(login.headers['set-cookie']?.some((c) => c.startsWith('estate_refresh='))).toBe(true);

    const me = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`);
    expect(me.status).toBe(200);
    expect(me.body.data.user.email).toBe(admin.email);

    const anon = await request(app).get('/api/v1/auth/me');
    expect(anon.status).toBe(401);
  });

  it('unknown route returns 404', async () => {
    const res = await request(app).get('/api/v1/nope');
    expect(res.status).toBe(404);
  });
});
