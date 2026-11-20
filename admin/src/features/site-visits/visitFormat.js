// Labels shared by the site-visit pages.
export const VISIT_PURPOSES = [
  ['first_visit', 'First visit'],
  ['revisit', 'Revisit'],
  ['family_visit', 'Family visit'],
  ['negotiation', 'Price negotiation'],
  ['handover', 'Handover'],
  ['other', 'Other'],
];
export const purposeLabel = (value) => VISIT_PURPOSES.find(([v]) => v === value)?.[1] ?? value ?? '—';

export const INTEREST_LABEL = { high: 'High', medium: 'Medium', low: 'Low', none: 'Not interested' };

/** What each history entry is called on the timeline. */
export const EVENT_LABEL = {
  scheduled: 'Scheduled',
  confirmed: 'Confirmed',
  rescheduled: 'Rescheduled',
  edited: 'Details changed',
  reassigned: 'Agent changed',
  completed: 'Completed',
  feedback_updated: 'Feedback updated',
  cancelled: 'Cancelled',
  no_show: 'No-show',
};

export const isActiveVisit = (v) => v.status === 'scheduled' || v.status === 'confirmed';
