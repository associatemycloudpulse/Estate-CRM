import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentPerformancePage } from '@/pages/reports/AgentPerformancePage';
import { AuditLogsPage } from '@/pages/audit-logs/AuditLogsPage';
import { ReportsPage } from '@/pages/reports/ReportsPage';
import { ApiError } from '@/lib/api/http';
import { renderWithProviders } from '@/test/render';
import { BarList, TrendBars } from '@/components/charts/Charts';
import { isoDay, lastDays } from '@/features/reports/components/RangeFilter';
import { previousRange } from '@/features/reports/insights/kpiDelta';

vi.mock('@/features/reports/api/reports.api', () => ({ reportsApi: { summary: vi.fn(), agents: vi.fn(), insights: vi.fn(), campaigns: vi.fn() } }));
vi.mock('@/features/audit-logs/api/audit-logs.api', () => ({ auditLogsApi: { auditLogs: vi.fn(), auditActions: vi.fn() } }));
vi.mock('@/lib/api/download', () => ({ downloadFile: vi.fn() }));
const { reportsApi } = await import('@/features/reports/api/reports.api');
const { auditLogsApi } = await import('@/features/audit-logs/api/audit-logs.api');
const { downloadFile } = await import('@/lib/api/download');

const days = Array.from({ length: 14 }, (_, i) => ({ date: `2026-11-${String(i + 4).padStart(2, '0')}`, count: i === 13 ? 5 : 0 }));
const summary = {
  data: {
    totals: { created: 20, won: 4, lost: 6, conversionRate: 20, avgFirstResponseMinutes: 95 },
    bySource: [{ key: 's1', name: 'Website', count: 12 }, { key: 's2', name: 'Facebook', count: 8 }],
    byStage: [{ key: 'new', name: 'New / Initial', count: 10 }],
    lostReasons: [{ key: 'price_too_high', name: 'Price too high', count: 4 }],
    daily: days,
  },
};

const agent = (over = {}) => ({
  userId: 'u1', name: 'Meera', teamName: 'North', leads: 10, contacted: 8, open: 4, won: 3, lost: 3,
  conversionRate: 30, avgFirstResponseMinutes: 45, followUpsCompleted: 12, followUpsOverdue: 2, ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  reportsApi.campaigns.mockResolvedValue({ data: { campaigns: [], totals: null } });
  reportsApi.summary.mockResolvedValue(summary);
  reportsApi.insights.mockResolvedValue({ data: { revenue: null, followUpActivity: { slotHours: 3, total: 0, completed: 0, cells: [] }, targets: { followUps: { target: 0, achieved: 0, percent: null }, collection: null, siteVisits: null }, locations: { items: [], otherLocations: 0, otherCount: 0, unspecified: 0, total: 0 } } });
  reportsApi.agents.mockResolvedValue({ data: { agents: [agent(), agent({ userId: 'u2', name: 'Rohan', teamName: null, followUpsOverdue: 0, avgFirstResponseMinutes: null })] } });
  auditLogsApi.auditActions.mockResolvedValue({ data: ['auth.login', 'lead.create', 'lead.update'] });
});

