// Lead sources (Website, Facebook, ...). System sources can be deactivated but never renamed or deleted;
// a source that leads already use can only be deactivated, so history and reports stay correct.
import { Lead } from '../leads/lead.model.js';
import { LeadSource } from './lead-source.model.js';
import { AppError } from '../../utils/AppError.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { emitToCompany } from '../../realtime/index.js';
import { ensureCompanyDefaults } from './company-settings.service.js';

export function serializeSource(source, leadCount) {
  return {
    id: source._id.toString(),
    name: source.name,
    key: source.key,
    channel: source.channel,
    isSystem: source.isSystem,
    active: source.active,
    ...(leadCount !== undefined ? { leadCount } : {}),
  };
}

/** Tells every open screen of the company to fetch the sources again. The signal carries no data. */
const announce = (req) => emitToCompany(String(req.companyId), 'lead-sources:changed', {});

const notFound = () => new AppError('Lead source not found', { status: 404, code: 'NOT_FOUND' });
const duplicate = () => new AppError('A lead source with this name already exists', { status: 409, code: 'DUPLICATE' });

export async function listSources(companyId) {
  await ensureCompanyDefaults(companyId);
  const [sources, counts] = await Promise.all([
    LeadSource.find({ companyId }).sort({ isSystem: -1, name: 1 }),
    Lead.aggregate([{ $match: { companyId } }, { $group: { _id: '$sourceId', n: { $sum: 1 } } }]),
  ]);
  const byId = new Map(counts.map((c) => [String(c._id), c.n]));
  return sources.map((s) => serializeSource(s, byId.get(s._id.toString()) ?? 0));
}

export async function createSource({ req, body }) {
  const base = body.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
  let source;
  try {
    source = await LeadSource.create({
      companyId: req.companyId,
      name: body.name,
      key: `custom_${base}`,
      channel: body.channel,
      isSystem: false,
      active: true,
    });
  } catch (error) {
    if (error.code === 11000) throw duplicate();
    throw error;
  }
  await writeAudit({
    req,
    action: 'lead_source.create',
    entityType: 'LeadSource',
    entityId: source._id,
    summary: `Created lead source ${source.name}`,
    after: serializeSource(source),
  });
  announce(req);
  return serializeSource(source, 0);
}

export async function updateSource({ req, id, body }) {
  const source = await LeadSource.findOne({ _id: id, companyId: req.companyId });
  if (!source) throw notFound();
  const before = serializeSource(source);
  if (source.isSystem && body.name !== undefined && body.name !== source.name) {
    throw new AppError('System sources cannot be renamed', { status: 403, code: 'SOURCE_LOCKED' });
  }
  if (body.name !== undefined) source.name = body.name;
  if (body.channel !== undefined && !source.isSystem) source.channel = body.channel;
  if (body.active !== undefined) source.active = body.active;
  try {
    await source.save();
  } catch (error) {
    if (error.code === 11000) throw duplicate();
    throw error;
  }
  announce(req);
  await writeAudit({
    req,
    action: 'lead_source.update',
    entityType: 'LeadSource',
    entityId: source._id,
    summary: `Updated lead source ${source.name}`,
    before,
    after: serializeSource(source),
  });
  return serializeSource(source);
}

export async function deleteSource({ req, id }) {
  const source = await LeadSource.findOne({ _id: id, companyId: req.companyId });
  if (!source) throw notFound();
  if (source.isSystem) {
    throw new AppError('System sources can be deactivated, not deleted', { status: 403, code: 'SOURCE_LOCKED' });
  }
  const used = await Lead.countDocuments({ companyId: req.companyId, sourceId: source._id });
  if (used) {
    throw new AppError(`Source is used by ${used} lead(s). Deactivate it instead.`, { status: 409, code: 'SOURCE_IN_USE' });
  }
  await source.deleteOne();
  announce(req);
  await writeAudit({
    req,
    action: 'lead_source.delete',
    entityType: 'LeadSource',
    entityId: source._id,
    summary: `Deleted lead source ${source.name}`,
    before: serializeSource(source),
  });
  return { ok: true };
}
