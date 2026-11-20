import { AppError } from '../utils/AppError.js';

/**
 * Permission keys look like `lead:view`. Roles may hold `*` (everything)
 * or a namespace wildcard such as `lead:*`.
 */
export function hasPermission(granted, required) {
  const list = Array.isArray(granted) ? granted : [];
  if (list.includes('*')) return true;
  if (list.includes(required)) return true;
  const [ns] = String(required).split(':');
  return list.includes(`${ns}:*`);
}

/**
 * Service-layer guard: throws 403 unless the caller (`req.permissions`) holds `key`.
 * Routes already check their main permission; services use this for finer rules that depend on data
 * (e.g. reassigning a lead that already has an owner) so the rule also holds when a service is called from elsewhere.
 */
export function assertCan(req, key) {
  if (!hasPermission(req?.permissions, key)) {
    throw new AppError('You do not have permission to perform this action', {
      status: 403,
      code: 'FORBIDDEN',
      details: { required: [key] },
    });
  }
}

export function hasAllPermissions(granted, required) {
  return required.every((key) => hasPermission(granted, key));
}

export function hasAnyPermission(granted, required) {
  return required.some((key) => hasPermission(granted, key));
}
