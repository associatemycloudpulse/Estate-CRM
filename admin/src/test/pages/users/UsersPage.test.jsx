import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/http';
import { renderWithProviders } from '@/test/render';
import { UsersPage } from '@/pages/users/UsersPage';

vi.mock('@/features/users/api/users.api', () => ({
  usersApi: { list: vi.fn(), create: vi.fn(), get: vi.fn(), update: vi.fn(), setStatus: vi.fn(), resetPassword: vi.fn() },
}));
vi.mock('@/features/roles/api/roles.api', () => ({
  rolesApi: { list: vi.fn(), catalogue: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() },
}));
vi.mock('@/features/teams/api/teams.api', () => ({
  teamsApi: { list: vi.fn(), get: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), addMembers: vi.fn(), removeMember: vi.fn() },
}));

const { usersApi } = await import('@/features/users/api/users.api');
const { rolesApi } = await import('@/features/roles/api/roles.api');
const { teamsApi } = await import('@/features/teams/api/teams.api');

const meta = (total, over = {}) => ({ page: 1, limit: 10, total, totalPages: Math.max(Math.ceil(total / 10), 1), ...over });
const person = (over = {}) => ({
  id: 'u1',
  name: 'Asha Verma',
  email: 'asha@test.local',
  status: 'active',
  roleName: 'Sales Agent',
  teamName: 'North',
  lastLoginAt: null,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  rolesApi.list.mockResolvedValue({ data: [{ id: 'r1', name: 'Sales Agent' }] });
  teamsApi.list.mockResolvedValue({ data: [{ id: 't1', name: 'North' }], meta: meta(1) });
});

describe('UsersPage', () => {
  it('shows a loading skeleton, then the users from the API', async () => {
    usersApi.list.mockResolvedValue({ data: [person()], meta: meta(1) });
    renderWithProviders(<UsersPage />);
    expect(screen.getByRole('status', { name: /loading users/i })).toBeInTheDocument();
    expect(await screen.findByText('Asha Verma')).toBeInTheDocument();
    expect(screen.getByText('asha@test.local')).toBeInTheDocument();
    expect(screen.getByText('Never')).toBeInTheDocument();
    expect(screen.getByText(/Showing 1–1 of 1/)).toBeInTheDocument();
    expect(usersApi.list).toHaveBeenCalledWith(expect.objectContaining({ page: 1, limit: 10, sort: 'name' }));
  });

  it('shows an empty state when there are no users', async () => {
    usersApi.list.mockResolvedValue({ data: [], meta: meta(0) });
    renderWithProviders(<UsersPage />);
    expect(await screen.findByText('No users yet')).toBeInTheDocument();
  });

  it('shows an error state with retry', async () => {
    usersApi.list.mockRejectedValueOnce(new ApiError('boom', { status: 500 }));
    renderWithProviders(<UsersPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/something went wrong/i);
    usersApi.list.mockResolvedValue({ data: [person()], meta: meta(1) });
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText('Asha Verma')).toBeInTheDocument();
  });

  it('sends filters to the server and resets to page 1', async () => {
    usersApi.list.mockResolvedValue({ data: [person()], meta: meta(25, { totalPages: 3 }) });
    renderWithProviders(<UsersPage />);
    await screen.findByText('Asha Verma');

    await userEvent.click(screen.getByRole('button', { name: 'Page 2' }));
    await waitFor(() => expect(usersApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 })));

    await userEvent.selectOptions(screen.getByLabelText('Filter by status'), 'inactive');
    await waitFor(() => expect(usersApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'inactive', page: 1 })));
  });

  it('hides "Add user" without user:manage', async () => {
    usersApi.list.mockResolvedValue({ data: [person()], meta: meta(1) });
    renderWithProviders(<UsersPage />, { permissions: ['user:view'] });
    await screen.findByText('Asha Verma');
    expect(screen.queryByRole('button', { name: /add user/i })).not.toBeInTheDocument();
  });

  it('validates the create form client-side, then submits and shows success', async () => {
    usersApi.list.mockResolvedValue({ data: [person()], meta: meta(1) });
    usersApi.create.mockResolvedValue({ data: person({ id: 'u2' }) });
    renderWithProviders(<UsersPage />);
    await screen.findByText('Asha Verma');

    await userEvent.click(screen.getByRole('button', { name: /add user/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /create user/i }));
    expect(await within(dialog).findByText('Enter at least 2 characters')).toBeInTheDocument();
    expect(within(dialog).getByText('Enter a valid email address')).toBeInTheDocument();
    expect(usersApi.create).not.toHaveBeenCalled();

    await userEvent.type(within(dialog).getByLabelText(/full name/i), 'New Person');
    await userEvent.type(within(dialog).getByLabelText(/^email/i), 'new@test.local');
    await userEvent.type(within(dialog).getByLabelText(/temporary password/i), 'Passw0rd!');
    await within(dialog).findByRole('option', { name: 'Sales Agent' });
    await userEvent.selectOptions(within(dialog).getByLabelText(/^role/i), 'r1');
    await userEvent.click(within(dialog).getByRole('button', { name: /create user/i }));

    await waitFor(() => expect(usersApi.create).toHaveBeenCalledTimes(1));
    expect(usersApi.create.mock.calls[0][0]).toMatchObject({ name: 'New Person', email: 'new@test.local', roleId: 'r1' });
    expect(await screen.findByText('User created.')).toBeInTheDocument();
  });

  it('shows server validation errors beside the field', async () => {
    usersApi.list.mockResolvedValue({ data: [person()], meta: meta(1) });
    usersApi.create.mockRejectedValue(
      new ApiError('Validation failed', { status: 409, details: [{ path: 'email', message: 'A user with this email already exists' }] }),
    );
    renderWithProviders(<UsersPage />);
    await screen.findByText('Asha Verma');
    await userEvent.click(screen.getByRole('button', { name: /add user/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/full name/i), 'New Person');
    await userEvent.type(within(dialog).getByLabelText(/^email/i), 'asha@test.local');
    await userEvent.type(within(dialog).getByLabelText(/temporary password/i), 'Passw0rd!');
    await within(dialog).findByRole('option', { name: 'Sales Agent' });
    await userEvent.selectOptions(within(dialog).getByLabelText(/^role/i), 'r1');
    await userEvent.click(within(dialog).getByRole('button', { name: /create user/i }));
    expect(await within(dialog).findByText('A user with this email already exists')).toBeInTheDocument();
  });
});
