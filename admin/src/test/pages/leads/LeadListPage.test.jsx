import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/http';
import { lead, lookups, meta } from '@/test/fixtures';
import { renderWithProviders } from '@/test/render';
import { LeadListPage } from '@/pages/leads/LeadListPage';

vi.mock('@/features/leads/api/leads.api', () => ({
  leadsApi: {
    list: vi.fn(),
    userOptions: vi.fn(),
    get: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    changeStage: vi.fn(),
    archive: vi.fn(),
    restore: vi.fn(),
    activities: vi.fn(),
    checkDuplicate: vi.fn(),
    bulkAssign: vi.fn(),
    assign: vi.fn(),
    remove: vi.fn(),
    bulkUpdate: vi.fn(),
  },
}));
vi.mock('@/features/settings/api/settings.api', () => ({
  settingsApi: { lookups: vi.fn(), get: vi.fn() },
}));
const { leadsApi } = await import('@/features/leads/api/leads.api');
const { settingsApi } = await import('@/features/settings/api/settings.api');

beforeEach(() => {
  vi.clearAllMocks();
  settingsApi.lookups.mockResolvedValue({ data: lookups });
  leadsApi.userOptions.mockResolvedValue({ data: [{ id: 'u1', name: 'Meera' }] });
});

describe('LeadListPage', () => {
  it('shows a loading skeleton, then leads with stage name, priority and owner', async () => {
    leadsApi.list.mockResolvedValue({
      data: [lead(), lead({ id: 'l2', leadCode: 'LD-000002', name: 'Bharat', stageKey: 'contacted', ownerName: 'Meera', priority: 'cold' })],
      meta: meta(2),
    });
    renderWithProviders(<LeadListPage />);
    expect(screen.getByRole('status', { name: /loading leads/i })).toBeInTheDocument();
    expect(await screen.findByText('Anita Rao')).toBeInTheDocument();
    expect(screen.getByText('LD-000001')).toBeInTheDocument();
    expect(screen.getAllByText('+919811100001')[0]).toBeInTheDocument();
    expect(within(screen.getByRole('table')).getByText('New')).toBeInTheDocument();
    expect(within(screen.getByRole('table')).getAllByRole('button', { name: 'Assign' }).length).toBeGreaterThan(0);
    expect(leadsApi.list).toHaveBeenCalledWith(
      expect.objectContaining({ page: 1, limit: 10, sort: '-createdAt', archived: 'exclude' }),
    );
  });

  it('shows an empty state with an Add lead action', async () => {
    leadsApi.list.mockResolvedValue({ data: [], meta: meta(0) });
    renderWithProviders(<LeadListPage />);
    expect(await screen.findByText('No leads yet')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /add lead/i }).length).toBeGreaterThan(0);
  });

  it('shows a forbidden state and an error state with retry', async () => {
    leadsApi.list.mockRejectedValueOnce(new ApiError('no', { status: 403 }));
    const { unmount } = renderWithProviders(<LeadListPage />);
    expect(await screen.findByText(/do not have access/i)).toBeInTheDocument();
    unmount();

    leadsApi.list.mockRejectedValueOnce(new ApiError('boom', { status: 500 }));
    renderWithProviders(<LeadListPage />);
    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument();
    leadsApi.list.mockResolvedValue({ data: [lead()], meta: meta(1) });
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText('Anita Rao')).toBeInTheDocument();
  });

  it('sends filters to the server and resets to page 1', async () => {
    leadsApi.list.mockResolvedValue({ data: [lead()], meta: meta(25, { totalPages: 3 }) });
    renderWithProviders(<LeadListPage />);
    await screen.findByText('Anita Rao');

    await userEvent.click(screen.getByRole('button', { name: 'Page 2' }));
    await waitFor(() => expect(leadsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 })));

    await screen.findByRole('option', { name: 'Contacted' });
    await userEvent.selectOptions(screen.getByLabelText('Filter by stage'), 'contacted');
    await waitFor(() =>
      expect(leadsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ stageKey: 'contacted', page: 1 })),
    );
    await userEvent.selectOptions(screen.getByLabelText('Filter by lead temperature'), 'hot');
    await waitFor(() =>
      expect(leadsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ priority: 'hot', stageKey: 'contacted' })),
    );
    await userEvent.selectOptions(screen.getByLabelText('Archived leads'), 'only');
    await waitFor(() => expect(leadsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ archived: 'only' })));
  });

  it('shows "no match" with a clear-filters button when filtering finds nothing', async () => {
    leadsApi.list.mockResolvedValueOnce({ data: [lead()], meta: meta(1) });
    renderWithProviders(<LeadListPage />);
    await screen.findByText('Anita Rao');
    leadsApi.list.mockResolvedValue({ data: [], meta: meta(0) });
    await userEvent.selectOptions(screen.getByLabelText('Filter by lead temperature'), 'cold');
    expect(await screen.findByText('No leads match your filters')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /clear filters/i }));
    await waitFor(() => expect(leadsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ priority: '' })));
  });

  it('hides Add lead and the owner filter without the permissions', async () => {
    leadsApi.list.mockResolvedValue({ data: [lead()], meta: meta(1) });
    renderWithProviders(<LeadListPage />, { permissions: ['lead:view'] });
    await screen.findByText('Anita Rao');
    expect(screen.queryByRole('link', { name: /add lead/i })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Filter by owner')).not.toBeInTheDocument();
    expect(leadsApi.userOptions).not.toHaveBeenCalled();
  });

  it('opens already filtered by the header search box (?search=)', async () => {
    leadsApi.list.mockResolvedValue({ data: [lead()], meta: meta(1) });
    renderWithProviders(<LeadListPage />, { route: '/leads?search=Anita%20Rao' });
    await screen.findByText('Anita Rao');
    expect(leadsApi.list).toHaveBeenCalledWith(expect.objectContaining({ search: 'Anita Rao', page: 1 }));
    expect(screen.getByRole('searchbox', { name: 'Search leads' })).toHaveValue('Anita Rao');
  });
  it('shows every requested column: ID, contact, location, requirement, budget, agent and dates', async () => {
    leadsApi.list.mockResolvedValue({
      data: [
        lead({
          location: { city: 'Gurugram', locality: 'Sector 54', preferredLocations: [] },
          requirement: { purpose: 'buy', configuration: '3 BHK', propertyTypes: ['apartment'], budgetMinMinor: 5_000_000, budgetMaxMinor: 9_000_000 },
          ownerId: 'u1',
          ownerName: 'Meera',
          lastContactedAt: '2026-11-16T05:00:00.000Z',
          nextFollowUpAt: '2026-11-20T05:00:00.000Z',
        }),
      ],
      meta: meta(1),
    });
    renderWithProviders(<LeadListPage />);
    await screen.findByText('Anita Rao');
    const table = screen.getByRole('table');
    for (const heading of ['Lead ID', 'Customer', 'Mobile', 'Email', 'Location', 'Requirement', 'Budget', 'Source', 'Stage', 'Lead temperature', 'Assigned agent', 'Created', 'Last contacted', 'Next follow-up']) {
      expect(within(table).getByRole('columnheader', { name: new RegExp(heading, 'i') })).toBeInTheDocument();
    }
    expect(within(table).getByText('anita@test.local')).toBeInTheDocument();
    expect(within(table).getByText('Sector 54, Gurugram')).toBeInTheDocument();
    expect(within(table).getByText('Buy · 3 BHK · apartment')).toBeInTheDocument();
    expect(within(table).getByText('Meera')).toBeInTheDocument();
  });

  it('sorts on the server when a sortable header is clicked, toggling direction', async () => {
    leadsApi.list.mockResolvedValue({ data: [lead()], meta: meta(1) });
    renderWithProviders(<LeadListPage />);
    await screen.findByText('Anita Rao');
    await userEvent.click(screen.getByRole('button', { name: 'Sort by Last contacted' }));
    await waitFor(() => expect(leadsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ sort: 'lastContactedAt', page: 1 })));
    await userEvent.click(screen.getByRole('button', { name: 'Sort by Last contacted' }));
    await waitFor(() => expect(leadsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ sort: '-lastContactedAt' })));
    expect(screen.getByRole('columnheader', { name: /last contacted/i })).toHaveAttribute('aria-sort', 'descending');
  });

  it('hides and shows columns and remembers the choice', async () => {
    window.localStorage.removeItem('crm.leads.columns');
    leadsApi.list.mockResolvedValue({ data: [lead()], meta: meta(1) });
    renderWithProviders(<LeadListPage />);
    await screen.findByText('Anita Rao');
    await userEvent.click(screen.getByRole('button', { name: /choose columns/i }));
    await userEvent.click(screen.getByLabelText('Email'));
    expect(within(screen.getByRole('table')).queryByRole('columnheader', { name: /email/i })).not.toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem('crm.leads.columns'))).not.toContain('email');
    expect(screen.getByLabelText('Customer')).toBeDisabled(); // the name column is always shown
    window.localStorage.removeItem('crm.leads.columns');
  });

  it('sends team, follow-up and created-date filters to the server', async () => {
    leadsApi.list.mockResolvedValue({ data: [lead()], meta: meta(1) });
    settingsApi.lookups.mockResolvedValue({ data: { ...lookups, teams: [{ id: 't1', name: 'Closers' }] } });
    renderWithProviders(<LeadListPage />);
    await screen.findByText('Anita Rao');
    await screen.findByRole('option', { name: 'Closers' });
    await userEvent.selectOptions(screen.getByLabelText('Filter by team'), 't1');
    await waitFor(() => expect(leadsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ teamId: 't1' })));
    await userEvent.selectOptions(screen.getByLabelText('Filter by follow-up'), 'true');
    await waitFor(() => expect(leadsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ hasFollowUp: 'true' })));
    await userEvent.type(screen.getByLabelText('Created to'), '2026-11-30');
    await waitFor(() => expect(leadsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ createdTo: '2026-11-30T23:59:59.999' })));
  });

  it('assigns an unassigned lead from the Assigned agent column', async () => {
    leadsApi.list.mockResolvedValue({ data: [lead(), lead({ id: 'l2', leadCode: 'LD-000002', name: 'Bharat', ownerId: 'u1', ownerName: 'Meera' })], meta: meta(2) });
    leadsApi.assign.mockResolvedValue({ data: {} });
    renderWithProviders(<LeadListPage />);
    await screen.findByText('Anita Rao');
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('button', { name: 'Assign' })).toHaveLength(1);

    await userEvent.click(within(table).getByRole('button', { name: 'Assign' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(await within(dialog).findByRole('radio', { name: /Meera/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Assign' }));
    await waitFor(() => expect(leadsApi.assign).toHaveBeenCalledWith('l1', expect.objectContaining({ ownerId: 'u1' })));
  });

  it('offers row actions that follow the permissions, and archives a single lead', async () => {
    leadsApi.list.mockResolvedValue({ data: [lead()], meta: meta(1) });
    leadsApi.archive.mockResolvedValue({ data: lead({ archivedAt: '2026-11-17T06:00:00.000Z' }) });
    renderWithProviders(<LeadListPage />);
    await screen.findByText('Anita Rao');
    await userEvent.click(screen.getByRole('button', { name: 'Actions for Anita Rao' }));
    expect(screen.getByText('View')).toHaveAttribute('href', '/leads/l1');
    expect(screen.getByText('Edit')).toHaveAttribute('href', '/leads/l1?edit=1');
    expect(screen.queryByText(/delete permanently/i)).not.toBeInTheDocument(); // not archived
    await userEvent.click(screen.getByText('Archive'));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Archive' }));
    await waitFor(() => expect(leadsApi.archive).toHaveBeenCalledWith('l1'));
  });

  it('deletes an archived lead permanently after confirmation, and only for lead:delete holders', async () => {
    const archived = lead({ archivedAt: '2026-01-01T00:00:00.000Z' });
    leadsApi.list.mockResolvedValue({ data: [archived], meta: meta(1) });
    leadsApi.remove.mockResolvedValue({ data: { deleted: true } });
    const { unmount } = renderWithProviders(<LeadListPage />, { permissions: ['lead:view', 'lead:archive'] });
    await screen.findByText('Anita Rao');
    await userEvent.click(screen.getByRole('button', { name: 'Actions for Anita Rao' }));
    expect(screen.queryByText(/delete permanently/i)).not.toBeInTheDocument();
    expect(screen.getByText('Restore')).toBeInTheDocument();
    unmount();

    renderWithProviders(<LeadListPage />);
    await screen.findByText('Anita Rao');
    await userEvent.click(screen.getByRole('button', { name: 'Actions for Anita Rao' }));
    await userEvent.click(screen.getByText(/delete permanently/i));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /delete permanently/i }));
    await waitFor(() => expect(leadsApi.remove).toHaveBeenCalledWith('l1'));
  });

  it('shows no selection checkboxes or export for a view-only user', async () => {
    leadsApi.list.mockResolvedValue({ data: [lead()], meta: meta(1) });
    renderWithProviders(<LeadListPage />, { permissions: ['lead:view'] });
    await screen.findByText('Anita Rao');
    expect(screen.queryByLabelText('Select all leads on this page')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /export csv/i })).not.toBeInTheDocument();
  });
});

