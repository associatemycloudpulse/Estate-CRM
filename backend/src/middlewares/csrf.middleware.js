// CSRF protection for the requests that are authenticated by a cookie alone: POST /auth/refresh and POST /auth/logout.
// Every other protected route uses the Bearer access token from memory, which a forged cross-site request cannot attach.
//
// Two checks, both required when a refresh cookie is present:
//   1. Origin: when the browser sends one, it must be on the CORS allow-list (CORS_ORIGIN).
//   2. Double submit: the X-CSRF-Token header must equal the readable estate_csrf cookie set at sign-in. Another site can make
//      the browser send the cookie but cannot read it, so it cannot produce the header.
import { isOriginAllowed } from '../config/cors.js';
import { getCsrfCookieName, getRefreshCookieName } from '../modules/auth/refresh-token.service.js';
import { AppError } from '../utils/AppError.js';
import { safeEqual } from '../utils/secrets.js';

const refused = (message) => new AppError(message, { status: 403, code: 'CSRF_INVALID' });

export function requireCsrf(req, res, next) {
  // Without a refresh cookie there is nothing a forged request could act on.
  if (!req.cookies?.[getRefreshCookieName()]) return next();
  const origin = req.get('origin');
  if (origin && !isOriginAllowed(origin)) return next(refused('Request origin is not allowed'));
  const header = req.get('x-csrf-token');
  const cookie = req.cookies?.[getCsrfCookieName()];
  if (!header || !cookie || !safeEqual(header, cookie)) return next(refused('Missing or invalid CSRF token'));
  return next();
}
