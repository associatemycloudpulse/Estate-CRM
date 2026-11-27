// Campaigns: create, review, start or schedule, pause, cancel, and the reports. Sending itself is campaign-runner.service.js.
import { env } from '../../config/env.js';
import { DEFAULT_LEAD_PRIORITY } from '../../constants/lead.js';
import { hasPermission } from '../../helpers/permissions.helper.js';
import { AppError } from '../../utils/AppError.js';
import { normalizePhone } from '../../utils/phone.js';
import { paginate } from '../../utils/pagination.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { Booking } from '../bookings/booking.model.js';
import { Communication } from '../communications/communication.model.js';
import { logDelivery } from '../communications/delivery-log.model.js';
import { getConnected } from '../integrations/integrations.service.js';
import { Lead } from '../leads/lead.model.js';
import { leadScopeFilter } from '../leads/lead.shared.js';
import { approvalBlock, loadTemplate, unknownPlaceholders } from '../communications/templates.service.js';
import { deliver, providerKey, SendError } from '../communications/providers/senders.js';
import { SiteVisit } from '../site-visits/site-visit.model.js';
import { sendingCheck } from './sending-check.service.js';
import { Campaign } from './campaign.model.js';
import { CampaignRecipient } from './campaign-recipient.model.js';
import { SAMPLE_VARS, linkFor, renderEmail, renderWhatsapp } from './campaign-render.service.js';
import { sanitizeEmailHtml } from './email-html.js';

const invalid = (path, message) => new AppError('Validation failed', { status: 422, code: 'VALIDATION_ERROR', details: [{ in: 'body', path, message }] });
const notFound = () => new AppError('Campaign not found', { status: 404, code: 'NOT_FOUND' });
const CHANNEL_LABEL = { whatsapp: 'WhatsApp', email: 'Email' };
const MESSAGE_STATUSES = ['queued', 'sent', 'delivered', 'read', 'failed', 'bounced', 'simulated'];

/* ------------------------------------------------------------- serialize */

export function serializeCampaign(c, extra = {}) {
  const id = (v) => v?.toString() ?? null;
  return {
    id: c._id.toString(),
    name: c.name,
    channel: c.channel,
    status: c.status,
    templateId: id(c.templateId),
    subject: c.subject ?? null,
    bodyText: c.bodyText ?? '',
    bodyHtml: c.bodyHtml ?? '',
    blocks: c.blocks ?? null,
    editor: c.editor,
    audience: {
      stageKeys: c.audience?.stageKeys ?? [],
      sourceIds: (c.audience?.sourceIds ?? []).map(String),
      priorities: c.audience?.priorities ?? [],
      ownerIds: (c.audience?.ownerIds ?? []).map(String),
      cities: c.audience?.cities ?? [],
      createdFrom: c.audience?.createdFrom ?? null,
      createdTo: c.audience?.createdTo ?? null,
    },
    scheduledAt: c.scheduledAt ?? null,
    startedAt: c.startedAt ?? null,
    finishedAt: c.finishedAt ?? null,
    pausedReason: c.pausedReason ?? null,
    waitingReason: c.waitingReason ?? null,
    holdUntil: c.holdUntil ?? null,
    totals: { matched: c.totals?.matched ?? 0, eligible: c.totals?.eligible ?? 0, skipped: c.totals?.skipped ?? 0 },
    createdByName: c.createdBy?.name ?? null,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    ...extra,
  };
}

/** Progress for a list of campaigns: recipients still to do, and how many messages the provider took. */
async function progressOf(campaigns) {
  if (!campaigns.length) return new Map();
  const ids = campaigns.map((c) => c._id);
  const rows = await CampaignRecipient.aggregate([{ $match: { campaignId: { $in: ids } } }, { $group: { _id: { c: '$campaignId', s: '$status' }, n: { $sum: 1 } } }]);
  const map = new Map(ids.map((id) => [id.toString(), { pending: 0, processing: 0, done: 0, skipped: 0 }]));
  for (const r of rows) map.get(r._id.c.toString())[r._id.s] = r.n;
  return map;
}

