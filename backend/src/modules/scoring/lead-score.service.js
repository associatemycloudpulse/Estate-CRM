// Advisory lead scoring. The settings choose which factors count and how much; every factor reads data that already lives
// in another collection (inventory, messages, follow-ups, site visits), so nothing is copied. The only thing stored is
// the result, on the lead itself: `lead.score`.
import { AppError } from '../../utils/AppError.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { Communication } from '../communications/communication.model.js';
import { FollowUp } from '../follow-ups/follow-up.model.js';
import { confirmsContact } from '../follow-ups/follow-up.constants.js';
import { Lead } from '../leads/lead.model.js';
import { loadLead } from '../leads/lead.shared.js';
import { loadCandidates, scoreProperty } from '../matching/property-match.service.js';
import { getSettingsDocument } from '../settings/company-settings.service.js';
import { CompanySettings } from '../settings/company-settings.model.js';
import { SiteVisit } from '../site-visits/site-visit.model.js';
import { DEFAULT_HIGH_MIN, DEFAULT_MEDIUM_MIN, SCORE_FACTORS, SCORE_FACTOR_KEYS, SCORE_FRESH_MS } from './scoring.constants.js';

const DAY = 24 * 60 * 60 * 1000;

/* ----------------------------------------------------------------- config */

/** The effective settings: the company's own values over the defaults. */
export function scoringConfigOf(settings) {
  const stored = settings?.scoring?.weights;
  const own = stored instanceof Map ? Object.fromEntries(stored) : (stored ?? {});
  const weights = Object.fromEntries(SCORE_FACTORS.map((f) => [f.key, Number.isFinite(own[f.key]) ? own[f.key] : f.defaultWeight]));
  return { weights, highMin: settings?.scoring?.highMin ?? DEFAULT_HIGH_MIN, mediumMin: settings?.scoring?.mediumMin ?? DEFAULT_MEDIUM_MIN };
}

export function serializeScoringConfig(settings) {
  const config = scoringConfigOf(settings);
  return {
    factors: SCORE_FACTORS.map((f) => ({ key: f.key, label: f.label, help: f.help, defaultWeight: f.defaultWeight, weight: config.weights[f.key] })),
    highMin: config.highMin,
    mediumMin: config.mediumMin,
  };
}

export async function getScoringConfig({ req }) {
  return serializeScoringConfig(await getSettingsDocument(req.companyId));
}

const invalid = (path, message) => new AppError('Validation failed', { status: 422, code: 'VALIDATION_ERROR', details: [{ in: 'body', path, message }] });

export async function updateScoringConfig({ req, body }) {
  const weights = {};
  for (const key of SCORE_FACTOR_KEYS) weights[key] = body.weights?.[key] ?? scoringConfigOf(await getSettingsDocument(req.companyId)).weights[key];
  if (!Object.values(weights).some((w) => w > 0)) throw invalid('weights', 'Keep at least one factor switched on (weight above 0)');
  if (body.mediumMin >= body.highMin) throw invalid('mediumMin', 'The Medium threshold must be lower than the High threshold');
  const before = serializeScoringConfig(await getSettingsDocument(req.companyId));
  await CompanySettings.updateOne({ companyId: req.companyId }, { $set: { 'scoring.weights': weights, 'scoring.mediumMin': body.mediumMin, 'scoring.highMin': body.highMin } });
  const after = serializeScoringConfig(await getSettingsDocument(req.companyId));
  await writeAudit({ req, action: 'settings.scoring_update', entityType: 'CompanySettings', summary: 'Changed lead scoring settings', before: { weights: before.factors.map((f) => [f.key, f.weight]), highMin: before.highMin, mediumMin: before.mediumMin }, after: { weights: after.factors.map((f) => [f.key, f.weight]), highMin: after.highMin, mediumMin: after.mediumMin } });
  return after;
}

/* ---------------------------------------------------------------- factors */

