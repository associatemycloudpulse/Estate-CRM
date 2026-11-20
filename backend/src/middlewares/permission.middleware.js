import { hasAllPermissions, hasAnyPermission } from '../helpers/permissions.helper.js';
import { AppError } from '../utils/AppError.js';

function forbid(required) {
  return new AppError('You do not have permission to perform this action', {
    status: 403,
    code: 'FORBIDDEN',
    details: { required },
  });
}

/** Must run after `requireAuth`. Requires ALL listed permissions. */
export function requirePermission(...required) {
  const guard = (req, res, next) => {
    if (!req.user) return next(new AppError('Authentication required', { status: 401, code: 'UNAUTHORIZED' }));
    if (!hasAllPermissions(req.permissions, required)) return next(forbid(required));
    return next();
  };
  guard.permissions = { mode: 'all', keys: required }; // read by tests/route-matrix to check every route
  return guard;
}

/** Must run after `requireAuth`. Requires AT LEAST ONE listed permission. */
export function requireAnyPermission(...required) {
  const guard = (req, res, next) => {
    if (!req.user) return next(new AppError('Authentication required', { status: 401, code: 'UNAUTHORIZED' }));
    if (!hasAnyPermission(req.permissions, required)) return next(forbid(required));
    return next();
  };
  guard.permissions = { mode: 'any', keys: required };
  return guard;
}
