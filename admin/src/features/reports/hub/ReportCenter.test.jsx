import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportCenterPage } from '@/pages/reports/ReportCenterPage';
import { renderWithProviders } from '@/test/render';

vi.mock('@/features/reports/api/reports.api', () => ({
  reportsApi: { hub: vi.fn(), leadList: vi.fn(), summary: vi.fn(), agents: vi.fn(), insights: vi.fn() },
  adSpendApi: { list: vi.fn(), campaigns: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() },
}));
vi.mock('@/lib/api/download', () => ({ downloadFile: vi.fn() }));
vi.mock('@/features/settings/api/settings.api', () => ({
  settingsApi: { lookups: vi.fn().mockResolvedValue({ data: { currency: 'INR', stages: [], sources: [{ id: 's1', name: 'Website' }], teams: [{ id: 't1', name: 'North' }], lostReasons: [] } }) },
}));
vi.mock('@/features/leads/api/leads.api', () => ({ leadsApi: { userOptions: vi.fn().mockResolvedValue({ data: [{ id: 'u1', name: 'Meera' }] }) } }));
vi.mock('@/features/projects/api/projects.api', () => ({ projectsApi: { options: vi.fn().mockResolvedValue({ data: [{ id: 'p1', name: 'Green Valley' }] }) } }));
const { reportsApi, adSpendApi } = await import('@/features/reports/api/reports.api');
const { downloadFile } = await import('@/lib/api/download');

const period = { period: 'month', label: 'This month', from: '2026-10-31T18:30:00.000Z', to: '2026-11-30T18:30:00.000Z' };
const m = (value, previous = null) => ({ value, previous, change: previous == null ? null : value - previous, changePct: previous ? Math.round(((value - previous) / previous) * 1000) / 10 : null, direction: previous == null ? null : value > previous ? 'up' : value < previous ? 'down' : 'flat' });

const leadsReport = {
  kind: 'leads',
  ...period,
  totals: { total: 40, new: m(12, 8), won: m(3, 3), lost: m(2, 4), unassignedNew: 1, unassignedOpen: 5 },
  bySource: [{ key: 's1', name: 'Website', count: 12 }],
  byStage: [{ key: 'new', name: 'New', count: 12 }],
  byPriority: [{ key: 'hot', name: 'Hot', count: 12 }],
  byCity: { items: [{ name: 'Pune', count: 7 }], distinct: 1, unspecified: 5 },
  byLocality: { items: [{ name: 'Baner', count: 4 }], distinct: 1, unspecified: 8 },
  byProject: { items: [{ key: 'p1', name: 'Green Valley', count: 6 }], distinct: 1, note: 'A lead interested in several projects is counted once under each.' },
  lost: { total: 2, reasons: [{ key: 'price_too_high', name: 'Price too high', count: 2 }], shareOfNew: 16.7 },
};

beforeEach(() => {
  vi.clearAllMocks();
  reportsApi.hub.mockImplementation(async (kind, params = {}) => {
    if (kind === 'leads') return { data: leadsReport };
    if (kind === 'marketing') {
      return {
        data: {
          kind,
          ...period,
          totals: { leads: m(10, 5), leadsBooked: null, bookingConversion: null, bookedValueMinor: null },
          spend: { available: true, totalMinor: m(600_000, 1_000_000), costPerLeadMinor: 200_000, entries: 2, note: 'Cost per lead = recorded ad spend in the period / leads from the sources that have spend recorded.' },
          attribution: { leadsWithSource: 10, leadsWithoutSource: 0, leadsWithCampaign: 4, leadsWithoutCampaign: 6, note: 'Leads without a tag cannot be attributed.' },
          bySource: [{ name: 'Website', leads: 10, won: 1, booked: 0, bookingConversion: null, bookedValueMinor: 0, spendMinor: 600_000, costPerLeadMinor: 60_000, costPerBookingMinor: null }, { name: 'Referral', leads: 3, won: 0, booked: 0, bookingConversion: null, bookedValueMinor: 0, spendMinor: null, costPerLeadMinor: null, costPerBookingMinor: null }],
          campaigns: { data: [{ name: 'Diwali', leads: 4, won: 1, booked: 0, bookingConversion: null, bookedValueMinor: 0, spendMinor: 100_000, costPerLeadMinor: 25_000, costPerBookingMinor: null }], meta: { page: 1, limit: 10, total: 1, totalPages: 1, hasNext: false, hasPrev: false } },
        },
      };
    }
    if (kind === 'team') {
      const agent = (n) => ({ userId: `u${n}`, name: `Agent ${n}`, teamName: 'North', leads: 5, won: 1, lost: 0, conversionRate: 20, avgResponseMinutes: 30, followUpsDue: 4, followUpsDone: 2, followUpCompletionRate: 50, followUpsOverdue: 1, openLeads: 3, hotLeads: 1, capacity: 10, visitsCompleted: 1, bookings: 0, bookingValueMinor: 0 });
      const page = params.page ?? 1;
      return {
        data: {
          kind,
          ...period,
          totals: { leads: m(50, 40), won: m(5, 4), conversionRate: m(10, 10), followUpsDue: m(40, 30), followUpsDone: m(20, 15), followUpCompletionRate: 50, followUpsOverdue: m(3, 5), avgResponseMinutes: 30, visitsCompleted: m(4, 3), bookings: m(1, 0), bookingValueMinor: m(100_000, 0) },
          agents: [agent((page - 1) * 10 + 1), agent((page - 1) * 10 + 2)],
          agentsMeta: { page, limit: 10, total: 25, totalPages: 3, hasNext: page < 3, hasPrev: page > 1 },
          teams: [{ teamId: 't1', name: 'North', agents: 25, leads: 50, won: 5, lost: 0, conversionRate: 10, followUpsDue: 40, followUpsDone: 20, followUpCompletionRate: 50, followUpsOverdue: 3, openLeads: 30, visitsCompleted: 4, bookings: 1, bookingValueMinor: 100_000 }],
        },
      };
    }
    return { data: { kind, ...period, funnel: [], steps: [], cohort: m(0), overall: {}, biggestDropOff: null } };
  });
  adSpendApi.list.mockResolvedValue({ data: [{ id: 'sp1', sourceId: 's1', sourceName: 'Website', campaign: null, startDay: '2026-11-01', endDay: '2026-11-30', days: 30, amountMinor: 3_000_000, perDayMinor: 100_000, notes: 'Agency fee included' }], meta: { page: 1, limit: 10, total: 1, totalPages: 1, hasNext: false, hasPrev: false, totalAmountMinor: 3_000_000 } });
  adSpendApi.campaigns.mockResolvedValue({ data: [{ name: 'Diwali', leads: 4 }] });
  adSpendApi.create.mockResolvedValue({ data: {} });
  adSpendApi.remove.mockResolvedValue({});
  reportsApi.leadList.mockResolvedValue({ data: [{ id: 'l1', leadCode: 'LD-000001', name: 'Anita Rao', stageKey: 'new', priority: 'hot', owner: 'Meera', source: 'Website', city: 'Pune', createdAt: '2026-11-10T10:00:00.000Z' }], meta: { page: 1, limit: 10, total: 1, totalPages: 1, hasNext: false, hasPrev: false } });
});

