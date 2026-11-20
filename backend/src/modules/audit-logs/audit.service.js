import { AuditLog } from './audit-log.model.js';

const SENSITIVE = /pass(word)?|secret|token|hash|authorization|cookie|apikey|api_key/i;
const MAX_DEPTH = 4;

/** Deep-clones plain data, masking sensitive keys and dropping functions. */
export function redact(value, depth = 0) {
  if (value == null || depth > MAX_DEPTH) return value ?? null;
  if (value instanceof Date) return value;
  if (typeof value?.toHexString === 'function') return value.toString(); // ObjectId
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1));
  if (typeof value === 'object') {
    const source = typeof value.toObject === 'function' ? value.toObject() : value;
    const out = {};
    for (const [key, val] of Object.entries(source)) {
      if (typeof val === 'function') continue;
      out[key] = SENSITIVE.test(key) ? '[REDACTED]' : redact(val, depth + 1);
    }
    return out;
  }
  return value;
}

/** Keeps only fields whose value changed; returns { before, after }. */
export function diffChanges(before, after) {
  const plain = (v) => (v && typeof v.toObject === 'function' ? v.toObject() : (v ?? {}));
  const b = plain(before);
  const a = plain(after);
  const keys = new Set([...Object.keys(b), ...Object.keys(a)]);
  const changed = { before: {}, after: {} };
  for (const key of keys) {
    // Compare raw values so a changed secret is still recorded (masked in output).
    if (JSON.stringify(b[key]) !== JSON.stringify(a[key])) {
      const masked = SENSITIVE.test(key);
      changed.before[key] = masked ? '[REDACTED]' : redact(b[key]);
      changed.after[key] = masked ? '[REDACTED]' : redact(a[key]);
    }
  }
  return changed;
}

/**
 * Writes one audit entry. Pass the Express `req` to capture actor, company,
 * request id, IP and user agent automatically. By default a failure is logged
 * and swallowed so auditing never breaks the user's action; set `strict: true`
 * inside a flow that must not succeed without its audit record.
 */
export async function writeAudit({
  req,
  companyId,
  actor,
  action,
  entityType,
  entityId,
  summary,
  before,
  after,
  meta,
  strict = false,
}) {
  try {
    const user = actor ?? req?.user;
    const entry = {
      companyId: companyId ?? req?.companyId ?? user?.companyId,
      actorId: user?._id ?? user?.id,
      actorName: user?.name,
      action,
      entityType,
      entityId: entityId != null ? String(entityId) : undefined,
      summary,
      changes: before !== undefined || after !== undefined ? diffChanges(before, after) : undefined,
      meta: meta !== undefined ? redact(meta) : undefined,
      requestId: req?.id,
      ip: req?.ip,
      userAgent: req?.headers?.['user-agent']?.slice(0, 300),
    };
    return await AuditLog.create(entry);
  } catch (error) {
    if (strict) throw error;
    console.error('[audit] failed to write entry', action, error.message);
    return null;
  }
}