const TIMELINE_FRACTION = { immediate: 1, '1_3_months': 0.8, '3_6_months': 0.5, '6_plus_months': 0.2 };
const TIMELINE_TEXT = { immediate: 'Wants to buy immediately', '1_3_months': 'Plans to buy in 1-3 months', '3_6_months': 'Plans to buy in 3-6 months', '6_plus_months': 'Plans to buy in 6+ months' };

/** The places a lead asked for, as typed, each once: "Sector 54, Gurugram". */
function wantedPlaces(lead) {
  const { locality, city, preferredLocations = [] } = lead.location ?? {};
  const seen = new Map();
  for (const place of [locality, city, ...preferredLocations]) {
    const text = String(place ?? '').trim();
    if (text && !seen.has(text.toLowerCase())) seen.set(text.toLowerCase(), text);
  }
  return [...seen.values()].join(', ');
}

/** Budget, location and type use the best unit currently available, with the same logic the property matcher uses. */
async function inventoryFactors(companyId, lead) {
  const { properties, projects } = await loadCandidates(companyId, lead);
  const best = { budget: null, location: null, type: null };
  for (const property of properties) {
    const { parts } = scoreProperty(lead, property, property.projectId ? projects.get(String(property.projectId)) : null);
    for (const key of Object.keys(best)) {
      if (parts[key] && (!best[key] || parts[key].score > best[key].score)) best[key] = parts[key];
    }
  }
  const asked = {
    budget: lead.requirement?.budgetMinMinor != null || lead.requirement?.budgetMaxMinor != null,
    location: Boolean(lead.location?.city || lead.location?.locality || lead.location?.preferredLocations?.length),
    type: Boolean(lead.requirement?.propertyTypes?.length),
  };
  const read = (key, missingText) => {
    if (!asked[key]) return { fraction: 0, detail: missingText };
    if (!properties.length) return { fraction: 0, detail: 'No available inventory to compare with' };
    return { fraction: best[key]?.score ?? 0, detail: best[key]?.note ?? 'Nothing available fits' };
  };
  const location = read('location', 'No preferred location recorded');
  // When nothing fits, the "best" note is only about whichever unit came first and names a city the lead never asked
  // for. Say instead where nothing was found, in the lead's own places.
  if (asked.location && properties.length && !location.fraction) location.detail = `No available unit in ${wantedPlaces(lead)}`;
  return {
    budget_fit: read('budget', 'No budget recorded'),
    location_match: location,
    property_type: read('type', 'No property type recorded'),
  };
}

function timelineFactor(lead) {
  const timeline = lead.requirement?.timeline;
  return { fraction: TIMELINE_FRACTION[timeline] ?? 0, detail: TIMELINE_TEXT[timeline] ?? 'Buying timeline not known' };
}

async function engagementFactor(companyId, lead, now) {
  const inbound = await Communication.countDocuments({ companyId, leadId: lead._id, direction: 'in', createdAt: { $gte: new Date(now - 30 * DAY) } });
  const fraction = inbound >= 3 ? 1 : inbound === 2 ? 0.75 : inbound === 1 ? 0.5 : 0;
  return { fraction, detail: inbound ? `${inbound} message${inbound === 1 ? '' : 's'} from the customer in the last 30 days` : 'No messages from the customer in the last 30 days' };
}

async function followUpFactor(companyId, lead, now) {
  const rows = await FollowUp.find({ companyId, leadId: lead._id, status: { $in: ['completed', 'pending'] }, dueAt: { $gte: new Date(now - 90 * DAY) } }).select('status outcomeCode dueAt').lean();
  const done = rows.filter((r) => r.status === 'completed');
  const reached = done.filter((r) => confirmsContact(r.outcomeCode)).length;
  const overdue = rows.filter((r) => r.status === 'pending' && r.dueAt < now).length;
  const total = done.length + overdue;
  if (!total) return { fraction: 0, detail: 'No follow-ups in the last 90 days' };
  return { fraction: reached / total, detail: `${reached} of ${total} follow-ups reached the customer${overdue ? ` (${overdue} overdue)` : ''}` };
}

