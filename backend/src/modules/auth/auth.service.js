import bcrypt from 'bcryptjs';
import { signAccessToken } from '../../config/jwt.js';
import { Company } from '../companies/company.model.js';
import { Role } from '../roles/role.model.js';
import { User } from '../users/user.model.js';
import { resolveAccess } from '../super-admin/effective-access.js';
import { findLedTeams } from '../teams/team-access.js';
import { AppError } from '../../utils/AppError.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { recordLogin } from './sessions.service.js';
import { endSessions, touchActivity } from './auth-session.service.js';
import {
  clearCsrfCookie,
  clearRefreshCookie,
  issueRefreshToken,
  revokeRefreshToken,
  rotateRefreshToken,
  setCsrfCookie,
  setRefreshCookie,
  getRefreshCookieName,
  revokeAllUserSessions,
} from './refresh-token.service.js';

// Compared when the email is unknown, so a missing account takes as long to answer as a wrong password (no timing hint).
const DUMMY_HASH = bcrypt.hashSync('estate-crm-timing-equaliser', 12);

function buildAccessPayload(user, role, sid) {
  return {
    sid, // session id: lets the API reject this token as soon as its session is revoked
    sub: user._id.toString(),
    companyId: user.companyId.toString(),
    roleKey: role.key,
    typ: 'access',
  };
}

async function loadUserWithRole(userId) {
  const user = await User.findById(userId).populate('roleId');
  if (!user) throw new AppError('User not found', { status: 404, code: 'NOT_FOUND' });
  return user;
}

async function sessionResponse(user, role, accessToken, session, csrfToken) {
  const { permissions, access } = await resolveAccess(user, role);
  const ledTeams = await findLedTeams({ companyId: user.companyId, userId: user._id, access });
  return {
    data: {
      accessToken,
      // The same value as the estate_csrf cookie. A page on another site cannot read that cookie, so it keeps this copy and
      // echoes it in the X-CSRF-Token header; the API still requires the cookie to match, which only this browser can send.
      ...(csrfToken ? { csrfToken } : {}),
      user: user.toSafeJSON(),
      permissions,
      access,
      ledTeams, // teams this person leads (their `managerId`); empty for everyone else
      // Lets the admin explain the limits; the server enforces them regardless of what the browser does.
      ...(session ? { session: { idleTimeoutMinutes: env.session.idleMinutes, absoluteExpiresAt: session.expiresAt } } : {}),
    },
  };
}

const invalidCredentials = () => new AppError('Invalid email or password', { status: 401, code: 'INVALID_CREDENTIALS' });

export async function login({ email, password, req, res }) {
  const normalized = String(email || '').trim().toLowerCase();
  const user = await User.findOne({ email: normalized }).select('+passwordHash').populate('roleId');

  // The password is always checked first, against a dummy hash when the email is unknown, and every failure answers with the
  // same message. Nothing here tells a caller whether an address has an account, is inactive, or is suspended.
  const ok = await bcrypt.compare(String(password || ''), user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) {
    await recordLogin({ req, user, email: normalized, outcome: 'invalid_credentials' });
    if (user) {
      // Counted for the audit trail only. There is no per-account lock-out: that would let anyone who knows an email lock
      // its owner out. Guessing is slowed by the per-IP and per-email-and-IP rate limits instead.
      await User.updateOne({ _id: user._id }, { $inc: { failedLoginCount: 1 } });
      await writeAudit({ req, companyId: user.companyId, actor: user, action: 'auth.login_failed', entityType: 'User', entityId: user._id, summary: 'Failed login attempt' });
    }
    throw invalidCredentials();
  }

  // From here the caller has proved they know the password, so being told the account state is not a leak.
  if (user.status !== 'active') {
    await recordLogin({ req, user, outcome: 'inactive' });
    throw new AppError('Account is not active', { status: 403, code: 'INACTIVE' });
  }
  const company = await Company.findById(user.companyId);
  if (!company || company.status !== 'active') {
    await recordLogin({ req, user, outcome: 'company_suspended' });
    throw new AppError('Company is not active', { status: 403, code: 'COMPANY_SUSPENDED' });
  }

  const role = user.roleId;
  if (!role) throw new AppError('User role missing', { status: 500, code: 'ROLE_MISSING' });

  user.failedLoginCount = 0;
  user.lockedUntil = undefined;
  user.lastLoginAt = new Date();
  await user.save();

  // Session fixation: a session id is never taken from the request. Signing in always creates a new one, and whatever
  // session the browser still held is ended so it cannot linger beside the new one.
  await revokeRefreshToken(req.cookies?.[getRefreshCookieName()], 'replaced_by_login');

  const { raw: refreshRaw, familyId, expiresAt } = await issueRefreshToken({ user, req });
  const accessToken = signAccessToken(buildAccessPayload(user, role, familyId));
  setRefreshCookie(res, refreshRaw, { expiresAt });
  const csrfToken = setCsrfCookie(res, { expiresAt });
  await recordLogin({ req, user, outcome: 'ok' });
  await writeAudit({ req, companyId: user.companyId, actor: user, action: 'auth.login', entityType: 'User', entityId: user._id, summary: 'Signed in' });

  return sessionResponse(user, role, accessToken, { expiresAt }, csrfToken);
}

