// Lead score vocabulary. The score is advisory: it explains how promising a lead looks, and never replaces the pipeline
// stage or the Hot / Warm / Cold priority a person sets.

export const SCORE_FACTORS = [
  { key: 'budget_fit', label: 'Budget fit', defaultWeight: 20, help: 'Is there available inventory inside the lead\'s budget?' },
  { key: 'location_match', label: 'Location match', defaultWeight: 15, help: 'Is there available inventory in the places the lead prefers?' },
  { key: 'property_type', label: 'Property type', defaultWeight: 10, help: 'Is there available inventory of the type the lead wants?' },
  { key: 'buying_timeline', label: 'Buying timeline', defaultWeight: 20, help: 'How soon the lead plans to buy.' },
  { key: 'customer_engagement', label: 'Customer engagement', defaultWeight: 15, help: 'Messages the customer sent in the last 30 days.' },
  { key: 'follow_up_response', label: 'Follow-up response', defaultWeight: 10, help: 'How often follow-ups actually reached the customer.' },
  { key: 'site_visit_activity', label: 'Site visit activity', defaultWeight: 10, help: 'Visits scheduled, completed or missed.' },
];

export const SCORE_FACTOR_KEYS = SCORE_FACTORS.map((f) => f.key);
export const DEFAULT_HIGH_MIN = 70;
export const DEFAULT_MEDIUM_MIN = 40;
export const SCORE_CATEGORIES = ['high', 'medium', 'low'];
export const SCORE_CATEGORY_LABELS = { high: 'High', medium: 'Medium', low: 'Low' };

/** A stored score older than this is recalculated when someone opens the lead. */
export const SCORE_FRESH_MS = 60 * 60 * 1000;
