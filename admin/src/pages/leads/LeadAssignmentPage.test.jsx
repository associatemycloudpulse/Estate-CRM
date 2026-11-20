import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/http';
import { lead, lookups, meta } from '@/test/fixtures';
import { renderWithProviders } from '@/test/render';
import { LeadAssignmentPage } from './LeadAssignmentPage';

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

  it('keeps Assign disabled until leads are selected, and supports select-all', async () => {
    renderWithProviders(<LeadAssignmentPage />);
    await screen.findByText('Anita Rao');
    const assign = screen.getByRole('button', { name: /^assign selected/i });
    expect(assign).toBeDisabled();

    await userEvent.click(screen.getByLabelText('Select Anita Rao'));
    expect(screen.getByRole('button', { name: 'Assign selected (1)' })).toBeEnabled();
    await userEvent.click(screen.getByLabelText('Select all leads on this page'));
    expect(screen.getByRole('button', { name: 'Assign selected (3)' })).toBeEnabled();
    await userEvent.click(screen.getByLabelText('Select all leads on this page'));
    expect(screen.getByRole('button', { name: /^assign selected$/i })).toBeDisabled();
  });

  it('bulk-assigns the selected leads and reports what was skipped', async () => {
    leadsApi.bulkAssign.mockResolvedValue({ data: { assigned: 2, skipped: [{ id: 'l3', reason: 'already_assigned' }] } });
    renderWithProviders(<LeadAssignmentPage />);
    await screen.findByText('Anita Rao');
    await userEvent.click(screen.getByLabelText('Select Anita Rao'));
    await userEvent.click(screen.getByLabelText('Select Bharat Singh'));
    await userEvent.click(screen.getByLabelText('Select Chitra Nair'));
    await userEvent.click(screen.getByRole('button', { name: 'Assign selected (3)' }));

    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Assign' }));
    expect(await within(dialog).findByText('Choose who should own this lead')).toBeInTheDocument();
    expect(leadsApi.bulkAssign).not.toHaveBeenCalled();

    await within(dialog).findByRole('option', { name: /Meera/ });
    await userEvent.selectOptions(within(dialog).getByLabelText(/assign to/i), 'u1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Assign' }));
    await waitFor(() => expect(leadsApi.bulkAssign).toHaveBeenCalledTimes(1));
    expect(leadsApi.bulkAssign.mock.calls[0][0]).toEqual({ leadIds: ['l1', 'l2', 'l3'], ownerId: 'u1', reason: undefined });
    expect(await screen.findByText(/Assigned 2 lead\(s\)\. Skipped 1: already assigned/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^assign selected$/i })).toBeDisabled(); // selection cleared
  });

  it('shows a server error inside the dialog', async () => {
    leadsApi.bulkAssign.mockRejectedValue(new ApiError('Choose an active user from your company', { status: 422 }));
    renderWithProviders(<LeadAssignmentPage />);
    await userEvent.click(await screen.findByLabelText('Select Anita Rao'));
    await userEvent.click(screen.getByRole('button', { name: 'Assign selected (1)' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('option', { name: /Meera/ });
    await userEvent.selectOptions(within(dialog).getByLabelText(/assign to/i), 'u1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Assign' }));
    expect(await within(dialog).findByText('Choose an active user from your company')).toBeInTheDocument();
  });
});