export async function refresh({ req, res }) {
  const raw = req.cookies?.[getRefreshCookieName()];
  if (!raw) {
    // The browser sent no cookie: it was never stored (third-party cookie blocking, wrong SameSite/Secure), expired, or cleared.
    logger.warn({ event: 'auth.refresh.refused', reason: 'cookie_missing', origin: req.get('origin') }, 'Refresh refused: no refresh cookie was sent');
    throw new AppError('Refresh token missing', { status: 401, code: 'UNAUTHORIZED', details: { reason: 'cookie_missing' } });
  }

  const rotated = await rotateRefreshToken(raw, req);
  const user = await loadUserWithRole(rotated.userId);
  if (user.status !== 'active') {
    logger.warn({ event: 'auth.refresh.refused', reason: 'account_inactive' }, 'Refresh refused: account is not active');
    throw new AppError('Account is not active', { status: 401, code: 'UNAUTHORIZED', details: { reason: 'account_inactive' } });
  }

  const role = user.roleId;
  const accessToken = signAccessToken(buildAccessPayload(user, role, rotated.familyId));
  setRefreshCookie(res, rotated.raw, { expiresAt: rotated.expiresAt });
  const csrfToken = setCsrfCookie(res, { expiresAt: rotated.expiresAt });
  return sessionResponse(user, role, accessToken, { expiresAt: rotated.expiresAt }, csrfToken);
}

export async function logout({ req, res }) {
  const raw = req.cookies?.[getRefreshCookieName()];
  await revokeRefreshToken(raw, 'logout');
  clearRefreshCookie(res);
  clearCsrfCookie(res);
  return { data: { ok: true } };
}

/** Signs the caller out of every device, this one included. */
export async function logoutAll({ req, res }) {
  const ended = await endSessions({ companyId: req.companyId, userId: req.user._id, reason: 'logout_all' });
  await revokeAllUserSessions(req.user._id, 'logout_all'); // also tokens of sessions that predate the registry
  clearRefreshCookie(res);
  clearCsrfCookie(res);
  await writeAudit({ req, action: 'auth.logout_all', entityType: 'User', entityId: req.user._id, summary: `Signed out of ${ended.length} device(s)` });
  return { data: { ended: ended.length } };
}

/**
 * Genuine user activity from the admin (clicks, typing, scrolling). The only thing besides signing in that moves the idle
 * clock. A session that is already over is refused by requireAuth before this runs, so a heartbeat can never revive one.
 */
export async function recordActivity({ req }) {
  const session = await touchActivity(req.sessionId);
  if (!session) throw new AppError('Your session has ended', { status: 401, code: 'SESSION_EXPIRED', details: { reason: 'idle' } });
  return {
    data: {
      idleExpiresAt: new Date(session.lastActivityAt.getTime() + env.session.idleMs),
      absoluteExpiresAt: session.absoluteExpiresAt,
    },
  };
}

export async function me({ user, permissions }) {
  const role = user.roleId?.key ? user.roleId : await Role.findById(user.roleId);
  const resolved = await resolveAccess(user, role);
  return {
    data: {
      user: user.toSafeJSON(),
      permissions: permissions ?? resolved.permissions,
      access: resolved.access,
      ledTeams: await findLedTeams({ companyId: user.companyId, userId: user._id, access: resolved.access }),
    },
  };
}

/** Lets a signed-in user edit their own name and phone. */
export async function updateProfile({ req, body }) {
  const user = await User.findById(req.user._id).populate('roleId');
  const before = { name: user.name, phone: user.phone ?? null };
  if (body.name !== undefined) user.name = body.name;
  if (body.phone !== undefined) {
    user.phone = body.phone ?? undefined;
    user.phoneNormalized = body.phone ? body.phone.replace(/\D/g, '') : undefined;
  }
  await user.save();
  await writeAudit({
    req,
    action: 'user.profile_update',
    entityType: 'User',
    entityId: user._id,
    summary: 'Updated own profile',
    before,
    after: { name: user.name, phone: user.phone ?? null },
  });
  return { user: user.toSafeJSON() };
}

/** Changes the caller's password after checking the current one, and ends every session. */
export async function changePassword({ req, body }) {
  const user = await User.findById(req.user._id).select('+passwordHash');
  const ok = await bcrypt.compare(body.currentPassword, user.passwordHash);
  if (!ok) {
    throw new AppError('Your current password is incorrect', {
      status: 422,
      code: 'VALIDATION_ERROR',
      details: [{ in: 'body', path: 'currentPassword', message: 'Your current password is incorrect' }],
    });
  }
  if (await bcrypt.compare(body.newPassword, user.passwordHash)) {
    throw new AppError('Choose a password you have not used just now', {
      status: 422,
      code: 'VALIDATION_ERROR',
      details: [{ in: 'body', path: 'newPassword', message: 'The new password must be different' }],
    });
  }
  user.passwordHash = await bcrypt.hash(body.newPassword, 12);
  user.passwordChangedAt = new Date();
  await user.save();
  await revokeAllUserSessions(user._id, 'password_changed');
  await writeAudit({
    req,
    action: 'user.password_change',
    entityType: 'User',
    entityId: user._id,
    summary: 'Changed own password',
  });
  return { ok: true, reauthenticate: true };
}
