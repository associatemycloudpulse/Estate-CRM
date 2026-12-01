import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VisitHistory, historyFacts } from '@/features/site-visits/components/VisitHistory';
import { formatDate } from '@/lib/utils/format';
import { renderWithProviders } from '@/test/render';

vi.mock('@/features/site-visits/api/site-visits.api', () => ({ siteVisitsApi: { history: vi.fn() } }));
const { siteVisitsApi } = await import('@/features/site-visits/api/site-visits.api');

const event = (kind, detail, at = '2026-12-01T12:00:00.000Z') => ({ kind, detail, at, byName: 'Sales Manager' });

beforeEach(() => vi.clearAllMocks());

describe('historyFacts', () => {
  it('splits a completed visit, reading the stored times as UTC', () => {
    const facts = historyFacts(event('completed', 'Visited 2026-12-01 12:26 (scheduled 2026-12-01 13:15). Interest: high. Next: Send the plan. Meet on 04 Dec'));
    expect(facts.rows.slice(0, 2)).toEqual([
      ['Visited at', formatDate('2026-12-01T12:26Z')],
      ['Scheduled at', formatDate('2026-12-01T13:15Z')],
    ]);
    expect(facts.rows[2][0]).toBe('Interest');
    expect(facts.next).toBe('Send the plan. Meet on 04 Dec');
  });

  it('shows the old and new time of a move, and never loses text it does not recognise', () => {
    expect(historyFacts(event('rescheduled', '2026-12-17 06:30 → 2026-12-01 13:15: dd')).rows.map((r) => r[0])).toEqual(['Previous schedule', 'New schedule', 'Reason']);
    expect(historyFacts(event('cancelled', 'Customer travelling')).rows).toEqual([['Reason', 'Customer travelling']]);
    expect(historyFacts(event('updated', 'Meeting point changed')).rows).toEqual([['Details', 'Meeting point changed']]);
    expect(historyFacts(event('confirmed', null)).rows).toEqual([]);
  });
});

describe('VisitHistory', () => {
  it('counts the events, groups them by day and marks the latest one', async () => {
    siteVisitsApi.history.mockResolvedValue({
      data: [event('confirmed', null), event('rescheduled', '2026-12-02 05:00 → 2026-12-02 05:45: coming', '2026-11-30T12:00:00.000Z')],
    });
    renderWithProviders(<VisitHistory id="v1" />);
    expect(await screen.findByText('2 activities')).toBeInTheDocument();
    const cards = within(screen.getByRole('list', { name: 'Visit history' })).getAllByRole('listitem');
    expect(cards).toHaveLength(2);
    expect(within(cards[0]).getByText('Latest activity')).toBeInTheDocument();
    expect(within(cards[1]).getByText('Previous schedule')).toBeInTheDocument();
    expect(within(cards[1]).getByText('Performed by')).toBeInTheDocument();
  });
});
