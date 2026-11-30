import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SourceBadge } from '@/features/leads/components/SourceBadge';

const icon = (lead) => render(<SourceBadge lead={lead} />).container.querySelector('svg')?.getAttribute('class') ?? '';

describe('SourceBadge', () => {
  it('shows an envelope for Email, not the WhatsApp logo that its messaging channel falls back to', () => {
    const cls = icon({ sourceName: 'Email', sourceKey: 'email', sourceChannel: 'messaging' });
    expect(cls).toContain('bi-envelope');
    expect(cls).not.toContain('bi-whatsapp');
  });

  it('still shows the WhatsApp logo for WhatsApp', () => {
    expect(icon({ sourceName: 'WhatsApp', sourceKey: 'whatsapp', sourceChannel: 'messaging' })).toContain('bi-whatsapp');
  });

  it('has its own icon for every standard source, so none falls back to another brand', () => {
    expect(icon({ sourceName: 'Meta Ads', sourceKey: 'meta_ads', sourceChannel: 'paid_social' })).toContain('bi-meta');
    expect(icon({ sourceName: 'Google Ads', sourceKey: 'google_ads', sourceChannel: 'paid_search' })).toContain('bi-google');
    expect(icon({ sourceName: 'Other', sourceKey: 'other', sourceChannel: 'offline' })).toContain('bi-three-dots');
  });

  it('falls back to the channel icon only for custom sources', () => {
    expect(icon({ sourceName: 'Hoarding', sourceKey: 'custom_hoarding', sourceChannel: 'offline' })).toContain('bi-people');
  });
});
