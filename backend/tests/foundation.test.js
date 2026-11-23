// Backend foundation: environment validation, CORS allowlist, request logging, health probes, graceful shutdown.
import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { isOriginAllowed } from '../src/config/cors.js';
import { DEV_DEFAULTS, parseEnv } from '../src/config/env.schema.js';
import { createRequestLogger } from '../src/middlewares/request-logger.middleware.js';
import * as health from '../src/modules/health/health.service.js';
import { createShutdown } from '../src/utils/shutdown.js';

const SECRET = 'x'.repeat(40);
const prod = (over = {}) => ({
  NODE_ENV: 'production',
  MONGODB_URI: 'mongodb+srv://u:p@cluster.example.net/db',
  JWT_ACCESS_SECRET: `${SECRET}a`,
  JWT_REFRESH_SECRET: `${SECRET}b`,
  INTEGRATION_SECRET: `${SECRET}c`,
  COOKIE_SECURE: 'true',
  CORS_ORIGIN: 'https://crm.example.com',
  ...over,
});

describe('environment validation', () => {
  it('accepts an empty environment in development using the development defaults', () => {
    const env = parseEnv({});
    expect(env).toMatchObject({ NODE_ENV: 'development', PORT: 5000, MONGODB_URI: DEV_DEFAULTS.MONGODB_URI, JWT_ACCESS_TTL: '15m', COOKIE_SECURE: false });
    expect(env.CORS_ORIGIN).toEqual(['http://localhost:5173']);
  });

  it('converts text values to numbers and booleans', () => {
    const env = parseEnv({ PORT: '8080', COOKIE_SECURE: 'true', RATE_LIMIT_API_MAX: '50', JWT_REFRESH_TTL_DAYS: '30' });
    expect(env).toMatchObject({ PORT: 8080, COOKIE_SECURE: true, RATE_LIMIT_API_MAX: 50, JWT_REFRESH_TTL_DAYS: 30 });
  });

  it('treats blank values as unset', () => {
    expect(parseEnv({ PORT: '', CORS_ORIGIN: '  ', JWT_ACCESS_SECRET: '' }).PORT).toBe(5000);
  });

  it('reports every problem at once, not just the first', () => {
    let message = '';
    try {
      parseEnv({ PORT: '99999', MONGODB_URI: 'http://nope', JWT_ACCESS_SECRET: 'short', JWT_ACCESS_TTL: 'soon', COOKIE_SECURE: 'yes' });
    } catch (error) {
      message = error.message;
    }
    for (const part of ['PORT', 'MONGODB_URI must start with', 'JWT_ACCESS_SECRET must be at least 32', 'JWT_ACCESS_TTL must look like', 'COOKIE_SECURE']) expect(message).toContain(part);
    expect(message.startsWith('Invalid environment configuration:')).toBe(true);
  });

  it.each([
    ['port zero', { PORT: '0' }],
    ['port not a number', { PORT: 'abc' }],
    ['fractional port', { PORT: '80.5' }],
    ['mongo scheme', { MONGODB_URI: 'postgres://x' }],
    ['short refresh secret', { JWT_REFRESH_SECRET: 'a'.repeat(31) }],
    ['short integration secret', { INTEGRATION_SECRET: 'short' }],
    ['bad node env', { NODE_ENV: 'staging' }],
    ['bad ttl', { JWT_ACCESS_TTL: '15' }],
    ['bad seed email', { SEED_ADMIN_EMAIL: 'not-an-email' }],
    ['bad slug', { SEED_COMPANY_SLUG: 'Has Spaces' }],
    ['zero rate limit', { RATE_LIMIT_API_MAX: '0' }],
    ['job interval too small', { FOLLOWUP_JOB_INTERVAL_MS: '10' }],
  ])('rejects %s', (_name, source) => {
    expect(() => parseEnv(source)).toThrow(/Invalid environment configuration/);
  });

  it('parses a comma-separated CORS allowlist', () => {
    expect(parseEnv({ CORS_ORIGIN: 'https://a.example.com, http://localhost:5173 ,https://b.example.com:8443' }).CORS_ORIGIN).toEqual([
      'https://a.example.com',
      'http://localhost:5173',
      'https://b.example.com:8443',
    ]);
  });

  it.each(['https://crm.example.com/', 'https://crm.example.com/app', 'ftp://x.example.com', 'crm.example.com', '*'])('rejects the CORS origin %s', (origin) => {
    expect(() => parseEnv({ CORS_ORIGIN: origin })).toThrow(/CORS_ORIGIN has an invalid origin/);
  });

  describe('production', () => {
    it('accepts a complete, safe configuration', () => {
      expect(parseEnv(prod())).toMatchObject({ NODE_ENV: 'production', COOKIE_SECURE: true });
    });

    it('refuses missing secrets, because the development defaults are public', () => {
      const source = prod();
      delete source.JWT_ACCESS_SECRET;
      delete source.MONGODB_URI;
      expect(() => parseEnv(source)).toThrow(/JWT_ACCESS_SECRET: must be set in production/);
      expect(() => parseEnv(source)).toThrow(/MONGODB_URI: must be set in production/);
    });

    it('refuses the development defaults even when set explicitly', () => {
      expect(() => parseEnv(prod({ JWT_REFRESH_SECRET: DEV_DEFAULTS.JWT_REFRESH_SECRET }))).toThrow(/JWT_REFRESH_SECRET: must not be the development default/);
    });

    it('refuses "change-me" placeholders, reused secrets and the public seed password', () => {
      expect(() => parseEnv(prod({ JWT_ACCESS_SECRET: 'change-me-access-secret-min-32-chars' }))).toThrow(/JWT_ACCESS_SECRET: must not be the development default/);
      expect(() => parseEnv(prod({ JWT_REFRESH_SECRET: prod().JWT_ACCESS_SECRET }))).toThrow(/must all be different/);
      expect(() => parseEnv(prod({ SEED_ADMIN_PASSWORD: 'Admin@12345' }))).toThrow(/SEED_ADMIN_PASSWORD/);
    });

    it('refuses insecure cookies and a disabled rate limiter', () => {
      expect(() => parseEnv(prod({ COOKIE_SECURE: 'false' }))).toThrow(/COOKIE_SECURE: must be true in production/);
      expect(() => parseEnv(prod({ RATE_LIMIT_DISABLED: 'true' }))).toThrow(/RATE_LIMIT_DISABLED/);
    });
  });
});