/* -------------------------------------------------------------- audience */

const escapeRx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function audienceFilter(req, audience = {}) {
  const f = { archivedAt: null };
  if (audience.stageKeys?.length) f.stageKey = { $in: audience.stageKeys };
  if (audience.sourceIds?.length) f.sourceId = { $in: audience.sourceIds };
  // A lead saved before temperatures existed has none: it counts as not assessed.
  if (audience.priorities?.length) f.priority = { $in: audience.priorities.includes(DEFAULT_LEAD_PRIORITY) ? [...audience.priorities, null] : audience.priorities };
  if (audience.ownerIds?.length) f.ownerId = { $in: audience.ownerIds };
  if (audience.cities?.length) f['location.city'] = { $in: audience.cities.map((c) => new RegExp(`^${escapeRx(c.trim())}$`, 'i')) };
  if (audience.createdFrom || audience.createdTo) {
    f.createdAt = { ...(audience.createdFrom ? { $gte: new Date(audience.createdFrom) } : {}), ...(audience.createdTo ? { $lte: new Date(audience.createdTo) } : {}) };
  }
  return { $and: [leadScopeFilter(req), f] };
}

const hasAddress = (channel) => (channel === 'whatsapp' ? { phoneNormalized: { $type: 'string', $ne: '' } } : { email: { $type: 'string', $ne: '' } });
const withdrawn = (channel) => ({ [`consent.${channel}.status`]: 'withdrawn' });

/** How many leads match, and how many of them would really be messaged (they have an address and have not opted out). */
export async function previewAudience({ req, channel, audience }) {
  const base = audienceFilter(req, audience);
  const [matched, reachable, optedOut] = await Promise.all([
    Lead.countDocuments(base),
    Lead.countDocuments({ $and: [base, hasAddress(channel)] }),
    Lead.countDocuments({ $and: [base, hasAddress(channel), withdrawn(channel)] }),
  ]);
  return {
    channel,
    matched,
    noAddress: matched - reachable,
    optedOut,
    eligible: reachable - optedOut,
    limit: env.comms.campaignMaxRecipients,
    tooLarge: matched > env.comms.campaignMaxRecipients,
  };
}

/* ----------------------------------------------------------------- CRUD */

async function loadCampaign(req, id) {
  const campaign = await Campaign.findOne({ _id: id, companyId: req.companyId }).populate('createdBy', 'name');
  if (!campaign) throw notFound();
  return campaign;
}

/** Applies the editable fields, cleaning the HTML and rejecting placeholders that do not exist. */
async function applyFields(req, campaign, body) {
  const next = { ...body };
  if (next.bodyHtml !== undefined) next.bodyHtml = sanitizeEmailHtml(next.bodyHtml);
  const channel = next.channel ?? campaign.channel;
  if (next.templateId) {
    const template = await loadTemplate(req, next.templateId);
    if (template.channel !== 'whatsapp' || channel !== 'whatsapp') throw invalid('templateId', 'Only a WhatsApp template can be used for a WhatsApp campaign');
  }
  const used = [next.subject, next.bodyText, next.bodyHtml].filter(Boolean).join(' ');
  const unknown = unknownPlaceholders(used);
  if (unknown.length) throw invalid('bodyText', `Unknown placeholder: ${unknown.map((p) => `{{${p}}}`).join(', ')}`);
  campaign.set(next);
}

export async function createCampaign({ req, body }) {
  const campaign = new Campaign({ companyId: req.companyId, createdBy: req.user._id, status: 'draft', name: body.name, channel: body.channel });
  await applyFields(req, campaign, body);
  await campaign.save();
  await writeAudit({ req, action: 'campaign.create', entityType: 'Campaign', entityId: campaign._id, summary: `Created campaign "${campaign.name}"` });
  return serializeCampaign(await campaign.populate('createdBy', 'name'));
}

