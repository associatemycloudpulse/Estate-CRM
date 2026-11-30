import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '@/test/render';
import { notificationTarget } from '@/features/notifications/notificationLink';
import { CampaignResults } from '@/features/reports/insights/CampaignResults';

vi.mock('@/features/reports/api/reports.api', () => ({ reportsApi: { summary: vi.fn(), agents: vi.fn(), insights: vi.fn(), campaigns: vi.fn() } }));

const row = (over = {}) => ({
  id: 'c1', name: 'Diwali offer', channel: 'email', status: 'completed', startedAt: '2026-11-17T07:00:00.000Z',
  messaged: 200, delivered: 180, read: 90, failed: 10, replied: 20, won: 2, siteVisitLeads: 5, bookingLeads: 2, bookedValueMinor: 1_200_000_000, revenueMinor: 250_000_000, ...over,
});

describe('CampaignResults', () => {
  it('lists each campaign with delivery, replies, bookings and the money received, with a total row', () => {
    renderWithProviders(
      <CampaignResults
        title="Campaign results"
        currency="INR"
        data={{ campaigns: [row(), row({ id: 'c2', name: 'Plot launch', channel: 'whatsapp', messaged: 100, delivered: 80, failed: 5, replied: 10, bookingLeads: 1, revenueMinor: 50_000_000 })], totals: { messaged: 300, delivered: 260, failed: 15, replied: 30, won: 3, bookedValueMinor: 1, revenueMinor: 300_000_000 } }}
      />,
    );
    const table = screen.getByRole('region', { name: 'Campaign results table' });
    expect(within(table).getByRole('link', { name: 'Diwali offer' })).toHaveAttribute('href', '/communications/campaigns/c1');
    const first = within(table).getByRole('link', { name: 'Diwali offer' }).closest('tr');
    expect(first).toHaveTextContent('200');
    expect(first).toHaveTextContent('180 (90%)');
    expect(first).toHaveTextContent('20 (10%)');
    expect(first).toHaveTextContent('₹ 25 L');
    const total = within(table).getByText('All campaigns').closest('tr');
    expect(total).toHaveTextContent('300');
    expect(total).toHaveTextContent('₹ 30 L');
  });

  it('shows a dash for figures the viewer may not see, and says when nothing started in the period', () => {
    const { unmount } = renderWithProviders(<CampaignResults title="Campaign results" currency="INR" data={{ campaigns: [row({ bookingLeads: null, revenueMinor: null })], totals: { messaged: 200, delivered: 180, failed: 10, replied: 20, won: 2, bookedValueMinor: null, revenueMinor: null } }} />);
    const line = screen.getByRole('link', { name: 'Diwali offer' }).closest('tr');
    expect(line.querySelectorAll('td')[5]).toHaveTextContent('—');
    expect(line.querySelectorAll('td')[6]).toHaveTextContent('—');
    unmount();
    renderWithProviders(<CampaignResults title="Campaign results" currency="INR" data={{ campaigns: [], totals: null }} />);
    expect(screen.getByText('No campaign started in this period.')).toBeInTheDocument();
  });
});

describe('notification links', () => {
  it('opens the campaign for a campaign notification, and the inbox for an unknown sender', () => {
    expect(notificationTarget({ link: { kind: 'campaign', id: 'c9' } })).toBe('/communications/campaigns/c9');
    expect(notificationTarget({ link: { kind: 'inbox' } })).toBe('/communications/inbox');
    expect(notificationTarget({ link: { kind: 'lead', id: 'l1' } })).toBe('/leads/l1');
    expect(notificationTarget({ link: null })).toBeNull();
  });
});
