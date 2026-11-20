import { toCsv } from '../../utils/csv.js';
import { AuditLog } from './audit-log.model.js';
import { writeAudit } from './audit.service.js';
import { escapeRegex, paginate } from '../../utils/pagination.js';
import { SYSTEM_ROLES } from '../../constants/roles.js';

/** Super Admin entries record controls placed ON the company's Admin, so the Admin does not see them. */
const HIDDEN_FROM_ADMIN = { action: { $not: /^superadmin\./ } };
const seesEverything = (req) => req.roleKey === SYSTEM_ROLES.SUPER_ADMIN;

function serialize(e) {
  return {
    id: e._id.toString(),
    action: e.action,
    entityType: e.entityType ?? null,
    entityId: e.entityId ?? null,
    summary: e.summary ?? null,
    actorId: e.actorId?.toString() ?? null,
    actorName: e.actorName ?? null,
    changes: e.changes?.before || e.changes?.after ? { before: e.changes.before ?? {}, after: e.changes.after ?? {} } : null,
    meta: e.meta ?? null,
    requestId: e.requestId ?? null,
    ip: e.ip ?? null,
    createdAt: e.createdAt,
  };
}

/** The Mongo filter for a set of query values, including what this person is not allowed to see at all. */
function filterOf(req, query) {
  const filter = { companyId: req.companyId };
  if (query.action) filter.action = query.action.endsWith('.') ? new RegExp(`^${escapeRegex(query.action)}`) : query.action;
  if (query.entityType) filter.entityType = query.entityType;
  if (query.entityId) filter.entityId = query.entityId;
  if (query.actorId) filter.actorId = query.actorId;
  if (query.from || query.to) {
    filter.createdAt = { ...(query.from ? { $gte: query.from } : {}), ...(query.to ? { $lt: query.to } : {}) };
  }
  if (query.search) {
    const rx = new RegExp(escapeRegex(query.search), 'i');
    filter.$or = [{ summary: rx }, { action: rx }, { actorName: rx }];
  }
  if (!seesEverything(req)) filter.$and = [HIDDEN_FROM_ADMIN];
  return filter;
}

/** Company-scoped, newest first. Entries are append-only and already redacted at write time. */
export async function listAuditLogs({ req, query }) {
  const filter = filterOf(req, query);
  const result = await paginate(AuditLog, filter, { page: query.page, limit: query.limit, sort: { createdAt: -1 } });
  return { data: result.data.map(serialize), meta: result.meta };
}

export const EXPORT_LIMIT = 10_000;

/**
 * The filtered trail as CSV (at most EXPORT_LIMIT newest rows). Before/after values are left out of the file: an export is
 * for review and reporting, and the full detail stays on screen where access is checked. Every export is itself audited.
 */
export async function exportAuditLogs({ req, query }) {
  const filter = filterOf(req, query);
  const rows = await AuditLog.find(filter).sort({ createdAt: -1 }).limit(EXPORT_LIMIT).lean();
  const header = ['Time (UTC)', 'Person', 'Action', 'Record type', 'Record id', 'Summary', 'IP address', 'Request id'];
  const body = rows.map((e) => [new Date(e.createdAt).toISOString(), e.actorName ?? 'System', e.action, e.entityType ?? '', e.entityId ?? '', e.summary ?? '', e.ip ?? '', e.requestId ?? '']);
  await writeAudit({ req, action: 'audit.export', entityType: 'AuditLog', summary: `Exported ${rows.length} audit entries`, meta: { count: rows.length, truncated: rows.length === EXPORT_LIMIT, filters: Object.fromEntries(Object.entries(query).filter(([k, v]) => v !== undefined && !['page', 'limit'].includes(k))) } });
  return toCsv([header, ...body]);
}

export async function listAuditActions({ req }) {
  const actions = await AuditLog.distinct('action', { companyId: req.companyId, ...(seesEverything(req) ? {} : HIDDEN_FROM_ADMIN) });
  return actions.sort();
}
