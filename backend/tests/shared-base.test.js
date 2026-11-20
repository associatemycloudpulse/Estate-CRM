import express from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../src/app.js';
import { hasAnyPermission, hasPermission } from '../src/helpers/permissions.helper.js';
import { errorHandler } from '../src/middlewares/error.middleware.js';
import { requireAnyPermission, requirePermission } from '../src/middlewares/permission.middleware.js';
import { createLimiter } from '../src/middlewares/rate-limit.middleware.js';
import { requestId } from '../src/middlewares/request-id.middleware.js';
import { validate } from '../src/middlewares/validate.middleware.js';
import { AuditLog } from '../src/modules/audit-logs/audit-log.model.js';
import { Company } from '../src/modules/companies/company.model.js';
import { diffChanges, redact, writeAudit } from '../src/modules/audit-logs/audit.service.js';
import { buildSearchFilter, buildSort, escapeRegex, paginate, paginationQuerySchema } from '../src/utils/pagination.js';
import { createCompanyAdmin } from './helpers/factories.js';

function miniApp(setup) {
  const app = express();
  app.use(express.json());
  app.use(requestId);
  setup(app);
  app.use(errorHandler);
  return app;
}

describe('security headers + request id', () => {
  const app = createApp();

  it('sets helmet headers and hides x-powered-by', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('generates a request id and reuses a valid inbound one', async () => {
    const a = await request(app).get('/api/v1/health');
    expect(a.headers['x-request-id']).toMatch(/[0-9a-f-]{36}/);
    const b = await request(app).get('/api/v1/health').set('X-Request-Id', 'client-req-12345');
    expect(b.headers['x-request-id']).toBe('client-req-12345');
    const c = await request(app).get('/api/v1/health').set('X-Request-Id', 'bad id!');
    expect(c.headers['x-request-id']).not.toBe('bad id!');
  });

  it('includes requestId in error responses', async () => {
    const res = await request(app).get('/api/v1/missing');
    expect(res.status).toBe(404);
    expect(res.body.requestId).toBe(res.headers['x-request-id']);
  });
});

describe('rate limiter', () => {
  it('returns 429 after the limit is exceeded', async () => {
    const limiter = createLimiter({
      windowMs: 60_000,
      limit: 2,
      code: 'RATE_LIMITED',
      message: 'slow down',
      disabled: () => false,
    });
    const app = miniApp((a) => a.get('/x', limiter, (req, res) => res.json({ ok: true })));
    expect((await request(app).get('/x')).status).toBe(200);
    expect((await request(app).get('/x')).status).toBe(200);
    const blocked = await request(app).get('/x');
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe('RATE_LIMITED');
  });
});

describe('validate middleware', () => {
  const app = miniApp((a) => {
    a.post(
      '/items/:id',
      validate({
        params: z.object({ id: z.string().regex(/^\d+$/) }),
        query: paginationQuerySchema,
        body: z.object({ name: z.string().min(2) }),
      }),
      (req, res) => res.json(req.validated),
    );
  });

  it('coerces and strips valid input', async () => {
    const res = await request(app).post('/items/5?page=2&limit=10').send({ name: 'Ab', extra: 'x' });
    expect(res.status).toBe(200);
    expect(res.body.query).toMatchObject({ page: 2, limit: 10 });
    expect(res.body.body).toEqual({ name: 'Ab' });
  });

  it('returns 422 with per-field details', async () => {
    const res = await request(app).post('/items/abc?limit=9999').send({ name: 'A' });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    const paths = res.body.details.map((d) => `${d.in}.${d.path}`);
    expect(paths).toEqual(expect.arrayContaining(['params.id', 'query.limit', 'body.name']));
  });
});

describe('permissions', () => {
  it('helper supports exact, namespace wildcard and global wildcard', () => {
    expect(hasPermission(['lead:view'], 'lead:view')).toBe(true);
    expect(hasPermission(['lead:*'], 'lead:delete')).toBe(true);
    expect(hasPermission(['*'], 'anything:else')).toBe(true);
    expect(hasPermission(['lead:view'], 'lead:update')).toBe(false);
    expect(hasAnyPermission(['a:x'], ['b:y', 'a:x'])).toBe(true);
  });

  function appWith(permissions, user = { id: 'u1' }) {
    return miniApp((a) => {
      a.use((req, res, next) => {
        req.user = user;
        req.permissions = permissions;
        next();
      });
      a.get('/all', requirePermission('lead:view', 'lead:update'), (req, res) => res.json({ ok: true }));
      a.get('/any', requireAnyPermission('lead:view', 'report:view'), (req, res) => res.json({ ok: true }));
    });
  }

  it('requirePermission needs every key', async () => {
    expect((await request(appWith(['lead:view'])).get('/all')).status).toBe(403);
    expect((await request(appWith(['lead:view', 'lead:update'])).get('/all')).status).toBe(200);
    expect((await request(appWith(['lead:*'])).get('/all')).status).toBe(200);
  });

  it('requireAnyPermission needs one key', async () => {
    expect((await request(appWith(['report:view'])).get('/any')).status).toBe(200);
    const denied = await request(appWith(['user:view'])).get('/any');
    expect(denied.status).toBe(403);
    expect(denied.body.code).toBe('FORBIDDEN');
  });

  it('returns 401 when unauthenticated', async () => {
    expect((await request(appWith([], null)).get('/all')).status).toBe(401);
  });
});

describe('pagination helpers', () => {
  it('escapes regex and builds safe search', () => {
    expect(escapeRegex('a.b*c')).toBe('a\\.b\\*c');
    expect(buildSearchFilter('x', ['name', 'email']).$or).toHaveLength(2);
    expect(buildSearchFilter('', ['name'])).toEqual({});
  });

  it('whitelists sort fields', () => {
    expect(buildSort('-createdAt,name', ['createdAt', 'name'])).toEqual({ createdAt: -1, name: 1 });
    expect(buildSort('passwordHash', ['name'])).toEqual({ createdAt: -1 });
  });

  it('paginates with meta and clamps limit', async () => {
    const { company } = await createCompanyAdmin('page');
    await Company.insertMany(
      Array.from({ length: 5 }, (_, i) => ({ name: `Paged Co ${i}`, slug: `paged-co-${i}`, status: 'active' })),
    );
    const first = await paginate(Company, { slug: /^paged-co-/ }, { page: 1, limit: 2, sort: { slug: 1 } });
    expect(first.data).toHaveLength(2);
    expect(first.meta).toMatchObject({ page: 1, limit: 2, total: 5, totalPages: 3, hasNext: true, hasPrev: false });
    const last = await paginate(Company, { slug: /^paged-co-/ }, { page: 3, limit: 2, sort: { slug: 1 } });
    expect(last.data).toHaveLength(1);
    expect(last.meta.hasNext).toBe(false);
    const clamped = await paginate(Company, {}, { limit: 100000 });
    expect(clamped.meta.limit).toBe(100);
    expect(company).toBeTruthy();
  });
});

describe('audit log', () => {
  let admin;
  beforeAll(async () => {
    admin = await createCompanyAdmin('audit');
  });

  it('redacts secrets and diffs only changed fields', () => {
    expect(redact({ name: 'A', passwordHash: 'x', nested: { apiKey: 'k' } })).toEqual({
      name: 'A',
      passwordHash: '[REDACTED]',
      nested: { apiKey: '[REDACTED]' },
    });
    expect(diffChanges({ a: 1, b: 2 }, { a: 1, b: 3 })).toEqual({ before: { b: 2 }, after: { b: 3 } });
  });

  it('writes an entry with actor, company, request context and diff', async () => {
    const req = { id: 'req-12345678', ip: '1.2.3.4', headers: { 'user-agent': 'vitest' }, user: admin.user, companyId: admin.company._id };
    const entry = await writeAudit({
      req,
      action: 'lead.update',
      entityType: 'Lead',
      entityId: 'abc',
      before: { stage: 'new', token: 't' },
      after: { stage: 'contacted', token: 't2' },
    });
    expect(entry.actorId.toString()).toBe(admin.user._id.toString());
    expect(entry.companyId.toString()).toBe(admin.company._id.toString());
    expect(entry.requestId).toBe('req-12345678');
    expect(entry.changes.after.stage).toBe('contacted');
    expect(entry.changes.after.token).toBe('[REDACTED]');
  });

  it('is append-only', async () => {
    const entry = await writeAudit({ companyId: admin.company._id, action: 'test.immutable' });
    await expect(AuditLog.updateOne({ _id: entry._id }, { action: 'x' })).rejects.toThrow(/immutable/);
    await expect(AuditLog.deleteMany({ _id: entry._id })).rejects.toThrow(/immutable/);
    entry.action = 'changed';
    await expect(entry.save()).rejects.toThrow(/immutable/);
    expect(await AuditLog.countDocuments({ _id: entry._id })).toBe(1);
  });

  it('swallows failures by default and throws in strict mode', async () => {
    await expect(writeAudit({ companyId: new mongoose.Types.ObjectId() })).resolves.toBeNull(); // missing action
    await expect(writeAudit({ strict: true })).rejects.toThrow();
  });
});