describe('ReportCenterPage', () => {
  it('shows the lead report with figures, comparison with the previous period and the records behind them', async () => {
    renderWithProviders(<ReportCenterPage />, { permissions: ['report:view', 'lead:view', 'lead:export', 'lead:assign', 'project:view'] });
    expect(await screen.findByText('New leads')).toBeInTheDocument();
    const card = screen.getByText('New leads').closest('.rh-kpi');
    expect(within(card).getByText('12')).toBeInTheDocument();
    expect(within(card).getByText(/▲ \+50%/)).toBeInTheDocument(); // 12 against 8
    expect(await screen.findByText('Anita Rao')).toBeInTheDocument();
    expect(screen.getByText('Leads by city')).toBeInTheDocument();
    expect(reportsApi.hub).toHaveBeenCalledWith('leads', expect.objectContaining({ period: 'month', compare: 'true' }));
  });

  it('sends the chosen period and filters to the server', async () => {
    renderWithProviders(<ReportCenterPage />, { permissions: ['report:view', 'lead:view', 'lead:assign', 'project:view'] });
    await screen.findByText('New leads');
    await userEvent.click(screen.getByRole('button', { name: 'This week' }));
    await waitFor(() => expect(reportsApi.hub).toHaveBeenLastCalledWith('leads', expect.objectContaining({ period: 'week' })));
    await userEvent.selectOptions(await screen.findByLabelText('Project'), 'p1');
    await waitFor(() => expect(reportsApi.hub).toHaveBeenLastCalledWith('leads', expect.objectContaining({ projectId: 'p1' })));
    await userEvent.click(screen.getByLabelText('Compare with previous period'));
    await waitFor(() => expect(reportsApi.hub).toHaveBeenLastCalledWith('leads', expect.objectContaining({ compare: 'false' })));
  });

  it('holds back a custom range until both dates are valid', async () => {
    renderWithProviders(<ReportCenterPage />, { permissions: ['report:view', 'lead:view'] });
    await screen.findByText('New leads');
    await userEvent.click(screen.getByRole('button', { name: 'Custom range' }));
    await waitFor(() => expect(reportsApi.hub).toHaveBeenLastCalledWith('leads', expect.objectContaining({ period: 'custom' }))); // today to today is valid
    reportsApi.hub.mockClear();
    const from = screen.getByLabelText('From date');
    await userEvent.clear(from);
    expect(await screen.findByRole('alert')).toHaveTextContent(/start date/i);
    expect(reportsApi.hub).not.toHaveBeenCalled();
  });

  it('exports the open report with the same filters, and only for people who may export', async () => {
    const first = renderWithProviders(<ReportCenterPage />, { permissions: ['report:view', 'lead:view'] });
    await screen.findByText('New leads');
    expect(screen.queryByRole('button', { name: 'CSV' })).not.toBeInTheDocument();
    first.unmount();

    renderWithProviders(<ReportCenterPage />, { permissions: ['report:view', 'lead:view', 'lead:export'] });
    await screen.findByText('New leads');
    await userEvent.click(screen.getByRole('button', { name: 'XLSX' }));
    await waitFor(() => expect(downloadFile).toHaveBeenCalledTimes(1));
    const url = downloadFile.mock.calls[0][0];
    expect(url).toContain('/reports/export');
    expect(url).toContain('report=leads');
    expect(url).toContain('format=xlsx');
    expect(url).toContain('period=month');
  });

  it('does not offer a "This year" period', async () => {
    renderWithProviders(<ReportCenterPage />, { permissions: ['report:view', 'lead:view'] });
    await screen.findByText('New leads');
    expect(screen.queryByRole('button', { name: 'This year' })).not.toBeInTheDocument();
    for (const name of ['Today', 'This week', 'This month', 'Custom range']) expect(screen.getByRole('button', { name })).toBeInTheDocument();
  });

  it('pages the agents table on the server and returns to page 1 when a filter changes', async () => {
    renderWithProviders(<ReportCenterPage />, { permissions: ['report:view', 'lead:view'] });
    await userEvent.click(await screen.findByRole('tab', { name: 'Agents & teams' }));
    expect(await screen.findByText('Agent 1')).toBeInTheDocument();
    expect(reportsApi.hub).toHaveBeenLastCalledWith('team', expect.objectContaining({ page: 1, limit: 10 }));
    await userEvent.click(screen.getByRole('button', { name: /next/i }));
    await waitFor(() => expect(reportsApi.hub).toHaveBeenLastCalledWith('team', expect.objectContaining({ page: 2 })));
    expect(await screen.findByText('Agent 11')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'This week' }));
    await waitFor(() => expect(reportsApi.hub).toHaveBeenLastCalledWith('team', expect.objectContaining({ period: 'week', page: 1 })));
  });

  it('shows ad spend, cost per lead and cost per booking, and "Not recorded" for a source with no spend', async () => {
    renderWithProviders(<ReportCenterPage />, { permissions: ['report:view', 'lead:view', 'booking:view'] });
    await userEvent.click(await screen.findByRole('tab', { name: 'Marketing' }));
    const sourceTable = (await screen.findByText('Source-wise leads')).closest('.rh-card');
    const website = within(sourceTable).getByText('Website').closest('tr');
    expect(within(website).getByText(/6,000/)).toBeInTheDocument(); // ad spend 600 000 paise
    expect(within(website).getByText(/600/)).toBeInTheDocument(); // cost per lead 60 000 paise
    const referral = within(sourceTable).getByText('Referral').closest('tr');
    expect(within(referral).getByText('Not recorded')).toBeInTheDocument(); // never shown as 0
    const campaigns = screen.getByText('Campaign-wise leads').closest('.rh-card');
    expect(within(campaigns).getByText('Diwali')).toBeInTheDocument();
    const headline = document.querySelector('.rh-kpis');
    expect(within(headline).getByText('Cost per lead')).toBeInTheDocument(); // the headline figure
    expect(within(headline).getByText('Ad spend')).toBeInTheDocument();
  });

  it('lets a person with adspend:manage add spend, and offers the campaign names leads carry', async () => {
    renderWithProviders(<ReportCenterPage />, { permissions: ['report:view', 'lead:view', 'adspend:manage'] });
    await userEvent.click(await screen.findByRole('tab', { name: 'Marketing' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Add ad spend' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add spend' }));
    expect(await within(dialog).findByText(/Enter the amount paid/)).toBeInTheDocument(); // nothing is sent without an amount
    expect(adSpendApi.create).not.toHaveBeenCalled();
    await userEvent.type(within(dialog).getByLabelText(/Amount paid/), '30,000');
    await userEvent.type(within(dialog).getByLabelText(/Campaign/), 'Diwali');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add spend' }));
    await waitFor(() => expect(adSpendApi.create).toHaveBeenCalledTimes(1));
    expect(adSpendApi.create.mock.calls[0][0]).toMatchObject({ sourceId: 's1', campaign: 'Diwali', amountMinor: 3_000_000 }); // 30,000 rupees in paise
  });

  it('hides add, edit and delete from people who cannot manage spend, and confirms before deleting', async () => {
    const first = renderWithProviders(<ReportCenterPage />, { permissions: ['report:view', 'lead:view'] });
    await userEvent.click(await screen.findByRole('tab', { name: 'Marketing' }));
    await screen.findByText('Ad spend records');
    expect(screen.queryByRole('button', { name: 'Add ad spend' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Delete spend/ })).not.toBeInTheDocument();
    first.unmount();

    renderWithProviders(<ReportCenterPage />, { permissions: ['report:view', 'lead:view', 'adspend:manage'] });
    await userEvent.click(await screen.findByRole('tab', { name: 'Marketing' }));
    await userEvent.click(await screen.findByRole('button', { name: /Delete spend Website/ }));
    expect(adSpendApi.remove).not.toHaveBeenCalled(); // asks first
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(adSpendApi.remove).toHaveBeenCalledWith('sp1'));
  });
});
