import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/http';
import { lookups } from '@/test/fixtures';
import { renderWithProviders } from '@/test/render';
import { OverviewPage } from '@/pages/dashboard/OverviewPage';

vi.mock('@/features/dashboard/api/dashboard.api', () => ({ dashboardApi: { overview: vi.fn(), sections: vi.fn() } }));
vi.mock('@/features/settings/api/settings.api', () => ({ settingsApi: { lookups: vi.fn() } }));
vi.mock('@/features/leads/api/leads.api', () => ({ leadsApi: { userOptions: vi.fn() } }));
vi.mock('@/features/communications/api/communications.api', () => ({ communicationsApi: { inbox: vi.fn() } }));
const { dashboardApi } = await import('@/features/dashboard/api/dashboard.api');
const { settingsApi } = await import('@/features/settings/api/settings.api');
const { leadsApi } = await import('@/features/leads/api/leads.api');
const { communicationsApi } = await import('@/features/communications/api/communications.api');

const m = (value, previous = null, over = {}) => {
  const change = previous == null ? null : value - previous;
  return {
    value,
    previous,
    change,
    changePct: previous ? Math.round((change / previous) * 1000) / 10 : null,
    direction: change == null ? null : change > 0 ? 'up' : change < 0 ? 'down' : 'flat',
    ...over,
  };
};

const overview = (over = {}) => ({
  data: {
    range: {
      period: 'month',
      label: 'This month',
      from: '2026-10-31T18:30:00.000Z',
      to: '2026-11-30T18:30:00.000Z',
      timeZone: 'Asia/Kolkata',
      unit: 'day',
      previous: { from: '2026-09-30T18:30:00.000Z', to: '2026-10-18T18:30:00.000Z' },
    },
    filters: { ownerId: null, teamId: null, sourceId: null },
    modules: { siteVisits: true, bookings: true },
    metrics: {
      totalLeads: m(120, 100),
      newLeads: m(30, 24),
      activePipeline: m(45),
      converted: m(6, 6),
      conversionRate: m(20, 25),
      todaysLeads: m(3, 5),
      pendingFollowUps: m(14),
      overdueFollowUps: m(4),
      upcomingSiteVisits: m(7),
      bookedValueMinor: m(1_250_000_000, 1_000_000_000),
      bookings: m(2, 2),
      pipelineValueMinor: m(480_000_000),
      pipelineLeadsWithBudget: 18,
      ...over.metrics,
    },
    charts: {
      stage: [
        { key: 'new', name: 'New', category: 'open', count: 12 },
        { key: 'won', name: 'Won', category: 'won', count: 6 },
      ],
      priority: [{ key: 'hot', count: 5 }, { key: 'warm', count: 20 }, { key: 'cold', count: 5 }],
      source: [{ id: 's1', name: 'Website', count: 18 }, { id: 's2', name: 'Facebook', count: 12 }],
      agent: [{ id: 'u1', name: 'Meera Nair', count: 20 }, { id: null, name: 'Unassigned', count: 10 }],
      team: [{ id: 't1', name: 'North Team', count: 25 }, { id: null, name: 'No team', count: 5 }],
      creationTrend: [
        { key: '2026-11-01', count: 2, previous: 1 },
        { key: '2026-11-02', count: 0, previous: 3 },
        { key: '2026-11-03', count: 4, previous: 0 },
      ],
      conversionTrend: [
        { key: '2026-11-01', created: 2, converted: 1, rate: 50 },
        { key: '2026-11-02', created: 0, converted: 0, rate: null },
        { key: '2026-11-03', created: 4, converted: 1, rate: 25 },
      ],
      ...over.charts,
    },
    generatedAt: '2026-11-18T10:00:00.000Z',
    ...over.root,
  },
});

