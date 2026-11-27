import { PERMISSIONS, PERMISSION_GROUPS } from '../../constants/permissions.js';
import { SYSTEM_ROLES } from '../../constants/roles.js';
import { AppError } from '../../utils/AppError.js';
import { AuditLog } from '../audit-logs/audit-log.model.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { Company } from '../companies/company.model.js';
import { notify } from '../notifications/notifications.service.js';
import { Role } from '../roles/role.model.js';
import { User } from '../users/user.model.js';
import { serializeUser } from '../users/users.service.js';
import { effectivePermissions, expandPermissions, hasControls } from './effective-access.js';

const POPULATE = [
  { path: 'roleId', select: 'name key dataScope' },
  { path: 'teamId', select: 'name' },
];

const notFound = () => new AppError('User not found', { status: 404, code: 'NOT_FOUND' });

/* ----------------------------------------------------------------- user cap */

/** Staff accounts that count towards the company's user limit: active and invited ones. */
export const countSeats = (companyId) => User.countDocuments({ companyId, status: { $in: ['active', 'invited'] } });

/** Throws 409 when adding one more account would pass the limit the Super Admin set. */
export async function assertUserLimit(companyId, adding = 1) {
  const company = await Company.findById(companyId).select('controls').lean();
  const max = company?.controls?.maxUsers;
  if (max == null) return;
  const used = await countSeats(companyId);
  if (used + adding > max) {
    throw new AppError(`This company is limited to ${max} staff accounts (${used} in use). Ask the Super Admin to raise the limit.`, {
      status: 409,
      code: 'USER_LIMIT',
      details: { maxUsers: max, used },
    });
  }
}

/* ------------------------------------------------------------------- shapes */

export function serializeRestrictions(user) {
  const r = user.restrictions;
  const on = hasControls({ restrictions: r });
  return {
    active: on,
    deniedPermissions: r?.deniedPermissions ?? [],
    readOnly: Boolean(r?.readOnly),
    reason: r?.reason ?? null,
    restrictedAt: on ? (r?.restrictedAt ?? null) : null,
    restrictedById: on && r?.restrictedBy ? String(r.restrictedBy) : null,
  };
}

function serializeAdmin(user) {
  return { ...serializeUser(user), restrictions: serializeRestrictions(user) };
}

function serializeCompany(company) {
  return {
    id: company._id.toString(),
    name: company.name,
    slug: company.slug,
    legalName: company.legalName ?? null,
    contact: { email: company.contact?.email ?? null, phone: company.contact?.phone ?? null, website: company.contact?.website ?? null },
    status: company.status,
    controls: {
      disabledModules: company.controls?.disabledModules ?? [],
      maxUsers: company.controls?.maxUsers ?? null,
      auditRetentionDays: company.controls?.auditRetentionDays ?? null,
      maxFileMb: company.controls?.maxFileMb ?? null,
      storageQuotaMb: company.controls?.storageQuotaMb ?? null,
      deletedFileRetentionDays: company.controls?.deletedFileRetentionDays ?? null,
      superAdminLeadEntry: company.controls?.superAdminLeadEntry === true,
    },
    createdAt: company.createdAt,
    updatedAt: company.updatedAt,
  };
}

/** The module catalogue the control screens list (the same groups as the permission matrix). */
export const modulesCatalogue = () => PERMISSION_GROUPS.map((g) => ({ id: g.id, label: g.label, keys: g.keys }));

/* ----------------------------------------------------------------- overview */

export async function getOverview({ req }) {
  const companyId = req.companyId;
  const [company, roles, users, restricted, actions] = await Promise.all([
    Company.findById(companyId),
    Role.find({ companyId }).select('name key').lean(),
    User.aggregate([{ $match: { companyId } }, { $group: { _id: { roleId: '$roleId', status: '$status' }, n: { $sum: 1 } } }]),
    User.countDocuments({ companyId, $or: [{ 'restrictions.readOnly': true }, { 'restrictions.deniedPermissions.0': { $exists: true } }] }),
    AuditLog.find({ companyId, action: /^superadmin\./ }).sort({ createdAt: -1 }).limit(10).lean(),
  ]);
  const roleById = new Map(roles.map((r) => [String(r._id), r]));
  const byRole = new Map();
  let active = 0;
  let total = 0;
  let suspended = 0;
  for (const row of users) {
    const role = roleById.get(String(row._id.roleId));
    const entry = byRole.get(role?.key ?? 'unknown') ?? { key: role?.key ?? 'unknown', name: role?.name ?? 'Unknown', count: 0 };
    entry.count += row.n;
    byRole.set(entry.key, entry);
    total += row.n;
    if (row._id.status === 'active') active += row.n;
    if (row._id.status === 'inactive') suspended += row.n;
  }
  return {
    company: serializeCompany(company),
    counts: {
      users: total,
      active,
      inactive: suspended,
      seatsUsed: await countSeats(companyId),
      maxUsers: company.controls?.maxUsers ?? null,
      admins: byRole.get(SYSTEM_ROLES.COMPANY_ADMIN)?.count ?? 0,
      superAdmins: byRole.get(SYSTEM_ROLES.SUPER_ADMIN)?.count ?? 0,
      restricted,
      disabledModules: company.controls?.disabledModules?.length ?? 0,
    },
    byRole: [...byRole.values()].sort((a, b) => b.count - a.count),
    recentActions: actions.map((a) => ({ id: a._id.toString(), action: a.action, summary: a.summary ?? a.action, actorName: a.actorName ?? null, createdAt: a.createdAt })),
  };
}

