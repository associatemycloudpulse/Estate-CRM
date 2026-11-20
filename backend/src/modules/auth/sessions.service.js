// Sessions (one per sign-in, kept in the AuthSession registry) and sign-in history.
// Used by /auth/sessions, /auth/login-history and the admin routes under /users/:id.
import { AppError } from '../../utils/AppError.js';
import { describeDevice } from '../../utils/device.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { checkSession, endSessions, listActiveSessions } from './auth-session.service.js';
import { LoginHistory } from './login-history.model.js';
import { RefreshToken } from './refresh-token.model.js';
import { sha256 } from '../../utils/crypto.js';

const notFound = () => new AppError('Session not found', { status: 404, code: 'NOT_FOUND' });

/** True while the session is signed in and inside both its idle and absolute limits. */
export async function isSessionAlive(sessionId) {
  return (await checkSession(sessionId)).ok;
}

/** Session id for a raw refresh cookie, or null. */
export async function currentFamilyId(req, cookieName) {
  const raw = req.cookies?.[cookieName];
  if (!raw) return null;
  const token = await RefreshToken.findOne({ tokenHash: sha256(raw) }).select('familyId').lean();
  return token?.familyId ?? null;
}

/** Active sessions of one user, newest sign-in first. `currentFamilyId` marks the caller's own session. */
export async function listSessions({ companyId, userId, currentFamilyId: current }) {
  const rows = await listActiveSessions({ companyId, userId });
  return rows.map((t) => ({
    id: t.sessionId,
    device: t.device || describeDevice(t.userAgent),
    ip: t.ip ?? null,
    signedInAt: t.createdAt,
    lastActiveAt: t.lastActivityAt, // genuine activity only: token refreshes and background polling do not move it
    expiresAt: t.absoluteExpiresAt, // the fixed end of this session
    current: Boolean(current) && t.sessionId === current,
  }));
}

/** Ends one session of `userId` at once. Throws 404 when the person has no such active session (never reveals others'). */
export async function revokeSession({ companyId, userId, sessionId, reason = 'session_revoked' }) {
  const ended = await endSessions({ companyId, userId, sessionId, reason });
  if (!ended.length) {
    // A session from before the registry existed has tokens but no row; end those too.
    const res = await RefreshToken.updateMany(
      { companyId, subjectType: 'user', subjectId: userId, familyId: sessionId, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: reason } },
    );
    if (!res.modifiedCount) throw notFound();
    return res.modifiedCount;
  }
  return ended.length;
}

/** Ends every session of `userId`, optionally keeping one. Returns the number of sessions ended. */
export async function revokeSessions({ companyId, userId, exceptSessionId, reason = 'session_revoked' }) {
  const ended = await endSessions({ companyId, userId, exceptSessionId, reason });
  const legacy = { companyId, subjectType: 'user', subjectId: userId, revokedAt: null };
  if (exceptSessionId) legacy.familyId = { $ne: exceptSessionId };
  await RefreshToken.updateMany(legacy, { $set: { revokedAt: new Date(), revokedReason: reason } });
  return ended.length;
}

/* ------------------------------------------------------------- sign-in history */

/** Records one sign-in attempt. Never throws: a logging failure must not block (or leak through) a sign-in. */
export async function recordLogin({ req, user, email, outcome }) {
  try {
    const ua = req.get('user-agent');
    await LoginHistory.create({
      companyId: user?.companyId,
      userId: user?._id,
      email: String(email || user?.email || '').slice(0, 254),
      outcome,
      success: outcome === 'ok',
      ip: req.ip,
      userAgent: ua ? ua.slice(0, 500) : undefined,
      device: describeDevice(ua),
    });
  } catch (error) {
    console.error('[auth] could not record login history', error);
  }
}

const serializeLogin = (row) => ({
  id: row._id.toString(),
  email: row.email ?? null,
  success: row.success,
  outcome: row.outcome,
  device: row.device ?? null,
  ip: row.ip ?? null,
  at: row.createdAt,
});

/** Sign-in attempts for one user (newest first). */
export async function listLoginHistory({ companyId, userId, limit = 50 }) {
  const rows = await LoginHistory.find({ companyId, userId }).sort({ createdAt: -1 }).limit(limit);
  return rows.map(serializeLogin);
}

/** Audit helper shared by the self-service and admin routes. */
export async function auditSessionEnd({ req, target, summary, action = 'auth.session_revoked' }) {
  await writeAudit({ req, action, entityType: 'User', entityId: target._id ?? target, summary });
}