export async function updateCampaign({ req, id, body }) {
  const campaign = await loadCampaign(req, id);
  if (campaign.status !== 'draft') throw new AppError('Only a draft campaign can be edited. Pause or cancel it instead.', { status: 409, code: 'NOT_DRAFT' });
  if (body.channel && body.channel !== campaign.channel) {
    // Changing channel changes which fields apply; start the message part again so nothing stale is sent.
    campaign.set({ templateId: undefined, subject: undefined, bodyText: undefined, bodyHtml: undefined, blocks: undefined, editor: 'text' });
  }
  await applyFields(req, campaign, body);
  await campaign.save();
  return serializeCampaign(campaign);
}

export async function listCampaigns({ req, query }) {
  const filter = { companyId: req.companyId };
  if (query.status) filter.status = query.status;
  if (query.channel) filter.channel = query.channel;
  const result = await paginate(Campaign, filter, { page: query.page, limit: query.limit, sort: { createdAt: -1 }, populate: { path: 'createdBy', select: 'name' }, lean: false });
  const progress = await progressOf(result.data);
  return { data: result.data.map((c) => serializeCampaign(c, { progress: progress.get(c._id.toString()) })), meta: result.meta };
}

export async function getCampaign({ req, id }) {
  const campaign = await loadCampaign(req, id);
  const progress = await progressOf([campaign]);
  return serializeCampaign(campaign, { progress: progress.get(campaign._id.toString()) });
}

export async function deleteCampaign({ req, id }) {
  const campaign = await loadCampaign(req, id);
  if (!['draft', 'cancelled'].includes(campaign.status) || (await Communication.exists({ campaignId: campaign._id }))) {
    throw new AppError('Only a draft, or a cancelled campaign that sent nothing, can be deleted. Its history is kept otherwise.', { status: 409, code: 'NOT_DELETABLE' });
  }
  await CampaignRecipient.deleteMany({ campaignId: campaign._id });
  await campaign.deleteOne();
  await writeAudit({ req, action: 'campaign.delete', entityType: 'Campaign', entityId: campaign._id, summary: `Deleted campaign "${campaign.name}"` });
  return { deleted: true };
}

/* ------------------------------------------------------------- launching */

/** Why this campaign cannot go out yet, or null. */
async function readinessProblem(req, campaign) {
  if (campaign.channel === 'whatsapp') {
    if (!campaign.templateId) return 'Choose an approved WhatsApp template. WhatsApp only lets a business start a chat with one.';
    const template = await loadTemplate(req, campaign.templateId).catch(() => null);
    if (!template) return 'The chosen template no longer exists.';
    if (!template.active) return 'The chosen template is switched off.';
    if (!template.whatsappTemplateName) return 'The chosen template has no approved WhatsApp template name. Add it on the Templates page.';
  } else {
    if (!campaign.subject?.trim()) return 'Add a subject for the email.';
    if (!campaign.bodyText?.trim() && !campaign.bodyHtml?.trim()) return 'Write the email.';
  }
  const connection = await getConnected(req.companyId, campaign.channel);
  if (!connection) return `${CHANNEL_LABEL[campaign.channel]} is not connected. Ask an admin to connect it under Integrations.`;
  if (connection.mode === 'live' && campaign.channel === 'whatsapp') {
    const blocked = approvalBlock(await loadTemplate(req, campaign.templateId));
    if (blocked) return blocked;
  }
  if (connection.mode === 'live' && campaign.channel === 'email') {
    // Resend refuses every email from a domain it has not verified, so a bulk send would only fail. Not being able to
    // check (a send-only key) never blocks.
    const { domain } = await sendingCheck({ companyId: req.companyId, channel: 'email' });
    if (domain?.checked && domain.status !== 'verified') return `${domain.message} Verify it in Resend before sending a campaign.`;
  }
  return null;
}

