import { DEFAULT_ROLES, SYSTEM_ROLES } from '../../constants/roles.js';
import { PERMISSIONS_VERSION, PERMISSION_GROUPS, PERMISSION_SPLITS, isAssignablePermission } from '../../constants/permissions.js';
import { hasPermission } from '../../helpers/permissions.helper.js';
import { Permission } from './permission.model.js';
import { Role } from './role.model.js';
import { User } from '../users/user.model.js';
import { AppError } from '../../utils/AppError.js';
import { writeAudit } from '../audit-logs/audit.service.js';

/** Creates any default roles a company is missing. Safe to run repeatedly. Syncs the display name from defaults. */
export async function ensureSystemRoles(companyId) {
  for (const def of DEFAULT_ROLES) {
    await Role.updateOne(
      { companyId, key: def.key },
      {
        $set: { name: def.name },
        $setOnInsert: {
          companyId,
          key: def.key,
          isSystem: true,
          permissions: def.permissions,
          permissionsVersion: PERMISSIONS_VERSION,
          dataScope: def.dataScope,
        },
      },
      { upsert: true },
    );
  }
}

/** Super Admin → Admin → other system defaults → custom roles by name. */
function compareRoles(a, b) {
  const rank = Object.fromEntries(DEFAULT_ROLES.map((d, i) => [d.key, i]));
  const left = rank[a.key] ?? 100;
  const right = rank[b.key] ?? 100;
  if (left !== right) return left - right;
  return a.name.localeCompare(b.name);
}

/**
 * Gives roles that predate a permission split the finer permissions that were split out of a broader one (see
 * PERMISSION_SPLITS). Each role is brought up ONCE: afterwards its version is current and the administrator's choices are
 * never overwritten, so removing a permission from a role stays removed across restarts. Never removes anything.
 * Returns how many roles gained permissions.
 */
export async function backfillPermissions() {
  const roles = await Role.find({
    permissions: { $ne: '*' },
    $or: [{ permissionsVersion: { $exists: false } }, { permissionsVersion: { $lt: PERMISSIONS_VERSION } }],
  }).select('permissions permissionsVersion');
  let changed = 0;
  for (const role of roles) {
    const have = new Set(role.permissions);
    const next = new Set(have);
    for (const split of PERMISSION_SPLITS) {
      const applies = (role.permissionsVersion ?? 0) < (split.since ?? 1);
      if (applies && split.from.every((key) => have.has(key))) split.add.forEach((key) => next.add(key));
    }
    const grew = next.size !== have.size;
    await Role.updateOne({ _id: role._id }, { $set: { permissionsVersion: PERMISSIONS_VERSION, ...(grew ? { permissions: [...next] } : {}) } });
    if (grew) changed += 1;
  }
  return changed;
}

/**
 * Rebuilds the Permission collection from constants/permissions.js: adds new keys, updates groups, removes keys that
 * no longer exist. Returns how many rows were added and removed. Roles are not touched.
 */
export async function syncPermissions() {
  const rows = [];
  for (const group of PERMISSION_GROUPS) {
    for (const key of group.keys) {
      const [resource, action] = key.split(':');
      rows.push({ key, resource, action, group: group.id, groupLabel: group.label });
    }
  }
  const before = new Set((await Permission.find().select('key').lean()).map((p) => p.key));
  if (rows.length) {
    await Permission.bulkWrite(rows.map((row) => ({ updateOne: { filter: { key: row.key }, update: { $set: row }, upsert: true } })));
  }
  const removed = await Permission.deleteMany({ key: { $nin: rows.map((r) => r.key) } });
  return { added: rows.filter((r) => !before.has(r.key)).length, removed: removed.deletedCount ?? 0 };
}

/** Who may change a role's permissions: nobody for Super Admin; only a Super Admin for Company Admin; anyone with role:manage for the rest. */
export function canEditRoleAs(actorRoleKey, role) {
  if (role.key === SYSTEM_ROLES.SUPER_ADMIN) return false;
  if (role.key === SYSTEM_ROLES.COMPANY_ADMIN) return actorRoleKey === SYSTEM_ROLES.SUPER_ADMIN;
  return true;
}