async function visitFactor(companyId, lead) {
  const visits = await SiteVisit.find({ companyId, leadId: lead._id }).select('status').lean();
  const has = (status) => visits.some((v) => v.status === status);
  if (!visits.length) return { fraction: 0, detail: 'No site visit yet' };
  if (has('completed')) return { fraction: 1, detail: 'Completed a site visit' };
  if (has('scheduled') || has('confirmed')) return { fraction: 0.6, detail: 'A site visit is scheduled' };
  return { fraction: 0.1, detail: 'Site visits were cancelled or missed' };
}

/* ------------------------------------------------------------ calculation */

/** Calculates (without saving) the score of a lead: value 0-100, category and the points of every factor. */
export async function calculateScore({ companyId, lead, settings, now = Date.now() }) {
  const config = scoringConfigOf(settings ?? (await getSettingsDocument(companyId)));
  const inventory = await inventoryFactors(companyId, lead);
  const raw = {
    ...inventory,
    buying_timeline: timelineFactor(lead),
    customer_engagement: await engagementFactor(companyId, lead, now),
    follow_up_response: await followUpFactor(companyId, lead, now),
    site_visit_activity: await visitFactor(companyId, lead),
  };
  const totalWeight = SCORE_FACTOR_KEYS.reduce((n, key) => n + config.weights[key], 0);
  const factors = SCORE_FACTORS.filter((f) => config.weights[f.key] > 0).map((f) => ({
    key: f.key,
    label: f.label,
    // Points out of 100: a factor's share of the total weight, times how well the lead did on it.
    max: Math.round((config.weights[f.key] / totalWeight) * 1000) / 10,
    points: Math.round((config.weights[f.key] / totalWeight) * raw[f.key].fraction * 1000) / 10,
    detail: raw[f.key].detail,
  }));
  const value = Math.round(factors.reduce((n, f) => n + f.points, 0));
  const category = value >= config.highMin ? 'high' : value >= config.mediumMin ? 'medium' : 'low';
  return { value, category, factors };
}

/** Calculates and stores the score. Written without touching `updatedAt`, so lists sorted by recent activity do not reshuffle. */
export async function refreshLeadScore({ companyId, leadId, settings }) {
  const lead = await Lead.findOne({ _id: leadId, companyId, mergedAt: null });
  if (!lead) return null;
  const score = { ...(await calculateScore({ companyId, lead, settings })), calculatedAt: new Date() };
  await Lead.updateOne({ _id: lead._id }, { $set: { score } }, { timestamps: false });
  return score;
}

export const serializeScore = (score) =>
  score?.value == null
    ? null
    : { value: score.value, category: score.category, factors: score.factors ?? [], calculatedAt: score.calculatedAt ?? null, advisory: true };

/** The score shown on the lead page. A missing or stale score is recalculated now. */
export async function getLeadScore({ req, id, refresh = false }) {
  const lead = await loadLead(req, id, { populate: false });
  const stale = !lead.score?.calculatedAt || Date.now() - lead.score.calculatedAt.getTime() > SCORE_FRESH_MS;
  if (refresh || stale) return serializeScore(await refreshLeadScore({ companyId: req.companyId, leadId: lead._id }));
  return serializeScore(lead.score);
}

/** Background pass: refreshes the oldest scores of open leads, a batch at a time. */
export async function refreshStaleScores({ batch = 200, now = Date.now() } = {}) {
  const stale = await Lead.find({
    stageCategory: 'open',
    archivedAt: null,
    mergedAt: null,
    $or: [{ 'score.calculatedAt': { $exists: false } }, { 'score.calculatedAt': { $lt: new Date(now - SCORE_FRESH_MS) } }],
  })
    .sort({ 'score.calculatedAt': 1 })
    .limit(batch)
    .select('companyId');
  let refreshed = 0;
  for (const lead of stale) {
    try {
      if (await refreshLeadScore({ companyId: lead.companyId, leadId: lead._id })) refreshed += 1;
    } catch (error) {
      console.error('[jobs] lead score refresh failed', lead._id.toString(), error.message);
    }
  }
  return { refreshed };
}
