import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/http';
import { lead, lookups, meta } from '@/test/fixtures';
import { renderWithProviders } from '@/test/render';
import { LeadAssignmentPage } from '@/pages/leads/LeadAssignmentPage';

vi.mock('@/features/leads/api/leads.api', () => ({
  leadsApi: { list: vi.fn(), bulkAssign: vi.fn(), userOptions: vi.fn() },
}));
vi.mock('@/features/settings/api/settings.api', () => ({ settingsApi: { lookups: vi.fn() } }));
const { leadsApi } = await import('@/features/leads/api/leads.api');
const { settingsApi } = await import('@/features/settings/api/settings.api');

const queue = [
  lead({ id: 'l1', name: 'Anita Rao' }),
  lead({ id: 'l2', leadCode: 'LD-000002', name: 'Bharat Singh' }),
  lead({ id: 'l3', leadCode: 'LD-000003', name: 'Chitra Nair' }),
];

beforeEach(() => {
  vi.clearAllMocks();
  settingsApi.lookups.mockResolvedValue({ data: lookups });
  leadsApi.userOptions.mockResolvedValue({ data: [{ id: 'u1', name: 'Meera', roleName: 'Sales Agent' }] });
  leadsApi.list.mockResolvedValue({ data: queue, meta: meta(3) });
});

describe('LeadAssignmentPage (Part 7)', () => {
  it('requests only the unassigned queue, oldest first', async () => {
    renderWithProviders(<LeadAssignmentPage />);
    expect(screen.getByRole('status', { name: /loading unassigned leads/i })).toBeInTheDocument();
    expect(await screen.findByText('Anita Rao')).toBeInTheDocument();
    expect(leadsApi.list).toHaveBeenCalledWith(expect.objectContaining({ unassigned: true, archived: 'exclude', sort: 'createdAt' }));
    expect(await screen.findByText('Manual mode')).toBeInTheDocument();
  });

  it('explains automatic mode', async () => {
    settingsApi.lookups.mockResolvedValue({ data: { ...lookups, assignmentMode: 'automatic' } });
    renderWithProviders(<LeadAssignmentPage />);
    expect(await screen.findByText('Automatic mode')).toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent(/could not be matched to an available agent/i);
  });

  it('shows an empty queue, a forbidden state and an error state', async () => {
    leadsApi.list.mockResolvedValueOnce({ data: [], meta: meta(0) });
    const a = renderWithProviders(<LeadAssignmentPage />);
    expect(await screen.findByText('The unassigned queue is clear')).toBeInTheDocument();
    a.unmount();

    leadsApi.list.mockRejectedValueOnce(new ApiError('no', { status: 403 }));
    const b = renderWithProviders(<LeadAssignmentPage />);
    expect(await screen.findByText(/do not have access/i)).toBeInTheDocument();
    b.unmount();

    leadsApi.list.mockRejectedValueOnce(new ApiError('boom', { status: 500 }));
    renderWithProviders(<LeadAssignmentPage />);
    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument();
  });

  it('lists ID, lead, source, priority and waiting time, with an Assign menu on every row and no selection boxes', async () => {
    renderWithProviders(<LeadAssignmentPage />);
    await screen.findByText('Anita Rao');
    expect(screen.getByRole('columnheader', { name: 'ID' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Assign' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Assign Anita Rao' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Assign Bharat Singh' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Assign Chitra Nair' })).toBeInTheDocument();
  });

  it('assigns that one lead from its own agent menu', async () => {
    leadsApi.bulkAssign.mockResolvedValue({ data: { assigned: 1, skipped: [] } });
    renderWithProviders(<LeadAssignmentPage />);
    await screen.findByText('Anita Rao');
    await userEvent.click(screen.getByRole('button', { name: 'Assign Bharat Singh' }));
    await userEvent.click(await screen.findByText(/^Meera/, { selector: '.crm-assign-bar__name' }));
    await waitFor(() => expect(leadsApi.bulkAssign).toHaveBeenCalledTimes(1));
    expect(leadsApi.bulkAssign.mock.calls[0][0]).toEqual({ leadIds: ['l2'], ownerId: 'u1' });
    expect(await screen.findByText('Assigned Bharat Singh.')).toBeInTheDocument();
  });

  it('reports when the lead was skipped', async () => {
    leadsApi.bulkAssign.mockResolvedValue({ data: { assigned: 0, skipped: [{ id: 'l1', reason: 'already_assigned' }] } });
    renderWithProviders(<LeadAssignmentPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Assign Anita Rao' }));
    await userEvent.click(await screen.findByText(/^Meera/, { selector: '.crm-assign-bar__name' }));
    expect(await screen.findByText(/Assigned 0 lead\(s\)\. Skipped 1: already assigned/)).toBeInTheDocument();
  });

  it('shows a server error as a toast', async () => {
    leadsApi.bulkAssign.mockRejectedValue(new ApiError('Choose an active user from your company', { status: 422 }));
    renderWithProviders(<LeadAssignmentPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Assign Anita Rao' }));
    await userEvent.click(await screen.findByText(/^Meera/, { selector: '.crm-assign-bar__name' }));
    expect(await screen.findByText('Choose an active user from your company')).toBeInTheDocument();
  });
});