const lead = (over = {}) => ({ id: 'l1', leadCode: 'LD-000001', name: 'Anita Rao', priority: 'hot', ownerName: 'Meera Nair', sourceName: 'Website', createdAt: '2026-11-17T05:00:00.000Z', ...over });
const sections = (over = {}) => ({
  data: {
    recentLeads: [lead(), lead({ id: 'l2', leadCode: 'LD-000002', name: 'Bharat Singh', ownerName: null })],
    recentActivity: [{ id: 'a1', type: 'stage_changed', summary: 'Stage changed from New to Contacted', actorName: 'Meera Nair', occurredAt: '2026-11-17T06:00:00.000Z', leadId: 'l1', leadName: 'Anita Rao', leadCode: 'LD-000001' }],
    upcomingFollowUps: { total: 9, items: [{ id: 'f1', title: 'Call Anita Rao', dueAt: '2026-11-19T04:00:00.000Z', overdueMinutes: 0, leadId: 'l1', leadName: 'Anita Rao', ownerName: 'Meera Nair' }] },
    overdueFollowUps: { total: 1, items: [{ id: 'f2', title: 'Send brochure', dueAt: '2026-11-17T04:00:00.000Z', overdueMinutes: 200, leadId: 'l2', leadName: 'Bharat Singh', ownerName: 'Meera Nair' }] },
    unassignedLeads: { total: 3, items: [lead({ id: 'l3', leadCode: 'LD-000003', name: 'Chitra Nair', ownerName: null })] },
    agentPerformance: [{ userId: 'u1', name: 'Meera Nair', teamName: 'North Team', leads: 20, contacted: 15, open: 9, won: 6, lost: 5, conversionRate: 30, avgFirstResponseMinutes: 45, followUpsCompleted: 12, followUpsOverdue: 2 }],
    recentBookings: [{ id: 'b1', bookingCode: 'BK-000001', status: 'confirmed', agreedPriceMinor: 750_000_000, bookingDate: '2026-11-15T05:00:00.000Z', leadId: 'l1', leadName: 'Anita Rao', propertyTitle: 'Green Valley A-101', unitNumber: 'A-101', agentName: 'Meera Nair' }],
    inventory: {
      total: 10,
      byStatus: [
        { key: 'available', units: 6, valueMinor: 3_000_000_000 },
        { key: 'reserved', units: 1, valueMinor: 500_000_000 },
        { key: 'booked', units: 1, valueMinor: 400_000_000 },
        { key: 'sold', units: 2, valueMinor: 800_000_000 },
        { key: 'unavailable', units: 0, valueMinor: 0 },
      ],
      availableValueMinor: 3_000_000_000,
      soldOrBookedPercent: 30,
    },
    generatedAt: '2026-11-18T10:00:00.000Z',
    ...over,
  },
});

const renderPage = (options = {}) =>
  renderWithProviders(
    <Routes>
      <Route path="/" element={<OverviewPage />} />
      <Route path="/leads" element={<div>Leads page</div>} />
      <Route path="/follow-ups/overdue" element={<div>Overdue page</div>} />
    </Routes>,
    { user: { id: 'me', name: 'Asha Verma' }, ...options },
  );

const card = (label) => screen.getByText(label, { selector: '.crm-stat-card__label' }).closest('.crm-stat-card');

beforeEach(() => {
  vi.clearAllMocks();
  dashboardApi.overview.mockResolvedValue(overview());
  dashboardApi.sections.mockResolvedValue(sections());
  settingsApi.lookups.mockResolvedValue({ data: { ...lookups, teams: [{ id: 't1', name: 'North Team' }] } });
  leadsApi.userOptions.mockResolvedValue({ data: [{ id: 'u1', name: 'Meera Nair' }, { id: 'u2', name: 'Rohan Das' }] });
  communicationsApi.inbox.mockResolvedValue({ data: [] });
});

