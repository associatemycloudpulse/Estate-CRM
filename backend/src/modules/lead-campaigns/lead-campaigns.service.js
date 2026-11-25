import { AppError } from '../../utils/AppError.js';
import { escapeRegex } from '../../utils/pagination.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { LeadSource } from '../settings/lead-source.model.js';
import { STANDARD_SOURCE_KEYS } from '../../constants/lead.js';
import { invalid } from '../leads/lead.shared.js';
import { LeadCampaign } from './lead-campaign.model.js';

const serialize = (c) => ({
  id: c._id.toString(),
  name: c.name,
  sourceId: (c.sourceId?._id ?? c.sourceId).toString(),
  sourceName: c.sourceId?.name ?? null,
  sourceKey: c.sourceId?.key ?? null,
  platform: c.platform ?? null,
  status: c.status,
  startDate: c.startDate ?? null,
  endDate: c.endDate ?? null,
  createdAt: c.createdAt,
});

const notFound = () => new AppError('Campaign not found', { status: 404, code: 'NOT_FOUND' });
const duplicate = () => invalid('name', 'A campaign with this name already exists');

/** Campaigns for pickers and lists. `sourceId` narrows to one source. */
export async function listLeadCampaigns({ req, query }) {
  const filter = { companyId: req.companyId };
  if (query.sourceId) filter.sourceId = query.sourceId;
  if (query.status) filter.status = query.status;
  if (query.q) filter.name = { $regex: escapeRegex(query.q), $options: 'i' };
  const rows = await LeadCampaign.find(filter).populate('sourceId', 'name key').sort({ name: 1 }).limit(500);
  return rows.map(serialize);
}

export async function createLeadCampaign({ req, body }) {
  const source = await LeadSource.findOne({ _id: body.sourceId, companyId: req.companyId, active: true });
  if (!source) throw invalid('sourceId', 'Unknown or inactive lead source');
  if (!STANDARD_SOURCE_KEYS.includes(source.key)) throw invalid('sourceId', 'Campaigns run on WhatsApp or Email only');
  if (body.platform && source.key !== 'meta_ads') throw invalid('platform', 'A platform applies to Meta Ads campaigns only');
  try {
    const row = await LeadCampaign.create({ ...body, companyId: req.companyId, createdBy: req.user._id });
    await row.populate('sourceId', 'name key');
    const after = serialize(row);
    await writeAudit({ req, action: 'lead_campaign.create', entityType: 'LeadCampaign', entityId: row._id, summary: `Created campaign ${row.name}`, after });
    return after;
  } catch (error) {
    if (error?.code === 11000) throw duplicate();
    throw error;
  }
}

export async function updateLeadCampaign({ req, id, body }) {
  const row = await LeadCampaign.findOne({ _id: id, companyId: req.companyId }).populate('sourceId', 'name key');
  if (!row) throw notFound();
  if (body.platform && row.sourceId?.key !== 'meta_ads') throw invalid('platform', 'A platform applies to Meta Ads campaigns only');
  const before = serialize(row);
  for (const [key, value] of Object.entries(body)) row[key] = value ?? undefined;
  try {
    await row.save();
  } catch (error) {
    if (error?.code === 11000) throw duplicate();
    throw error;
  }
  const after = serialize(row);
  await writeAudit({ req, action: 'lead_campaign.update', entityType: 'LeadCampaign', entityId: row._id, summary: `Updated campaign ${row.name}`, before, after });
  return after;
}
