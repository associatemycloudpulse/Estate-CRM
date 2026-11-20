import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { env } from '../config/env.js';

export function createLimiter({ windowMs, limit, code, message, keyGenerator, disabled = () => env.rateLimit.disabled }) {
  return rateLimit({
    windowMs,
    limit,
    ...(keyGenerator ? { keyGenerator } : {}),
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: () => disabled(),
    handler: (req, res) => {
      res.status(429).json({ message, code, requestId: req.id });
    },
  });
}

/** Broad protection for every API call. */
export const apiLimiter = createLimiter({
  windowMs: env.rateLimit.windowMs,
  limit: env.rateLimit.apiMax,
  code: 'RATE_LIMITED',
  message: 'Too many requests. Please slow down.',
});

/** Strict limit for credential endpoints (login, forgot/reset password). */
export const authLimiter = createLimiter({
  windowMs: env.rateLimit.windowMs,
  limit: env.rateLimit.authMax,
  code: 'AUTH_RATE_LIMITED',
  message: 'Too many attempts. Try again later.',
});

/**
 * Sign-in attempts per email address AND client address. Keyed on both, so someone guessing one person's password is
 * stopped from their own address while the real owner, signing in from elsewhere, is never locked out by it.
 */
export const createLoginIdentityLimiter = (overrides = {}) =>
  createLimiter({
  windowMs: env.rateLimit.windowMs,
  limit: env.rateLimit.loginMax,
  code: 'LOGIN_RATE_LIMITED',
  message: 'Too many sign-in attempts. Please wait a few minutes and try again.',
  keyGenerator: (req) => `${ipKeyGenerator(req.ip)}|${String(req.body?.email ?? '').trim().toLowerCase().slice(0, 254)}`,
  ...overrides,
});

export const loginIdentityLimiter = createLoginIdentityLimiter();

/** Token refresh and logout come from the browser on its own schedule; this only stops a loop or a flood. */
export const refreshLimiter = createLimiter({
  windowMs: env.rateLimit.windowMs,
  limit: env.rateLimit.refreshMax,
  code: 'RATE_LIMITED',
  message: 'Too many requests. Please slow down.',
});

/** Strict per-IP limit for the public website enquiry form. */
export const enquiryLimiter = createLimiter({
  windowMs: env.rateLimit.windowMs,
  limit: env.rateLimit.enquiryMax,
  code: 'ENQUIRY_RATE_LIMITED',
  message: 'Too many enquiries from this connection. Please try again later.',
});
