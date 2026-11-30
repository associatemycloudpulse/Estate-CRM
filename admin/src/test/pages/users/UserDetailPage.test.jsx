import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/http';
import { renderWithProviders } from '@/test/render';
import { UserDetailPage } from '@/pages/users/UserDetailPage';

vi.mock('@/features/users/api/users.api', () => ({
  usersApi: { get: vi.fn(), sendVerification: vi.fn(), sessions: vi.fn(), loginHistory: vi.fn(), update: vi.fn(), setStatus: vi.fn(), resetPassword: vi.fn() },
}));
vi.mock('@/features/roles/api/roles.api', () => ({ rolesApi: { list: vi.fn() } }));
vi.mock('@/features/teams/api/teams.api', () => ({ teamsApi: { list: vi.fn() } }));
const { usersApi } = await import('@/features/users/api/users.api');
const { rolesApi } = await import('@/features/roles/api/roles.api');
const { teamsApi } = await import('@/features/teams/api/teams.api');

const person = (over = {}) => ({
  id: 'u1',
  name: 'Asha Verma',
  email: 'asha@test.local',
  status: 'active',
  roleName: 'Sales Agent',
  teamName: 'North',
  emailVerifiedAt: null,
  lastLoginAt: null,
  createdAt: '2026-11-01T10:00:00.000Z',
  ...over,
});

const render = (permissions = ['*']) =>
  renderWithProviders(
    <Routes>
      <Route path="/users/:userId" element={<UserDetailPage />} />
    </Routes>,
    { route: '/users/u1', permissions },
  );

beforeEach(() => {
  vi.clearAllMocks();
  rolesApi.list.mockResolvedValue({ data: [] });
  teamsApi.list.mockResolvedValue({ data: [], meta: { page: 1, limit: 10, total: 0, totalPages: 1 } });
  usersApi.sessions.mockResolvedValue({ data: [] });
  usersApi.loginHistory.mockResolvedValue({ data: [] });
});

describe('UserDetailPage: email verification', () => {
  it('shows "Not verified" and lets an admin send the email', async () => {
    usersApi.get.mockResolvedValue({ data: person() });
    usersApi.sendVerification.mockResolvedValue({ data: { sent: true, delivery: 'sent' } });
    render();
    expect(await screen.findByText('Not verified')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Send verification email' }));
    await waitFor(() => expect(usersApi.sendVerification).toHaveBeenCalledWith('u1'));
    expect(await screen.findByText('Verification email sent to asha@test.local.')).toBeInTheDocument();
  });

  it('says plainly when email is not set up, instead of pretending it was sent', async () => {
    usersApi.get.mockResolvedValue({ data: person() });
    usersApi.sendVerification.mockResolvedValue({ data: { sent: false, delivery: 'not_configured' } });
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Send verification email' }));
    expect(await screen.findByText('Email is not set up on this server yet, so nothing was sent.')).toBeInTheDocument();
  });

  it('shows the server message when it is too soon or sending failed', async () => {
    usersApi.get.mockResolvedValue({ data: person() });
    usersApi.sendVerification.mockRejectedValue(new ApiError('Please wait a minute before asking again', { status: 429, code: 'TOO_SOON' }));
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Send verification email' }));
    expect(await screen.findByText('Please wait a minute before asking again')).toBeInTheDocument();
  });

  it('hides the button for a verified user, and for someone without user:manage', async () => {
    usersApi.get.mockResolvedValue({ data: person({ emailVerifiedAt: '2026-11-02T10:00:00.000Z' }) });
    const { unmount } = render();
    await screen.findByText('Asha Verma');
    expect(screen.queryByRole('button', { name: 'Send verification email' })).not.toBeInTheDocument();
    unmount();

    usersApi.get.mockResolvedValue({ data: person() });
    render(['user:view']);
    expect(await screen.findByText('Not verified')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send verification email' })).not.toBeInTheDocument();
    expect(screen.queryByText('Active sessions')).not.toBeInTheDocument(); // security panels are for user:manage only
  });
});
