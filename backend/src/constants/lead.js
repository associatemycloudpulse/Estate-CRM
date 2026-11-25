/** Lead-related enums and the defaults every company starts with (docs/DATA_ARCHITECTURE.md §3.3, §3.9, §3.10). */

// "Lead temperature": how interested the customer is. `not_assessed` is the default until someone has spoken to them.
// The database field keeps its original name, `priority`, so every existing lead and report stays valid.
export const LEAD_PRIORITIES = ['hot', 'warm', 'cold', 'not_assessed'];
export const DEFAULT_LEAD_PRIORITY = 'not_assessed';
/** Social platform behind a Meta Ads lead. Stored on the lead next to the `meta_ads` source. */
export const LEAD_PLATFORMS = ['facebook', 'instagram'];
export const STAGE_CATEGORIES = ['open', 'won', 'lost', 'cancelled'];
export const LEAD_PURPOSES = ['buy', 'sell', 'rent', 'invest'];
export const LEAD_TIMELINES = ['immediate', '1_3_months', '3_6_months', '6_plus_months', 'unknown'];
export const LEAD_CREATED_VIA = ['manual', 'import', 'website', 'webhook', 'whatsapp', 'api'];
export const SOURCE_CHANNELS = ['web_form', 'paid_social', 'paid_search', 'messaging', 'portal', 'offline', 'manual'];
export const ASSIGNMENT_MODES = ['manual', 'automatic'];

export const DEFAULT_STALLED_DAYS = 7;

/** The ten pipeline stages from the requirements. Keys are immutable once leads use them. */
export const DEFAULT_STAGES = [
  { key: 'new', name: 'New', category: 'open', color: '#64748b' },
  { key: 'contacted', name: 'Contacted', category: 'open', color: '#0ea5e9' },
  { key: 'interested', name: 'Interested', category: 'open', color: '#6366f1' },
  { key: 'qualified', name: 'Qualified', category: 'open', color: '#8b5cf6' },
  { key: 'site_visit_scheduled', name: 'Site Visit Scheduled', category: 'open', color: '#f59e0b' },
  { key: 'site_visit_completed', name: 'Site Visit Completed', category: 'open', color: '#f97316' },
  { key: 'negotiation', name: 'Negotiation', category: 'open', color: '#14b8a6' },
  { key: 'won', name: 'Won', category: 'won', color: '#16a34a' },
  { key: 'lost', name: 'Lost', category: 'lost', color: '#dc2626' },
  { key: 'cancelled', name: 'Cancelled', category: 'cancelled', color: '#6b7280' },
].map((stage, index) => ({
  ...stage,
  order: index,
  active: true,
  requiredFields: [],
  allowedNext: [],
  stalledAfterDays: stage.category === 'open' ? DEFAULT_STALLED_DAYS : null,
}));

/** Stage keys that exist in every company and cannot be deleted (custom stages can, with a safe migration). */
export const BASELINE_STAGE_KEYS = DEFAULT_STAGES.map((stage) => stage.key);

/** Lead fields an administrator may require before a lead can enter a stage (path on the lead document). */
export const REQUIRED_FIELD_OPTIONS = [
  { path: 'email', label: 'Email address' },
  { path: 'altPhone', label: 'Alternate phone' },
  { path: 'location.city', label: 'City' },
  { path: 'location.locality', label: 'Locality' },
  { path: 'requirement.purpose', label: 'Purpose' },
  { path: 'requirement.propertyTypes', label: 'Property types' },
  { path: 'requirement.budgetMaxMinor', label: 'Maximum budget' },
  { path: 'requirement.bedrooms', label: 'Bedrooms' },
  { path: 'requirement.timeline', label: 'Buying timeline' },
  { path: 'interestedProjectIds', label: 'Interested projects' },
  { path: 'ownerId', label: 'Assigned owner' },
  { path: 'nextFollowUpAt', label: 'Next follow-up date' },
];

/** Where a stage change came from, kept on every stage history row. */
export const STAGE_CHANGE_VIA = ['created', 'manual', 'bulk', 'site_visit', 'booking', 'stage_removed', 'capture', 'import'];

export const DEFAULT_LOST_REASONS = [
  { key: 'price_too_high', label: 'Price too high' },
  { key: 'not_interested', label: 'Not interested' },
  { key: 'bought_elsewhere', label: 'Bought elsewhere' },
  { key: 'no_response', label: 'No response' },
  { key: 'location_mismatch', label: 'Location mismatch' },
  { key: 'financing_issue', label: 'Financing issue' },
  { key: 'other', label: 'Other' },
].map((reason) => ({ ...reason, active: true }));

export const DEFAULT_SOURCES = [
  { key: 'website', name: 'Website', channel: 'web_form' },
  { key: 'facebook', name: 'Facebook', channel: 'paid_social' },
  { key: 'instagram', name: 'Instagram', channel: 'paid_social' },
  { key: 'google', name: 'Google', channel: 'paid_search' },
  { key: 'portal', name: 'Property portal', channel: 'portal' },
  { key: 'referral', name: 'Referral', channel: 'offline' },
  { key: 'walk_in', name: 'Walk-in', channel: 'offline' },
  { key: 'whatsapp', name: 'WhatsApp', channel: 'messaging' },
  { key: 'manual', name: 'Manual entry', channel: 'manual' },
  // Standard acquisition sources. The legacy facebook / instagram / google / manual rows above stay for historical leads.
  { key: 'meta_ads', name: 'Meta Ads', channel: 'paid_social' },
  { key: 'google_ads', name: 'Google Ads', channel: 'paid_search' },
  { key: 'other', name: 'Other', channel: 'offline' },
  { key: 'email', name: 'Email', channel: 'messaging' },
  { key: 'qr_form', name: 'QR form', channel: 'web_form' },
];

/**
 * The only sources a person can pick for a new lead, and the only ones an acquisition campaign can run on: WhatsApp and
 * Email. How a lead entered the CRM is `createdVia`, not a source.
 */
export const STANDARD_SOURCE_KEYS = ['whatsapp', 'email'];
/** Source rows added to companies that predate them. The integrations still file leads under Meta Ads, Google Ads, Website and so on. */
export const ADDED_SOURCE_KEYS = ['meta_ads', 'google_ads', 'other', 'email'];