export function serializeRole(role, userCount, actorRoleKey) {
  const systemName = role.isSystem ? DEFAULT_ROLES.find((d) => d.key === role.key)?.name : null;
  return {
    id: role._id.toString(),
    name: systemName ?? role.name,
    key: role.key,
    isSystem: role.isSystem,
    permissions: role.permissions,
    dataScope: role.dataScope,
    restrictedFields: role.restrictedFields ?? [],
    ...(actorRoleKey !== undefined ? { editable: canEditRoleAs(actorRoleKey, role) } : {}),
    ...(userCount !== undefined ? { userCount } : {}),
    createdAt: role.createdAt,
    updatedAt: role.updatedAt,
  };
}

/** An actor may only hand out permissions they hold themselves (no privilege escalation). */
export function assertCanGrant(actorPermissions, rolePermissions) {
  if (actorPermissions.includes('*')) return;
  const missing = rolePermissions.filter((p) => p === '*' || !hasPermission(actorPermissions, p));
  if (missing.length) {
    throw new AppError('You cannot grant permissions you do not hold', {
      status: 403,
      code: 'PRIVILEGE_ESCALATION',
      details: { missing },
    });
  }
}

const SCOPE_RANK = { own: 0, team: 1, branch: 1, company: 2 };

/**
 * An actor may not hand out a wider data scope, or fewer masked fields, than they have themselves; otherwise a person who
 * can manage roles or users could lift their own (or an accomplice's) limits. Holders of `*` are unrestricted.
 */
export function assertCanGrantScope(req, dataScope, restrictedFields = []) {
  if (req.permissions.includes('*')) return;
  const widerScope = dataScope !== undefined && (SCOPE_RANK[dataScope] ?? 2) > (SCOPE_RANK[req.dataScope] ?? 0);
  const dropsMask = restrictedFields !== undefined && (req.restrictedFields ?? []).some((field) => !restrictedFields.includes(field));
  if (widerScope || dropsMask) {
    throw new AppError('You cannot grant a wider data scope or fewer field restrictions than you have', { status: 403, code: 'PRIVILEGE_ESCALATION' });
  }
}

function validatePermissions(permissions) {
  const bad = permissions.filter((p) => !isAssignablePermission(p));
  if (bad.length) {
    throw new AppError('Unknown permissions', {
      status: 422,
      code: 'VALIDATION_ERROR',
      details: bad.map((p) => ({ in: 'body', path: 'permissions', message: `Unknown permission: ${p}` })),
    });
  }
  return [...new Set(permissions)];
}

function slugKey(name) {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  return `custom_${slug}`.slice(0, 60);
}

function duplicateOr(error) {
  if (error.code === 11000) {
    return new AppError('A role with this name already exists', { status: 409, code: 'DUPLICATE' });
  }
  return error;
}

export function getPermissionCatalogue() {
  return { groups: PERMISSION_GROUPS };
}

export async function listRoles(companyId, actorRoleKey) {
  const [roles, counts] = await Promise.all([
    Role.find({ companyId }),
    User.aggregate([{ $match: { companyId } }, { $group: { _id: '$roleId', n: { $sum: 1 } } }]),
  ]);
  const byRole = new Map(counts.map((c) => [String(c._id), c.n]));
  return roles
    .filter((r) => r.key !== SYSTEM_ROLES.SUPER_ADMIN || actorRoleKey === SYSTEM_ROLES.SUPER_ADMIN)
    .sort(compareRoles)
    .map((r) => serializeRole(r, byRole.get(r._id.toString()) ?? 0, actorRoleKey));
}

