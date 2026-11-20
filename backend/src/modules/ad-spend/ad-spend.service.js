import mongoose from 'mongoose';
import { AppError } from '../../utils/AppError.js';
import { paginate } from '../../utils/pagination.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { Lead } from '../leads/lead.model.js';
import { LeadSource } from '../settings/lead-source.model.js';
import { AdSpend } from './ad-spend.model.js';

const POPULATE = [{ path: 'sourceId', select: 'name' }];
const notFound = () => new AppError('Ad spend entry not found', { status: 404, code: 'NOT_FOUND' });
const invalid = (path, message) => new AppError('Validation failed', { status: 422, code: 'VALIDATION_ERROR', details: [{ in: 'body', path, message }] });

export const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000) + 1;

export function serializeSpend(s) {
  const source = s.sourceId && typeof s.sourceId === 'object' && s.sourceId.name ? s.sourceId : null;
  const days = daysBetween(s.startDay, s.endDay);
  return {
    id: s._id.toString(),
    sourceId: (source?._id ?? s.sourceId)?.toString(),
    sourceName: source?.name ?? null,
    campaign: s.campaign || null,
    startDay: s.startDay,
    endDay: s.endDay,
    days,
    amountMinor: s.amountMinor,
    perDayMinor: Math.round(s.amountMinor / days),
    notes: s.notes ?? null,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  };
}

async function loadSource(companyId, sourceId) {
  const source = await LeadSource.findOne({ _id: sourceId, companyId }).select('name');
  if (!source) throw invalid('sourceId', 'Choose one of your lead sources');
  return source;
}

/** Two entries for the same source and campaign must not cover the same day, or that day's spend would count twice. */
async function assertNoOverlap(companyId, { sourceId, campaign, startDay, endDay }, ignoreId) {
  const clash = await AdSpend.findOne({
    companyId,
    sourceId,
    campaign: campaign ?? '',
    startDay: { $lte: endDay },
    endDay: { $gte: startDay },
    ...(ignoreId ? { _id: { $ne: ignoreId } } : {}),
  }).lean();
  if (clash) {
    throw new AppError(`This source${campaign ? ' and campaign' : ''} already has spend recorded for ${clash.startDay} to ${clash.endDay}. Edit that entry instead.`, {
      status: 409,
      code: 'SPEND_OVERLAP',
    });
  }
}

export async function listSpend({ req, query }) {
  const and = [{ companyId: req.companyId }];
  if (query.sourceId) and.push({ sourceId: new mongoose.Types.ObjectId(query.sourceId) });
  if (query.campaign) and.push({ campaign: query.campaign });
  if (query.from) and.push({ endDay: { $gte: query.from } });
  if (query.to) and.push({ startDay: { $lte: query.to } });
  const filter = { $and: and };
  const [result, totals] = await Promise.all([
    paginate(AdSpend, filter, { page: query.page, limit: query.limit, sort: { startDay: -1, _id: -1 }, populate: POPULATE }),
    AdSpend.aggregate([{ $match: filter }, { $group: { _id: null, amountMinor: { $sum: '$amountMinor' } } }]),
  ]);
  return { data: result.data.map(serializeSpend), meta: { ...result.meta, totalAmountMinor: totals[0]?.amountMinor ?? 0 } };
}

export async function createSpend({ req, body }) {
  await loadSource(req.companyId, body.sourceId);
  await assertNoOverlap(req.companyId, body);
  const row = await AdSpend.create({ ...body, companyId: req.companyId, createdBy: req.user._id, updatedBy: req.user._id });
  await writeAudit({
    req,
    action: 'adspend.create',
    entityType: 'AdSpend',
    entityId: row._id,
    summary: `Recorded ad spend for ${body.campaign || 'a source'} (${body.startDay} to ${body.endDay})`,
    meta: { amountMinor: body.amountMinor },
  });
  return serializeSpend(await row.populate(POPULATE));
}

export async function updateSpend({ req, id, body }) {
  const row = await AdSpend.findOne({ _id: id, companyId: req.companyId });
  if (!row) throw notFound();
  const snapshot = () => ({ sourceId: String(row.sourceId), campaign: row.campaign, startDay: row.startDay, endDay: row.endDay, amountMinor: row.amountMinor });
  const before = snapshot();
  const next = { sourceId: body.sourceId ?? String(row.sourceId), campaign: body.campaign ?? row.campaign, startDay: body.startDay ?? row.startDay, endDay: body.endDay ?? row.endDay };
  // The validator checks the dates that were sent; a partial update can still make the stored and sent dates disagree.
  if (Date.parse(`${next.startDay}T00:00:00Z`) > Date.parse(`${next.endDay}T00:00:00Z`)) throw invalid('startDay', 'The start date must not be after the end date');
  if (daysBetween(next.startDay, next.endDay) > 366) throw invalid('endDay', 'One entry can cover at most 366 days; split longer spends');
  if (body.sourceId) await loadSource(req.companyId, body.sourceId);
  await assertNoOverlap(req.companyId, next, row._id);
  for (const [k, v] of Object.entries(body)) row[k] = v === null ? undefined : v;
  row.updatedBy = req.user._id;
  await row.save();
  await writeAudit({ req, action: 'adspend.update', entityType: 'AdSpend', entityId: row._id, summary: `Updated ad spend (${row.startDay} to ${row.endDay})`, before, after: snapshot() });
  return serializeSpend(await row.populate(POPULATE));
}

export async function deleteSpend({ req, id }) {
  const row = await AdSpend.findOneAndDelete({ _id: id, companyId: req.companyId });
  if (!row) throw notFound();
  await writeAudit({ req, action: 'adspend.delete', entityType: 'AdSpend', entityId: row._id, summary: `Deleted ad spend (${row.startDay} to ${row.endDay})`, meta: { amountMinor: row.amountMinor } });
}

/** Campaign names already used on leads, so the form can offer them (spend only matches reports when the names agree). */
export async function campaignNames({ req, sourceId }) {
  const rows = await Lead.aggregate([
    { $match: { companyId: req.companyId, ...(sourceId ? { sourceId: new mongoose.Types.ObjectId(sourceId) } : {}) } },
    { $addFields: { campaign: { $ifNull: ['$campaignName', '$attribution.utmCampaign'] } } },
    { $match: { campaign: { $type: 'string', $ne: '' } } },
    { $group: { _id: '$campaign', leads: { $sum: 1 } } },
    { $sort: { leads: -1, _id: 1 } },
    { $limit: 200 },
  ]);
  return rows.map((r) => ({ name: r._id, leads: r.leads }));
}