describe('CORS allowlist', () => {
  const allowed = ['https://crm.example.com', 'http://localhost:5173'];

  it('allows listed origins and requests without an Origin header', () => {
    expect(isOriginAllowed('https://crm.example.com', allowed)).toBe(true);
    expect(isOriginAllowed(undefined, allowed)).toBe(true);
  });

  it('rejects everything else, including near-misses', () => {
    for (const origin of ['https://evil.example.com', 'https://crm.example.com.evil.com', 'http://crm.example.com', 'https://crm.example.com:444', 'null']) {
      expect(isOriginAllowed(origin, allowed)).toBe(false);
    }
  });

  it('sends CORS headers only to an allowed browser origin', async () => {
    const app = createApp();
    const ok = await request(app).get('/api/v1/health').set('Origin', 'http://localhost:5173');
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(ok.headers['access-control-allow-credentials']).toBe('true');
    const bad = await request(app).get('/api/v1/health').set('Origin', 'https://evil.example.com');
    expect(bad.status).toBe(200); // the server still answers; the browser is what blocks the response
    expect(bad.headers['access-control-allow-origin']).toBeUndefined();
    expect((await request(app).get('/api/v1/health')).headers['access-control-allow-origin']).toBeUndefined();
  });

  it('answers a preflight only for allowed origins', async () => {
    const app = createApp();
    const pre = await request(app).options('/api/v1/leads').set('Origin', 'http://localhost:5173').set('Access-Control-Request-Method', 'POST');
    expect(pre.status).toBe(204);
    expect(pre.headers['access-control-allow-methods']).toContain('POST');
    const bad = await request(app).options('/api/v1/leads').set('Origin', 'https://evil.example.com').set('Access-Control-Request-Method', 'POST');
    expect(bad.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('request logger', () => {
  const makeApp = (log) => {
    const app = express();
    app.use((req, res, next) => {
      req.id = 'req-12345678';
      next();
    });
    app.use(createRequestLogger({ log }));
    app.get('/api/v1/ok', (req, res) => res.json({}));
    app.get('/api/v1/missing', (req, res) => res.status(404).json({}));
    app.get('/api/v1/boom', (req, res) => res.status(500).json({}));
    app.get('/api/v1/health', (req, res) => res.json({}));
    app.get('/api/v1/health/db', (req, res) => res.json({}));
    app.get('/api/v1/whoami', (req, res) => {
      req.user = { _id: 'user-1' };
      res.json({});
    });
    return app;
  };
  const sink = () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() });

  it('logs one info line with method, path, status, time and request id', async () => {
    const log = sink();
    await request(makeApp(log)).get('/api/v1/ok');
    expect(log.info).toHaveBeenCalledTimes(1);
    expect(log.info.mock.calls[0][0]).toMatch(/^GET \/api\/v1\/ok 200 \d+ms rid=req-12345678$/);
  });

  it('never logs the query string', async () => {
    const log = sink();
    await request(makeApp(log)).get('/api/v1/ok?token=SECRET&email=a@b.com');
    expect(log.info.mock.calls[0][0]).not.toContain('SECRET');
    expect(log.info.mock.calls[0][0]).toContain('GET /api/v1/ok 200');
  });

  it('uses warn for 4xx and error for 5xx', async () => {
    const log = sink();
    const app = makeApp(log);
    await request(app).get('/api/v1/missing');
    await request(app).get('/api/v1/boom');
    expect(log.warn.mock.calls[0][0]).toContain('404');
    expect(log.error.mock.calls[0][0]).toContain('500');
  });

  it('includes the signed-in user id when there is one', async () => {
    const log = sink();
    await request(makeApp(log)).get('/api/v1/whoami');
    expect(log.info.mock.calls[0][0]).toMatch(/ user=user-1$/);
  });

  it('skips health probes', async () => {
    const log = sink();
    const app = makeApp(log);
    await request(app).get('/api/v1/health');
    await request(app).get('/api/v1/health/db');
    expect(log.info).not.toHaveBeenCalled();
  });

  it('is silent when the application runs under test', async () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});
    await request(createApp()).get('/api/v1/health');
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });
});