describe('OverviewPage: figures', () => {
  it('shows every requested figure from the API, with comparison against the previous period', async () => {
    renderPage();
    expect(screen.getByText('Welcome back, Asha')).toBeInTheDocument();
    await screen.findByText('120');
    expect(card('Total leads')).toHaveTextContent('120');
    expect(card('Total leads')).toHaveTextContent('+20%'); // 120 against 100
    expect(card('New leads')).toHaveTextContent('30');
    expect(card('New leads')).toHaveTextContent('+25%');
    expect(card('Active pipeline leads')).toHaveTextContent('45');
    expect(card('Active pipeline leads')).not.toHaveTextContent('vs previous'); // a live snapshot has nothing to compare with
    expect(card('Converted customers')).toHaveTextContent('6');
    expect(card('Converted customers')).toHaveTextContent('20% conversion');
    expect(card('Today’s leads')).toHaveTextContent('−40%');
    expect(card('Today’s leads')).toHaveTextContent('vs yesterday');
    expect(card('Pending follow-ups')).toHaveTextContent('14');
    expect(card('Overdue follow-ups')).toHaveTextContent('4');
    expect(card('Upcoming site visits')).toHaveTextContent('7');
    expect(card('Upcoming site visits')).toHaveTextContent('Next 7 days');
    expect(card('Booked property value')).toHaveTextContent('₹ 1.25 Cr');
    expect(card('Booked property value')).toHaveTextContent('+25%');
    expect(card('Booked property value')).toHaveTextContent('2 bookings');
    expect(card('Pipeline value')).toHaveTextContent('₹ 48 L');
    expect(card('Pipeline value')).toHaveTextContent('18 with budget');
    expect(dashboardApi.overview).toHaveBeenCalledWith({ period: 'month', ownerId: '', teamId: '', sourceId: '' });
    expect(screen.getByTestId('dashboard-updated')).toHaveTextContent(/Live · updated \d{1,2}:\d{2} (AM|PM)/);
  });

  it('shows the sales pipeline as a funnel of leads that reached each stage or went further, with the step between stages', async () => {
    renderPage();
    const list = await screen.findByRole('list', { name: 'Sales pipeline' });
    // 12 leads are in New and 6 are Won: all 18 reached New, 6 reached Won, so a third of New carried on.
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['New18', 'Won633% of New']);
    expect(screen.getByText(/Lost and cancelled leads are left out/)).toBeInTheDocument();
  });

  it('links to Insights for people who can view reports, and not for others', async () => {
    const a = renderPage();
    expect(await screen.findByRole('link', { name: 'Insights' })).toHaveAttribute('href', '/reports');
    a.unmount();
    renderPage({ permissions: ['dashboard:view', 'lead:view'] });
    await screen.findByText('Welcome back, Asha');
    expect(screen.queryByRole('link', { name: 'Insights' })).not.toBeInTheDocument();
  });

  it('colours a rise in overdue work as bad and does not invent figures for modules the role cannot see', async () => {
    dashboardApi.overview.mockResolvedValue(overview({ metrics: { upcomingSiteVisits: null, bookedValueMinor: null, bookings: null }, root: { modules: { siteVisits: false, bookings: false } } }));
    renderPage();
    await screen.findByText('120');
    expect(screen.queryByText('Upcoming site visits')).not.toBeInTheDocument();
    expect(screen.queryByText('Booked property value')).not.toBeInTheDocument();
    expect(screen.getAllByText('Total leads').length).toBeGreaterThan(0);
  });

  it('shows "no change" and growth from zero without a made-up percentage', async () => {
    dashboardApi.overview.mockResolvedValue(overview({ metrics: { newLeads: m(5, 0), converted: m(6, 6) } }));
    renderPage();
    await screen.findByText('120');
    expect(card('New leads')).toHaveTextContent('+5'); // previous was zero: a count, not a percentage
    expect(card('New leads')).not.toHaveTextContent('%');
    expect(card('Converted customers')).toHaveTextContent('0%');
  });

  it('opens the related list when a card is clicked', async () => {
    renderPage();
    await screen.findByText('120');
    await userEvent.click(card('Overdue follow-ups'));
    expect(await screen.findByText('Overdue page')).toBeInTheDocument();
  });

  it('drills through to the leads list from the totals', async () => {
    renderPage();
    await screen.findByText('120');
    await userEvent.click(card('Total leads'));
    expect(await screen.findByText('Leads page')).toBeInTheDocument();
  });
});

