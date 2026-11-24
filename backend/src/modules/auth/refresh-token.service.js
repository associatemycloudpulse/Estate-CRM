import { randomBytes, randomUUID } from 'node:crypto';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { signRefreshToken, verifyRefreshToken } from '../../config/jwt.js';
import { RefreshToken } from './refresh-token.model.js';
import { sha256 } from '../../utils/crypto.js';
import { AppError } from '../../utils/AppError.js';
import { describeDevice } from '../../utils/device.js';
import { checkSession, endSessions, startSession } from './auth-session.service.js';

const COOKIE_NAME = 'estate_refresh';
const CSRF_COOKIE_NAME = 'estate_csrf';

export function getRefreshCookieName() {
  return COOKIE_NAME;
}

export function getCsrfCookieName() {
  return CSRF_COOKIE_NAME;
}

/**
 * Cross-site deployments (admin and API on different sites, SameSite=None) use 'third-party' cookies. Chrome, Firefox and
 * Edge refuse those when the user blocks third-party cookies, but still accept a Partitioned one (CHIPS: the cookie is kept
 * per top-level site, so it can only be sent back to this API from this admin). Browsers that do not know the attribute
 * ignore it, and it is never added for same-site (Lax) deployments. The cookie library in use does not write the attribute,
 * so it is appended to the Set-Cookie line that was just added.
 */
function markPartitioned(res) {
  if (env.cookieSameSite !== 'none' || !env.cookieSecure || typeof res.getHeader !== 'function') return;
  const header = res.getHeader('Set-Cookie');
  if (!header) return;
  const lines = Array.isArray(header) ? [...header] : [String(header)];
  const last = lines.length - 1;
  if (!/;\s*partitioned/i.test(lines[last])) lines[last] += '; Partitioned';
  res.setHeader('Set-Cookie', lines);
}

const sessionEnded = (reason) =>
  new AppError('Your session has ended', { status: 401, code: 'SESSION_EXPIRED', details: { reason } });

/**
 * Sets the refresh cookie: HttpOnly (scripts cannot read it), Secure over HTTPS (forced on in production), SameSite=Lax,
 * and scoped to the auth routes. It lives no longer than the session's fixed end (`expiresAt`), so a browser that restores
 * it later (Chrome "continue where you left off") can only present a cookie the server will refuse once the session is over.
 */
export function setRefreshCookie(res, rawToken, { expiresAt }) {
  res.cookie(COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    path: '/api/v1/auth',
    maxAge: Math.max(expiresAt.getTime() - Date.now(), 0),
  });
  markPartitioned(res);
}

export function clearRefreshCookie(res) {
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    path: '/api/v1/auth',
  });
  markPartitioned(res);
}

/**
 * CSRF token (double submit). A readable cookie the admin echoes in the X-CSRF-Token header on the two requests that are
 * authenticated by the refresh cookie alone (refresh, logout). A page on another site cannot read this cookie, so it cannot
 * send the header.
 */
export function setCsrfCookie(res, { expiresAt }) {
  const token = randomBytes(32).toString('base64url');
  res.cookie(CSRF_COOKIE_NAME, token, {
    httpOnly: false,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    path: '/',
    maxAge: Math.max(expiresAt.getTime() - Date.now(), 0),
  });
  markPartitioned(res);
  return token; // also sent in the sign-in / refresh response, for an admin that cannot read this cookie (another site)
}

export function clearCsrfCookie(res) {
  res.clearCookie(CSRF_COOKIE_NAME, { httpOnly: false, secure: env.cookieSecure, sameSite: env.cookieSameSite, path: '/' });
  markPartitioned(res);
}

/**
 * Starts a new session: a brand-new session id (never taken from the request, so a planted id cannot be adopted), its
 * registry row, and the first refresh token. The session ends at the registry's fixed `absoluteExpiresAt`.
 */
export async function issueRefreshToken({ user, req }) {
  const familyId = randomUUID();
  const session = await startSession({ user, sessionId: familyId, req });
  const raw = signRefreshToken({
    sub: user._id.toString(),
    companyId: user.companyId.toString(),
    familyId,
    jti: randomUUID(),
    typ: 'refresh',
  });

  await RefreshToken.create({
    companyId: user.companyId,
    subjectType: 'user',
    subjectId: user._id,
    tokenHash: sha256(raw),
    familyId,
    userAgent: req.get('user-agent'),
    device: describeDevice(req.get('user-agent')),
    sessionStartedAt: session.createdAt,
    ip: req.ip,
    expiresAt: session.absoluteExpiresAt,
  });

  return { raw, familyId, expiresAt: session.absoluteExpiresAt };
}

