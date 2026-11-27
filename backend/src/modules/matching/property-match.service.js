// Smart property matching: which available units fit what a lead asked for.
//
// Nothing here is stored. A match is computed from the lead's requirement and the inventory AS IT IS NOW, so the status
// and price shown are always live and there is no second copy to go stale. It also never reserves or changes a unit:
// reserving is a booking, which only a person can create.
import { shortMoney } from '../../utils/money.js';
import { Property } from '../properties/property.model.js';
import { Project } from '../projects/project.model.js';

/** How much each criterion counts. Only the criteria the lead actually specified take part in the percentage. */
export const MATCH_WEIGHTS = { budget: 30, location: 20, type: 15, configuration: 10, area: 10, amenities: 10, project: 5 };
const MIN_PERCENT = 40; // below this a unit is not suggested
const MAX_CANDIDATES = 500;

const norm = (value) => String(value ?? '').trim().toLowerCase();

function leadPlaces(lead) {
  return [lead.location?.locality, lead.location?.city, ...(lead.location?.preferredLocations ?? [])].map(norm).filter(Boolean);
}

function budgetScore(lead, property) {
  const { budgetMinMinor: min, budgetMaxMinor: max } = lead.requirement ?? {};
  const price = property.priceMinor;
  if (min == null && max == null) return null;
  if ((max == null || price <= max) && (min == null || price >= min)) return { score: 1, note: `${shortMoney(price)} is within the budget` };
  if (max != null && price > max) {
    const over = (price - max) / max;
    if (over <= 0.1) return { score: 0.5, note: `${shortMoney(price)} is ${Math.round(over * 100)}% above the maximum budget` };
    if (over <= 0.2) return { score: 0.25, note: `${shortMoney(price)} is ${Math.round(over * 100)}% above the maximum budget` };
    return { score: 0, hard: true, note: `${shortMoney(price)} is above the maximum budget of ${shortMoney(max)}` };
  }
  const under = (min - price) / min;
  return { score: under <= 0.15 ? 0.7 : 0.4, note: `${shortMoney(price)} is below the minimum budget (cheaper than asked)` };
}

function locationScore(lead, property, project) {
  const places = leadPlaces(lead);
  if (!places.length) return null;
  const locality = norm(property.address?.locality ?? project?.address?.locality);
  const city = norm(property.address?.city ?? project?.address?.city);
  if (locality && places.includes(locality)) return { score: 1, note: `In ${property.address?.locality ?? project?.address?.locality}, a preferred area` };
  if (city && places.includes(city)) return { score: 0.7, note: `In ${property.address?.city ?? project?.address?.city}, the preferred city` };
  return { score: 0, hard: Boolean(city), note: city ? `In ${property.address?.city ?? project?.address?.city}, outside the preferred areas` : 'Location of the unit is not recorded' };
}

function typeScore(lead, property) {
  const types = lead.requirement?.propertyTypes ?? [];
  if (!types.length) return null;
  return types.includes(property.type)
    ? { score: 1, note: `Property type ${property.type} is what the lead asked for` }
    : { score: 0, note: `Type is ${property.type}, the lead asked for ${types.join(', ')}` };
}

const compact = (value) => norm(value).replace(/\s+/g, '');

function configurationScore(lead, property) {
  const wantedText = lead.requirement?.configuration;
  const wantedBeds = lead.requirement?.bedrooms;
  if (!wantedText && wantedBeds == null) return null;
  if (wantedText && property.configuration && compact(wantedText) === compact(property.configuration)) return { score: 1, note: `${property.configuration} as requested` };
  if (wantedBeds != null && property.bedrooms != null) {
    const gap = Math.abs(property.bedrooms - wantedBeds);
    if (gap === 0) return { score: 1, note: `${property.bedrooms} bedrooms as requested` };
    if (gap === 1) return { score: 0.4, note: `${property.bedrooms} bedrooms, the lead asked for ${wantedBeds}` };
    return { score: 0, note: `${property.bedrooms} bedrooms, the lead asked for ${wantedBeds}` };
  }
  return { score: 0, note: `Configuration ${property.configuration ?? 'not recorded'} does not match ${wantedText ?? `${wantedBeds} bedrooms`}` };
}

export const areaOf = (property) => property.area?.carpetSqFt ?? property.area?.builtUpSqFt ?? property.area?.superBuiltUpSqFt ?? property.area?.plotSqFt ?? null;

function areaScore(lead, property) {
  const { minAreaSqFt: min, maxAreaSqFt: max } = lead.requirement ?? {};
  if (min == null && max == null) return null;
  const area = areaOf(property);
  if (area == null) return { score: 0, note: 'Area of the unit is not recorded' };
  if ((min == null || area >= min) && (max == null || area <= max)) return { score: 1, note: `${area} sq ft is within the wanted area` };
  const target = area < (min ?? 0) ? min : max;
  const off = Math.abs(area - target) / target;
  return { score: off <= 0.1 ? 0.6 : 0, note: `${area} sq ft is ${Math.round(off * 100)}% ${area < (min ?? 0) ? 'below' : 'above'} the wanted area` };
}

function amenitiesScore(lead, property, project) {
  const wanted = (lead.requirement?.features ?? []).map(norm).filter(Boolean);
  if (!wanted.length) return null;
  const have = new Set([...(property.amenities ?? []), ...(project?.amenities ?? [])].map(norm));
  const found = wanted.filter((w) => have.has(w));
  const missing = wanted.length - found.length;
  return { score: found.length / wanted.length, note: found.length ? `Has ${found.join(', ')}${missing ? `; missing ${missing} of ${wanted.length} wanted` : ''}` : `None of the ${wanted.length} wanted amenities are listed` };
}