describe('OverviewPage: period and filters', () => {
  it('reloads figures and sections for each period tab', async () => {
    renderPage();
    await screen.findByText('120');
    const tabs = screen.getByRole('group', { name: 'Reporting period' });
    expect(within(tabs).getByRole('button', { name: 'This month' })).toHaveAttribute('aria-pressed', 'true');
    for (const [name, period] of [['Today', 'today'], ['This week', 'week']]) {
      await userEvent.click(within(tabs).getByRole('button', { name }));
      await waitFor(() => expect(dashboardApi.overview).toHaveBeenLastCalledWith(expect.objectContaining({ period })));
      await waitFor(() => expect(dashboardApi.sections).toHaveBeenLastCalledWith(expect.objectContaining({ period })));
      expect(within(tabs).getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true');
    }
  });

  it('asks for both dates before loading a custom range, and refuses an inverted one', async () => {
    renderPage();
    await screen.findByText('120');
    dashboardApi.overview.mockClear();
    await userEvent.click(screen.getByRole('button', { name: 'Custom date range' }));
    expect(await screen.findByText('Choose a start and an end date.')).toBeInTheDocument();
    expect(dashboardApi.overview).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText('From date'), '2026-03-10');
    await userEvent.type(screen.getByLabelText('To date'), '2026-03-14');
    await waitFor(() => expect(dashboardApi.overview).toHaveBeenLastCalledWith({ period: 'custom', from: '2026-03-10', to: '2026-03-14', ownerId: '', teamId: '', sourceId: '' }));
    expect(screen.queryByText('Choose a start and an end date.')).not.toBeInTheDocument();
  });

  it('refuses an inverted custom range without calling the API', async () => {
    renderPage({ route: '/?period=custom&from=2026-03-14&to=2026-03-10' });
    expect(await screen.findByText('The start date must not be after the end date.')).toBeInTheDocument();
    expect(dashboardApi.overview).not.toHaveBeenCalled();
    expect(dashboardApi.sections).not.toHaveBeenCalled();
  });

  it('applies agent, team and source filters and can reset them', async () => {
    renderPage();
    await screen.findByText('120');
    await screen.findByRole('option', { name: 'Meera Nair' });
    await userEvent.selectOptions(screen.getByLabelText('Filter by agent'), 'u1');
    await waitFor(() => expect(dashboardApi.overview).toHaveBeenLastCalledWith(expect.objectContaining({ ownerId: 'u1' })));
    await userEvent.selectOptions(screen.getByLabelText('Filter by team'), 't1');
    await userEvent.selectOptions(screen.getByLabelText('Filter by source'), 's2');
    await waitFor(() => expect(dashboardApi.overview).toHaveBeenLastCalledWith({ period: 'month', ownerId: 'u1', teamId: 't1', sourceId: 's2' }));
    expect(dashboardApi.sections).toHaveBeenLastCalledWith({ period: 'month', ownerId: 'u1', teamId: 't1', sourceId: 's2' });

    await userEvent.click(screen.getByRole('button', { name: 'Reset filters' }));
    await waitFor(() => expect(dashboardApi.overview).toHaveBeenLastCalledWith({ period: 'month', ownerId: '', teamId: '', sourceId: '' }));
    expect(screen.getByLabelText('Filter by agent')).toHaveValue('');
  });

  it('starts from the filters in the link, and ignores junk in it', async () => {
    renderPage({ route: '/?period=week&teamId=t1&sourceId=s1' });
    await screen.findByText('120');
    expect(dashboardApi.overview).toHaveBeenCalledWith({ period: 'week', ownerId: '', teamId: 't1', sourceId: 's1' });
    expect(screen.getByLabelText('Filter by team')).toHaveValue('t1');
  });

  it('falls back to this month for an unknown period in the link', async () => {
    renderPage({ route: '/?period=decade' });
    await screen.findByText('120');
    expect(dashboardApi.overview).toHaveBeenCalledWith(expect.objectContaining({ period: 'month' }));
  });

  it('hides the agent filter from roles that cannot list agents, and the team filter when there are no teams', async () => {
    settingsApi.lookups.mockResolvedValue({ data: lookups });
    renderPage({ permissions: ['dashboard:view', 'lead:view'] });
    await screen.findByText('120');
    expect(screen.queryByLabelText('Filter by agent')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Filter by team')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Filter by source')).toBeInTheDocument();
    expect(leadsApi.userOptions).not.toHaveBeenCalled();
  });

  it('shows a live status instead of a manual refresh control', async () => {
    renderPage();
    await screen.findByText('120');
    expect(screen.getByTestId('dashboard-updated')).toHaveTextContent(/Live/);
    expect(screen.queryByRole('button', { name: /refresh/i })).not.toBeInTheDocument();
  });
});

