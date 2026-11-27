import { SYSTEM_ROLES } from '../constants/roles.js';
import { hasAllPermissions } from '../helpers/permissions.helper.js';
import { AppError } from '../utils/AppError.js';

/**
 * Must run after `requireAuth`. Only a Super Admin passes. This is a role check, not a permission check, on purpose:
 * Admin also holds `*` by default, and the Super Admin controls exist precisely to limit Admin.
 */
/**
 * Must run after `requireAuth`. The Super Admin owns the system (people, policies, ownership, audit, reports), not the sales
 * desk, so manual lead entry is refused for that role unless the company's emergency switch is on. Everyone else passes.
 */
export function requireLeadEntry(req, res, next) {
  if (req.roleKey === SYSTEM_ROLES.SUPER_ADMIN && req.access?.leadEntry !== true) {
    return next(
      new AppError('Lead entry is turned off for the Super Admin. Turn on emergency lead entry in Company controls, or ask a Sales Manager.', {
        status: 403,
        code: 'SUPER_ADMIN_LEAD_ENTRY_OFF',
      }),
    );
  }
  return next();
}

/**
 * Must run after `requireAuth`. The files and audit trail limits: the Super Admin and the Admin, and only while they hold
 * `settings:manage` (so read-only and denied permissions still apply). A role of one's own is not enough, because these
 * limits decide how long audit entries are kept.
 */
export function requireFileLimitsAccess(req, res, next) {
  if (!req.user) return next(new AppError('Authentication required', { status: 401, code: 'UNAUTHORIZED' }));
  const role = req.roleKey === SYSTEM_ROLES.SUPER_ADMIN || req.roleKey === SYSTEM_ROLES.COMPANY_ADMIN;
  if (!role || !hasAllPermissions(req.permissions, ['settings:manage'])) {
    return next(new AppError('Only the Super Admin or an Admin can change these limits', { status: 403, code: 'FORBIDDEN' }));
  }
  return next();
}

export function requireSuperAdmin(req, res, next) {
  if (!req.user) return next(new AppError('Authentication required', { status: 401, code: 'UNAUTHORIZED' }));
  if (req.roleKey !== SYSTEM_ROLES.SUPER_ADMIN) {
    return next(new AppError('Only the Super Admin can do this', { status: 403, code: 'SUPER_ADMIN_ONLY' }));
  }
  return next();
}
