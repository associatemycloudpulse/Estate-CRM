import { assignmentLimit, canReceive, mayAssignLeads } from '../teams/team-access.js';
import { Lead } from './lead.model.js';
import { LeadSource } from '../settings/lead-source.model.js';
import { User } from '../users/user.model.js';
import { AppError } from '../../utils/AppError.js';
import { parseCsv, toCsv } from '../../utils/csv.js';
import { normalizePhone } from '../../utils/phone.js';
import { createLeadBody } from './leads.validator.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { createLead } from './leads.service.js';
import { buildLeadFilter } from './leads.service.js';
import { ctxOf, POPULATE, serializeLead } from './lead.shared.js';

export const MAX_IMPORT_ROWS = 1000;
export const MAX_EXPORT_ROWS = 10000;

/** Header text (lower-cased, letters and digits only) -> field. */
const ALIASES = {
  name: 'name', fullname: 'name', leadname: 'name', customername: 'name',
  phone: 'phone', mobile: 'phone', phonenumber: 'phone', mobilenumber: 'phone', contact: 'phone',
  altphone: 'altPhone', alternatephone: 'altPhone', phone2: 'altPhone', alternatemobile: 'altPhone',
  email: 'email', emailaddress: 'email',
  source: 'source', leadsource: 'source',
  sourcedetail: 'sourceDetail', referrer: 'sourceDetail',
  priority: 'priority',
  city: 'city',
  locality: 'locality', area: 'locality',
  purpose: 'purpose',
  budgetmin: 'budgetMin', minbudget: 'budgetMin',
  budgetmax: 'budgetMax', maxbudget: 'budgetMax',
  bedrooms: 'bedrooms', bhk: 'bedrooms',
  timeline: 'timeline',
  notes: 'notes', remarks: 'notes',
  tags: 'tags',
  owner: 'owner', owneremail: 'owner', assignedto: 'owner',
};

export const TEMPLATE_HEADERS = [
  'name', 'phone', 'altPhone', 'email', 'source', 'priority', 'city', 'locality',
  'purpose', 'budgetMin', 'budgetMax', 'bedrooms', 'timeline', 'notes', 'tags', 'owner',
];

export function importTemplate() {
  return toCsv([
    TEMPLATE_HEADERS,
    ['Anita Rao', '9876543210', '', 'anita@example.com', 'Website', 'hot', 'Gurugram', 'Sector 56', 'buy', '5000000', '9000000', '3', 'immediate', 'Wants a park-facing flat', 'vip;nri', ''],
  ]);
}

const normHeader = (h) => String(h).toLowerCase().replace(/[^a-z0-9]/g, '');

function rowsToObjects(table) {
  if (table.length < 2) throw new AppError('The file needs a header row and at least one lead', { status: 422, code: 'EMPTY_FILE' });
  const fields = table[0].map((h) => ALIASES[normHeader(h)] ?? null);
  if (!fields.includes('name') || !fields.includes('phone')) {
    throw new AppError('The header row must include "name" and "phone" columns', { status: 422, code: 'MISSING_COLUMNS' });
  }
  const body = table.slice(1);
  if (body.length > MAX_IMPORT_ROWS) {
    throw new AppError(`Import at most ${MAX_IMPORT_ROWS} leads at a time (this file has ${body.length})`, { status: 422, code: 'TOO_MANY_ROWS' });
  }
  return body.map((cells, index) => {
    const obj = { _row: index + 2 };
    fields.forEach((field, col) => {
      if (field && !(field in obj)) obj[field] = (cells[col] ?? '').trim();
    });
    return obj;
  });
}

const number = (v) => (v === '' || v == null ? undefined : Number(String(v).replace(/,/g, '')));