/** Freezes the audience: one recipient row per lead, with those who cannot be messaged already marked skipped and why. */
async function freezeAudience(req, campaign) {
  const preview = await previewAudience({ req, channel: campaign.channel, audience: campaign.audience });
  if (preview.tooLarge) throw invalid('audience', `This audience has ${preview.matched} leads; one campaign can have at most ${preview.limit}. Narrow the filters.`);
  if (preview.eligible === 0) throw invalid('audience', 'No lead in this audience can be messaged: none has an address on this channel without having opted out.');

  await CampaignRecipient.deleteMany({ campaignId: campaign._id }); // only a draft gets here, so nothing was ever sent
  const rows = [];
  const flush = async () => {
    if (rows.length) await CampaignRecipient.insertMany(rows.splice(0), { ordered: false });
  };
  const select = campaign.channel === 'whatsapp' ? 'phoneNormalized consent' : 'email consent';
  for await (const lead of Lead.find(audienceFilter(req, campaign.audience)).select(select).lean().cursor()) {
    const row = { companyId: req.companyId, campaignId: campaign._id, leadId: lead._id, status: 'pending' };
    const address = campaign.channel === 'whatsapp' ? lead.phoneNormalized : lead.email;
    if (!address) Object.assign(row, { status: 'skipped', skipReason: 'no_address' });
    else if (lead.consent?.[campaign.channel]?.status === 'withdrawn') Object.assign(row, { status: 'skipped', skipReason: 'opted_out' });
    rows.push(row);
    if (rows.length >= 1000) await flush();
  }
  await flush();
  campaign.totals = { matched: preview.matched, eligible: preview.eligible, skipped: preview.matched - preview.eligible };
}

export async function launchCampaign({ req, id, scheduledAt }) {
  const campaign = await loadCampaign(req, id);
  if (campaign.status !== 'draft') throw new AppError('Only a draft campaign can be started or scheduled.', { status: 409, code: 'NOT_DRAFT' });
  const problem = await readinessProblem(req, campaign);
  if (problem) throw new AppError(problem, { status: 409, code: 'NOT_READY' });
  if (scheduledAt && new Date(scheduledAt).getTime() < Date.now() + 60_000) throw invalid('scheduledAt', 'Pick a time at least a minute from now');

  await freezeAudience(req, campaign);
  campaign.launchedBy = req.user._id;
  campaign.pausedReason = undefined;
  if (scheduledAt) {
    campaign.status = 'scheduled';
    campaign.scheduledAt = new Date(scheduledAt);
  } else {
    campaign.status = 'running';
    campaign.startedAt = new Date();
    campaign.scheduledAt = undefined;
  }
  await campaign.save();
  await writeAudit({
    req,
    action: scheduledAt ? 'campaign.schedule' : 'campaign.start',
    entityType: 'Campaign',
    entityId: campaign._id,
    summary: `${scheduledAt ? 'Scheduled' : 'Started'} campaign "${campaign.name}" for ${campaign.totals.eligible} lead(s)`,
    meta: { eligible: campaign.totals.eligible, skipped: campaign.totals.skipped, scheduledAt },
  });
  return serializeCampaign(campaign);
}

const TRANSITIONS = {
  pause: { from: ['running'], to: 'paused' },
  resume: { from: ['paused'], to: 'running' },
  unschedule: { from: ['scheduled'], to: 'draft' },
  cancel: { from: ['scheduled', 'running', 'paused'], to: 'cancelled' },
};

export async function changeCampaign({ req, id, action }) {
  const rule = TRANSITIONS[action];
  const campaign = await loadCampaign(req, id);
  if (!rule.from.includes(campaign.status)) throw new AppError(`A ${campaign.status} campaign cannot be ${action}d.`, { status: 409, code: 'BAD_STATE' });
  if (action === 'resume') {
    const problem = await readinessProblem(req, campaign);
    if (problem) throw new AppError(problem, { status: 409, code: 'NOT_READY' });
    campaign.pausedReason = undefined;
  }
  campaign.status = rule.to;
  if (action === 'pause') campaign.pausedReason = 'Paused by a person';
  if (action === 'unschedule') {
    await CampaignRecipient.deleteMany({ campaignId: campaign._id });
    campaign.scheduledAt = undefined;
    campaign.totals = { matched: 0, eligible: 0, skipped: 0 };
  }
  if (action === 'cancel') {
    // Whatever was not sent yet never will be. Messages already with the provider cannot be recalled.
    await CampaignRecipient.updateMany({ campaignId: campaign._id, status: { $in: ['pending', 'processing'] } }, { $set: { status: 'skipped', skipReason: 'campaign_cancelled' } });
    campaign.finishedAt = new Date();
    campaign.waitingReason = undefined;
  }
  await campaign.save();
  await writeAudit({ req, action: `campaign.${action}`, entityType: 'Campaign', entityId: campaign._id, summary: `${action[0].toUpperCase()}${action.slice(1)} campaign "${campaign.name}"` });
  return serializeCampaign(campaign);
}