describe('health endpoints', () => {
  it('GET /health answers without touching the database', async () => {
    const res = await request(createApp()).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ ok: true, service: 'estate-crm-backend' });
    expect(res.body.data.uptimeSeconds).toBeGreaterThanOrEqual(0);
    expect(new Date(res.body.data.time).toString()).not.toBe('Invalid Date');
  });

  it('GET /health/db pings Mongo and reports the latency, without the connection string', async () => {
    const res = await request(createApp()).get('/api/v1/health/db');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ ok: true, state: 'connected' });
    expect(res.body.data.latencyMs).toBeGreaterThanOrEqual(0);
    expect(JSON.stringify(res.body)).not.toMatch(/mongodb|127\.0\.0\.1|localhost/i);
  });

  const fake = (readyState, ping) => ({ readyState, name: 'db', db: { admin: () => ({ ping }) } });

  it('reports down (not an error) when the database is not connected', async () => {
    expect(await health.database({ connection: fake(0, vi.fn()) })).toEqual({ ok: false, state: 'disconnected' });
    expect(await health.database({ connection: fake(2, vi.fn()) })).toEqual({ ok: false, state: 'connecting' });
  });

  it('reports down when the ping fails or does not answer in time', async () => {
    expect(await health.database({ connection: fake(1, () => Promise.reject(new Error('network down'))) })).toMatchObject({ ok: false, error: 'network down' });
    const slow = await health.database({ connection: fake(1, () => new Promise(() => {})), timeoutMs: 30 });
    expect(slow).toMatchObject({ ok: false, error: 'ping timed out' });
  });

  it('GET /health/db returns 503 when the database is down', async () => {
    const mongoose = (await import('mongoose')).default;
    // readyState is a getter on the connection; report it as disconnected for this one request.
    const spy = vi.spyOn(mongoose.connection, 'readyState', 'get').mockReturnValue(0);
    const res = await request(createApp()).get('/api/v1/health/db');
    spy.mockRestore();
    expect(res.status).toBe(503);
    expect(res.body.data).toEqual({ ok: false, state: 'disconnected' });
  });
});

