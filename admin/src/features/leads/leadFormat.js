import { compactMoney, exactMoney } from '@/lib/utils/money';

export { compactMoney, formatMoney, fromMinor, toMinor } from '@/lib/utils/money';

/** A budget range, always in short form: ₹ 75 L – ₹ 1.2 Cr, ₹ 25 K. Pass `compact: false` only where the exact amount is needed. */
export function formatBudget(min, max, currency = 'INR', { compact = true } = {}) {
  const money = compact ? compactMoney : exactMoney;
  if (min == null && max == null) return '—';
  if (min != null && max != null) return `${money(min, currency)} – ${money(max, currency)}`;
  return min != null ? `From ${money(min, currency)}` : `Up to ${money(max, currency)}`;
}

export const PURPOSES = [
  ['buy', 'Buy'],
  ['sell', 'Sell'],
  ['rent', 'Rent'],
  ['invest', 'Invest'],
];

export const TIMELINES = [
  ['immediate', 'Immediately'],
  ['1_3_months', '1–3 months'],
  ['3_6_months', '3–6 months'],
  ['6_plus_months', '6+ months'],
  ['unknown', 'Not sure'],
];

export const PROPERTY_TYPES = [
  ['apartment', 'Apartment'],
  ['villa', 'Villa'],
  ['plot', 'Plot'],
  ['commercial', 'Commercial'],
  ['office', 'Office'],
  ['shop', 'Shop'],
  ['other', 'Other'],
];

/** Country dial codes offered next to phone fields. India first because bare 10-digit numbers are treated as Indian. */
export const COUNTRY_CODES = [
  ['+91', 'India (+91)'],
  ['+971', 'UAE (+971)'],
  ['+1', 'USA / Canada (+1)'],
  ['+44', 'UK (+44)'],
  ['+65', 'Singapore (+65)'],
  ['+966', 'Saudi Arabia (+966)'],
  ['+974', 'Qatar (+974)'],
  ['+61', 'Australia (+61)'],
];

/** Splits a stored phone such as +971501234567 into its dial code and national number. Unknown prefixes stay in the number. */
export function splitPhone(value) {
  const text = (value ?? '').trim();
  if (!text.startsWith('+')) return { code: '+91', number: text };
  const digits = text.replace(/[^d+]/g, '');
  const match = [...COUNTRY_CODES].map(([c]) => c).sort((a, b) => b.length - a.length).find((c) => digits.startsWith(c));
  return match ? { code: match, number: digits.slice(match.length) } : { code: '+91', number: text };
}

/** Joins a dial code and national number; a number typed with its own + or leading country code is kept as typed. */
export function joinPhone(code, number) {
  const n = (number ?? '').trim();
  if (!n) return '';
  const compact = n.replace(/[\s()-]/g, '');
  return compact.startsWith('+') ? compact : `${code}${compact.replace(/^0+/, '')}`;
}

/** "+919000000101" reads as "+91 9000000101". Masked numbers and unknown prefixes are shown as stored. */
export function displayPhone(value) {
  const text = value ?? '';
  if (!/^\+\d+$/.test(text)) return text;
  const code = COUNTRY_CODES.map(([c]) => c).sort((a, b) => b.length - a.length).find((c) => text.startsWith(c));
  return code ? [code, text.slice(code.length)].join(' ') : text;
}