describe('Charts', () => {
  it('BarList prints every value next to its bar and shows an empty state when all zero', () => {
    const { rerender } = render(<BarList title="By source" items={[{ key: 'a', name: 'Website', count: 8 }, { key: 'b', name: 'Facebook', count: 4 }]} />);
    const list = screen.getByRole('list', { name: 'By source' });
    expect(within(list).getByText('Website')).toBeInTheDocument();
    expect(within(list).getByText('8')).toBeInTheDocument();
    rerender(<BarList title="By source" items={[{ key: 'a', name: 'Website', count: 0 }]} emptyText="Nothing here." />);
    expect(screen.getByText('Nothing here.')).toBeInTheDocument();
  });

  it('TrendBars gives screen readers a summary and per-day titles', () => {
    render(<TrendBars title="New leads" days={days} />);
    expect(screen.getByRole('img', { name: 'New leads: 5 in 14 days, peak 5 on one day' })).toBeInTheDocument();
    expect(screen.getByText('2026-11-17: 5')).toBeInTheDocument();
    expect(screen.getByText('5 total')).toBeInTheDocument();
  });

  it('TrendBars shows an empty state for no data', () => {
    render(<TrendBars title="New leads" days={days.map((d) => ({ ...d, count: 0 }))} />);
    expect(screen.getByText('No leads in this period.')).toBeInTheDocument();
  });

  it('previousRange is the same number of days, ending the day before', () => {
    expect(previousRange({ from: '2026-03-01', to: '2026-03-07' })).toEqual({ from: '2026-02-22', to: '2026-02-28' });
  });

  it('lastDays builds an inclusive local range', () => {
    expect(lastDays(7, new Date(2026, 10, 17))).toEqual({ from: '2026-11-11', to: '2026-11-17' });
    expect(isoDay(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});

describe('ReportsPage (Part 10)', () => {
  it('defaults to the last 30 days and shows totals, conversion and breakdowns', async () => {
    renderWithProviders(<ReportsPage />);
    expect((await screen.findAllByText('20')).length).toBeGreaterThan(0); // the KPI card and the donut total
    expect(screen.getByText('20% of leads created')).toBeInTheDocument();
    expect(screen.getByText('1 h 35 min')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Why leads were lost' })).toHaveTextContent('Price too high');
    const expected = lastDays(30);
    expect(reportsApi.summary).toHaveBeenCalledWith(expect.objectContaining(expected));
  });

  it('refetches for a preset and refuses an invalid range without calling the API', async () => {
    renderWithProviders(<ReportsPage />);
    await screen.findAllByText('20');
    await userEvent.click(screen.getByRole('button', { name: 'Last 7 days' }));
    await waitFor(() => expect(reportsApi.summary).toHaveBeenCalledWith(expect.objectContaining(lastDays(7))));

    const from = screen.getByLabelText('From');
    await userEvent.clear(from);
    await userEvent.type(from, '2026-12-31');
    await userEvent.clear(screen.getByLabelText('To'));
    await userEvent.type(screen.getByLabelText('To'), '2026-01-01');
    expect(await screen.findByText('The start date must be before the end date.')).toBeInTheDocument();
    // The report is not requested for an impossible range (from after to), and stale data is hidden.
    for (const [params] of reportsApi.summary.mock.calls) {
      if (params.from && params.to) expect(params.from <= params.to).toBe(true);
    }
    expect(screen.queryByText('Leads created')).not.toBeInTheDocument();
  });

  it('compares each card with the period before', async () => {
    const earlier = { data: { ...summary.data, totals: { created: 10, won: 4, lost: 8, conversionRate: 40, avgFirstResponseMinutes: 190 } } };
    reportsApi.summary.mockImplementation((params) => Promise.resolve(params.to === lastDays(30).to ? summary : earlier));
    renderWithProviders(<ReportsPage />);
    const card = (name) => screen.getByRole('article', { name });
    await waitFor(() => expect(card('Leads created')).toHaveTextContent('Up 100%'));
    expect(card('Won')).toHaveTextContent('No change');
    expect(card('Lost')).toHaveTextContent('Down 25%');
    expect(card('Conversion rate')).toHaveTextContent('Down 20 pts');
    expect(card('Avg first response')).toHaveTextContent('Down 50%');
    expect(reportsApi.summary).toHaveBeenCalledWith(previousRange(lastDays(30)));
  });

  it('shows error and forbidden states', async () => {
    reportsApi.summary.mockRejectedValueOnce(new ApiError('no', { status: 403 }));
    const a = renderWithProviders(<ReportsPage />);
    expect(await screen.findByText(/do not have access/i)).toBeInTheDocument();
    a.unmount();
    reportsApi.summary.mockRejectedValueOnce(new ApiError('boom', { status: 500 }));
    renderWithProviders(<ReportsPage />);
    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument();
  });

  it('shows empty chart states for a quiet period', async () => {
    reportsApi.summary.mockResolvedValue({
      data: { totals: { created: 0, won: 0, lost: 0, conversionRate: 0, avgFirstResponseMinutes: null }, bySource: [], byStage: [], lostReasons: [], daily: days.map((d) => ({ ...d, count: 0 })) },
    });
    renderWithProviders(<ReportsPage />);
    expect(await screen.findByText('No lost leads in this period.')).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });
});

describe('AgentPerformancePage (Part 10)', () => {
  it('lists agents with conversion, response time and highlights overdue follow-ups', async () => {
    renderWithProviders(<AgentPerformancePage />);
    const row = (await screen.findByText('Meera')).closest('tr');
    expect(within(row).getByText('North')).toBeInTheDocument();
    expect(within(row).getByText('30%')).toBeInTheDocument();
    expect(within(row).getByText('45 min')).toBeInTheDocument();
    expect(within(row).getByText('2')).toHaveClass('crm-danger');
    const other = screen.getByText('Rohan').closest('tr');
    expect(within(other).getByText('—')).toBeInTheDocument();
  });

  it('downloads the CSV for the selected range', async () => {
    downloadFile.mockResolvedValue('agent-performance.csv');
    renderWithProviders(<AgentPerformancePage />);
    await screen.findByText('Meera');
    await userEvent.click(screen.getByRole('button', { name: 'Download CSV' }));
    await waitFor(() => expect(downloadFile).toHaveBeenCalledTimes(1));
    const url = downloadFile.mock.calls[0][0];
    expect(url).toContain('/reports/agents?');
    expect(url).toContain('format=csv');
    expect(url).toContain(`from=${lastDays(30).from}`);
  });

  it('shows empty, error and a download failure', async () => {
    reportsApi.agents.mockResolvedValueOnce({ data: { agents: [] } });
    const a = renderWithProviders(<AgentPerformancePage />);
    expect(await screen.findByText('No assigned leads in this period')).toBeInTheDocument();
    a.unmount();

    downloadFile.mockRejectedValue(new ApiError('Forbidden', { status: 403 }));
    renderWithProviders(<AgentPerformancePage />);
    await screen.findByText('Meera');
    await userEvent.click(screen.getByRole('button', { name: 'Download CSV' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Forbidden');
  });
});

describe('AuditLogsPage (Part 10)', () => {
  const entry = (over = {}) => ({
    id: 'e1', action: 'lead.update', entityType: 'Lead', entityId: 'l1', summary: 'Updated lead LD-000001',
    actorId: 'u1', actorName: 'Meera',
    changes: { before: { name: 'Anita', priority: 'warm' }, after: { name: 'Anita Rao', priority: 'hot' } },
    meta: null, requestId: 'req-12345678', ip: '10.0.0.5', createdAt: '2026-11-17T06:00:00.000Z', ...over,
  });
  const page = (data, total = data.length) => ({ data, meta: { page: 1, limit: 25, total, totalPages: Math.max(Math.ceil(total / 25), 1) } });

  beforeEach(() => auditLogsApi.auditLogs.mockResolvedValue(page([entry(), entry({ id: 'e2', action: 'auth.login', summary: 'Signed in', changes: null, actorName: null })])));

  it('lists entries and expands a before/after diff, request id and IP', async () => {
    renderWithProviders(<AuditLogsPage />);
    expect(await screen.findByText('Updated lead LD-000001')).toBeInTheDocument();
    expect(screen.getByText('System')).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Details' })[0]);
    const diff = screen.getByRole('table', { name: 'Field changes' });
    expect(within(diff).getByText('Anita Rao')).toBeInTheDocument();
    expect(within(diff).getByText('warm')).toBeInTheDocument();
    expect(screen.getByText(/req-12345678/)).toBeInTheDocument();
    expect(screen.getByText(/10\.0\.0\.5/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Hide' }));
    expect(screen.queryByRole('table', { name: 'Field changes' })).not.toBeInTheDocument();
  });

  it('says so when an entry has no field changes', async () => {
    renderWithProviders(<AuditLogsPage />);
    await screen.findByText('Signed in');
    await userEvent.click(screen.getAllByRole('button', { name: 'Details' })[1]);
    expect(screen.getByText('No field changes recorded.')).toBeInTheDocument();
  });

  it('sends filters to the server, resets to page 1, and loads the action choices', async () => {
    renderWithProviders(<AuditLogsPage />);
    await screen.findByText('Updated lead LD-000001');
    await screen.findByRole('option', { name: 'lead.create' });
    await userEvent.selectOptions(screen.getByLabelText('Filter by action'), 'lead.create');
    await waitFor(() => expect(auditLogsApi.auditLogs).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'lead.create', page: 1, limit: 25 })));
    await userEvent.type(screen.getByLabelText('From date'), '2026-11-01');
    await waitFor(() => expect(auditLogsApi.auditLogs).toHaveBeenLastCalledWith(expect.objectContaining({ from: '2026-11-01', action: 'lead.create' })));
  });

  it('shows empty (with clear), forbidden and error states, and paginates', async () => {
    auditLogsApi.auditLogs.mockResolvedValue(page([entry()], 60));
    const a = renderWithProviders(<AuditLogsPage />);
    await screen.findByText('Updated lead LD-000001');
    await userEvent.click(screen.getByRole('button', { name: 'Page 2' }));
    await waitFor(() => expect(auditLogsApi.auditLogs).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 })));
    a.unmount();

    auditLogsApi.auditLogs.mockResolvedValue(page([]));
    const b = renderWithProviders(<AuditLogsPage />);
    expect(await screen.findByText('No activity recorded yet')).toBeInTheDocument();
    await screen.findByRole('option', { name: 'lead.create' });
    await userEvent.selectOptions(screen.getByLabelText('Filter by action'), 'lead.create');
    expect(await screen.findByText('No entries match your filters')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /clear filters/i }));
    await waitFor(() => expect(auditLogsApi.auditLogs).toHaveBeenLastCalledWith(expect.objectContaining({ action: '' })));
    b.unmount();

    auditLogsApi.auditLogs.mockRejectedValueOnce(new ApiError('no', { status: 403 }));
    renderWithProviders(<AuditLogsPage />);
    expect(await screen.findByText(/do not have access/i)).toBeInTheDocument();
  });

  it('is read-only: there are no edit or delete controls', async () => {
    renderWithProviders(<AuditLogsPage />);
    await screen.findByText('Updated lead LD-000001');
    expect(screen.queryByRole('button', { name: /edit|delete|remove/i })).not.toBeInTheDocument();
  });
});