/* ------------------------------------------------------------- test send */

/** Sends one real copy to an address the person types, with example values. Nothing is recorded against a lead. */
export async function testSend({ req, id, to }) {
  const campaign = await loadCampaign(req, id);
  const problem = await readinessProblem(req, campaign);
  if (problem) throw new AppError(problem, { status: 409, code: 'NOT_READY' });
  const connection = await getConnected(req.companyId, campaign.channel);
  const provider = providerKey(campaign.channel, connection);
  const log = { companyId: req.companyId, channel: campaign.channel, provider, source: 'test', attempt: 1 };

  let address = String(to ?? '').trim();
  if (campaign.channel === 'whatsapp') {
    address = normalizePhone(address);
    if (!address) throw invalid('to', 'Enter a valid phone number with country code, e.g. +919876543210');
  } else if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(address)) {
    throw invalid('to', 'Enter a valid email address');
  }
  if (connection.mode === 'simulated') {
    await logDelivery({ ...log, event: 'simulated' });
    return { status: 'simulated', sent: false, message: 'Simulated mode is on, so nothing was sent. Switch the channel to Live under Integrations to send a real test.' };
  }

  const args = { mode: connection.mode, config: connection.config, secrets: connection.secrets, to: address };
  try {
    let providerMessageId;
    if (campaign.channel === 'email') {
      const mail = renderEmail({ campaign, vars: SAMPLE_VARS, link: linkFor(req.companyId, req.user._id) });
      providerMessageId = await deliver('email', { ...args, subject: `[Test] ${mail.subject}`, text: mail.text, html: mail.html, headers: mail.headers });
    } else {
      const template = await loadTemplate(req, campaign.templateId);
      const rendered = renderWhatsapp({ template, vars: SAMPLE_VARS });
      providerMessageId = await deliver('whatsapp', { ...args, text: rendered.text, template: { name: template.whatsappTemplateName, language: template.language, params: rendered.params } });
    }
    await logDelivery({ ...log, event: 'sent', providerMessageId });
    return { status: 'sent', sent: true, providerMessageId, message: 'The provider accepted the test message. Delivery is confirmed only by its own report.' };
  } catch (error) {
    if (!(error instanceof SendError)) throw error;
    await logDelivery({ ...log, event: 'failed', error: error.message, errorCode: error.code });
    throw new AppError(`The test message was not sent: ${error.message}`, { status: 502, code: 'SEND_FAILED' });
  }
}

/* --------------------------------------------------------------- reports */

const idsOf = (rows) => rows.map((r) => r.leadId);

/**
 * What the leads a campaign messaged did afterwards (replies, stage, site visits, bookings, money received). Counted from
 * the moment the campaign started. Figures the caller may not see are null.
 */