describe('LeadListPage: bulk actions', () => {
  const two = () => [lead(), lead({ id: 'l2', leadCode: 'LD-000002', name: 'Bharat' })];
  const bar = () => screen.getByRole('toolbar', { name: 'Bulk actions' });
  const done = (action, succeeded, failed = []) => ({ data: { action, requested: succeeded.length + failed.length, succeeded, failed } });
  const open = async (options) => {
    leadsApi.list.mockResolvedValue({ data: two(), meta: meta(2, { totalPages: 2 }) });
    renderWithProviders(<LeadListPage />, options);
    await screen.findByText('Anita Rao');
    await screen.findByRole('option', { name: 'Contacted' });
  };

  it('shows the bar only while leads are ticked, and selects the whole page', async () => {
    await open();
    expect(screen.queryByRole('toolbar', { name: 'Bulk actions' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Select Anita Rao'));
    expect(bar()).toHaveTextContent('1 lead selected');
    expect(screen.getByLabelText('Select all leads on this page')).toBePartiallyChecked();
    await userEvent.click(screen.getByLabelText('Select all leads on this page'));
    expect(bar()).toHaveTextContent('2 leads selected');
    await userEvent.click(within(bar()).getByRole('button', { name: 'Clear selection' }));
    expect(screen.queryByRole('toolbar', { name: 'Bulk actions' })).not.toBeInTheDocument();
  });

  it('forgets the selection when another page is opened', async () => {
    await open();
    await userEvent.click(screen.getByLabelText('Select Anita Rao'));
    await userEvent.click(screen.getByRole('button', { name: 'Page 2' }));
    await waitFor(() => expect(screen.queryByRole('toolbar', { name: 'Bulk actions' })).not.toBeInTheDocument());
  });

  it('archives the ticked leads, keeping the refused ones ticked with the reason', async () => {
    leadsApi.bulkUpdate.mockResolvedValue(done('archive', ['l1'], [{ id: 'l2', code: 'FORBIDDEN', message: 'Not your lead' }]));
    await open();
    await userEvent.click(screen.getByLabelText('Select all leads on this page'));
    await userEvent.click(within(bar()).getByRole('button', { name: 'Archive' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Archive' }));
    await waitFor(() => expect(leadsApi.bulkUpdate).toHaveBeenCalledWith({ action: 'archive', leadIds: ['l1', 'l2'] }));
    expect(await screen.findByText('Bharat: Not your lead')).toBeInTheDocument();
    expect(screen.getByLabelText('Select Bharat')).toBeChecked();
    expect(screen.getByLabelText('Select Anita Rao')).not.toBeChecked();
  });

  it('changes the stage, asking for a reason when it is Lost', async () => {
    leadsApi.bulkUpdate.mockResolvedValue(done('stage', ['l1']));
    await open();
    await userEvent.click(screen.getByLabelText('Select Anita Rao'));
    await userEvent.click(within(bar()).getByRole('button', { name: 'Change stage' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('option', { name: 'Won' })).not.toBeInTheDocument();
    await userEvent.selectOptions(within(dialog).getByLabelText(/new stage/i), 'lost');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move leads' }));
    expect(await within(dialog).findByText('Choose a reason')).toBeInTheDocument();
    expect(leadsApi.bulkUpdate).not.toHaveBeenCalled();
    await userEvent.selectOptions(within(dialog).getByLabelText(/lost reason/i), 'not_interested');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move leads' }));
    await waitFor(() => expect(leadsApi.bulkUpdate).toHaveBeenCalledWith({ action: 'stage', leadIds: ['l1'], stageKey: 'lost', lostReasonKey: 'not_interested', lostNote: undefined }));
  });

  it('changes the temperature and shows a server refusal inside the dialog', async () => {
    leadsApi.bulkUpdate.mockRejectedValueOnce(new ApiError('You cannot do this', { status: 403 }));
    await open();
    await userEvent.click(screen.getByLabelText('Select Anita Rao'));
    await userEvent.click(within(bar()).getByRole('button', { name: 'Change temperature' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.selectOptions(within(dialog).getByLabelText(/temperature/i), 'warm');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Update leads' }));
    expect(await within(dialog).findByText('You cannot do this')).toBeInTheDocument();
    expect(leadsApi.bulkUpdate).toHaveBeenCalledWith({ action: 'priority', leadIds: ['l1'], priority: 'warm' });
  });

  it('offers only Restore for archived leads', async () => {
    leadsApi.list.mockResolvedValue({ data: [lead({ archivedAt: '2026-01-01T00:00:00.000Z' })], meta: meta(1) });
    leadsApi.bulkUpdate.mockResolvedValue(done('restore', ['l1']));
    renderWithProviders(<LeadListPage />);
    await userEvent.click(await screen.findByLabelText('Select Anita Rao'));
    expect(within(bar()).queryByRole('button', { name: /archive|change/i })).not.toBeInTheDocument();
    await userEvent.click(within(bar()).getByRole('button', { name: 'Restore' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(leadsApi.bulkUpdate).toHaveBeenCalledWith({ action: 'restore', leadIds: ['l1'] }));
  });

  it('offers only what the role may do', async () => {
    await open({ permissions: ['lead:view', 'lead:update'] });
    await userEvent.click(screen.getByLabelText('Select Anita Rao'));
    expect(within(bar()).getByRole('button', { name: 'Change stage' })).toBeInTheDocument();
    expect(within(bar()).queryByRole('button', { name: 'Archive' })).not.toBeInTheDocument();
  });
});
