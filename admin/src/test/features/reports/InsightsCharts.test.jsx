import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportsPage } from '@/pages/reports/ReportsPage';
import { renderWithProviders } from '@/test/render';
import { ActivityHeatmap, LocationTiles, RevenueArea, TargetGauges } from '@/features/reports/insights/InsightsCharts';

vi.mock('@/features/reports/api/reports.api', () => ({ reportsApi: { summary: vi.fn(), agents: vi.fn(), insights: vi.fn(), campaigns: vi.fn() } }));
vi.mock('@/features/settings/api/settings.api', async (importOriginal) => ({ ...(await importOriginal()), settingsApi: { ...(await importOriginal()).settingsApi, lookups: vi.fn().mockResolvedValue({ data: { currency: 'INR', teams: [], sources: [], stages: [] } }) } }));
const { reportsApi } = await import('@/features/reports/api/reports.api');

const revenue = (over = {}) => ({
  bucket: 'day',
  totalMinor: 150_000_00,
  transactions: 3,
  series: [
    { key: '2026-11-16', paymentsMinor: 50_000_00, refundsMinor: 0, amountMinor: 50_000_00, count: 1 },
    { key: '2026-11-17', paymentsMinor: 0, refundsMinor: 0, amountMinor: 0, count: 0 },
    { key: '2026-11-18', paymentsMinor: 110_000_00, refundsMinor: 10_000_00, amountMinor: 100_000_00, count: 2 },
  ],
  ...over,
});