async function attribution(req, campaign) {
  const done = await CampaignRecipient.find({ campaignId: campaign._id, status: 'done' }).select('leadId').lean();
  const leadIds = idsOf(done);
  const since = campaign.startedAt ?? campaign.createdAt;
  const can = (p) => hasPermission(req.permissions, p);

  const outcome = { messaged: leadIds.length, replied: 0, stages: [], won: 0, siteVisits: null, bookings: null };
  if (leadIds.length) {
    const [replied, stages, visits, bookings] = await Promise.all([
      Communication.distinct('leadId', { companyId: req.companyId, leadId: { $in: leadIds }, direction: 'in', createdAt: { $gte: since } }),
      Lead.aggregate([{ $match: { _id: { $in: leadIds } } }, { $group: { _id: { stage: '$stageKey', category: '$stageCategory' }, n: { $sum: 1 } } }]),
      can('sitevisit:view')
        ? SiteVisit.aggregate([
            { $match: { companyId: req.companyId, leadId: { $in: leadIds }, createdAt: { $gte: since } } },
            { $group: { _id: '$status', leads: { $addToSet: '$leadId' }, n: { $sum: 1 } } },
          ])
        : null,
      can('booking:view')
        ? Booking.aggregate([
            { $match: { companyId: req.companyId, leadId: { $in: leadIds }, createdAt: { $gte: since }, isActive: true } },
            { $group: { _id: null, leads: { $addToSet: '$leadId' }, n: { $sum: 1 }, value: { $sum: '$agreedPriceMinor' }, paid: { $sum: { $subtract: ['$totals.paidMinor', { $ifNull: ['$totals.refundedMinor', 0] }] } } } },
          ])
        : null,
    ]);
    outcome.replied = replied.length;
    outcome.stages = stages.map((s) => ({ stageKey: s._id.stage, category: s._id.category, count: s.n }));
    outcome.won = stages.filter((s) => s._id.category === 'won').reduce((a, s) => a + s.n, 0);
    if (visits) {
      const leads = new Set(visits.flatMap((v) => v.leads.map(String)));
      outcome.siteVisits = { leads: leads.size, scheduled: visits.reduce((a, v) => a + v.n, 0), completed: visits.find((v) => v._id === 'completed')?.n ?? 0 };
    }
    if (bookings) {
      const b = bookings[0];
      outcome.bookings = { leads: b?.leads.length ?? 0, count: b?.n ?? 0, valueMinor: b?.value ?? 0, // revenue = money received, minus refunds
        revenueMinor: can('payment:view') ? (b?.paid ?? 0) : null };
    }
  }
  return outcome;
}

/**
 * What happened: how many were messaged, delivery results straight from the provider's reports, and what the
 * messaged leads did afterwards (replied, moved stage, visited, booked, paid). "Afterwards" means after the campaign started.
 */