/** Builds the createLead body for one row, collecting any row-level problems. */
function buildBody(row, { sources, owners, canAssign, defaultSourceId }) {
  const problems = [];
  const sourceKey = row.source?.toLowerCase();
  const source = sourceKey ? sources.get(sourceKey) : defaultSourceId ? { id: defaultSourceId } : undefined;
  if (sourceKey && !source) problems.push({ field: 'source', message: `Unknown source "${row.source}"` });

  let ownerId;
  if (row.owner) {
    if (!canAssign) problems.push({ field: 'owner', message: 'You cannot assign leads to others' });
    else if (!owners.has(row.owner.toLowerCase())) problems.push({ field: 'owner', message: `No active user with email "${row.owner}"` });
    else ownerId = owners.get(row.owner.toLowerCase());
  }

  const min = number(row.budgetMin);
  const max = number(row.budgetMax);
  if (Number.isNaN(min)) problems.push({ field: 'budgetMin', message: 'Not a number' });
  if (Number.isNaN(max)) problems.push({ field: 'budgetMax', message: 'Not a number' });
  const bedrooms = number(row.bedrooms);
  if (Number.isNaN(bedrooms)) problems.push({ field: 'bedrooms', message: 'Not a number' });

  const body = {
    name: row.name,
    phone: row.phone,
    altPhone: row.altPhone || undefined,
    email: row.email || undefined,
    sourceId: source?.id,
    sourceDetail: row.sourceDetail || undefined,
    priority: row.priority ? row.priority.toLowerCase() : undefined,
    location: { city: row.city || undefined, locality: row.locality || undefined },
    requirement: {
      purpose: row.purpose ? row.purpose.toLowerCase() : undefined,
      budgetMinMinor: min != null && !Number.isNaN(min) ? Math.round(min * 100) : undefined,
      budgetMaxMinor: max != null && !Number.isNaN(max) ? Math.round(max * 100) : undefined,
      bedrooms: bedrooms != null && !Number.isNaN(bedrooms) ? bedrooms : undefined,
      timeline: row.timeline ? row.timeline.toLowerCase().replace(/[\s-]+/g, '_') : undefined,
      notes: row.notes || undefined,
    },
    tags: row.tags ? row.tags.split(/[;|]/).map((t) => t.trim()).filter(Boolean) : undefined,
    ownerId,
  };
  return { body, problems };
}

/**
 * Validates a CSV (dryRun) or imports it. A row is created only if it is valid; invalid and
 * duplicate rows are reported, never silently dropped. Duplicates (same phone in the file or
 * already in the company) are skipped unless `duplicates: 'create'`.
 */
export async function importLeads({ req, csv, fileName, dryRun, duplicates }) {
  let table;
  try {
    table = parseCsv(csv);
  } catch (error) {
    throw new AppError(`Could not read the CSV: ${error.message}`, { status: 422, code: 'INVALID_CSV' });
  }
  const rows = rowsToObjects(table);

  const sourceDocs = await LeadSource.find({ companyId: req.companyId, active: true });
  const sources = new Map();
  for (const s of sourceDocs) {
    sources.set(s.name.toLowerCase(), { id: s._id.toString() });
    sources.set(s.key.toLowerCase(), { id: s._id.toString() });
  }
  const defaultSourceId = sourceDocs.find((s) => s.key === 'manual')?._id.toString();
  const canAssign = mayAssignLeads(req);
  const owners = new Map();
  if (canAssign) {
    const limit = assignmentLimit(req);
    const people = await User.find({ companyId: req.companyId, status: 'active' }).select('email teamId');
    // Only people this caller may assign to (and themselves, for leads they keep).
    for (const u of people.filter((p) => p._id.equals(req.user._id) || canReceive(req, limit, p))) {
      owners.set(u.email.toLowerCase(), u._id.toString());
    }
  }

  const phones = rows.map((r) => normalizePhone(r.phone)).filter(Boolean);
  const existing = new Set(
    (await Lead.find({ companyId: req.companyId, mergedAt: null, phoneNormalized: { $in: phones } }).select('phoneNormalized')).map(
      (l) => l.phoneNormalized,
    ),
  );

  const report = { total: rows.length, valid: 0, duplicates: 0, invalid: 0, created: 0, errors: [], duplicateRows: [], sample: [], rows: [] };
  const rowLog = new Map(); // row number -> { row, name, phone, status, reason }
  const log = (row, status, reason = '') => rowLog.set(row._row, { row: row._row, name: row.name ?? '', phone: row.phone ?? '', email: row.email ?? '', status, reason });
  const seenInFile = new Set();
  const toCreate = [];

  for (const row of rows) {
    const { body, problems } = buildBody(row, { sources, owners, canAssign, defaultSourceId });
    const parsed = createLeadBody.safeParse(body);
    const issues = [...problems];
    if (!parsed.success) {
      for (const issue of parsed.error.issues) issues.push({ field: issue.path.join('.') || 'row', message: issue.message });
    }
    if (issues.length) {
      report.invalid += 1;
      for (const issue of issues) report.errors.push({ row: row._row, ...issue });
      log(row, 'invalid', issues.map((i) => `${i.field}: ${i.message}`).join('; '));
      continue;
    }
    const normalized = normalizePhone(parsed.data.phone);
    const isDup = existing.has(normalized) || seenInFile.has(normalized);
    seenInFile.add(normalized);
    if (isDup) {
      report.duplicates += 1;
      report.duplicateRows.push({ row: row._row, name: row.name, phone: normalized, where: existing.has(normalized) ? 'existing lead' : 'earlier in file' });
      const where = existing.has(normalized) ? 'a lead that already exists' : 'an earlier row in this file';
      if (duplicates === 'skip') {
        log(row, 'duplicate', `Duplicate phone ${normalized}: same as ${where}. Row skipped.`);
        continue;
      }
      log(row, 'duplicate', `Duplicate phone ${normalized}: same as ${where}. Created and flagged.`);
    }
    report.valid += 1;
    if (!isDup) log(row, 'valid', '');
    if (report.sample.length < 5) report.sample.push({ row: row._row, name: parsed.data.name, phone: parsed.data.phone });
    toCreate.push({ row: row._row, body: parsed.data });
  }

  if (!dryRun) {
    for (const item of toCreate) {
      try {
        await createLead({ req, body: item.body, createdVia: 'import' });
        report.created += 1;
        rowLog.set(item.row, { ...rowLog.get(item.row), status: rowLog.get(item.row)?.status === 'duplicate' ? 'duplicate' : 'imported' });
      } catch (error) {
        report.invalid += 1;
        report.valid -= 1;
        report.errors.push({ row: item.row, field: 'row', message: error.message });
        rowLog.set(item.row, { ...rowLog.get(item.row), status: 'invalid', reason: `Could not be saved: ${error.message}` });
      }
    }
    await writeAudit({
      req,
      action: 'lead.import',
      entityType: 'Lead',
      summary: `Imported ${report.created} lead(s) from ${fileName ?? 'CSV'}`,
      meta: { fileName, total: report.total, created: report.created, duplicates: report.duplicates, invalid: report.invalid },
    });
  }

  report.rows = [...rowLog.values()].sort((a, b) => a.row - b.row); // every row, with its status and reason
  report.dryRun = Boolean(dryRun);
  return report;
}