/* --------------------------------------------------------------- admin users */

/** Every staff account the Super Admin can control: all roles except Super Admin, which can never be restricted. */
export async function listAdmins({ req }) {
  const [roles, company] = await Promise.all([
    Role.find({ companyId: req.companyId }).select('key permissions dataScope').lean(),
    Company.findById(req.companyId).select('controls').lean(),
  ]);
  const protectedRoleIds = roles.filter((r) => r.key === SYSTEM_ROLES.SUPER_ADMIN).map((r) => r._id);
  const users = await User.find({ companyId: req.companyId, roleId: { $nin: protectedRoleIds } })
    .populate(POPULATE)
    .sort({ name: 1 })
    .limit(500);
  const roleById = new Map(roles.map((r) => [String(r._id), r]));
  const disabledModules = company?.controls?.disabledModules ?? [];
  return users.map((user) => {
    // What the person can really do now: their role, narrowed by restrictions and switched-off modules.
    const role = roleById.get(String(user.roleId?._id));
    const allowed = expandPermissions(effectivePermissions({ roleKey: role?.key, rolePermissions: role?.permissions ?? [], restrictions: user.restrictions, disabledModules }));
    return { ...serializeAdmin(user), effective: { allowed: allowed.length, total: PERMISSIONS.length, dataScope: role?.dataScope ?? 'own' } };
  });
}

async function loadTarget(req, id) {
  const user = await User.findOne({ _id: id, companyId: req.companyId }).populate(POPULATE);
  if (!user) throw notFound();
  if (user.roleId?.key === SYSTEM_ROLES.SUPER_ADMIN) {
    throw new AppError('A Super Admin cannot be restricted', { status: 403, code: 'SUPER_ADMIN_PROTECTED' });
  }
  if (user._id.equals(req.user._id)) throw new AppError('You cannot restrict yourself', { status: 403, code: 'SELF_ACTION' });
  return user;
}

export async function setRestrictions({ req, id, body }) {
  const user = await loadTarget(req, id);
  const before = serializeRestrictions(user);
  user.set('restrictions', {
    deniedPermissions: [...new Set(body.deniedPermissions)].filter((k) => PERMISSIONS.includes(k)),
    readOnly: body.readOnly,
    reason: body.reason,
    restrictedBy: req.user._id,
    restrictedAt: new Date(),
  });
  await user.save();
  const after = serializeRestrictions(user);
  await writeAudit({
    req,
    action: 'superadmin.restrict',
    entityType: 'User',
    entityId: user._id,
    summary: `Restricted ${user.email}${body.readOnly ? ' (read-only)' : ''}${body.deniedPermissions.length ? `, ${body.deniedPermissions.length} permission(s) denied` : ''}`,
    before,
    after,
    meta: { reason: body.reason ?? null },
  });
  await notify({
    companyId: req.companyId,
    userId: user._id,
    type: 'access_changed',
    title: 'Your access was restricted',
    body: body.reason ?? 'The Super Admin limited what you can do.',
  });
  return serializeAdmin(user);
}

export async function liftRestrictions({ req, id }) {
  const user = await loadTarget(req, id);
  const before = serializeRestrictions(user);
  user.set('restrictions', undefined);
  await user.save();
  if (before.active) {
    await writeAudit({ req, action: 'superadmin.lift', entityType: 'User', entityId: user._id, summary: `Lifted restrictions on ${user.email}`, before, after: serializeRestrictions(user) });
    await notify({ companyId: req.companyId, userId: user._id, type: 'access_changed', title: 'Your access was restored', body: 'The Super Admin removed your restrictions.' });
  }
  return serializeAdmin(user);
}

/* ------------------------------------------------------------------- company */

export async function getCompany({ req }) {
  return serializeCompany(await Company.findById(req.companyId));
}

export async function updateCompany({ req, body }) {
  const company = await Company.findById(req.companyId);
  const before = serializeCompany(company);
  if (body.name !== undefined) company.name = body.name;
  if (body.legalName !== undefined) company.legalName = body.legalName ?? undefined;
  if (body.contact) {
    for (const [key, value] of Object.entries(body.contact)) company.set(`contact.${key}`, value ?? undefined);
  }
  if (body.controls?.disabledModules !== undefined) company.set('controls.disabledModules', [...new Set(body.controls.disabledModules)]);
  if (body.controls?.maxUsers !== undefined) company.set('controls.maxUsers', body.controls.maxUsers);
  for (const key of ['auditRetentionDays', 'maxFileMb', 'storageQuotaMb', 'deletedFileRetentionDays']) {
    if (body.controls?.[key] !== undefined) company.set(`controls.${key}`, body.controls[key] ?? undefined);
  }
  if (body.controls?.superAdminLeadEntry !== undefined) company.set('controls.superAdminLeadEntry', body.controls.superAdminLeadEntry);
  await company.save();
  const after = serializeCompany(company);
  await writeAudit({ req, action: 'superadmin.company_update', entityType: 'Company', entityId: company._id, summary: `Updated company controls for ${company.name}`, before, after });
  return after;
}