describe('RevenueArea', () => {
  it('states the total, reads one day out on hover or focus, and lists every day in a table', async () => {
    render(<RevenueArea title="Revenue trend" revenue={revenue()} currency="INR" />);
    expect(screen.getByText('₹ 1.5 L received')).toBeInTheDocument();
    expect(screen.getByText('3 payments')).toBeInTheDocument();
    const chart = screen.getByRole('img', { name: /Revenue trend: ₹ 1.5 L in 3 days, best 18 Nov with ₹ 1 L/ });
    const columns = chart.querySelectorAll('.ins-area__col');
    expect(columns).toHaveLength(3);
    await userEvent.hover(columns[2]);
    expect(document.querySelector('.ins-bars__tip')).toHaveTextContent('18 Nov · ₹ 1 L · 2 payments');
    await userEvent.unhover(columns[2]);
    act(() => columns[0].focus()); // keyboard users get the same read-out
    expect(document.querySelector('.ins-bars__tip')).toHaveTextContent('16 Nov · ₹ 50 K · 1 payment');

    const table = screen.getByRole('table', { name: 'Revenue trend data' });
    expect(within(table).getAllByRole('row')).toHaveLength(4);
    expect(within(table).getByText('₹ 10 K')).toBeInTheDocument(); // the refund
    expect(screen.getByRole('region', { name: 'Revenue trend data table' })).toHaveClass('ins-scroll'); // scrolls inside its own box
  });

  it('draws a zero line when refunds push a day below zero, and labels months for long ranges', () => {
    const negative = revenue({ bucket: 'month', series: [{ key: '2026-10', paymentsMinor: 0, refundsMinor: 5_000_00, amountMinor: -5_000_00, count: 1 }, { key: '2026-11', paymentsMinor: 20_000_00, refundsMinor: 0, amountMinor: 20_000_00, count: 1 }], totalMinor: 15_000_00, transactions: 2 });
    const { container } = render(<RevenueArea title="Revenue trend" revenue={negative} />);
    expect(container.querySelector('.ins-area__zero')).toBeInTheDocument();
    expect(screen.getAllByText('Oct 2026').length).toBeGreaterThan(0);
    expect(screen.getByRole('columnheader', { name: 'Month' })).toBeInTheDocument();
  });

  it('says so, with no chart, when no money was received', () => {
    render(<RevenueArea title="Revenue trend" revenue={revenue({ totalMinor: 0, transactions: 0, series: [{ key: '2026-11-16', paymentsMinor: 0, refundsMinor: 0, amountMinor: 0, count: 0 }] })} />);
    expect(screen.getByText('No payments were recorded in this period.')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });
});

describe('ActivityHeatmap', () => {
  const activity = {
    slotHours: 3,
    total: 4,
    completed: 1,
    cells: [
      { day: 2, slot: 3, total: 3, completed: 1 }, // Wednesday 9am-12pm
      { day: 6, slot: 7, total: 1, completed: 0 }, // Sunday 9pm-12am
    ],
  };

  it('puts the count in each cell, names the busiest time, and reads a cell out on hover', async () => {
    render(<ActivityHeatmap title="Follow-up activity" activity={activity} />);
    expect(screen.getByText('4 due · 1 done')).toBeInTheDocument();
    expect(screen.getByText(/Busiest:/)).toHaveTextContent('Busiest: Wednesday 9am–12pm with 3 follow-ups');
    const cell = screen.getByRole('img', { name: 'Wednesday 9am–12pm: 3 follow-ups, 1 completed' });
    expect(cell).toHaveTextContent('3');
    expect(screen.getAllByRole('img').filter((c) => c.className.includes('ins-heat__cell'))).toHaveLength(56); // 7 days x 8 slots
    await userEvent.hover(cell);
    expect(screen.getByText(/Wednesday/, { selector: 'strong' })).toBeInTheDocument();
    expect(screen.getByText(/3 follow-ups, 1 completed \(33%\)/)).toBeInTheDocument();
    await userEvent.unhover(cell);
    expect(screen.getByText(/Busiest:/)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Monday 12am–3am: none' })).toBeInTheDocument();
  });

  it('is reachable by keyboard', () => {
    render(<ActivityHeatmap title="Follow-up activity" activity={activity} />);
    act(() => screen.getByRole('img', { name: /Sunday 9pm–12am: 1 follow-up, 0 completed/ }).focus());
    expect(screen.getByText(/Sunday/, { selector: 'strong' })).toBeInTheDocument();
  });

  it('shows an empty message when nothing fell due', () => {
    render(<ActivityHeatmap title="Follow-up activity" activity={{ slotHours: 3, total: 0, completed: 0, cells: [] }} />);
    expect(screen.getByText('No follow-ups were due in this period.')).toBeInTheDocument();
  });
});

describe('TargetGauges', () => {
  const targets = {
    collection: { target: 400_000_00, achieved: 340_000_00, percent: 85, count: 3 },
    followUps: { target: 10, achieved: 6, percent: 60 },
    siteVisits: { target: 4, achieved: 1, percent: 25 },
  };

  it('describes every gauge in words as well as colour: on track, needs attention, behind', () => {
    render(<TargetGauges title="Target achievement" targets={targets} currency="INR" />);
    const list = screen.getByRole('list', { name: 'Target achievement' });
    const [collection, followUps, visits] = within(list).getAllByRole('listitem');
    expect(within(collection).getByText('On track')).toBeInTheDocument();
    expect(within(collection).getByText('₹ 3.4 L of ₹ 4 L')).toBeInTheDocument();
    expect(within(collection).getByText('3 instalments due in this period')).toBeInTheDocument();
    expect(within(followUps).getByText('Needs attention')).toBeInTheDocument();
    expect(within(followUps).getByText('6 of 10')).toBeInTheDocument();
    expect(within(visits).getByText('Behind')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Payments collected: 85 percent, On track' })).toBeInTheDocument();
  });

  it('leaves out the gauges of modules the person cannot see, and does not invent a percentage when nothing was due', () => {
    render(<TargetGauges title="Target achievement" targets={{ collection: null, followUps: { target: 0, achieved: 0, percent: null }, siteVisits: null }} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByText('Nothing due')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Follow-ups completed: nothing was due' })).toBeInTheDocument();
    expect(screen.queryByText('Payments collected')).not.toBeInTheDocument();
  });
});

describe('LocationTiles', () => {
  const locations = { items: [{ name: 'Pune', count: 8, won: 2 }, { name: 'Mumbai', count: 2, won: 0 }], otherLocations: 3, otherCount: 4, unspecified: 6, total: 20 };

  it('shows a tile per city with its share, and counts the leads that are not on a tile so the total adds up', () => {
    render(<LocationTiles title="Leads by location" locations={locations} />);
    const tiles = within(screen.getByRole('list', { name: 'Leads by location' })).getAllByRole('listitem');
    expect(tiles).toHaveLength(2);
    expect(within(tiles[0]).getByText('Pune')).toBeInTheDocument();
    expect(within(tiles[0]).getByText('40% of leads · 2 won')).toBeInTheDocument();
    expect(within(tiles[1]).getByText('10% of leads')).toBeInTheDocument();
    expect(screen.getByText('3 other places: 4')).toBeInTheDocument();
    expect(screen.getByText('No city recorded: 6')).toBeInTheDocument();
    expect(screen.getByText('20 leads')).toBeInTheDocument();
    expect(Number(tiles[0].style.flexGrow)).toBeGreaterThan(Number(tiles[1].style.flexGrow)); // bigger count, bigger tile
  });

  it('explains an empty map: no leads, or leads without a city', () => {
    const { rerender } = render(<LocationTiles title="Leads by location" locations={{ items: [], otherLocations: 0, otherCount: 0, unspecified: 0, total: 0 }} />);
    expect(screen.getByText('No leads in this period.')).toBeInTheDocument();
    rerender(<LocationTiles title="Leads by location" locations={{ items: [], otherLocations: 0, otherCount: 0, unspecified: 5, total: 5 }} />);
    expect(screen.getByText('None of the leads in this period has a city recorded.')).toBeInTheDocument();
  });
});

describe('ReportsPage with the Insights extras', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    reportsApi.campaigns.mockResolvedValue({ data: { campaigns: [], totals: null } });
    reportsApi.summary.mockResolvedValue({
      data: { totals: { created: 5, won: 1, lost: 1, conversionRate: 20, avgFirstResponseMinutes: 30 }, bySource: [{ key: 's', name: 'Website', count: 5 }], byStage: [], lostReasons: [], daily: [{ date: '2026-11-18', count: 5 }] },
    });
    reportsApi.agents.mockResolvedValue({ data: { agents: [] } });
  });

  const full = () => ({
    data: {
      revenue: revenue(),
      followUpActivity: { slotHours: 3, total: 2, completed: 1, cells: [{ day: 0, slot: 3, total: 2, completed: 1 }] },
      targets: { collection: { target: 100, achieved: 50, percent: 50, count: 1 }, followUps: { target: 2, achieved: 1, percent: 50 }, siteVisits: { target: 0, achieved: 0, percent: null } },
      locations: { items: [{ name: 'Pune', count: 5, won: 1 }], otherLocations: 0, otherCount: 0, unspecified: 0, total: 5 },
    },
  });

  it('shows revenue, gauges, heatmap and location tiles for the chosen range', async () => {
    reportsApi.insights.mockResolvedValue(full());
    renderWithProviders(<ReportsPage />);
    expect(await screen.findByRole('heading', { name: 'Revenue trend' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Target achievement' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Follow-up activity' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Leads by location' })).toBeInTheDocument();
    expect(reportsApi.insights).toHaveBeenCalledWith(expect.objectContaining({ from: expect.any(String), to: expect.any(String) }));
  });

  it('leaves out revenue for a role that cannot view payments (the server sends null) and still shows the rest', async () => {
    const data = full();
    data.data.revenue = null;
    data.data.targets.collection = null;
    reportsApi.insights.mockResolvedValue(data);
    renderWithProviders(<ReportsPage />);
    expect(await screen.findByRole('heading', { name: 'Target achievement' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Revenue trend' })).not.toBeInTheDocument();
    expect(screen.queryByText('Payments collected')).not.toBeInTheDocument();
  });

  it('says the extras could not be loaded without breaking the rest of the report', async () => {
    reportsApi.insights.mockRejectedValue(new Error('boom'));
    renderWithProviders(<ReportsPage />);
    expect(await screen.findByText('These figures could not be loaded.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('Leads created')).toBeInTheDocument());
  });
  it('shows campaign results for someone who can view campaigns, and asks the server only then', async () => {
    reportsApi.insights.mockResolvedValue(full());
    reportsApi.campaigns.mockResolvedValue({ data: { campaigns: [{ id: 'c1', name: 'Diwali offer', channel: 'email', status: 'completed', startedAt: '2026-11-17T07:00:00.000Z', messaged: 10, delivered: 9, read: 4, failed: 1, replied: 2, won: 0, siteVisitLeads: null, bookingLeads: 1, bookedValueMinor: 100, revenueMinor: 50_000 }], totals: { messaged: 10, delivered: 9, failed: 1, replied: 2, won: 0, bookedValueMinor: 100, revenueMinor: 50_000 } } });
    renderWithProviders(<ReportsPage />);
    expect(await screen.findByRole('heading', { name: 'Campaign results' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Diwali offer' })).toBeInTheDocument();
    expect(reportsApi.campaigns).toHaveBeenCalledWith(expect.objectContaining({ from: expect.any(String) }));
  });

  it('does not ask for or show campaign results without campaign:view', async () => {
    reportsApi.insights.mockResolvedValue(full());
    renderWithProviders(<ReportsPage />, { permissions: ['report:view'] });
    await screen.findByRole('heading', { name: 'Target achievement' });
    expect(screen.queryByRole('heading', { name: 'Campaign results' })).not.toBeInTheDocument();
    expect(reportsApi.campaigns).not.toHaveBeenCalled();
  });

  it('says campaign results could not be loaded without breaking the rest', async () => {
    reportsApi.insights.mockResolvedValue(full());
    reportsApi.campaigns.mockRejectedValue(new Error('boom'));
    renderWithProviders(<ReportsPage />);
    expect(await screen.findByRole('heading', { name: 'Campaign results' })).toBeInTheDocument();
    expect(await screen.findAllByText('These figures could not be loaded.')).not.toHaveLength(0);
  });
});