describe('graceful shutdown', () => {
  const setup = (over = {}) => {
    const order = [];
    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const server = {
      close: vi.fn((cb) => {
        order.push('server');
        cb();
      }),
      closeIdleConnections: vi.fn(),
      closeAllConnections: vi.fn(),
    };
    const exit = vi.fn();
    const shutdown = createShutdown({
      server,
      stopJobs: vi.fn(() => order.push('jobs')),
      closeRealtime: vi.fn(async () => order.push('realtime')),
      closeDb: vi.fn(async () => order.push('db')),
      log,
      exit,
      timeoutMs: 50,
      ...over,
    });
    return { shutdown, order, server, exit, log };
  };

  it('stops jobs, then the server, Socket.IO and the database, and exits 0', async () => {
    const { shutdown, order, exit, server } = setup();
    await shutdown('SIGTERM');
    expect(order).toEqual(['jobs', 'server', 'realtime', 'db']);
    expect(server.closeIdleConnections).toHaveBeenCalled();
    expect(exit).toHaveBeenCalledWith(0);
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it('treats an already-closed server (closed by Socket.IO) as success', async () => {
    const { shutdown, exit, log } = setup({
      server: { close: (cb) => cb(Object.assign(new Error('not running'), { code: 'ERR_SERVER_NOT_RUNNING' })), closeIdleConnections: vi.fn() },
    });
    await shutdown('SIGINT');
    expect(exit).toHaveBeenCalledWith(0);
    expect(log.error).not.toHaveBeenCalled();
  });

  it('exits 1 when closing the database fails', async () => {
    const { shutdown, exit, log } = setup({ closeDb: vi.fn(async () => { throw new Error('mongo gone'); }) });
    await shutdown('SIGTERM');
    expect(exit).toHaveBeenCalledWith(1);
    expect(log.error).toHaveBeenCalled();
  });

  it('forces the exit when something keeps the server open past the timeout', async () => {
    const { shutdown, exit, server } = setup({ server: { close: () => {}, closeIdleConnections: vi.fn(), closeAllConnections: vi.fn() } });
    shutdown('SIGTERM');
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(exit).toHaveBeenCalledWith(1);
    expect(exit).not.toHaveBeenCalledWith(0);
    expect(server).toBeDefined();
  });

  it('runs once for repeated signals, and a second signal exits immediately', async () => {
    const { shutdown, order, exit } = setup();
    const first = shutdown('SIGTERM');
    shutdown('SIGINT');
    await first;
    expect(order.filter((x) => x === 'jobs')).toHaveLength(1);
    expect(exit).toHaveBeenCalledWith(1); // the impatient second signal
  });
});

describe('cookie SameSite (admin and API on different sites)', () => {
  it('defaults to lax, accepts none only with Secure cookies, and refuses other values', () => {
    expect(parseEnv({}).COOKIE_SAMESITE).toBe('lax');
    expect(parseEnv({ COOKIE_SAMESITE: 'none', COOKIE_SECURE: 'true' }).COOKIE_SAMESITE).toBe('none');
    expect(() => parseEnv({ COOKIE_SAMESITE: 'none' })).toThrow(/COOKIE_SAMESITE=none needs COOKIE_SECURE=true/);
    expect(() => parseEnv({ COOKIE_SAMESITE: 'strict' })).toThrow(/COOKIE_SAMESITE/);
  });
});