function projectScore(lead, property, project) {
  const projects = (lead.interestedProjectIds ?? []).map(String);
  const units = (lead.interestedPropertyIds ?? []).map(String);
  if (!projects.length && !units.length) return null;
  if (units.includes(String(property._id))) return { score: 1, note: 'The lead marked this exact unit as interesting' };
  if (property.projectId && projects.includes(String(property.projectId))) return { score: 1, note: `In ${project?.name ?? 'a project'} the lead is interested in` };
  return { score: 0, note: 'Not in a project the lead is interested in' };
}

const LABELS = { budget: 'Budget', location: 'Location', type: 'Property type', configuration: 'Configuration', area: 'Area', amenities: 'Amenities', project: 'Project' };

/**
 * Scores one unit against a lead. Returns the weighted percentage over the criteria the lead specified, plus one line
 * of reasoning per criterion so a person can see WHY it matched. Exported for the lead score, which reuses the same logic.
 */
export function scoreProperty(lead, property, project) {
  const parts = {
    budget: budgetScore(lead, property),
    location: locationScore(lead, property, project),
    type: typeScore(lead, property),
    configuration: configurationScore(lead, property),
    area: areaScore(lead, property),
    amenities: amenitiesScore(lead, property, project),
    project: projectScore(lead, property, project),
  };
  let earned = 0;
  let possible = 0;
  const rationale = [];
  for (const [key, part] of Object.entries(parts)) {
    if (!part) continue; // not specified by the lead: it neither helps nor hurts
    earned += part.score * MATCH_WEIGHTS[key];
    possible += MATCH_WEIGHTS[key];
    rationale.push({ key, label: LABELS[key], result: part.score >= 0.95 ? 'match' : part.score > 0 ? 'partial' : 'miss', note: part.note });
  }
  let percent = possible ? Math.round((earned / possible) * 100) : 0;
  // A unit far over budget, or in a city the lead did not name, is not a partial match: no other criterion makes up for it.
  if (Object.values(parts).some((part) => part?.hard)) percent = Math.min(percent, MIN_PERCENT - 5);
  return { percent, criteria: rationale.length, rationale, parts };
}

/** The purposes a unit can serve for this lead: buying or investing means "sale", renting means "rent". */
function listingPurposeFor(lead) {
  const purpose = lead.requirement?.purpose;
  if (purpose === 'rent') return 'rent';
  if (purpose === 'sell') return null; // a seller is not shopping the inventory
  return 'sale';
}

/** Loads the live candidates once (available, not archived), with the project each belongs to. */
export async function loadCandidates(companyId, lead) {
  const purpose = listingPurposeFor(lead);
  if (!purpose) return { properties: [], projects: new Map(), purposeBlocked: true };
  const properties = await Property.find({ companyId, status: 'available', archivedAt: null, listingPurpose: purpose }).limit(MAX_CANDIDATES).lean();
  const projectIds = [...new Set(properties.map((p) => p.projectId).filter(Boolean).map(String))];
  const projects = new Map((await Project.find({ companyId, _id: { $in: projectIds } }).select('name address amenities').lean()).map((p) => [String(p._id), p]));
  return { properties, projects, purposeBlocked: false };
}

const hasAnyRequirement = (lead) => {
  const r = lead.requirement ?? {};
  return Boolean(
    r.budgetMinMinor != null || r.budgetMaxMinor != null || r.propertyTypes?.length || r.configuration || r.bedrooms != null || r.minAreaSqFt != null || r.maxAreaSqFt != null ||
      r.features?.length || lead.location?.city || lead.location?.locality || lead.location?.preferredLocations?.length || lead.interestedProjectIds?.length || lead.interestedPropertyIds?.length,
  );
};

/** Matching units for a lead, best first. `limit` caps the list (default 10). */
export async function matchPropertiesForLead({ companyId, lead, limit = 10 }) {
  const generatedAt = new Date();
  if (!hasAnyRequirement(lead)) {
    return { generatedAt, matches: [], message: 'This lead has no requirement recorded yet (budget, location, type). Add some to see matching properties.' };
  }
  const { properties, projects, purposeBlocked } = await loadCandidates(companyId, lead);
  if (purposeBlocked) return { generatedAt, matches: [], message: 'A lead who wants to sell is not matched against inventory.' };

  const scored = properties
    .map((property) => {
      const project = property.projectId ? projects.get(String(property.projectId)) : null;
      return { property, project, ...scoreProperty(lead, property, project) };
    })
    .filter((m) => m.percent >= MIN_PERCENT)
    .sort((a, b) => b.percent - a.percent || a.property.priceMinor - b.property.priceMinor)
    .slice(0, limit);

  const matches = scored.map(({ property: p, project, percent, rationale }) => ({
    propertyId: p._id.toString(),
    title: p.title,
    unitNumber: p.unitNumber ?? null,
    project: project ? { id: project._id.toString(), name: project.name } : null,
    type: p.type,
    configuration: p.configuration ?? null,
    bedrooms: p.bedrooms ?? null,
    areaSqFt: areaOf(p),
    city: p.address?.city ?? project?.address?.city ?? null,
    locality: p.address?.locality ?? project?.address?.locality ?? null,
    priceMinor: p.priceMinor,
    // Live: read from the inventory just now. A unit booked a second later disappears on the next request.
    availability: p.status,
    matchPercent: percent,
    rationale,
  }));
  return { generatedAt, matches, message: matches.length ? null : 'No available property fits this lead well enough right now.' };
}