/* ------------------------------------------------------------------ export */

const EXPORT_HEADERS = [
  'Lead code', 'Name', 'Phone', 'Alternate phone', 'Email', 'City', 'Locality', 'Source', 'Stage category',
  'Stage', 'Priority', 'Owner', 'Team', 'Purpose', 'Budget min', 'Budget max', 'Tags', 'Created at',
];

/** CSV of the leads matching the filters, limited to what the caller may see and masked like the UI. */
export async function exportLeads({ req, query, stageNames }) {
  const filter = buildLeadFilter(req, query);
  const total = await Lead.countDocuments(filter);
  if (total > MAX_EXPORT_ROWS) {
    throw new AppError(`Too many leads to export at once (${total}). Narrow the filters to ${MAX_EXPORT_ROWS} or fewer.`, {
      status: 422,
      code: 'TOO_MANY_ROWS',
    });
  }
  const leads = await Lead.find(filter).sort({ createdAt: -1 }).populate(POPULATE);
  const rows = [EXPORT_HEADERS];
  for (const doc of leads) {
    const l = serializeLead(doc, ctxOf(req));
    rows.push([
      l.leadCode, l.name, l.phone, l.altPhone, l.email, l.location.city, l.location.locality, l.sourceName,
      l.stageCategory, stageNames?.get(l.stageKey) ?? l.stageKey, l.priority, l.ownerName, l.teamName,
      l.requirement.purpose, l.requirement.budgetMinMinor != null ? l.requirement.budgetMinMinor / 100 : '',
      l.requirement.budgetMaxMinor != null ? l.requirement.budgetMaxMinor / 100 : '', l.tags.join(';'),
      l.createdAt.toISOString(),
    ]);
  }
  await writeAudit({
    req,
    action: 'lead.export',
    entityType: 'Lead',
    summary: `Exported ${leads.length} lead(s)`,
    meta: { count: leads.length, filters: JSON.parse(JSON.stringify(query)) },
  });
  return { csv: toCsv(rows), count: leads.length };
}
