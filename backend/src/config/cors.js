import { env } from './env.js';

/**
 * Allowlist check shared by Express and Socket.IO. A request with no Origin header (curl, server-to-server,
 * same-origin) is allowed because CORS only protects browsers. A browser origin must be listed in CORS_ORIGIN;
 * anything else gets no CORS headers, so the browser blocks the response.
 */
export function isOriginAllowed(origin, allowed = env.corsOrigins) {
  return !origin || allowed.includes(origin);
}

export function originCallback(origin, callback) {
  callback(null, isOriginAllowed(origin));
}

export const corsOptions = {
  origin: originCallback,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id', 'X-CSRF-Token'],
  exposedHeaders: ['X-Request-Id'],
};
