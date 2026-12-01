// Verifies the Bearer access token on every protected route and loads who is calling.
// Sets on `req`: user, permissions, dataScope (own/team/company), restrictedFields (masked contact fields), companyId.
// Permissions are read from the role on EVERY request, so a role change applies immediately without re-login.
import { verifyAccessToken } from '../config/jwt.js';
import { User } from '../modules/users/user.model.js';
import { Role } from '../modules/roles/role.model.js';
import { checkSessionCached } from '../modules/auth/auth-session.service.js';
import { resolveAccess } from '../modules/super-admin/effective-access.js';
import { queryManagedTeams, setLeadership } from '../modules/teams/team-access.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

/** Rejects with 401 unless a valid token belongs to an active user whose password was not changed after the token was issued. */
export const requireAuth = asyncHandler(async (req, res, next) => {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) {
    throw new AppError('Authentication required', { status: 401, code: 'UNAUTHORIZED' });
  }

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch {
    throw new AppError('Invalid or expired access token', { status: 401, code: 'UNAUTHORIZED' });
  }

  // A revoked or expired session cuts off its access token at once. Tokens without a session id (issued before sessions existed) are still accepted until they expire.
  // The session check and the user load are independent, so they run together (one round-trip instead of two).
  const [verdict, user, managedTeams] = await Promise.all([
    payload.sid ? checkSessionCached(payload.sid) : { ok: true },
    User.findById(payload.sub).populate('roleId'),
    queryManagedTeams(payload.companyId, payload.sub), // team leadership, one indexed read
  ]);
  if (!verdict.ok) {
    // One code for every way a session can end; `reason` (idle, absolute, revoked) lets the admin say why.
    throw new AppError('Your session has ended', { status: 401, code: 'SESSION_EXPIRED', details: { reason: verdict.reason } });
  }
  if (!user || user.status !== 'active') {
    throw new AppError('Account is not active', { status: 401, code: 'UNAUTHORIZED' });
  }

  if (user.passwordChangedAt && payload.iat) {
    const changedAt = Math.floor(new Date(user.passwordChangedAt).getTime() / 1000);
    if (payload.iat < changedAt) {
      throw new AppError('Session expired after password change', { status: 401, code: 'UNAUTHORIZED' });
    }
  }

  const role = user.roleId instanceof Role ? user.roleId : await Role.findById(user.roleId);
  const access = await resolveAccess(user, role);
  if (access.companyStatus && access.companyStatus !== 'active' && role?.key !== 'super_admin') {
    throw new AppError('Company is not active', { status: 403, code: 'COMPANY_SUSPENDED' });
  }
  req.user = user;
  req.sessionId = payload.sid;
  req.roleKey = role?.key ?? null;
  req.permissions = access.permissions;
  req.access = access.access;
  req.dataScope = role?.dataScope ?? 'own';
  req.restrictedFields = role?.restrictedFields ?? [];
  req.companyId = user.companyId;
  setLeadership(req, managedTeams);
  next();
});
