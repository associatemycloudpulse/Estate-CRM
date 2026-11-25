/** Shared API-shaped fixtures for component tests. */
export const lookups = {
  stages: [
    { key: 'new', name: 'New / Initial', category: 'open', color: '#64748b', order: 0 },
    { key: 'contacted', name: 'Contacted', category: 'open', color: '#0ea5e9', order: 1 },
    { key: 'won', name: 'Won / Booking Confirmed', category: 'won', color: '#16a34a', order: 2 },
    { key: 'lost', name: 'Lost', category: 'lost', color: '#dc2626', order: 3 },
  ],
  lostReasons: [
    { key: 'price_too_high', label: 'Price too high' },
    { key: 'not_interested', label: 'Not interested' },
  ],
  sources: [
    { id: 's1', key: 'website', name: 'Website', channel: 'web_form', standard: false, detail: { label: 'Landing page or website URL', placeholder: 'https://example.com/launch' }, platforms: [] },
    { id: 's2', key: 'facebook', name: 'Facebook', channel: 'paid_social', standard: false, detail: null, platforms: [] },
    { id: 's3', key: 'meta_ads', name: 'Meta Ads', channel: 'paid_social', standard: false, detail: { label: 'Ad or form name', placeholder: 'Optional' }, platforms: ['facebook', 'instagram'] },
    // WhatsApp and Email are the only sources offered for a new lead.
    { id: 's5', key: 'whatsapp', name: 'WhatsApp', channel: 'messaging', standard: true, detail: { label: 'Entry details', placeholder: 'e.g. Click-to-WhatsApp ad' }, platforms: [] },
    { id: 's6', key: 'email', name: 'Email', channel: 'messaging', standard: true, detail: { label: 'Email subject or mailer', placeholder: 'e.g. Diwali offer mailer' }, platforms: [] },
  ],
  priorities: ['hot', 'warm', 'cold', 'not_assessed'],
  assignmentMode: 'manual',
  currency: 'INR',
};

export const lead = (over = {}) => ({
  id: 'l1',
  leadCode: 'LD-000001',
  name: 'Anita Rao',
  phone: '+919811100001',
  altPhone: null,
  email: 'anita@test.local',
  contactMasked: false,
  location: { city: 'Gurugram', locality: null, preferredLocations: [] },
  requirement: {
    purpose: 'buy',
    budgetMinMinor: 5_000_000,
    budgetMaxMinor: 9_000_000,
    bedrooms: 3,
    timeline: 'immediate',
    notes: null,
  },
  sourceId: 's1',
  sourceName: 'Website',
  sourceDetail: null,
  stageKey: 'new',
  stageCategory: 'open',
  stageEnteredAt: '2026-11-17T05:00:00.000Z',
  priority: 'hot',
  lostReasonKey: null,
  lostNote: null,
  ownerId: null,
  ownerName: null,
  teamId: null,
  teamName: null,
  tags: [],
  duplicateOf: null,
  archivedAt: null,
  createdAt: '2026-11-17T05:00:00.000Z',
  updatedAt: '2026-11-17T05:00:00.000Z',
  ...over,
});

export const meta = (total, over = {}) => ({
  page: 1,
  limit: 10,
  total,
  totalPages: Math.max(Math.ceil(total / 10), 1),
  ...over,
});