export async function campaignReport({ req, id }) {
  const campaign = await loadCampaign(req, id);
  const progress = (await progressOf([campaign])).get(campaign._id.toString());

  const [byStatus, byError, skipped] = await Promise.all([
    Communication.aggregate([{ $match: { campaignId: campaign._id } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
    Communication.aggregate([
      { $match: { campaignId: campaign._id, status: { $in: ['failed', 'bounced'] } } },
      { $group: { _id: { code: { $ifNull: ['$errorCode', 'unknown'] }, error: '$error' }, n: { $sum: 1 } } },
      { $sort: { n: -1 } },
      { $limit: 10 },
    ]),
    CampaignRecipient.aggregate([{ $match: { campaignId: campaign._id, status: 'skipped' } }, { $group: { _id: '$skipReason', n: { $sum: 1 } } }]),
  ]);
  const delivery = Object.fromEntries(MESSAGE_STATUSES.map((s) => [s, byStatus.find((r) => r._id === s)?.n ?? 0]));
  const messaged = Object.values(delivery).reduce((a, b) => a + b, 0);

  const outcome = await attribution(req, campaign);

  return {
    campaign: serializeCampaign(campaign, { progress }),
    audience: { matched: campaign.totals.matched, eligible: campaign.totals.eligible, skipped: campaign.totals.skipped },
    execution: { ...progress, messages: messaged },
    delivery,
    skipped: Object.fromEntries(skipped.map((r) => [r._id ?? 'unknown', r.n])),
    failures: byError.map((r) => ({ code: r._id.code, message: r._id.error ?? null, count: r.n })),
    outcome,
  };
}

/** The leads behind a number in the report: skipped (with the reason) or failed/bounced (with the provider's reason). */
export async function campaignOutcomes({ req, id, kind, page = 1, limit = 20 }) {
  const campaign = await loadCampaign(req, id);
  let result;
  let rows;
  if (kind === 'skipped') {
    result = await paginate(CampaignRecipient, { campaignId: campaign._id, status: 'skipped' }, { page, limit, sort: { _id: 1 } });
    rows = result.data.map((r) => ({ leadId: r.leadId, reason: r.skipReason, detail: r.detail ?? null }));
  } else {
    result = await paginate(Communication, { campaignId: campaign._id, status: { $in: ['failed', 'bounced'] } }, { page, limit, sort: { updatedAt: -1 } });
    rows = result.data.map((r) => ({ leadId: r.leadId, reason: r.status, detail: r.error ?? null, code: r.errorCode ?? null, communicationId: r._id.toString() }));
  }
  const visible = await Lead.find({ $and: [leadScopeFilter(req), { _id: { $in: rows.map((r) => r.leadId) } }] }).select('name leadCode').lean();
  const byId = new Map(visible.map((l) => [l._id.toString(), l]));
  return {
    data: rows.map((r) => ({ ...r, leadId: r.leadId.toString(), leadName: byId.get(r.leadId.toString())?.name ?? 'Lead you cannot see', leadCode: byId.get(r.leadId.toString())?.leadCode ?? '' })),
    meta: result.meta,
  };
}

/** What the channel can carry, for the review step: speed, daily room and (Resend) the domain's state. */
export async function channelCapacity({ req, channel }) {
  return sendingCheck({ companyId: req.companyId, channel });
}

const DAY = 24 * 60 * 60 * 1000;

/**
 * One row per campaign that started in the period, for the Reports page: how many were messaged, delivery results,
 * and what those leads did next, including revenue. The same figures as each campaign's own report.
 */
export async function campaignPerformance({ req, from, to }) {
  const start = from ?? new Date(Date.now() - 30 * DAY);
  const end = to ?? new Date();
  const campaigns = await Campaign.find({ companyId: req.companyId, status: { $ne: 'draft' }, startedAt: { $gte: start, $lt: end } })
    .sort({ startedAt: -1 })
    .limit(50)
    .populate('createdBy', 'name');
  if (!campaigns.length) return { range: { from: start, to: end }, campaigns: [], totals: null };

  const delivery = await Communication.aggregate([
    { $match: { campaignId: { $in: campaigns.map((c) => c._id) } } },
    { $group: { _id: { c: '$campaignId', s: '$status' }, n: { $sum: 1 } } },
  ]);
  const rows = [];
  for (const campaign of campaigns) {
    const mine = delivery.filter((d) => d._id.c.equals(campaign._id));
    const count = (...statuses) => mine.filter((d) => statuses.includes(d._id.s)).reduce((a, d) => a + d.n, 0);
    const outcome = await attribution(req, campaign);
    rows.push({
      id: campaign._id.toString(),
      name: campaign.name,
      channel: campaign.channel,
      status: campaign.status,
      startedAt: campaign.startedAt,
      messaged: outcome.messaged,
      delivered: count('delivered', 'read'),
      read: count('read'),
      failed: count('failed', 'bounced'),
      replied: outcome.replied,
      won: outcome.won,
      siteVisitLeads: outcome.siteVisits?.leads ?? null,
      bookingLeads: outcome.bookings?.leads ?? null,
      bookedValueMinor: outcome.bookings?.valueMinor ?? null,
      revenueMinor: outcome.bookings?.revenueMinor ?? null,
    });
  }
  const sum = (key) => (rows.every((r) => r[key] === null) ? null : rows.reduce((a, r) => a + (r[key] ?? 0), 0));
  return {
    range: { from: start, to: end },
    campaigns: rows,
    totals: { messaged: sum('messaged'), delivered: sum('delivered'), failed: sum('failed'), replied: sum('replied'), won: sum('won'), bookedValueMinor: sum('bookedValueMinor'), revenueMinor: sum('revenueMinor') },
  };
}