/** "family-buyer" reads as "Family Buyer". */
export const tagLabel = (tag) => String(tag).split(/[-_\s]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');

/** What a source's extra detail is called on a card (a Meta Ads detail is the form the person filled in). */
const SOURCE_DETAIL_LABELS = {
  meta_ads: 'Enquiry Form',
  website: 'Landing page',
  qr_form: 'QR location',
  google_ads: 'Ad campaign',
  portal: 'Portal',
  referral: 'Referred by',
  whatsapp: 'Entry',
  email: 'Mailer',
  walk_in: 'Office',
};
export const sourceDetailLabel = (lead) => SOURCE_DETAIL_LABELS[lead.sourceKey] ?? 'Source detail';

/** The detail as a card shows it. A Meta Ads form name "Sector 54 3BHK Form" reads as "Sector 54 · 3BHK". */
export function sourceDetailText(lead) {
  const detail = extraSourceDetail(lead);
  if (lead.sourceKey !== 'meta_ads') return detail;
  const name = detail.replace(/\s+form$/i, '');
  return name.replace(/\s+(?:[-·|]\s*)?(\d+(?:\.\d+)?\s*BHK)\b/i, ' · $1');
}

/** "1,200 – 1,800 sq ft" style label for the preferred size range. */
export function formatArea(min, max) {
  if (min == null && max == null) return '—';
  if (min != null && max != null) return `${min} – ${max} sq ft`;
  return min != null ? `From ${min} sq ft` : `Up to ${max} sq ft`;
}

export const labelOf = (list, value) => list.find(([v]) => v === value)?.[1] ?? value ?? '—';

const CATEGORY_TONE = { open: 'info', won: 'success', lost: 'danger', cancelled: 'neutral' };
export const toneForCategory = (category) => CATEGORY_TONE[category] ?? 'neutral';

/** The source's extra detail, unless it only repeats the source name ("Email · Email"). */
export function extraSourceDetail(lead) {
  const detail = (lead.sourceDetail ?? '').trim();
  return detail.toLowerCase() === (lead.sourceName ?? '').trim().toLowerCase() ? '' : detail;
}

/** "Referral · Ravi Kumar": the lead source with its detail, as one line. */
export const sourceText = (lead) => [lead.sourceName, extraSourceDetail(lead)].filter(Boolean).join(' · ');

/**
 * Compact labels for badges and pipeline headers.
 * Full names stay in company settings / dropdowns; UI uses these for known keys.
 */
export const STAGE_SHORT_LABELS = {
  new: 'New',
  contacted: 'Contacted',
  interested: 'Interested',
  qualified: 'Qualified',
  site_visit_scheduled: 'Scheduled',
  site_visit_completed: 'Visited',
  negotiation: 'Negotiation',
  won: 'Won',
  lost: 'Lost',
  cancelled: 'Cancelled',
};

/** Finds a stage's full display name from the lookups list. */
export function stageName(stages, key) {
  return stages?.find((s) => s.key === key)?.name ?? key;
}

// Names the built-in stages have had (or have now). While a stage still carries one of them the compact label is used;
// once an administrator renames the stage, their name is shown everywhere.
const BUILT_IN_NAMES = new Set([
  ...Object.values(STAGE_SHORT_LABELS),
  'New / Initial',
  'Site Visit Scheduled',
  'Site Visit Completed',
  'Won / Booking Confirmed',
]);

/** Short UI label for a stage key. Renamed stages show their configured name. */
export function stageShortName(stages, key) {
  const configured = stages?.find((s) => s.key === key)?.name;
  if (configured && !BUILT_IN_NAMES.has(configured)) return configured;
  if (STAGE_SHORT_LABELS[key]) return STAGE_SHORT_LABELS[key];
  return configured ?? key;
}

/** Lead fields an administrator may require before a lead enters a stage. Mirrors REQUIRED_FIELD_OPTIONS in the API. */
export const REQUIRED_FIELD_OPTIONS = [
  ['email', 'Email address'],
  ['altPhone', 'Alternate phone'],
  ['location.city', 'City'],
  ['location.locality', 'Locality'],
  ['requirement.purpose', 'Purpose'],
  ['requirement.propertyTypes', 'Property types'],
  ['requirement.budgetMaxMinor', 'Maximum budget'],
  ['requirement.bedrooms', 'Bedrooms'],
  ['requirement.timeline', 'Buying timeline'],
  ['interestedProjectIds', 'Interested projects'],
  ['ownerId', 'Assigned owner'],
  ['nextFollowUpAt', 'Next follow-up date'],
];

/** Where a stage change came from, as shown in the stage history. */
export const STAGE_VIA_LABELS = {
  created: 'Lead created',
  manual: 'Moved by hand',
  bulk: 'Bulk move',
  site_visit: 'Site visit update',
  booking: 'Booking',
  stage_removed: 'Stage deleted',
  capture: 'Captured enquiry',
  import: 'Imported',
};

/** True when a stage lets a lead move straight to `targetKey` by hand. An empty rule list means any stage. */
export function stageAllows(stages, fromKey, targetKey) {
  const from = stages?.find((s) => s.key === fromKey);
  return !from?.allowedNext?.length || from.allowedNext.includes(targetKey);
}

/** "3d 4h", "5h 10m", "12m" for how long a lead stayed in a stage. */
export function formatDuration(ms) {
  if (ms == null) return '';
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return 'under a minute';
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  if (days) return hours ? `${days}d ${hours}h` : `${days}d`;
  if (hours) return `${hours}h ${minutes % 60}m`;
  return `${minutes}m`;
}

/** Stage colour from lookups, if the company set one. */
export function stageColor(stages, key) {
  return stages?.find((s) => s.key === key)?.color ?? null;
}

const BHK = ['1 BHK', '2 BHK', '3 BHK', '4 BHK', '5+ BHK'];

/**
 * Preferred configurations for each property type (keys are the fixed property-type keys; the company only relabels them).
 * A type missing here, or "other", has no configuration to choose.
 */
export const CONFIGURATIONS_BY_TYPE = {
  apartment: ['Studio', '1 RK', ...BHK],
  villa: BHK, // independent house / villa
  plot: ['Residential Plot', 'Commercial Plot', 'Agricultural Land'],
  commercial: ['Office Space', 'Retail Shop', 'Showroom', 'Warehouse'],
  office: ['Office Space'],
  shop: ['Retail Shop', 'Showroom'],
};

/** The configurations to offer for a property type (empty when none apply). */
export const configurationsFor = (propertyType) => CONFIGURATIONS_BY_TYPE[propertyType] ?? [];

/** Social platforms behind a Meta Ads lead. */
export const PLATFORMS = [
  ['facebook', 'Facebook'],
  ['instagram', 'Instagram'],
];