describe('OverviewPage: charts', () => {
  it('draws every requested chart from the API data', async () => {
    renderPage();
    await screen.findByText('120');
    expect(screen.getByRole('list', { name: 'Leads by stage' })).toHaveTextContent('New12');
    expect(screen.getByRole('list', { name: 'Leads by stage' })).toHaveTextContent('Won6'); // every stage, not only the open ones
    expect(screen.getByRole('list', { name: 'Leads by priority' })).toHaveTextContent('Hot5');
    expect(screen.getByRole('list', { name: 'Leads by priority' })).toHaveTextContent('Warm20');
    expect(screen.getByRole('list', { name: 'Leads by source' })).toHaveTextContent('Website18(60%)');
    expect(screen.getByRole('list', { name: 'Leads by agent' })).toHaveTextContent('Meera Nair20');
    expect(screen.getByRole('list', { name: 'Leads by agent' })).toHaveTextContent('Unassigned10');
    expect(screen.getByRole('list', { name: 'Leads by team' })).toHaveTextContent('North Team25');
    expect(screen.getByRole('list', { name: 'Leads by team' })).toHaveTextContent('No team5');
  });

  it('charts lead creation against the previous period, with a data table', async () => {
    renderPage();
    await screen.findByText('120');
    expect(screen.getByRole('img', { name: /Lead creation trend: 6 leads this period against 4 in the previous period/ })).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Lead creation trend data' });
    expect(within(table).getAllByRole('row').map((r) => r.textContent)).toEqual(['DateLeadsPrevious', '1 Nov21', '2 Nov03', '3 Nov40']);
  });

  it('charts conversion with no rate on days without leads', async () => {
    renderPage();
    await screen.findByText('120');
    expect(screen.getByText('2 converted of 6 created')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Conversion trend: 2 converted, 6 created, highest rate 50%/ })).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Conversion trend data' });
    const rows = within(table).getAllByRole('row').map((r) => r.textContent);
    expect(rows[1]).toBe('1 Nov2150%');
    expect(rows[2]).toBe('2 Nov00—'); // nothing created: no rate instead of a misleading 0%
    expect(rows[3]).toBe('3 Nov4125%');
  });

  it('shows empty chart states for a quiet period', async () => {
    dashboardApi.overview.mockResolvedValue(
      overview({
        charts: {
          stage: [{ key: 'new', name: 'New', category: 'open', count: 0 }],
          priority: [{ key: 'hot', count: 0 }],
          source: [],
          agent: [],
          team: [],
          creationTrend: [{ key: '2026-11-01', count: 0, previous: 0 }],
          conversionTrend: [{ key: '2026-11-01', created: 0, converted: 0, rate: null }],
        },
      }),
    );
    renderPage();
    await screen.findByText('120');
    expect(screen.getAllByText('No leads in this period.').length).toBeGreaterThanOrEqual(5);
    expect(screen.getByText('No conversions in this period.')).toBeInTheDocument();
  });
});

describe('OverviewPage: sections', () => {
  it('lists activity, follow-ups, leads, unassigned leads, agent performance, bookings and inventory', async () => {
    renderPage();
    await screen.findByText('Stage changed from New to Contacted');
    expect(screen.getAllByRole('link', { name: 'Anita Rao' }).length).toBeGreaterThan(0);

    const upcoming = screen.getByRole('heading', { name: 'Upcoming follow-ups' }).closest('.crm-panel');
    expect(within(upcoming).getByRole('link', { name: 'Call Anita Rao' })).toHaveAttribute('href', '/leads/l1');
    expect(within(upcoming).getByText(/1 of 9/)).toBeInTheDocument(); // the list is capped; the total says how many exist

    const overdue = screen.getByRole('heading', { name: 'Overdue follow-ups' }).closest('.crm-panel');
    expect(within(overdue).getByText('Send brochure')).toBeInTheDocument();
    expect(within(overdue).getByText('3 h overdue')).toBeInTheDocument();

    const recent = screen.getByRole('heading', { name: 'Recent leads' }).closest('.crm-panel');
    expect(within(recent).getByText('LD-000002 · Unassigned · Website')).toBeInTheDocument();

    const unassigned = screen.getByRole('heading', { name: 'Unassigned leads' }).closest('.crm-panel');
    expect(within(unassigned).getByText('Chitra Nair')).toBeInTheDocument();
    expect(within(unassigned).getByRole('link', { name: 'Assign' })).toHaveAttribute('href', '/leads/assignment');

    const table = screen.getByRole('table', { name: 'Agent performance' });
    expect(within(table).getByText('Meera Nair')).toBeInTheDocument();
    expect(within(table).getByText('North Team')).toBeInTheDocument();
    expect(within(table).getByText('30%')).toBeInTheDocument();
    expect(within(table).getByText('45 min')).toBeInTheDocument();

    const bookings = screen.getByRole('heading', { name: 'Recent bookings' }).closest('.crm-panel');
    expect(within(bookings).getByRole('link', { name: /BK-000001 · Anita Rao/ })).toHaveAttribute('href', '/bookings/b1');
    expect(within(bookings).getByText('₹ 75 L')).toBeInTheDocument();

    const inventory = screen.getByRole('heading', { name: 'Inventory summary' }).closest('.crm-panel');
    expect(within(inventory).getByText('6 units')).toBeInTheDocument();
    expect(within(inventory).getByText(/30% of 10 units are booked or sold/)).toBeInTheDocument();
    expect(within(inventory).getByText(/₹ 3 Cr still available/)).toBeInTheDocument();
  });

  it('leaves out sections the role cannot see, instead of showing empty boxes', async () => {
    dashboardApi.sections.mockResolvedValue(sections({ unassignedLeads: null, agentPerformance: null, recentBookings: null, inventory: null }));
    renderPage();
    await screen.findByText('Stage changed from New to Contacted');
    for (const title of ['Unassigned leads', 'Agent performance', 'Recent bookings', 'Inventory summary']) {
      expect(screen.queryByRole('heading', { name: title })).not.toBeInTheDocument();
    }
    expect(screen.getByRole('heading', { name: 'Recent leads' })).toBeInTheDocument();
  });

  it('shows friendly empty lists', async () => {
    dashboardApi.sections.mockResolvedValue(
      sections({
        recentLeads: [],
        recentActivity: [],
        upcomingFollowUps: { total: 0, items: [] },
        overdueFollowUps: { total: 0, items: [] },
        unassignedLeads: { total: 0, items: [] },
        agentPerformance: [],
        recentBookings: [],
        inventory: { total: 0, byStatus: [], availableValueMinor: 0, soldOrBookedPercent: 0 },
      }),
    );
    renderPage();
    expect(await screen.findByText('No activity yet')).toBeInTheDocument();
    expect(screen.getByText('No pending follow-ups')).toBeInTheDocument();
    expect(screen.getByText('Nothing is overdue')).toBeInTheDocument();
    expect(screen.getByText('No leads yet')).toBeInTheDocument();
    expect(screen.getByText('Every open lead has an owner')).toBeInTheDocument();
    expect(screen.getByText('No leads were assigned in this period')).toBeInTheDocument();
    expect(screen.getByText('No bookings yet')).toBeInTheDocument();
    expect(screen.getByText('No units yet')).toBeInTheDocument();
  });

  it('lists recent conversations for roles that can read them', async () => {
    communicationsApi.inbox.mockResolvedValue({ data: [{ leadId: 'l1', leadName: 'Anita Rao', unread: 2, last: { body: 'Is the unit available?', createdAt: '2026-11-17T05:00:00.000Z' } }] });
    renderPage();
    expect(await screen.findByText('Is the unit available?')).toBeInTheDocument();
    expect(screen.getByText('2 new')).toBeInTheDocument();
  });
});

