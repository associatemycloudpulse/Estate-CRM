import { SYSTEM_ROLES } from '../constants/roles.js';
import { AppError } from '../utils/AppError.js';

/**
 * Must run after `requireAuth`. Only a Super Admin passes. This is a role check, not a permission check, on purpose:
 * Admin also holds `*` by default, and the Super Admin controls exist precisely to limit Admin.
 */
export function requireSuperAdmin(req, res, next) {
  if (!req.user) return next(new AppError('Authentication required', { status: 401, code: 'UNAUTHORIZED' }));
  if (req.roleKey !== SYSTEM_ROLES.SUPER_ADMIN) {
    return next(new AppError('Only the Super Admin can do this', { status: 403, code: 'SUPER_ADMIN_ONLY' }));
  }
  return next();
}
