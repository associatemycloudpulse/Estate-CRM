// What a person may actually do = their role's permissions, narrowed by the controls only the Super Admin can set:
//   1. modules the company has switched off (nobody but the Super Admin keeps them),
//   2. permissions denied to this particular person,
//   3. read-only mode (only "view" permissions are left).
// The Super Admin is never narrowed. Everything else (permission guards, scope checks, the permission list sent to the
// browser) uses this result, so a restriction applies on the very next request, with no sign-out needed.
import { PERMISSIONS, PERMISSION_GROUPS } from '../../constants/permissions.js';
import { SYSTEM_ROLES } from '../../constants/roles.js';
import { Company } from '../companies/company.model.js';

const ALL = new Set(PERMISSIONS);

/** The explicit permission list a role grants, with `*` and `ns:*` wildcards expanded. */
export function expandPermissions(rolePermissions = []) {
  if (rolePermissions.includes('*')) return [...PERMISSIONS];
  const out = new Set();
  for (const grant of rolePermissions) {
    if (grant.endsWith(':*')) PERMISSIONS.filter((k) => k.startsWith(grant.slice(0, -1))).forEach((k) => out.add(k));
    else if (ALL.has(grant)) out.add(grant);
  }
  return [...out];
}

/** Permission keys of the given module (permission group) ids. */
export function moduleKeys(moduleIds = []) {
  return moduleIds.flatMap((id) => PERMISSION_GROUPS.find((g) => g.id === id)?.keys ?? []);
}

export function hasControls({ restrictions, disabledModules }) {
  return Boolean(restrictions?.deniedPermissions?.length || restrictions?.readOnly || disabledModules?.length);
}

/**
 * Pure: the permissions left after the controls. Returns the role's own list untouched when nothing applies, so
 * unrestricted people (and the Super Admin) keep `*`.
 */
export function effectivePermissions({ roleKey, rolePermissions = [], restrictions, disabledModules }) {
  if (roleKey === SYSTEM_ROLES.SUPER_ADMIN) return rolePermissions;
  if (!hasControls({ restrictions, disabledModules })) return rolePermissions;
  const denied = new Set([...(restrictions?.deniedPermissions ?? []), ...moduleKeys(disabledModules)]);
  const readOnly = Boolean(restrictions?.readOnly);
  return expandPermissions(rolePermissions).filter((key) => !denied.has(key) && (!readOnly || key.endsWith(':view')));
}

/** What the browser is told about restrictions, so it can explain them instead of showing mysterious 403s. */
export function accessSummary({ roleKey, restrictions, disabledModules, superAdminLeadEntry }) {
  if (roleKey === SYSTEM_ROLES.SUPER_ADMIN) {
    return { restricted: false, readOnly: false, deniedPermissions: [], disabledModules: [], reason: null, leadEntry: superAdminLeadEntry === true };
  }
  return {
    restricted: hasControls({ restrictions, disabledModules }),
    readOnly: Boolean(restrictions?.readOnly),
    deniedPermissions: restrictions?.deniedPermissions ?? [],
    disabledModules: disabledModules ?? [],
    reason: restrictions?.reason ?? null,
  };
}

/** Loads the company's module switches and returns the person's effective access (permissions plus the summary). */
const COMPANY_CACHE_MS = 5_000;
const companyCache = new Map(); // companyId -> { company, until }

// Every request reads the company's status and module switches; a few seconds of memory saves a DB round-trip each time.
async function loadCompany(companyId) {
  if (process.env.NODE_ENV === 'test') return Company.findById(companyId).select('status controls').lean();
  const key = String(companyId);
  const hit = companyCache.get(key);
  if (hit && hit.until > Date.now()) return hit.company;
  const company = await Company.findById(companyId).select('status controls').lean();
  if (companyCache.size > 1000) companyCache.clear();
  companyCache.set(key, { company, until: Date.now() + COMPANY_CACHE_MS });
  return company;
}

export async function resolveAccess(user, role) {
  const company = await loadCompany(user.companyId);
  const input = { roleKey: role?.key, rolePermissions: role?.permissions ?? [], restrictions: user.restrictions, disabledModules: company?.controls?.disabledModules, superAdminLeadEntry: company?.controls?.superAdminLeadEntry };
  return {
    companyStatus: company?.status ?? null,
    permissions: effectivePermissions(input),
    access: accessSummary(input),
  };
}
