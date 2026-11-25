/**
 * UI-only permission check. Server still enforces access.
 * Backend keys look like `lead:view`; supports exact keys, the global `*`,
 * and namespace wildcards like `lead:*` (the legacy `lead.*` form also works).
 */
export function can(permissions, required) {
  if (!required) return true;
  const list = Array.isArray(permissions) ? permissions : [];
  if (list.includes('*') || list.includes('admin.*')) return true;

  const needed = Array.isArray(required) ? required : [required];
  return needed.every((key) => {
    if (list.includes(key)) return true;
    const [ns] = String(key).split(/[.:]/);
    return list.includes(`${ns}:*`) || list.includes(`${ns}.*`);
  });
}

/** True when the user holds at least one of the given permissions. */
export function canAny(permissions, required) {
  const needed = Array.isArray(required) ? required : [required];
  return needed.some((key) => can(permissions, key));
}

/**
 * Manual lead entry (new lead, CSV import) is not part of the Super Admin's system-level job: it stays hidden for that role
 * until the company's emergency switch (`access.leadEntry`) is on. UI only; the API refuses it too.
 */
export function leadEntryBlocked(roleKey, access) {
  return roleKey === 'super_admin' && access?.leadEntry !== true;
}