export async function getRole(companyId, id, actorRoleKey) {
  const role = await Role.findOne({ _id: id, companyId });
  if (!role || (role.key === SYSTEM_ROLES.SUPER_ADMIN && actorRoleKey !== SYSTEM_ROLES.SUPER_ADMIN)) throw new AppError('Role not found', { status: 404, code: 'NOT_FOUND' });
  const userCount = await User.countDocuments({ companyId, roleId: role._id });
  return serializeRole(role, userCount, actorRoleKey);
}

export async function createRole({ req, body }) {
  const permissions = validatePermissions(body.permissions);
  assertCanGrant(req.permissions, permissions);
  assertCanGrantScope(req, body.dataScope, body.restrictedFields);
  let role;
  try {
    role = await Role.create({
      companyId: req.companyId,
      name: body.name,
      key: slugKey(body.name),
      isSystem: false,
      permissions,
      dataScope: body.dataScope,
      restrictedFields: body.restrictedFields,
    });
  } catch (error) {
    throw duplicateOr(error);
  }
  await writeAudit({
    req,
    action: 'role.create',
    entityType: 'Role',
    entityId: role._id,
    summary: `Created role ${role.name}`,
    after: serializeRole(role),
  });
  return serializeRole(role, 0);
}

export async function updateRole({ req, id, body }) {
  const role = await Role.findOne({ _id: id, companyId: req.companyId });
  if (!role) throw new AppError('Role not found', { status: 404, code: 'NOT_FOUND' });
  if (role.key === SYSTEM_ROLES.SUPER_ADMIN) {
    throw new AppError('The Super Admin role is locked', { status: 403, code: 'ROLE_LOCKED' });
  }
  if (!canEditRoleAs(req.roleKey, role)) {
    throw new AppError('Only a Super Admin can change the Company Admin role', { status: 403, code: 'ROLE_LOCKED' });
  }
  if (role.isSystem && body.name !== undefined && body.name !== role.name) {
    throw new AppError('System roles cannot be renamed', { status: 403, code: 'ROLE_LOCKED' });
  }

  if (!req.permissions.includes('*') && String(req.user?.roleId?._id ?? req.user?.roleId) === String(role._id)) {
    // Editing the role you hold would let you widen your own access.
    throw new AppError('You cannot edit your own role', { status: 403, code: 'SELF_ACTION' });
  }
  assertCanGrantScope(req, body.dataScope, body.restrictedFields);

  const before = serializeRole(role);
  if (body.permissions) {
    const permissions = validatePermissions(body.permissions);
    assertCanGrant(req.permissions, permissions);
    role.permissions = permissions;
  }
  if (body.name !== undefined) role.name = body.name;
  if (body.dataScope !== undefined) role.dataScope = body.dataScope;
  if (body.restrictedFields !== undefined) role.restrictedFields = body.restrictedFields;

  try {
    await role.save();
  } catch (error) {
    throw duplicateOr(error);
  }
  await writeAudit({
    req,
    action: 'role.update',
    entityType: 'Role',
    entityId: role._id,
    summary: `Updated role ${role.name}`,
    before,
    after: serializeRole(role),
  });
  return getRole(req.companyId, role._id, req.roleKey);
}

export async function deleteRole({ req, id }) {
  const role = await Role.findOne({ _id: id, companyId: req.companyId });
  if (!role) throw new AppError('Role not found', { status: 404, code: 'NOT_FOUND' });
  if (role.isSystem) throw new AppError('System roles cannot be deleted', { status: 403, code: 'ROLE_LOCKED' });
  const inUse = await User.countDocuments({ companyId: req.companyId, roleId: role._id });
  if (inUse) {
    throw new AppError(`Role is assigned to ${inUse} user(s). Reassign them first.`, {
      status: 409,
      code: 'ROLE_IN_USE',
    });
  }
  await role.deleteOne();
  await writeAudit({
    req,
    action: 'role.delete',
    entityType: 'Role',
    entityId: role._id,
    summary: `Deleted role ${role.name}`,
    before: serializeRole(role),
  });
  return { ok: true };
}