export async function rotateRefreshToken(rawToken, req) {
  let payload;
  try {
    payload = verifyRefreshToken(rawToken);
  } catch {
    logger.warn({ event: 'auth.refresh.refused', reason: 'token_invalid' }, 'Refresh refused: token is invalid or expired');
    throw new AppError('Invalid refresh token', { status: 401, code: 'UNAUTHORIZED', details: { reason: 'token_invalid' } });
  }

  const tokenHash = sha256(rawToken);
  const known = await RefreshToken.findOne({ tokenHash });
  if (!known) {
    logger.warn({ event: 'auth.refresh.refused', reason: 'token_unknown' }, 'Refresh refused: no matching token record');
    throw new AppError('Refresh token revoked', { status: 401, code: 'UNAUTHORIZED', details: { reason: 'token_unknown' } });
  }

  // The session's own limits come first: an idle or over-age session is refused here even though its cookie is still valid
  // (a browser restoring cookies after a restart, a tab left open overnight). Refreshing never counts as activity.
  const verdict = await checkSession(known.familyId);
  if (!verdict.ok) {
    logger.warn({ event: 'auth.refresh.refused', reason: verdict.reason, sessionId: known.familyId }, 'Refresh refused: session has ended');
    throw sessionEnded(verdict.reason);
  }

  if (known.expiresAt.getTime() < Date.now()) throw sessionEnded('absolute');

  const raw = signRefreshToken({
    sub: payload.sub,
    companyId: payload.companyId,
    familyId: known.familyId,
    jti: randomUUID(),
    typ: 'refresh',
  });
  const nextHash = sha256(raw);

  // Claim the old token atomically: of two concurrent refreshes (or a refresh racing a revoke) only one wins.
  const claimed = await RefreshToken.findOneAndUpdate(
    { tokenHash, revokedAt: null },
    { $set: { revokedAt: new Date(), revokedReason: 'rotated', replacedByHash: nextHash } },
  );
  if (!claimed) {
    // A token that was rotated only moments ago is almost always the same person reloading before the new cookie arrived, not a
    // thief: give it a fresh token on the same session instead of ending it. The other successor simply goes unused.
    const current = await RefreshToken.findOne({ tokenHash }).select('revokedAt revokedReason familyId companyId subjectId sessionStartedAt createdAt').lean();
    const recent = current?.revokedReason === 'rotated' && current.revokedAt && Date.now() - current.revokedAt.getTime() <= env.session.refreshReuseGraceMs;
    if (recent) {
      logger.info({ event: 'auth.refresh.concurrent', sessionId: current.familyId }, 'Refresh raced a rotation; issued a successor within the grace window');
      const expiresAt = verdict.session.absoluteExpiresAt;
      await RefreshToken.create({
        companyId: current.companyId,
        subjectType: 'user',
        subjectId: current.subjectId,
        tokenHash: nextHash,
        familyId: current.familyId,
        userAgent: req.get('user-agent'),
        device: describeDevice(req.get('user-agent')),
        sessionStartedAt: current.sessionStartedAt ?? current.createdAt,
        ip: req.ip,
        expiresAt,
      });
      return { raw, userId: current.subjectId, companyId: current.companyId, familyId: current.familyId, expiresAt };
    }
    // Presenting an already-used token long after it was rotated means it may have been stolen: end the whole session.
    logger.warn(
      { event: 'auth.refresh.refused', reason: known.revokedReason === 'rotated' ? 'reuse_detected' : 'token_revoked', sessionId: known.familyId },
      'Refresh refused: token was already used or revoked',
    );
    if (known.revokedReason === 'rotated') {
      await endSessions({ sessionId: known.familyId, reason: 'reuse_detected' });
      await RefreshToken.updateMany({ familyId: known.familyId, revokedAt: null }, { $set: { revokedAt: new Date(), revokedReason: 'reuse_detected' } });
    }
    throw new AppError('Refresh token revoked', { status: 401, code: 'UNAUTHORIZED', details: { reason: 'token_revoked' } });
  }

  const expiresAt = verdict.session.absoluteExpiresAt; // rotation never extends the fixed session end
  await RefreshToken.create({
    companyId: claimed.companyId,
    subjectType: 'user',
    subjectId: claimed.subjectId,
    tokenHash: nextHash,
    familyId: claimed.familyId,
    userAgent: req.get('user-agent'),
    device: describeDevice(req.get('user-agent')),
    sessionStartedAt: claimed.sessionStartedAt ?? claimed.createdAt,
    ip: req.ip,
    expiresAt,
  });

  return { raw, userId: claimed.subjectId, companyId: claimed.companyId, familyId: claimed.familyId, expiresAt };
}

/** Ends the session that owns this refresh cookie (logout). Returns the session id, or null when the cookie is unknown. */
export async function revokeRefreshToken(rawToken, reason = 'logout') {
  if (!rawToken) return null;
  const tokenHash = sha256(rawToken);
  const token = await RefreshToken.findOne({ tokenHash }).select('familyId').lean();
  await RefreshToken.updateOne({ tokenHash, revokedAt: null }, { $set: { revokedAt: new Date(), revokedReason: reason } });
  if (!token) return null;
  await endSessions({ sessionId: token.familyId, reason });
  return token.familyId;
}

/** Ends every session for a user (deactivation, password change or reset, admin action). */
export async function revokeAllUserSessions(userId, reason = 'admin_revoke') {
  await endSessions({ userId, reason });
  // Also tokens of sessions that have no registry row yet (signed in before the registry existed).
  await RefreshToken.updateMany(
    { subjectType: 'user', subjectId: userId, revokedAt: null },
    { $set: { revokedAt: new Date(), revokedReason: reason } },
  );
}