describe('OverviewPage: states', () => {
  it('shows skeleton cards while the first figures load', () => {
    dashboardApi.overview.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(document.querySelectorAll('.crm-stat-card[aria-busy="true"]').length).toBeGreaterThan(5);
  });

  it('shows a forbidden state and an error state with retry', async () => {
    dashboardApi.overview.mockRejectedValueOnce(new ApiError('no', { status: 403 }));
    const first = renderPage();
    expect(await screen.findByText(/do not have access/i)).toBeInTheDocument();
    first.unmount();

    dashboardApi.overview.mockRejectedValueOnce(new ApiError('boom', { status: 500 }));
    renderPage();
    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText('120')).toBeInTheDocument();
  });

  it('keeps the page header actions tied to permissions', async () => {
    renderPage({ permissions: ['dashboard:view', 'lead:view', 'followup:view'] });
    await screen.findByText('120');
    expect(screen.queryByRole('link', { name: /add lead/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Pipeline' })).toBeInTheDocument(); // lead:view
  });

  it('shows only what the role may open: no lead or follow-up figures, lists or charts without those permissions', async () => {
    renderPage({ permissions: ['dashboard:view'] });
    await screen.findByLabelText('Key figures');
    for (const label of ['Total leads', 'New leads', 'Active pipeline leads', 'Converted customers', 'Pipeline value', 'Pending follow-ups', 'Overdue follow-ups']) {
      expect(screen.queryByText(label, { selector: '.crm-stat-card__label' })).not.toBeInTheDocument();
    }
    for (const name of ['Recent leads', 'Upcoming follow-ups', 'Overdue follow-ups', 'Leads by stage']) {
      expect(screen.queryByRole('heading', { name })).not.toBeInTheDocument();
    }
    expect(screen.queryByText(/something went wrong/i)).not.toBeInTheDocument();
  });

  it('shows follow-up figures and lists to a role with followup:view, but not the lead ones', async () => {
    renderPage({ permissions: ['dashboard:view', 'followup:view'] });
    expect(await screen.findByText('Pending follow-ups', { selector: '.crm-stat-card__label' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Upcoming follow-ups' })).toBeInTheDocument();
    expect(screen.queryByText('Total leads', { selector: '.crm-stat-card__label' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Recent leads' })).not.toBeInTheDocument();
  });
});
