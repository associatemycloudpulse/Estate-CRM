import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/http';
import { renderWithProviders } from '@/test/render';
import { TeamsPage } from '@/pages/teams/TeamsPage';

vi.mock('@/features/teams/api/teams.api', () => ({
  teamsApi: { list: vi.fn(), get: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), addMembers: vi.fn(), removeMember: vi.fn(), requests: vi.fn() },
}));
vi.mock('@/features/users/api/users.api', () => ({
  usersApi: { list: vi.fn(), create: vi.fn(), get: vi.fn(), update: vi.fn(), setStatus: vi.fn(), resetPassword: vi.fn() },
}));
const { teamsApi } = await import('@/features/teams/api/teams.api');
const { usersApi } = await import('@/features/users/api/users.api');

const meta = (total) => ({ page: 1, limit: 10, total, totalPages: 1 });
const team = { id: 't1', name: 'North Sales', description: 'Delhi', status: 'active', managerName: 'Meera', memberCount: 2 };

beforeEach(() => {
  vi.clearAllMocks();
  usersApi.list.mockResolvedValue({ data: [{ id: 'u1', name: 'Meera', status: 'active' }], meta: meta(1) });
  teamsApi.requests.mockResolvedValue({ data: [], meta: meta(0) });
});

describe('TeamsPage', () => {
  it('lists teams with manager and member count', async () => {
    teamsApi.list.mockResolvedValue({ data: [team], meta: meta(1) });
    renderWithProviders(<TeamsPage />);
    expect(await screen.findByText('North Sales')).toBeInTheDocument();
    expect(screen.getByText('Meera')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
  });

  it('shows empty and error states', async () => {
    teamsApi.list.mockResolvedValueOnce({ data: [], meta: meta(0) });
    const { unmount } = renderWithProviders(<TeamsPage />);
    expect(await screen.findByText('No teams yet')).toBeInTheDocument();
    unmount();

    teamsApi.list.mockRejectedValueOnce(new ApiError('boom', { status: 500 }));
    renderWithProviders(<TeamsPage />);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('creates a team and reports a duplicate-name error from the server', async () => {
    teamsApi.list.mockResolvedValue({ data: [team], meta: meta(1) });
    teamsApi.create.mockRejectedValueOnce(new ApiError('A team with this name already exists', { status: 409 }));
    renderWithProviders(<TeamsPage />);
    await screen.findByText('North Sales');

    await userEvent.click(screen.getByRole('button', { name: /add team/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /create team/i }));
    expect(await within(dialog).findByText('Enter at least 2 characters')).toBeInTheDocument();

    await userEvent.type(within(dialog).getByLabelText(/team name/i), 'North Sales');
    await userEvent.click(within(dialog).getByRole('button', { name: /create team/i }));
    expect(await within(dialog).findByText('A team with this name already exists')).toBeInTheDocument();

    teamsApi.create.mockResolvedValueOnce({ data: team });
    await userEvent.click(within(dialog).getByRole('button', { name: /create team/i }));
    await waitFor(() => expect(teamsApi.create).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('Team created.')).toBeInTheDocument();
  });

  it('hides management actions without team:manage', async () => {
    teamsApi.list.mockResolvedValue({ data: [team], meta: meta(1) });
    renderWithProviders(<TeamsPage />, { permissions: ['team:view', 'user:view'] });
    await screen.findByText('North Sales');
    expect(screen.queryByRole('button', { name: /add team/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Members' })).toBeInTheDocument();
  });
});
