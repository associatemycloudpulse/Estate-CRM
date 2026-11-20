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
